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
app.post('/api/auth/login', (req, res) => res.json({ data: { access_token: 'tok-valido' } }));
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
