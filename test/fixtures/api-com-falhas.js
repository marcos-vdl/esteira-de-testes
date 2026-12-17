// API de exemplo com falhas de propósito, para testar a esteira.
// node test/fixtures/api-com-falhas.js 3999
const express = require('express');
const app = express();
app.use(express.json({ limit: '10mb' }));
// CORS errado: devolve qualquer origem e aceita cookies
app.use((req, res, next) => {
  if (req.headers.origin) { res.set('Access-Control-Allow-Origin', req.headers.origin); res.set('Access-Control-Allow-Credentials', 'true'); }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use('/site', express.static(require('path').join(__dirname, 'site')));
const servicos = [{ id: 1, nome: 'Corte', preco: 45 }, { id: 2, nome: 'Barba', preco: 30 }];
const exigeLogin = (req, res, next) => (req.headers.authorization ? next() : res.status(401).json({ erro: 'login' })); // não confere a assinatura
// Login: a conta da empresa 1 recebe tok-a; qualquer outra, tok-b.
app.post('/api/auth/login', (req, res) => res.json({ data: { access_token: /empresa1/.test(String(req.body.email || '')) ? 'tok-a' : 'tok-b' } }));
const empresaDo = (req) => (/tok-a/.test(req.headers.authorization || '') ? 1 : /tok-b/.test(req.headers.authorization || '') ? 2 : null);
const pedidos = [{ id: 11, empresa_id: 1, total: 50 }, { id: 12, empresa_id: 1, total: 80 }, { id: 21, empresa_id: 2, total: 30 }];
const clientes = [{ id: 101, empresa_id: 1, nome: 'Ana' }, { id: 201, empresa_id: 2, nome: 'Bia' }];
app.get('/api/pedidos', (req, res) => { const e = empresaDo(req); if (!e) return res.status(401).end(); res.json(pedidos.filter(p => p.empresa_id === e)); });
app.get('/api/pedidos/:id', (req, res) => { if (!empresaDo(req)) return res.status(401).end(); const p = pedidos.find(x => String(x.id) === req.params.id); p ? res.json(p) : res.status(404).end(); }); // esqueceu a empresa
app.get('/api/clientes', (req, res) => { if (!empresaDo(req)) return res.status(401).end(); res.json(clientes); }); // devolve de todas as empresas
// Supabase de mentira (PostgREST + Auth), com falhas de propósito.
app.post('/sb/auth/v1/token', (req, res) => { if (req.headers.apikey !== 'anon') return res.status(401).end(); res.json({ access_token: req.body.email === 'a@empresa1.com' ? 'sa' : 'sb' }); });
app.get('/sb/rest/v1/', (req, res) => res.json({ swagger: '2.0', definitions: { servicos: {}, agendamentos: {}, perfis: {}, membros: {} } }));
const sb = {
  servicos: [{ id: 1, estabelecimento_id: 1, nome: 'Corte' }, { id: 2, estabelecimento_id: 2, nome: 'Escova' }],
  agendamentos: [{ id: 1, estabelecimento_id: 1, cliente: 'x' }, { id: 2, estabelecimento_id: 2, cliente: 'y' }],
  perfis: [{ id: 'u1', nome: 'Ana', email: 'ana@x.com' }],
  membros: [{ id: 1, estabelecimento_id: 1, user_id: 'a' }, { id: 2, estabelecimento_id: 2, user_id: 'b' }]
};
app.get('/sb/rest/v1/:tabela', (req, res) => {
  const tok = String(req.headers.authorization || '').replace('Bearer ', '');
  const e = tok === 'sa' ? 1 : tok === 'sb' ? 2 : null;
  const t = req.params.tabela;
  if (!sb[t]) return res.status(404).json({ message: 'tabela não existe' });
  if (t === 'servicos' || t === 'perfis') return res.json(sb[t]);              // públicas (perfis não devia!)
  if (!e) return res.json([]);                                                // RLS barra sem login
  if (t === 'agendamentos' && e === 2) return res.json(sb[t]);                // policy errada: B vê tudo
  res.json(sb[t].filter(x => x.estabelecimento_id === e));
});
app.get('/api/servicos', (req, res) => {
  if (String(req.query.id || '').includes("'")) return res.status(500).send('error: syntax error at or near "\'" SQLSTATE 42601');
  res.json(servicos);
});
app.post('/api/agendamentos', exigeLogin, (req, res) => {
  if (!req.body.servicoId) throw new Error('Cannot read properties of undefined (reading servicoId)');
  res.status(201).json({ id: 99, ...req.body });
});
app.get('/api/agendamentos/meus', (req, res) => res.json([{ id: 98, cliente: 'Lucas' }])); // esqueceu o login
app.all('/api/servicos/:id', (req, res) => res.json({ ok: true })); // aceita qualquer método
app.get('/api/lento', async (req, res) => { await new Promise(r => setTimeout(r, 700)); res.json({ ok: true }); });
// Quebra com muita gente ao mesmo tempo (simula banco com poucas conexões)
let emAndamento = 0;
app.get('/api/pesado', async (req, res) => {
  emAndamento++;
  try {
    if (emAndamento > 40) return res.status(500).json({ erro: 'pool esgotado' });
    await new Promise(r => setTimeout(r, 20 + emAndamento * 2));
    res.json({ ok: true });
  } finally { emAndamento--; }
});
app.use((err, req, res, next) => res.status(500).send(err.stack)); // vaza o rastro
const porta = Number(process.argv[2]) || 3999;
app.listen(porta, '127.0.0.1', () => console.log('api com falhas em', porta));
