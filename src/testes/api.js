// Testes de requisições: chama cada rota configurada e confere status, tempo e formato.
// Depois tenta, por conta própria, o que um atacante ou um usuário desastrado tentaria.
const { problema } = require('../util');

const TEMPO_LIMITE_MS = 15000;
const ORIGEM_FALSA = 'https://site-malicioso.exemplo';
const ERRO_DE_BANCO = /(SQLSTATE|syntax error at or near|You have an error in your SQL syntax|ORA-\d{5}|SQLITE_ERROR|unterminated quoted string|PG::|psycopg2|SequelizeDatabaseError|QueryFailedError|PrismaClientKnownRequestError|ER_PARSE_ERROR)/i;
const RASTRO = /(\n\s+at\s+[\w.<>$]+\s+\(.*:\d+:\d+\)|node_modules[\\/]|Traceback \(most recent call last\)|\.php on line \d+)/;

// Parâmetros da rota (":id", "{id}") viram um valor de exemplo para poder chamar.
function concreto(caminho, valor = '1') {
  return String(caminho || '').replace(/:(\w+)/g, () => encodeURIComponent(valor)).replace(/\{(\w+)\}/g, () => encodeURIComponent(valor));
}

function juntarUrl(base, caminho) {
  const c = concreto(caminho);
  if (/^https?:\/\//i.test(c)) return c;
  return String(base || '').replace(/\/+$/, '') + '/' + c.replace(/^\/+/, '');
}

// Uma chamada HTTP medida. Nunca rejeita.
async function chamar({ metodo = 'GET', url, cabecalhos = {}, corpo, tempoMs = TEMPO_LIMITE_MS }) {
  const inicio = performance.now();
  const opcoes = { method: metodo, headers: { ...cabecalhos }, redirect: 'manual', signal: AbortSignal.timeout(tempoMs) };
  if (corpo !== undefined && corpo !== null && !['GET', 'HEAD'].includes(metodo)) {
    opcoes.body = typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
    if (!Object.keys(opcoes.headers).some(k => k.toLowerCase() === 'content-type')) opcoes.headers['Content-Type'] = 'application/json';
  }
  try {
    const r = await fetch(url, opcoes);
    const texto = await r.text().catch(() => '');
    const ms = Math.round(performance.now() - inicio);
    const tipo = r.headers.get('content-type') || '';
    let json;
    let jsonValido = null;
    if (/json/i.test(tipo) && texto) {
      try { json = JSON.parse(texto); jsonValido = true; } catch { jsonValido = false; }
    }
    return { ok: true, status: r.status, ms, texto: texto.slice(0, 200000), tipo, json, jsonValido, cabecalhos: Object.fromEntries(r.headers.entries()) };
  } catch (e) {
    const ms = Math.round(performance.now() - inicio);
    const estourou = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    const motivo = estourou ? `não respondeu em ${Math.round(tempoMs / 1000)} s` : (e.cause && e.cause.code === 'ECONNREFUSED') ? 'conexão recusada (a API está ligada?)' : (e.cause && e.cause.code) || e.message;
    return { ok: false, status: 0, ms, erro: motivo, estourou };
  }
}

function cabecalhosDa(rota, cfg, { comToken = rota.comToken } = {}) {
  const c = { Accept: 'application/json', ...(cfg.cabecalhos || {}), ...(rota.cabecalhos || {}) };
  if (comToken && cfg.token) c.Authorization = /^(Bearer|Basic|Token)\s/i.test(cfg.token) ? cfg.token : `Bearer ${cfg.token}`;
  return c;
}

const descr = (rota) => `${rota.metodo} ${rota.caminho}`;
const faixa = (s) => Math.floor(s / 100);

// Login antes dos testes: POST no endereço de login e pega o token da resposta.
async function obterToken(cfg, log) {
  if (cfg.token || !cfg.login || !cfg.login.caminho) return cfg.token || '';
  const r = await chamar({ metodo: 'POST', url: juntarUrl(cfg.base, cfg.login.caminho), corpo: cfg.login.corpo || {} });
  if (!r.ok || faixa(r.status) !== 2) { log(`Login falhou (${r.status || r.erro}): as rotas com login vão dar erro`, 'erro'); return ''; }
  const achar = (o) => {
    if (!o || typeof o !== 'object') return '';
    for (const k of ['access_token', 'accessToken', 'token', 'jwt', 'id_token']) if (typeof o[k] === 'string') return o[k];
    for (const v of Object.values(o)) { const t = achar(v); if (t) return t; }
    return '';
  };
  const token = achar(r.json);
  log(token ? 'Login feito, token obtido' : 'Login respondeu, mas sem token na resposta', token ? 'ok' : 'aviso');
  return token;
}

async function testarApi(cfg, { log = () => {}, parar = () => false } = {}) {
  const problemas = [];
  const chamadas = [];
  const rotas = (cfg.rotas || []).filter(r => r && r.caminho);
  if (!cfg.base && !rotas.some(r => /^https?:/i.test(r.caminho))) return { problemas, chamadas, pulou: 'sem endereço da API' };
  if (!rotas.length) return { problemas, chamadas, pulou: 'nenhuma rota configurada' };
  const token = await obterToken(cfg, log);
  const config = { ...cfg, token };

  const registrar = (rota, nome, r, situacao, esperado) => {
    chamadas.push({ rota: descr(rota), teste: nome, status: r.status, ms: r.ms, situacao, esperado });
    const marca = situacao === 'ok' ? 'ok' : situacao === 'erro' ? 'erro' : 'aviso';
    log(`${descr(rota)}${nome ? ' · ' + nome : ''} → ${r.status || r.erro} (${r.ms} ms)${esperado ? ` esperava ${esperado}` : ''}`, marca);
  };

  // 1. As rotas como você configurou.
  for (const rota of rotas) {
    if (parar()) break;
    rota.metodo = String(rota.metodo || 'GET').toUpperCase();
    const r = await chamar({ metodo: rota.metodo, url: juntarUrl(config.base, rota.caminho), cabecalhos: cabecalhosDa(rota, config), corpo: rota.corpo });
    const esperado = Number(rota.esperado) || null;
    if (!r.ok) {
      registrar(rota, '', r, 'erro');
      problemas.push(problema({ nivel: 'grave', area: 'api', regra: 'sem-resposta', titulo: `${descr(rota)} não respondeu`, onde: descr(rota), detalhe: `A chamada falhou: ${r.erro}.`, sugestao: r.estourou ? 'Veja se a rota fica presa esperando o banco ou outro serviço. Toda rota precisa responder, mesmo que com erro.' : 'Confira se a API está rodando e se o endereço base está certo.' }));
      continue;
    }
    let situacao = 'ok';
    if (!esperado && faixa(r.status) === 5) {
      situacao = 'erro';
      problemas.push(problema({ nivel: 'medio', area: 'api', regra: 'status', titulo: `${descr(rota)} respondeu ${r.status} (erro no servidor)`, onde: descr(rota), detalhe: `Resposta: ${resumo(r.texto)}`, sugestao: 'Veja o log do servidor nessa hora. Se a rota precisa de um id ou de um corpo, configure na aba Requisições.' }));
    } else if (esperado && r.status !== esperado) {
      situacao = 'erro';
      // Esperava recusar (401/403/404) e deixou passar: brecha de segurança.
      const vazou = [401, 403, 404].includes(esperado) && faixa(r.status) === 2;
      problemas.push(problema({
        nivel: vazou || faixa(r.status) === 5 ? 'grave' : 'medio', area: 'api', regra: 'status',
        titulo: vazou ? `${descr(rota)} deveria recusar (${esperado}) mas respondeu ${r.status}` : `${descr(rota)} respondeu ${r.status}, esperava ${esperado}`,
        onde: descr(rota),
        detalhe: vazou ? 'A rota entregou os dados sem a permissão que deveria pedir.' : faixa(r.status) === 5 ? 'Erro 500 é o servidor quebrando por dentro.' : `${rota.descricao ? 'O que devia acontecer: ' + rota.descricao + '. ' : ''}Resposta: ${resumo(r.texto)}`,
        sugestao: vazou ? 'Confira o login e a permissão dessa rota antes de buscar os dados (middleware de autenticação, policy do banco).' : 'Veja o log do servidor nessa hora para achar o motivo.'
      }));
    }
    const max = Number(rota.tempoMax) || 0;
    if (max && r.ms > max) {
      if (situacao === 'ok') situacao = 'lento';
      problemas.push(problema({ nivel: r.ms > max * 3 ? 'medio' : 'leve', area: 'api', regra: 'tempo', titulo: `${descr(rota)} demorou ${r.ms} ms (máximo ${max} ms)`, onde: descr(rota), detalhe: 'Mais lenta do que o combinado, e isso com uma pessoa só. Com muita gente, piora.', sugestao: 'Veja se falta índice no banco, se a rota busca dados demais ou chama outro serviço sem precisar.' }));
    }
    if (r.jsonValido === false) problemas.push(problema({ nivel: 'medio', area: 'api', regra: 'json', titulo: `${descr(rota)} diz que é JSON mas a resposta não é JSON válido`, onde: descr(rota), detalhe: `Começo da resposta: ${resumo(r.texto)}` }));
    if (faixa(r.status) === 5 && RASTRO.test(r.texto)) problemas.push(vazamentoDeRastro(rota));
    registrar(rota, '', r, situacao, esperado && r.status !== esperado ? esperado : null);
  }

  if (cfg.automaticos !== false) {
    // 2. Testes automáticos, uma vez por rota distinta.
    const unicas = [...new Map(rotas.map(r => [descr(r), r])).values()];
    for (const rota of unicas) {
      if (parar()) break;
      problemas.push(...await sondar(rota, config, registrar));
    }
    if (!parar()) problemas.push(...await testarCors(unicas[0], config));
    // Cabeçalhos da API: um teste só, na primeira rota.
    const r = await chamar({ metodo: unicas[0].metodo, url: juntarUrl(config.base, unicas[0].caminho), cabecalhos: cabecalhosDa(unicas[0], config) });
    if (r.ok && r.cabecalhos['x-powered-by']) {
      problemas.push(problema({ nivel: 'leve', area: 'api', regra: 'x-powered-by', titulo: `A API conta qual tecnologia usa (X-Powered-By: ${r.cabecalhos['x-powered-by']})`, onde: 'todas as rotas', detalhe: 'Ajuda quem procura falhas conhecidas dessa tecnologia.', sugestao: 'No Express: app.disable("x-powered-by").' }));
    }
  }
  return { problemas, chamadas };
}

function resumo(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  return t ? (t.length > 160 ? t.slice(0, 157) + '…' : t) : '(vazia)';
}

function vazamentoDeRastro(rota) {
  return problema({ nivel: 'medio', area: 'api', regra: 'rastro', titulo: `${descr(rota)} mostra detalhes internos do erro`, onde: descr(rota), detalhe: 'A resposta de erro traz o rastro do código (pastas, arquivos, linhas). Isso ensina o caminho para quem quer atacar.', sugestao: 'Em produção, responda só uma mensagem curta ({ "erro": "Algo deu errado" }) e guarde o detalhe no log do servidor.' });
}

async function sondar(rota, cfg, registrar) {
  const problemas = [];
  const url = juntarUrl(cfg.base, rota.caminho);
  const comCorpo = ['POST', 'PUT', 'PATCH'].includes(rota.metodo);

  // Sem login: só nas rotas marcadas "com token".
  if (rota.comToken) {
    const r = await chamar({ metodo: rota.metodo, url, cabecalhos: cabecalhosDa(rota, cfg, { comToken: false }), corpo: rota.corpo });
    const passou = r.ok && faixa(r.status) === 2;
    registrar(rota, 'sem token', r, passou ? 'erro' : 'ok', passou ? '401' : null);
    if (passou) problemas.push(problema({ nivel: 'grave', area: 'api', regra: 'sem-token', titulo: `${descr(rota)} funciona sem login`, onde: descr(rota), detalhe: `Chamei sem o token e a rota respondeu ${r.status} com os dados. Qualquer pessoa na internet consegue fazer o mesmo.`, sugestao: 'Exija o login nessa rota (middleware de autenticação) e responda 401 quando não houver token.' }));
    const falso = await chamar({ metodo: rota.metodo, url, cabecalhos: { ...cabecalhosDa(rota, cfg, { comToken: false }), Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWxzbyJ9.assinatura-falsa' }, corpo: rota.corpo });
    const aceitou = falso.ok && faixa(falso.status) === 2;
    registrar(rota, 'token falso', falso, aceitou ? 'erro' : 'ok', aceitou ? '401' : null);
    if (aceitou && !passou) problemas.push(problema({ nivel: 'grave', area: 'api', regra: 'token-falso', titulo: `${descr(rota)} aceita um token falso`, onde: descr(rota), detalhe: 'Mandei um token inventado, com assinatura errada, e a rota aceitou. A assinatura do token não está sendo conferida.', sugestao: 'Valide o token com a chave secreta (jwt.verify), não só leia o conteúdo (jwt.decode).' }));
  }

  // Corpo vazio: deveria ser 400, não 500.
  if (comCorpo) {
    const r = await chamar({ metodo: rota.metodo, url, cabecalhos: cabecalhosDa(rota, cfg), corpo: {} });
    const quebrou = r.ok && faixa(r.status) === 5;
    registrar(rota, 'campos faltando', r, quebrou ? 'erro' : 'ok', quebrou ? '400' : null);
    if (quebrou) problemas.push(problema({ nivel: 'medio', area: 'api', regra: 'validacao', titulo: `${descr(rota)} quebra (500) quando faltam campos`, onde: descr(rota), detalhe: 'Mandei o corpo vazio. Em vez de avisar o que falta (400), o servidor deu erro interno.', sugestao: 'Valide o corpo no começo da rota (zod, joi ou um if) e responda 400 dizendo qual campo falta.' }));
    if (quebrou && RASTRO.test(r.texto)) problemas.push(vazamentoDeRastro(rota));

    // Texto gigante: 5 MB num campo.
    const grande = await chamar({ metodo: rota.metodo, url, cabecalhos: cabecalhosDa(rota, cfg), corpo: { ...(rota.corpo || {}), nome: 'A'.repeat(5 * 1024 * 1024) } });
    const sit = !grande.ok ? 'erro' : faixa(grande.status) === 5 ? 'erro' : faixa(grande.status) === 2 ? 'aviso' : 'ok';
    registrar(rota, 'texto de 5 MB', grande, sit, sit === 'ok' ? null : '413');
    if (!grande.ok || faixa(grande.status) === 5) problemas.push(problema({ nivel: 'medio', area: 'api', regra: 'limite-corpo', titulo: `${descr(rota)} ${grande.ok ? 'quebra' : 'trava'} com um texto de 5 MB`, onde: descr(rota), detalhe: 'Alguém mal-intencionado pode mandar vários desses e derrubar o servidor.', sugestao: 'Limite o tamanho do corpo: express.json({ limit: "100kb" }).' }));
    else if (faixa(grande.status) === 2) problemas.push(problema({ nivel: 'leve', area: 'api', regra: 'limite-corpo', titulo: `${descr(rota)} aceita um texto de 5 MB`, onde: descr(rota), detalhe: 'Aceitou e respondeu 2xx. Se guardar isso no banco, ele enche rápido.', sugestao: 'Limite o tamanho do corpo e de cada campo.' }));
  }

  // Caracteres especiais e SQL: no endereço e no corpo.
  const ataque = "' OR '1'='1' -- <script>x</script>";
  const urlAtaque = url + (url.includes('?') ? '&' : '?') + 'q=' + encodeURIComponent(ataque) + '&id=' + encodeURIComponent("1'");
  const corpoAtaque = comCorpo ? Object.fromEntries(Object.keys(rota.corpo || { nome: '' }).map(k => [k, ataque])) : undefined;
  const r = await chamar({ metodo: rota.metodo, url: urlAtaque, cabecalhos: cabecalhosDa(rota, cfg), corpo: corpoAtaque });
  const vazouBanco = r.ok && ERRO_DE_BANCO.test(r.texto || '');
  const quebrou = r.ok && faixa(r.status) === 5;
  registrar(rota, 'caracteres e SQL', r, vazouBanco || quebrou ? 'erro' : 'ok', vazouBanco || quebrou ? '400' : null);
  if (vazouBanco) problemas.push(problema({ nivel: 'grave', area: 'api', regra: 'sql-injection', titulo: `${descr(rota)}: possível SQL injection`, onde: descr(rota), detalhe: 'Mandei aspas e um pedaço de SQL e a resposta trouxe um erro do banco de dados. Sinal de que o texto vai direto para dentro do SQL.', sugestao: 'Use consultas com parâmetros ($1, ?) ou o ORM. Nunca junte texto do usuário no SQL.' }));
  else if (quebrou) problemas.push(problema({ nivel: 'medio', area: 'api', regra: 'caracteres', titulo: `${descr(rota)} quebra (500) com aspas e caracteres especiais`, onde: descr(rota), detalhe: 'Um nome como O\'Brien já derrubaria essa rota.', sugestao: 'Trate e valide a entrada; responda 400 quando o valor for inválido.' }));

  // Método trocado, sem login: um PATCH vazio onde a rota não espera. Vazio para não mudar nada de verdade.
  const outro = rota.metodo === 'PATCH' ? 'PUT' : 'PATCH';
  const m = await chamar({ metodo: outro, url, cabecalhos: cabecalhosDa({ ...rota, metodo: outro }, cfg, { comToken: false }), corpo: {} });
  const aceitouMetodo = m.ok && faixa(m.status) === 2;
  registrar({ ...rota, metodo: outro }, 'método trocado, sem login', m, aceitouMetodo ? 'erro' : 'ok', aceitouMetodo ? '401/405' : null);
  if (aceitouMetodo) problemas.push(problema({ nivel: 'grave', area: 'api', regra: 'metodo', titulo: `${outro} ${rota.caminho} aceita alteração sem login`, onde: `${outro} ${rota.caminho}`, detalhe: `Troquei ${rota.metodo} por ${outro} (com o corpo vazio), sem token, e a API respondeu ${m.status}. Qualquer pessoa pode tentar alterar dados por aqui.`, sugestao: 'Registre só os métodos que a rota usa e exija login nos que mudam dados.' }));
  return problemas;
}

async function testarCors(rota, cfg) {
  const problemas = [];
  const url = juntarUrl(cfg.base, rota.caminho);
  // CORS (uma vez para a API toda): um site qualquer consegue ler a resposta com o login de quem visitar?
  const c = await chamar({ metodo: 'OPTIONS', url, cabecalhos: { Origin: ORIGEM_FALSA, 'Access-Control-Request-Method': rota.metodo } });
  const g = await chamar({ metodo: rota.metodo === 'GET' ? 'GET' : 'OPTIONS', url, cabecalhos: { Origin: ORIGEM_FALSA } });
  const permitido = [c, g].map(x => x.ok && x.cabecalhos ? x.cabecalhos['access-control-allow-origin'] : null).find(Boolean);
  const credenciais = [c, g].some(x => x.ok && x.cabecalhos && x.cabecalhos['access-control-allow-credentials'] === 'true');
  if (permitido === ORIGEM_FALSA && credenciais) problemas.push(problema({ nivel: 'grave', area: 'api', regra: 'cors', titulo: 'A API deixa qualquer site usar o login do visitante', onde: 'toda a API', detalhe: 'A API devolve o endereço de qualquer site como permitido e ainda aceita cookies. Um site falso consegue fazer chamadas como se fosse o usuário logado.', sugestao: 'Libere só os seus domínios no CORS (lista fixa) e não reflita o Origin recebido.' }));
  else if (permitido === ORIGEM_FALSA || permitido === '*') problemas.push(problema({ nivel: 'leve', area: 'api', regra: 'cors', titulo: 'CORS liberado para qualquer site', onde: 'toda a API', detalhe: `Access-Control-Allow-Origin: ${permitido}.`, sugestao: 'Se a API não é pública, libere só os seus domínios.' }));
  return problemas;
}

// Importa rotas de uma coleção do Postman (v2) ou de um OpenAPI/Swagger em JSON.
function importarRotas(dados) {
  if (!dados || typeof dados !== 'object') throw new Error('Arquivo vazio ou inválido.');
  const rotas = [];
  if (dados.openapi || dados.swagger) {
    for (const [caminho, metodos] of Object.entries(dados.paths || {})) {
      for (const [metodo, op] of Object.entries(metodos || {})) {
        if (!['get', 'post', 'put', 'patch', 'delete'].includes(metodo)) continue;
        const codigos = Object.keys((op && op.responses) || {}).filter(c => /^2\d\d$/.test(c));
        rotas.push({
          metodo: metodo.toUpperCase(), caminho: caminho.replace(/\{(\w+)\}/g, '1'),
          esperado: Number(codigos[0]) || (metodo === 'post' ? 201 : 200), tempoMax: 500,
          descricao: (op && (op.summary || op.operationId)) || '',
          comToken: !!((op && op.security && op.security.length) || (dados.security && dados.security.length))
        });
      }
    }
    const servidor = (dados.servers && dados.servers[0] && dados.servers[0].url) || (dados.host ? `${(dados.schemes || ['http'])[0]}://${dados.host}${dados.basePath || ''}` : '');
    return { base: servidor, rotas };
  }
  if (dados.item) {
    const andar = (itens) => {
      for (const it of itens) {
        if (it.item) { andar(it.item); continue; }
        const req = it.request;
        if (!req) continue;
        const bruto = typeof req.url === 'string' ? req.url : (req.url && req.url.raw) || '';
        let caminho = bruto.replace(/^\{\{[^}]+\}\}/, '').replace(/^https?:\/\/[^/]+/, '') || '/';
        caminho = caminho.replace(/\{\{(\w+)\}\}/g, '1');
        let corpo;
        if (req.body && req.body.mode === 'raw' && req.body.raw) { try { corpo = JSON.parse(req.body.raw); } catch { corpo = undefined; } }
        const auth = (req.auth && req.auth.type && req.auth.type !== 'noauth') || (req.header || []).some(h => /authorization/i.test(h.key));
        const metodo = (req.method || 'GET').toUpperCase();
        rotas.push({ metodo, caminho, esperado: metodo === 'POST' ? 201 : 200, tempoMax: 500, descricao: it.name || '', comToken: !!auth, corpo });
      }
    };
    andar(dados.item);
    const vars = Object.fromEntries((dados.variable || []).map(v => [v.key, v.value]));
    return { base: vars.baseUrl || vars.base_url || vars.url || '', rotas };
  }
  throw new Error('Formato não reconhecido. Envie uma coleção do Postman (v2) ou um OpenAPI/Swagger em JSON.');
}

module.exports = { testarApi, importarRotas, chamar, juntarUrl, concreto, cabecalhosDa };
