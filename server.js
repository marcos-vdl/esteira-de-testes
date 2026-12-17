// Backend local da Esteira de Testes. Escuta só em 127.0.0.1: só o próprio computador acessa.
// No app, o main.js chama iniciarServidor() com a pasta de dados e o navegador (para o teste de site).
// Em desenvolvimento: "npm start" (sem o teste de site, que precisa do Electron).
const express = require('express');
const fs = require('fs');
const path = require('path');
const { Execucao, ETAPAS } = require('./src/esteira');
const { criarHistorico } = require('./src/historico');
const { detectar } = require('./src/testes/codigo');
const { importarRotas } = require('./src/testes/api');
const { descobrirRotas } = require('./src/testes/descobrir');
const { comoSubir, conferir } = require('./src/comoSubir');
const { testarChave, MODELO_PADRAO } = require('./src/ia');
const { gerarHtml } = require('./src/exportar');
const { version } = require('./package.json');

const HOST = '127.0.0.1';

function criarApp({ dadosDir, navegador = null } = {}) {
  const pastaDados = dadosDir || path.join(__dirname, 'dados-dev');
  fs.mkdirSync(pastaDados, { recursive: true });
  const historico = criarHistorico(path.join(pastaDados, 'historico'));
  const arquivoConfig = path.join(pastaDados, 'config.json');
  const execucoes = new Map();

  const lerConfig = () => { try { return JSON.parse(fs.readFileSync(arquivoConfig, 'utf8')); } catch { return {}; } };
  const salvarConfig = (c) => {
    const tmp = arquivoConfig + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(c, null, 2));
    fs.renameSync(tmp, arquivoConfig);
  };

  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // A API só responde ao próprio app: confere o Host (contra DNS rebinding) e exige um
  // cabeçalho que site nenhum consegue mandar sem permissão (contra outro site chamando o localhost).
  app.use('/api', (req, res, next) => {
    const host = String(req.headers.host || '');
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return res.status(403).json({ erro: 'Acesso negado.' });
    const sse = req.method === 'GET' && /\/eventos$/.test(req.path);
    const print = req.method === 'GET' && /\/print\//.test(req.path);
    const exportar = req.method === 'GET' && /\/exportar$/.test(req.path);
    if (!sse && !print && !exportar && req.headers['x-esteira'] !== '1') return res.status(403).json({ erro: 'Acesso negado.' });
    next();
  });

  app.use(express.static(path.join(__dirname, 'public')));
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/info', (req, res) => {
    const c = lerConfig();
    res.json({ versao: version, etapas: ETAPAS, siteDisponivel: !!navegador, temChaveIa: !!c.chaveIa, modeloIa: c.modeloIa || MODELO_PADRAO });
  });

  app.post('/api/detectar', (req, res) => {
    const pasta = String((req.body && req.body.pasta) || '').trim();
    if (!pasta) return res.json({ ok: false });
    const p = path.resolve(pasta);
    if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) return res.json({ ok: false, erro: 'Pasta não encontrada.' });
    res.json({ ok: true, ...detectar(p), comoSubir: comoSubir(p) });
  });

  // Formulário da última vez (para não digitar tudo de novo) e a chave do Gemini.
  app.get('/api/config', (req, res) => {
    const c = lerConfig();
    res.json({ formulario: c.formulario || null, modeloIa: c.modeloIa || MODELO_PADRAO, temChaveIa: !!c.chaveIa, chaveIaFinal: c.chaveIa ? c.chaveIa.slice(-4) : '' });
  });
  app.post('/api/config', (req, res) => {
    const c = lerConfig();
    const b = req.body || {};
    if (b.formulario && typeof b.formulario === 'object') c.formulario = b.formulario;
    if (typeof b.chaveIa === 'string') c.chaveIa = b.chaveIa.trim();
    if (typeof b.modeloIa === 'string') c.modeloIa = b.modeloIa.trim().replace(/^models\//, '') || MODELO_PADRAO;
    salvarConfig(c);
    res.json({ ok: true });
  });
  app.post('/api/ia/testar', async (req, res) => {
    const c = lerConfig();
    try {
      const r = await testarChave({ chave: (req.body && req.body.chaveIa) || c.chaveIa, modelo: (req.body && req.body.modeloIa) || c.modeloIa || MODELO_PADRAO });
      res.json(r);
    } catch (e) { res.json({ ok: false, erro: e.message }); }
  });

  // O site e a API estão no ar?
  app.post('/api/conferir', async (req, res) => {
    const b = req.body || {};
    const [site, api] = await Promise.all([conferir(String(b.siteUrl || '').trim()), conferir(String(b.apiBase || '').trim())]);
    res.json({ site, api });
  });

  app.post('/api/descobrir', async (req, res) => {
    const b = req.body || {};
    const pasta = String(b.pasta || '').trim();
    const ok = pasta && fs.existsSync(pasta) && fs.statSync(pasta).isDirectory();
    try { res.json(await descobrirRotas({ pasta: ok ? path.resolve(pasta) : '', base: String(b.base || '').trim() })); } catch (e) { res.status(400).json({ erro: e.message }); }
  });

  app.post('/api/importar', (req, res) => {
    try { res.json({ ok: true, ...importarRotas(req.body) }); } catch (e) { res.status(400).json({ ok: false, erro: e.message }); }
  });

  // Rodadas
  app.post('/api/rodadas', (req, res) => {
    const cfg = req.body || {};
    const t = cfg.testes || {};
    if (!t.codigo && !t.api && !t.tenant && !t.estresse && !t.site) return res.status(400).json({ erro: 'Marque pelo menos um teste.' });
    if ([...execucoes.values()].some(e => !e.terminou)) return res.status(409).json({ erro: 'Já tem uma esteira rodando. Espere terminar ou pare a atual.' });
    const c = lerConfig();
    const ex = new Execucao(cfg, { historico, navegador, chaveIa: c.chaveIa, modeloIa: c.modeloIa || MODELO_PADRAO });
    execucoes.set(ex.id, ex);
    ex.rodar().catch((e) => {
      ex.log('', `A esteira parou com erro: ${e.message}`, 'erro');
      ex.terminou = true;
      ex.emitir({ tipo: 'fim', id: ex.id, erro: e.message });
    });
    // Guarda só as últimas rodadas na memória.
    if (execucoes.size > 5) for (const [id, e] of execucoes) { if (e.terminou) { execucoes.delete(id); break; } }
    res.json({ id: ex.id });
  });

  app.get('/api/rodadas/:id/eventos', (req, res) => {
    const ex = execucoes.get(req.params.id);
    if (!ex) return res.status(404).end();
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const enviar = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    res.write(`data: ${JSON.stringify({ tipo: 'inicio', id: ex.id, etapas: ex.etapas })}\n\n`);
    for (const e of ex.eventos) enviar(e);
    ex.on('evento', enviar);
    const pulso = setInterval(() => res.write(': ok\n\n'), 15000);
    req.on('close', () => { ex.off('evento', enviar); clearInterval(pulso); });
  });

  app.post('/api/rodadas/:id/parar', (req, res) => {
    const ex = execucoes.get(req.params.id);
    if (!ex) return res.status(404).json({ erro: 'Rodada não encontrada.' });
    ex.parar();
    res.json({ ok: true });
  });

  app.get('/api/rodando', (req, res) => {
    const ex = [...execucoes.values()].find(e => !e.terminou);
    res.json(ex ? { id: ex.id } : {});
  });

  // Histórico
  app.get('/api/historico', (req, res) => res.json(historico.listar()));
  app.get('/api/historico/:id', (req, res, next) => { try { res.json(historico.ler(req.params.id)); } catch (e) { next(e); } });
  app.delete('/api/historico/:id', (req, res, next) => { try { historico.apagar(req.params.id); res.json({ ok: true }); } catch (e) { next(e); } });
  app.post('/api/historico/:id/problemas/:pid', (req, res, next) => {
    try { res.json(historico.marcar(req.params.id, req.params.pid, req.body && req.body.estado)); } catch (e) { next(e); }
  });
  app.get('/api/historico/:id/print/:arquivo', (req, res, next) => {
    try {
      const p = historico.caminhoPrint(req.params.id, req.params.arquivo);
      if (!fs.existsSync(p)) return res.status(404).end();
      res.type('png').sendFile(p);
    } catch (e) { next(e); }
  });
  app.get('/api/historico/:id/exportar', (req, res, next) => {
    try {
      const rel = historico.ler(req.params.id);
      const html = gerarHtml(rel, { caminhoPrint: (a) => historico.caminhoPrint(rel.id, a) });
      // O relatório exportado tem a CSP dele: nada de script.
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'");
      if (req.query.baixar) res.setHeader('Content-Disposition', `attachment; filename="relatorio-${rel.id}.html"`);
      res.type('html').send(html);
    } catch (e) { next(e); }
  });

  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
    if (status === 500) console.error(err);
    res.status(status).json({ erro: status === 500 ? 'Erro interno.' : err.message });
  });

  return app;
}

// Sobe na porta pedida; se estiver ocupada, tenta as próximas.
function iniciarServidor(portaDesejada = 3100, opcoes = {}) {
  const app = criarApp(opcoes);
  return new Promise((resolve, reject) => {
    const tentar = (porta, restantes) => {
      const srv = app.listen(porta, HOST);
      srv.once('listening', () => resolve({ servidor: srv, porta }));
      srv.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && restantes > 0) tentar(porta + 1, restantes - 1);
        else reject(e);
      });
    };
    tentar(portaDesejada, 20);
  });
}

if (require.main === module) {
  iniciarServidor(Number(process.env.PORT) || 3100).then(({ porta }) => console.log(`Esteira de Testes em http://${HOST}:${porta}`));
}

module.exports = { iniciarServidor, criarApp, HOST };
