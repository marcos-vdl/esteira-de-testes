// A esteira: roda as etapas em sequência, conta o que achou e monta o relatório.
// Cada rodada é uma Execucao que emite eventos (para a tela acompanhar ao vivo).
const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');
const { testarCodigo, detectar } = require('./testes/codigo');
const { testarSeguranca } = require('./testes/seguranca');
const { testarApi, juntarUrl, chamar } = require('./testes/api');
const { testarEstresse } = require('./testes/estresse');
const { testarSite } = require('./testes/site');
const { testarIsolamento } = require('./testes/isolamento');
const { descobrirRotas, escolherRotaDeEstresse } = require('./testes/descobrir');
const { sugerir } = require('./ia');

const ETAPAS = [
  { id: 'preparar', nome: 'Preparar' },
  { id: 'codigo', nome: 'Código' },
  { id: 'seguranca', nome: 'Segurança' },
  { id: 'api', nome: 'API' },
  { id: 'tenant', nome: 'Multi-tenant' },
  { id: 'estresse', nome: 'Estresse' },
  { id: 'site', nome: 'Site e telas' },
  { id: 'relatorio', nome: 'Relatório' }
];
const ORDEM_NIVEL = { grave: 0, medio: 1, leve: 2 };
// Dentro do mesmo nível: o que é do seu código vem antes das dependências.
const ORDEM_AREA = { tenant: 0, seguranca: 1, api: 2, estresse: 3, site: 4, codigo: 5 };
const ordenar = (a, b) => ORDEM_NIVEL[a.nivel] - ORDEM_NIVEL[b.nivel] || (a.regra === 'npm-audit') - (b.regra === 'npm-audit') || ORDEM_AREA[a.area] - ORDEM_AREA[b.area];
const PESOS = { codigo: [25, 6, 2], seguranca: [30, 10, 3], api: [20, 8, 2], tenant: [35, 12, 3], estresse: [30, 12, 5], site: [15, 6, 2] };

function novoId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${Math.random().toString(36).slice(2, 6)}`;
}

function contar(problemas) {
  const c = { grave: 0, medio: 0, leve: 0 };
  for (const p of problemas) c[p.nivel]++;
  return c;
}

// Dependências com falha pesam menos que um erro no seu código (e no máximo 30 pontos).
function notaDaArea(area, problemas) {
  const [g, m, l] = PESOS[area];
  const daArea = problemas.filter(p => p.area === area && p.estado !== 'ignorado');
  const proprios = contar(daArea.filter(p => p.regra !== 'npm-audit'));
  const deps = contar(daArea.filter(p => p.regra === 'npm-audit'));
  const perdaDeps = Math.min(30, deps.grave * 8 + deps.medio * 3 + deps.leve);
  return Math.max(0, Math.min(100, 100 - proprios.grave * g - proprios.medio * m - Math.min(20, proprios.leve * l) - perdaDeps));
}

// Configuração sem segredos, para guardar no histórico.
function semSegredos(cfg) {
  const c = JSON.parse(JSON.stringify(cfg || {}));
  if (c.tenant) {
    for (const k of ['contaA', 'contaB']) if (c.tenant[k]) c.tenant[k] = { email: c.tenant[k].email || '', token: c.tenant[k].token ? '••••' : '', senha: c.tenant[k].senha ? '••••' : '', corpo: c.tenant[k].corpo ? '••••' : '' };
    if (c.tenant.supabaseAnon) c.tenant.supabaseAnon = '••••';
  }
  if (c.api) {
    if (c.api.token) c.api.token = '••••';
    if (c.api.login && c.api.login.corpo) c.api.login.corpo = '••••';
    if (c.api.cabecalhos) c.api.cabecalhos = Object.fromEntries(Object.keys(c.api.cabecalhos).map(k => [k, '••••']));
  }
  delete c.chaveIa;
  return c;
}

class Execucao extends EventEmitter {
  constructor(cfg, { historico, navegador, chaveIa, modeloIa }) {
    super();
    this.setMaxListeners(50);
    this.id = novoId();
    this.cfg = cfg;
    this.historico = historico;
    this.navegador = navegador;
    this.chaveIa = chaveIa;
    this.modeloIa = modeloIa;
    this.eventos = [];
    this.parado = false;
    this.terminou = false;
    this.etapas = ETAPAS.map(e => ({ ...e, estado: 'fila', info: '' }));
    this.problemas = [];
  }

  emitir(evento) {
    const e = { ...evento, em: Date.now() };
    this.eventos.push(e);
    if (this.eventos.length > 5000) this.eventos.splice(1, 1000);
    this.emit('evento', e);
  }

  log(etapa, texto, nivel = '') { this.emitir({ tipo: 'log', etapa, texto, nivel }); }

  etapa(id, estado, info = '') {
    const e = this.etapas.find(x => x.id === id);
    e.estado = estado;
    e.info = info;
    this.emitir({ tipo: 'etapa', etapa: id, estado, info });
  }

  adicionar(lista) {
    for (const p of lista) {
      this.problemas.push(p);
      this.emitir({ tipo: 'problema', problema: { id: p.id, nivel: p.nivel, area: p.area, titulo: p.titulo, onde: p.onde } });
    }
  }

  parar() { this.parado = true; this.log('', 'Parando…', 'aviso'); }

  async rodar() {
    const cfg = this.cfg;
    const t = cfg.testes || {};
    const inicio = Date.now();
    const parar = () => this.parado;
    const pasta = cfg.pasta ? path.resolve(String(cfg.pasta)) : '';
    let info = null;
    const resultado = { estresse: null, site: null, chamadas: [], pulados: {}, rotasDescobertas: null };
    const rodou = [];

    const executar = async (id, quer, falta, fn) => {
      if (!quer) { this.etapa(id, 'pulada', 'não marcado'); return; }
      if (falta) { this.etapa(id, 'pulada', falta); resultado.pulados[id] = falta; this.log(id, `Pulado: ${falta}`, 'aviso'); return; }
      if (this.parado) { this.etapa(id, 'pulada', 'parado'); return; }
      this.etapa(id, 'rodando');
      const antes = this.problemas.length;
      try {
        const r = await fn((texto, nivel) => this.log(id, texto, nivel));
        if (r && r.pulou) { this.etapa(id, 'pulada', r.pulou); resultado.pulados[id] = r.pulou; this.log(id, `Pulado: ${r.pulou}`, 'aviso'); return; }
        if (r && r.pulados && r.pulados.length) resultado.pulados[id] = r.pulados.join('; ');
        rodou.push(id === 'seguranca' ? 'codigo' : id);
        const novos = this.problemas.slice(antes);
        const c = contar(novos);
        const resumo = c.grave ? `${c.grave} grave${c.grave > 1 ? 's' : ''}` : c.medio ? `${c.medio} médio${c.medio > 1 ? 's' : ''}` : c.leve ? `${c.leve} leve${c.leve > 1 ? 's' : ''}` : 'tudo certo';
        this.etapa(id, c.grave ? 'erro' : 'ok', this.parado ? 'parado' : resumo);
      } catch (e) {
        this.log(id, `Falhou: ${e.message}`, 'erro');
        this.etapa(id, 'falhou', e.message.slice(0, 60));
      }
    };

    // Preparar: confere a pasta e descobre o que é o projeto.
    this.etapa('preparar', 'rodando');
    if (pasta) {
      if (!fs.existsSync(pasta) || !fs.statSync(pasta).isDirectory()) {
        this.log('preparar', `Pasta não encontrada: ${pasta}`, 'erro');
        this.etapa('preparar', 'falhou', 'pasta não encontrada');
      } else {
        info = detectar(pasta);
        this.log('preparar', `${info.nome}: ${info.arquivos} arquivos${info.tags.length ? ' · ' + info.tags.join(', ') : ''}`, 'ok');
      }
    }
    if (this.etapas[0].estado === 'rodando') this.etapa('preparar', 'ok', `${((Date.now() - inicio) / 1000).toFixed(0)} s`);
    const pastaOk = pasta && info;

    await executar('codigo', t.codigo, !pastaOk && 'sem pasta do projeto', async (log) => {
      const r = await testarCodigo(pasta, { log });
      this.adicionar(r.problemas);
      return r;
    });
    await executar('seguranca', t.codigo, !pastaOk && 'sem pasta do projeto', async (log) => {
      const r = await testarSeguranca(pasta, { log, auditoria: cfg.auditoria !== false });
      this.adicionar(r.problemas);
      return r;
    });
    const api = cfg.api || {};
    // Rotas: as configuradas ou, se não houver, as que a esteira acha sozinha (código ou Swagger).
    let rotasCache = null;
    const obterRotas = async (log) => {
      if (rotasCache) return rotasCache;
      const configuradas = (api.rotas || []).filter(r => r && r.caminho);
      if (configuradas.length) { rotasCache = configuradas; return rotasCache; }
      log('Nenhuma rota configurada: procurando sozinho no código e no Swagger…');
      const d = await descobrirRotas({ pasta: pastaOk ? pasta : '', base: cfg.apiBase }, log);
      rotasCache = d.rotas;
      resultado.rotasDescobertas = d.rotas.length ? { fonte: d.fonte, total: d.rotas.length } : null;
      // Rotas achadas sozinho: quem responde 401/403 sem token precisa de login.
      if (cfg.apiBase && (api.token || (api.login && api.login.caminho))) {
        for (const r of rotasCache.filter(x => x.metodo === 'GET').slice(0, 40)) {
          const sem = await chamar({ url: juntarUrl(cfg.apiBase, r.caminho), cabecalhos: { ...(api.cabecalhos || {}) }, tempoMs: 8000 });
          if (sem.ok && (sem.status === 401 || sem.status === 403)) r.comToken = true;
        }
        const n = rotasCache.filter(x => x.comToken).length;
        if (n) log(`${n} rota(s) pedem login: vou usar o token nelas`, 'ok');
      }
      return rotasCache;
    };
    await executar('api', t.api, !cfg.apiBase && 'sem endereço da API', async (log) => {
      let rotas = await obterRotas(log);
      if (!rotas.length) return { pulou: 'nenhuma rota configurada e não achei nenhuma sozinho' };
      if (resultado.rotasDescobertas) {
        // Rotas achadas sozinho: só as GET, porque as outras podem criar ou apagar dados de verdade.
        const so = rotas.filter(x => x.metodo === 'GET');
        if (so.length < rotas.length) log(`Das ${rotas.length} rotas achadas, testo só as ${so.length} GET (as outras podem mudar dados; configure na aba Requisições se quiser)`, 'aviso');
        rotas = so;
        if (!rotas.length) return { pulou: 'só achei rotas que mudam dados (POST/PUT/DELETE): configure-as na aba Requisições' };
      }
      const r = await testarApi({ ...api, rotas, base: cfg.apiBase }, { log, parar });
      this.adicionar(r.problemas);
      resultado.chamadas = r.chamadas || [];
      return r;
    });
    const ten = cfg.tenant || {};
    await executar('tenant', t.tenant, ten.modo !== 'supabase' && !cfg.apiBase && 'sem endereço da API', async (log) => {
      const rotas = ten.modo === 'supabase' ? [] : await obterRotas(log);
      const r = await testarIsolamento({ ...api, rotas, base: cfg.apiBase, tenant: ten }, { log, parar, pasta: pastaOk ? pasta : '' });
      this.adicionar(r.problemas || []);
      return r;
    });
    const est = cfg.estresse || {};
    let urlEstresse = est.url || (est.caminho && (cfg.apiBase ? juntarUrl(cfg.apiBase, est.caminho) : cfg.siteUrl ? juntarUrl(cfg.siteUrl, est.caminho) : '')) || '';
    let estresseAuto = false;
    await executar('estresse', t.estresse, !urlEstresse && !cfg.apiBase && !cfg.siteUrl && 'sem API nem site para o estresse', async (log) => {
      let metodo = est.metodo || 'GET';
      if (!urlEstresse) {
        // Automático: a rota GET mais simples da API; sem API, a página inicial do site.
        const rota = cfg.apiBase ? escolherRotaDeEstresse(await obterRotas(log)) : null;
        urlEstresse = rota ? juntarUrl(cfg.apiBase, rota.caminho) : cfg.siteUrl || '';
        metodo = 'GET';
        estresseAuto = true;
        if (!urlEstresse) return { pulou: 'não achei uma rota GET simples para o estresse (escolha uma na aba Estresse)' };
        log(`Estresse automático em GET ${urlEstresse}`, 'ok');
      }
      const cab = { ...(api.cabecalhos || {}) };
      if (est.comToken && api.token) cab.Authorization = /^(Bearer|Basic|Token)\s/i.test(api.token) ? api.token : `Bearer ${api.token}`;
      const r = await testarEstresse({ ...est, metodo, corpo: estresseAuto ? undefined : est.corpo, url: urlEstresse, cabecalhos: cab }, { log, parar, aoSegundo: (s) => this.emitir({ tipo: 'estresse', segundo: s }) });
      this.adicionar(r.problemas);
      resultado.estresse = r.resultado ? { ...r.resultado, automatico: estresseAuto } : null;
      return r;
    });
    await executar('site', t.site, !cfg.siteUrl && 'sem endereço do site', async (log) => {
      const r = await testarSite({ url: cfg.siteUrl, maxPaginas: (cfg.site || {}).maxPaginas }, { navegador: this.navegador, log, parar });
      this.adicionar(r.problemas);
      if (r.resultado) {
        resultado.site = { ...r.resultado, prints: [] };
        (r.prints || []).forEach((p, i) => {
          const nome = `${String(i + 1).padStart(2, '0')}-${p.tipo}-${(p.pagina.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'inicio').toLowerCase().slice(0, 40)}.png`;
          try { this.historico.salvarPrint(this.id, nome, p.png); resultado.site.prints.push({ arquivo: nome, pagina: p.pagina, tipo: p.tipo }); } catch (e) { this.log('site', `Não salvei o print: ${e.message}`, 'aviso'); }
        });
      }
      return r;
    });

    // Relatório: ordena, dá as notas e (se ligado) pede sugestões ao Gemini.
    this.etapa('relatorio', 'rodando');
    const problemas = this.problemas.sort(ordenar);
    if (cfg.ia && this.chaveIa && !this.parado && problemas.some(p => p.nivel !== 'leve')) {
      this.log('relatorio', 'Pedindo sugestões de correção ao Gemini…');
      try {
        const sug = await sugerir(problemas, { chave: this.chaveIa, modelo: this.modeloIa, projeto: info ? `${info.nome} (${info.tags.join(', ')})` : cfg.siteUrl || cfg.apiBase });
        let n = 0;
        for (const p of problemas) if (sug[p.id]) { p.sugestaoIa = sug[p.id]; n++; }
        this.log('relatorio', `Gemini sugeriu correção para ${n} problema(s)`, 'ok');
      } catch (e) {
        this.log('relatorio', `Sem sugestões da IA: ${e.message}`, 'aviso');
      }
    } else if (cfg.ia && !this.chaveIa) {
      this.log('relatorio', 'IA ligada, mas sem chave do Gemini nas Configurações', 'aviso');
    }

    const areas = {};
    const testesRodados = [...new Set(rodou)];
    if (testesRodados.includes('codigo')) { areas.codigo = notaDaArea('codigo', problemas); areas.seguranca = notaDaArea('seguranca', problemas); }
    if (testesRodados.includes('api')) areas.api = notaDaArea('api', problemas);
    if (testesRodados.includes('tenant')) areas.tenant = notaDaArea('tenant', problemas);
    if (testesRodados.includes('estresse') && resultado.estresse) {
      const q = resultado.estresse.quebra;
      areas.estresse = q ? (q.desdeInicio ? 5 : Math.max(10, Math.min(95, Math.round((q.usuarios / resultado.estresse.usuarios) * 100)))) : notaDaArea('estresse', problemas);
    }
    if (testesRodados.includes('site') && resultado.site) {
      const n = Object.values(resultado.site.notas).filter(x => x !== null);
      if (n.length) areas.site = Math.round(n.reduce((s, x) => s + x, 0) / n.length);
    }
    const valores = Object.values(areas);
    const chaveProjeto = (pasta || cfg.siteUrl || cfg.apiBase || 'sem-nome').toLowerCase();
    const rel = {
      id: this.id,
      versaoRelatorio: 1,
      criadoEm: new Date(inicio).toISOString(),
      duracaoMs: Date.now() - inicio,
      parado: this.parado,
      projeto: { nome: (info && info.nome) || cfg.nome || (cfg.siteUrl || cfg.apiBase || 'Projeto'), pasta, tags: info ? info.tags : [], arquivos: info ? info.arquivos : 0, chave: chaveProjeto, siteUrl: cfg.siteUrl || '', apiBase: cfg.apiBase || '' },
      config: semSegredos(cfg),
      testesRodados,
      etapas: this.etapas.map(e => ({ id: e.id, nome: e.nome, estado: e.estado, info: e.info })),
      areas,
      notaGeral: valores.length ? Math.round(valores.reduce((s, x) => s + x, 0) / valores.length) : null,
      contagem: contar(problemas),
      problemas,
      chamadas: resultado.chamadas,
      estresse: resultado.estresse,
      site: resultado.site,
      pulados: resultado.pulados,
      rotasDescobertas: resultado.rotasDescobertas || null,
      comIa: problemas.some(p => p.sugestaoIa)
    };
    rel.comparacao = this.historico.comparar(rel);
    this.historico.gravar(rel);
    const c = rel.contagem;
    this.etapa('relatorio', 'ok', `${c.grave + c.medio + c.leve} problemas`);
    this.terminou = true;
    this.emitir({ tipo: 'fim', id: this.id, contagem: c, notaGeral: rel.notaGeral });
    return rel;
  }
}

module.exports = { Execucao, ETAPAS, notaDaArea, semSegredos, contar };
