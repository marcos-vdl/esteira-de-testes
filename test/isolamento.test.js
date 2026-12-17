const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { testarIsolamento, colunaTenant, linhasDe } = require('../src/testes/isolamento');
const { descobrirNoCodigo, descobrirRotas, escolherRotaDeEstresse, ajustarAoBase } = require('../src/testes/descobrir');

const PORTA = 3997;
const BASE = `http://127.0.0.1:${PORTA}`;
let api;
test.before(async () => {
  api = spawn(process.execPath, [path.join(__dirname, 'fixtures', 'api-com-falhas.js'), String(PORTA)], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve) => api.stdout.once('data', resolve));
});
test.after(() => api.kill());

test('acha a coluna da empresa e as linhas', () => {
  assert.equal(colunaTenant([{ id: 1, estabelecimento_id: 3 }]), 'estabelecimento_id');
  assert.equal(colunaTenant([{ id: 1, empresaId: 3 }]), 'empresaId');
  assert.equal(colunaTenant([{ id: 1, nome: 'x' }]), null);
  assert.equal(linhasDe({ data: [{ id: 1 }] }).length, 1);
});

test('multi-tenant pela API: lista que vaza e registro aberto pelo id', async () => {
  const r = await testarIsolamento({
    base: `${BASE}/api`, login: { caminho: '/auth/login' },
    rotas: [{ metodo: 'GET', caminho: '/pedidos', comToken: true }, { metodo: 'GET', caminho: '/pedidos/:id', comToken: true }, { metodo: 'GET', caminho: '/clientes', comToken: true }],
    tenant: { modo: 'api', contaA: { email: 'a@empresa1.com', senha: 'x' }, contaB: { email: 'b@empresa2.com', senha: 'y' } }
  });
  const t = r.problemas.map(p => `${p.nivel} ${p.titulo}`);
  assert.deepEqual(t.sort(), ['grave GET /clientes: a empresa B vê dados da empresa A', 'grave GET /pedidos/:id: a empresa B abre registros da empresa A pelo id'].sort());
});

test('multi-tenant no Supabase: tabela aberta, dado pessoal e policy errada', async () => {
  const r = await testarIsolamento({ tenant: { modo: 'supabase', supabaseUrl: `${BASE}/sb`, supabaseAnon: 'anon', contaA: { email: 'a@empresa1.com', senha: 'x' }, contaB: { email: 'b@empresa2.com', senha: 'y' } } });
  const t = r.problemas.map(p => `${p.nivel} ${p.titulo}`).sort();
  assert.deepEqual(t, [
    'grave Tabela "agendamentos": as duas empresas veem dados com o mesmo estabelecimento_id',
    'grave Tabela "perfis" pode ser lida sem login (1 linhas)',
    'medio Tabela "servicos" pode ser lida sem login (2 linhas)'
  ]);
});

test('sem as duas contas, o teste é pulado', async () => {
  const r = await testarIsolamento({ base: `${BASE}/api`, rotas: [], tenant: { modo: 'api', contaA: {}, contaB: {} } });
  assert.match(r.pulou, /duas contas/);
});

test('descobre rotas no código (Express com router em /api, Next e Nest)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rotas-'));
  fs.mkdirSync(path.join(dir, 'src/rotas'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'app/api/produtos/[id]'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/server.js'), "const express = require('express');\nconst app = express();\napp.use(express.static('public'));\napp.use('/api', rotas);\napp.get('/saude', (q, r) => r.send('ok'));\n");
  fs.writeFileSync(path.join(dir, 'src/rotas/index.js'), "const router = require('express').Router();\nrouter.get('/clientes', f);\nrouter.post('/clientes', f);\nrouter.route('/clientes/:id').get(f).delete(f);\nmodule.exports = router;\n");
  fs.writeFileSync(path.join(dir, 'app/api/produtos/[id]/route.ts'), 'export async function GET() {}\nexport async function PUT() {}\n');
  fs.writeFileSync(path.join(dir, 'src/ctrl.ts'), "import { Controller, Get } from '@nestjs/common';\n@Controller('pedidos')\nexport class C { @Get() a() {} @Get(':id') b() {} }\n");
  const c = descobrirNoCodigo(dir);
  const lista = c.rotas.map(r => `${r.metodo} ${r.caminho}`).sort();
  assert.deepEqual(lista, ['DELETE /clientes/:id', 'GET /api/produtos/:id', 'GET /clientes', 'GET /clientes/:id', 'GET /pedidos', 'GET /pedidos/:id', 'GET /saude', 'POST /clientes', 'PUT /api/produtos/:id'].sort());
  assert.deepEqual(c.prefixos, ['/api']);
  const d = await descobrirRotas({ pasta: dir, base: 'http://127.0.0.1:1/api' });
  assert.ok(d.rotas.some(r => r.caminho === '/clientes'), 'router em /api, base em /api: fica /clientes');
  assert.ok(d.rotas.some(r => r.caminho === '/saude'), 'rota do app fica como está');
  const e = escolherRotaDeEstresse(d.rotas).caminho;
  assert.ok(['/clientes', '/pedidos'].includes(e), 'estresse: GET simples, sem parâmetro e sem /saude');
  assert.equal(ajustarAoBase('/api/x', 'http://h/api'), '/x');
});
