// Teste de estresse: simula várias pessoas usando ao mesmo tempo e mede quando
// o sistema começa a ficar lento ou a dar erro. Gerador de carga próprio (sem dependências).
const http = require('http');
const https = require('https');
const { problema, percentil } = require('../util');

const MAX_USUARIOS = 1000;
const TEMPO_REQ_MS = 10000;

// Quantos usuários devem estar ativos no segundo t, conforme o cenário.
function alvoDe(cenario, t, { usuarios, duracaoS, rampaS }) {
  if (cenario === 'pico') {
    const terco = duracaoS / 3;
    const base = Math.max(1, Math.round(usuarios * 0.1));
    return t >= terco && t < terco * 2 ? usuarios : base;
  }
  if (cenario === 'resistencia') return Math.max(1, Math.round(usuarios * 0.5));
  // rampa: sobe em linha reta até o máximo e fica
  if (!rampaS || t >= rampaS) return usuarios;
  return Math.max(1, Math.ceil((t / rampaS) * usuarios));
}

function requisitar(agente, alvo, cfg) {
  return new Promise((resolve) => {
    const inicio = performance.now();
    const corpo = cfg.corpo === undefined || cfg.corpo === null || ['GET', 'HEAD'].includes(cfg.metodo) ? null : (typeof cfg.corpo === 'string' ? cfg.corpo : JSON.stringify(cfg.corpo));
    const cab = { ...(cfg.cabecalhos || {}) };
    if (corpo) { cab['Content-Type'] = cab['Content-Type'] || 'application/json'; cab['Content-Length'] = Buffer.byteLength(corpo); }
    const modulo = alvo.protocol === 'https:' ? https : http;
    let fim = false;
    const terminar = (status) => {
      if (fim) return;
      fim = true;
      resolve({ status, ms: performance.now() - inicio });
    };
    const req = modulo.request({ agent: agente, method: cfg.metodo, hostname: alvo.hostname, port: alvo.port, path: alvo.pathname + alvo.search, headers: cab, timeout: TEMPO_REQ_MS }, (res) => {
      res.on('data', () => {});
      res.on('end', () => terminar(res.statusCode));
      res.on('error', () => terminar(0));
    });
    req.on('timeout', () => { req.destroy(); terminar(0); });
    req.on('error', () => terminar(0));
    if (corpo) req.write(corpo);
    req.end();
  });
}

const ehErro = (status) => status === 0 || status >= 500 || status === 429;

async function testarEstresse(entrada, { log = () => {}, parar = () => false, aoSegundo = () => {} } = {}) {
  const cfg = {
    metodo: String(entrada.metodo || 'GET').toUpperCase(),
    usuarios: Math.min(MAX_USUARIOS, Math.max(1, Number(entrada.usuarios) || 50)),
    duracaoS: Math.min(600, Math.max(5, Number(entrada.duracaoS) || 60)),
    rampaS: Math.max(0, Number(entrada.rampaS) || 0),
    cenario: ['rampa', 'pico', 'resistencia'].includes(entrada.cenario) ? entrada.cenario : 'rampa',
    pararErroPct: Number(entrada.pararErroPct) || 0,
    pararTempoMs: Number(entrada.pararTempoMs) || 0,
    corpo: entrada.corpo,
    cabecalhos: entrada.cabecalhos || {}
  };
  let alvo;
  try { alvo = new URL(entrada.url); } catch { return { problemas: [], pulou: 'endereço do estresse inválido' }; }
  const agente = new (alvo.protocol === 'https:' ? https : http).Agent({ keepAlive: true, maxSockets: Infinity });

  // Antes de soltar a carga: a rota responde? Se nem uma chamada funciona, não é estresse, é servidor fora.
  const teste = await requisitar(agente, alvo, cfg);
  if (teste.status === 0) { agente.destroy(); return { problemas: [], pulou: `${cfg.metodo} ${alvo.pathname} não respondeu (o servidor está ligado? o endereço está certo?)` }; }
  if (teste.status === 404) { agente.destroy(); return { problemas: [], pulou: `${cfg.metodo} ${alvo.pathname} respondeu 404 (confira o endereço da rota)` }; }
  if (teste.status >= 500) log(`Aviso: antes da carga a rota já respondeu ${teste.status}`, 'aviso');

  log(`${cfg.cenario === 'rampa' ? 'Rampa' : cfg.cenario === 'pico' ? 'Pico' : 'Resistência'} até ${cfg.usuarios} usuários por ${cfg.duracaoS} s em ${cfg.metodo} ${alvo.pathname}`);
  const inicio = performance.now();
  const agora = () => (performance.now() - inicio) / 1000;
  const segundos = [];
  let atual = { ok: 0, erro: 0, tempos: [], usuarios: 0 };
  const tiposErro = { semResposta: 0, servidor: 0, limite: 0 };
  let segundosSaudaveis = 0;
  const todos = [];
  let ativos = 0;
  let alvoUsuarios = 0;
  let parado = null;
  let quebra = null;

  async function usuario(n) {
    ativos++;
    while (!parado && n < alvoUsuarios) {
      const r = await requisitar(agente, alvo, cfg);
      if (parado) break;
      todos.push(r.ms);
      atual.tempos.push(r.ms);
      if (ehErro(r.status)) { atual.erro++; if (r.status === 0) tiposErro.semResposta++; else if (r.status === 429) tiposErro.limite++; else tiposErro.servidor++; } else atual.ok++;
    }
    ativos--;
  }

  let proxSegundo = 1;
  let criados = 0;
  let fechou = false;
  await new Promise((resolve) => {
    const relogio = setInterval(() => {
      const t = agora();
      if (parar()) parado = parado || 'você parou';
      if (t >= cfg.duracaoS) parado = parado || 'fim';
      alvoUsuarios = parado ? 0 : alvoDe(cfg.cenario, t, cfg);
      // Cria usuários novos; os que sobram saem sozinhos no próximo laço.
      while (!parado && criados < alvoUsuarios) { usuario(criados); criados++; }
      if (criados > alvoUsuarios) criados = alvoUsuarios;
      atual.usuarios = Math.max(atual.usuarios, alvoUsuarios);

      if (t >= proxSegundo || (parado && !fechou)) {
        if (parado) fechou = true;
        const ord = atual.tempos.sort((a, b) => a - b);
        const total = atual.ok + atual.erro;
        const seg = { t: proxSegundo, ok: atual.ok, erro: atual.erro, usuarios: atual.usuarios || alvoUsuarios, p50: Math.round(percentil(ord, 50)), p95: Math.round(percentil(ord, 95)) };
        if (total || !parado) { segundos.push(seg); aoSegundo(seg); }
        const pctErro = total ? (atual.erro / total) * 100 : 0;
        // Ponto de quebra: primeiro segundo em que passou do limite (com amostra mínima).
        const passou = (cfg.pararErroPct && pctErro > cfg.pararErroPct) || (cfg.pararTempoMs && seg.p95 > cfg.pararTempoMs);
        if (!passou && total >= 10) segundosSaudaveis++;
        if (!quebra && total >= 10 && passou) {
          // Sem nenhum segundo bom antes, não é ponto de quebra: a rota já falhava com pouca gente.
          quebra = { usuarios: seg.usuarios, segundo: seg.t, pctErro: Math.round(pctErro * 10) / 10, p95: seg.p95, motivo: pctErro > cfg.pararErroPct && cfg.pararErroPct ? 'erros' : 'lentidão', desdeInicio: segundosSaudaveis === 0 };
          if (quebra.desdeInicio) log(`Falhou desde o começo, com ${seg.usuarios} usuário(s)`, 'erro');
          else log(`Ponto de quebra: ${seg.usuarios} usuários (${quebra.motivo === 'erros' ? `${quebra.pctErro}% de erro` : `p95 ${seg.p95} ms`})`, 'erro');
          if (entrada.pararNoLimite !== false) parado = 'passou do limite';
        }
        if (proxSegundo % 5 === 0) log(`${seg.t}s · ${seg.usuarios} usuários · ${total} chamadas/s · p95 ${seg.p95} ms${atual.erro ? ` · ${atual.erro} erros` : ''}`, atual.erro ? 'aviso' : 'ok');
        atual = { ok: 0, erro: 0, tempos: [], usuarios: alvoUsuarios };
        proxSegundo++;
      }
      if (parado && ativos === 0) { clearInterval(relogio); resolve(); }
    }, 50);
  });
  agente.destroy();

  const ord = todos.sort((a, b) => a - b);
  const total = segundos.reduce((s, x) => s + x.ok + x.erro, 0);
  const erros = segundos.reduce((s, x) => s + x.erro, 0);
  const resultado = {
    cenario: cfg.cenario, metodo: cfg.metodo, url: alvo.href, usuarios: cfg.usuarios, duracaoS: cfg.duracaoS,
    total, erros, pctErro: total ? Math.round((erros / total) * 1000) / 10 : 0,
    rpsPico: segundos.reduce((m, x) => Math.max(m, x.ok + x.erro), 0),
    p50: Math.round(percentil(ord, 50)), p95: Math.round(percentil(ord, 95)), p99: Math.round(percentil(ord, 99)),
    segundos, quebra, parouPor: parado, tiposErro
  };

  const problemas = [];
  const rotulo = `${cfg.metodo} ${alvo.pathname}`;
  if (quebra && quebra.desdeInicio) {
    const motivo = tiposErro.semResposta > tiposErro.servidor + tiposErro.limite ? 'as chamadas ficaram sem resposta (conexão recusada ou tempo esgotado)'
      : tiposErro.limite > tiposErro.servidor ? 'o servidor respondeu 429 (limite de chamadas)' : quebra.motivo === 'erros' ? 'o servidor respondeu com erro (5xx)' : 'as respostas passaram do tempo limite';
    problemas.push(problema({
      nivel: 'grave', area: 'estresse', regra: 'falha-inicio',
      titulo: `${rotulo} falhou desde o começo do estresse`,
      onde: rotulo,
      detalhe: `Não é um ponto de quebra: já no primeiro segundo ${motivo}. ${quebra.motivo === 'erros' ? `${String(quebra.pctErro).replace('.', ',')}% de erro.` : `p95 de ${quebra.p95} ms.`}`,
      sugestao: tiposErro.limite > tiposErro.servidor ? 'A API tem limite de chamadas (rate limit). Para o estresse, rode contra um ambiente sem esse limite ou diminua os usuários.' : 'Confira se o servidor aguenta poucas chamadas seguidas (veja o log dele) e se a rota está certa. Depois rode o estresse de novo.'
    }));
  } else if (quebra) {
    problemas.push(problema({
      nivel: quebra.usuarios < cfg.usuarios * 0.5 ? 'grave' : 'medio', area: 'estresse', regra: 'quebra',
      titulo: quebra.motivo === 'erros' ? `Com ${quebra.usuarios} usuários, ${String(quebra.pctErro).replace('.', ',')}% das chamadas dão erro` : `Com ${quebra.usuarios} usuários, a resposta passa de ${(quebra.p95 / 1000).toFixed(1).replace('.', ',')} s`,
      onde: rotulo,
      detalhe: `O teste ia até ${cfg.usuarios} usuários e o sistema passou do limite em ${quebra.usuarios}.`,
      sugestao: 'Veja o que a rota faz no banco (índices, consultas repetidas), use cache para o que muda pouco e confira o limite de conexões do banco.'
    }));
  } else if (erros > 0) {
    problemas.push(problema({ nivel: 'leve', area: 'estresse', regra: 'erros', titulo: `${erros} chamadas deram erro durante o estresse (${String(resultado.pctErro).replace('.', ',')}%)`, onde: rotulo, detalhe: 'Poucos erros, abaixo do limite, mas aparecem com carga.', sugestao: 'Veja o log do servidor no horário do teste.' }));
  }
  if (!quebra && resultado.p95 > 1500) {
    problemas.push(problema({ nivel: 'leve', area: 'estresse', regra: 'lento', titulo: `Com ${cfg.usuarios} usuários, 5% das respostas passam de ${(resultado.p95 / 1000).toFixed(1).replace('.', ',')} s`, onde: rotulo, sugestao: 'Procure consultas lentas e respostas grandes demais.' }));
  }
  log(`Fim: ${total} chamadas, ${resultado.rpsPico}/s no pico, p95 ${resultado.p95} ms, ${resultado.pctErro}% de erro`, quebra ? 'erro' : 'ok');
  return { problemas, resultado };
}

module.exports = { testarEstresse, alvoDe };
