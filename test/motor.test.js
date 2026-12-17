const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { procurarSegredos, papelDoJwt, supabaseSemRls, padroes } = require('../src/testes/seguranca');
const { lerSaidaTsc, detectar } = require('../src/testes/codigo');
const { importarRotas } = require('../src/testes/api');
const { alvoDe } = require('../src/testes/estresse');
const { criarHistorico } = require('../src/historico');
const { notaDaArea, semSegredos } = require('../src/esteira');
const { listarArquivos, mascararSegredo, percentil, trechoDe } = require('../src/util');

function projeto(arquivos) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esteira-'));
  for (const [nome, texto] of Object.entries(arquivos)) {
    fs.mkdirSync(path.dirname(path.join(dir, nome)), { recursive: true });
    fs.writeFileSync(path.join(dir, nome), texto);
  }
  return dir;
}
const jwt = (payload) => `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.c2lnbmF0dXJlLWZha2UtMTIzNDU2`;

test('acha a chave service_role do Supabase e ignora a anon', () => {
  const dir = projeto({
    'src/config.ts': `export const ANON = '${jwt({ role: 'anon', iss: 'supabase' })}';\nexport const SERVICE = '${jwt({ role: 'service_role', iss: 'supabase' })}';\n`,
    'node_modules/x/index.js': `const k = '${jwt({ role: 'service_role' })}';`
  });
  const p = procurarSegredos(dir, listarArquivos(dir));
  assert.equal(p.length, 1);
  assert.equal(p[0].nivel, 'grave');
  assert.equal(p[0].onde, 'src/config.ts:2');
  assert.ok(!JSON.stringify(p[0].trecho).includes(jwt({ role: 'service_role', iss: 'supabase' })), 'o segredo aparece mascarado');
  assert.equal(papelDoJwt(jwt({ role: 'anon' })), 'anon');
});

test('senha solta e endereço de banco com senha; exemplos não contam', () => {
  const dir = projeto({
    'server.js': "const db = 'postgres://admin:SenhaForte123@db.exemplo.com:5432/app';\nconst config = { password: 'MinhaSenha2024' };\nconst ok = { password: process.env.SENHA, senha: 'sua-senha-aqui' };\n<input autoComplete={a ? 'new-password' : 'current-password'} />\n",
    '.env.example': 'DB=postgres://u:p4ssw0rd@x/y'
  });
  const p = procurarSegredos(dir, listarArquivos(dir));
  const titulos = p.map(x => x.titulo);
  assert.equal(p.length, 2, titulos.join(' | '));
  assert.ok(titulos.some(t => /banco com usuário e senha/.test(t)));
  assert.ok(titulos.some(t => /Senha ou chave escrita/.test(t)));
});

test('tabela do Supabase sem RLS', () => {
  const dir = projeto({ 'supabase/migrations/1.sql': 'create table public.clientes (id uuid);\ncreate table pedidos (id int);\nalter table public.clientes enable row level security;\n' });
  const p = supabaseSemRls(dir, listarArquivos(dir));
  assert.deepEqual(p.map(x => x.titulo), ['Tabela "pedidos" sem RLS no Supabase']);
});

test('padrões perigosos: Electron inseguro e SQL com texto do usuário', () => {
  const dir = projeto({ 'main.js': "new BrowserWindow({ webPreferences: { nodeIntegration: true } });\ndb.query(`SELECT * FROM u WHERE id = ${req.params.id}`);\n" });
  const p = padroes(dir, listarArquivos(dir));
  assert.ok(p.some(x => /nodeIntegration/.test(x.titulo)));
  assert.ok(p.some(x => /SQL injection/.test(x.titulo)));
});

test('lê a saída do tsc', () => {
  const e = lerSaidaTsc("src/a.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.\nsrc\\b.tsx(3,1): error TS2304: Cannot find name 'x'.\n");
  assert.equal(e.length, 2);
  assert.deepEqual([e[1].arquivo, e[1].linha, e[1].codigo], ['src/b.tsx', 3, 'TS2304']);
});

test('detecta o tipo de projeto', () => {
  const dir = projeto({ 'package.json': JSON.stringify({ name: 'loja', dependencies: { express: '5', react: '19' }, devDependencies: { typescript: '5' } }), 'tsconfig.json': '{}' });
  const i = detectar(dir);
  assert.equal(i.nome, 'loja');
  assert.deepEqual(i.tags, ['React', 'Express', 'TypeScript']);
});

test('importa Postman e OpenAPI', () => {
  const postman = importarRotas({ info: {}, variable: [{ key: 'baseUrl', value: 'http://x/api' }], item: [{ name: 'Pastas', item: [{ name: 'Lista', request: { method: 'GET', url: { raw: '{{baseUrl}}/itens/{{id}}' } } }, { name: 'Cria', request: { method: 'POST', url: '{{baseUrl}}/itens', header: [{ key: 'Authorization', value: 'x' }], body: { mode: 'raw', raw: '{"a":1}' } } }] }] });
  assert.equal(postman.base, 'http://x/api');
  assert.deepEqual(postman.rotas.map(r => [r.metodo, r.caminho, r.comToken]), [['GET', '/itens/1', false], ['POST', '/itens', true]]);
  assert.deepEqual(postman.rotas[1].corpo, { a: 1 });
  const oa = importarRotas({ openapi: '3.0.0', servers: [{ url: 'http://y' }], paths: { '/u/{id}': { get: { responses: { 200: {} } }, delete: { security: [{ b: [] }], responses: { 204: {} } } } } });
  assert.deepEqual(oa.rotas.map(r => [r.metodo, r.caminho, r.esperado, r.comToken]), [['GET', '/u/1', 200, false], ['DELETE', '/u/1', 204, true]]);
  assert.throws(() => importarRotas({ a: 1 }), /Formato não reconhecido/);
});

test('cenários do estresse', () => {
  const c = { usuarios: 100, duracaoS: 60, rampaS: 20 };
  assert.equal(alvoDe('rampa', 0, c), 1);
  assert.equal(alvoDe('rampa', 10, c), 50);
  assert.equal(alvoDe('rampa', 30, c), 100);
  assert.equal(alvoDe('pico', 5, c), 10);
  assert.equal(alvoDe('pico', 25, c), 100);
  assert.equal(alvoDe('resistencia', 50, c), 50);
});

test('notas: dependências pesam no máximo 30 pontos', () => {
  const deps = Array.from({ length: 10 }, () => ({ area: 'seguranca', nivel: 'grave', regra: 'npm-audit', estado: 'aberto' }));
  assert.equal(notaDaArea('seguranca', deps), 70);
  assert.equal(notaDaArea('seguranca', [...deps, { area: 'seguranca', nivel: 'grave', regra: 'x', estado: 'aberto' }]), 40);
  assert.equal(notaDaArea('api', []), 100);
});

test('o histórico não guarda token nem senha', () => {
  const c = semSegredos({ api: { token: 'segredo', login: { caminho: '/l', corpo: { senha: 'x' } } }, chaveIa: 'k' });
  assert.equal(c.api.token, '••••');
  assert.equal(c.api.login.corpo, '••••');
  assert.equal(c.chaveIa, undefined);
});

test('histórico: grava, lista, marca, compara e recusa caminhos estranhos', () => {
  const h = criarHistorico(fs.mkdtempSync(path.join(os.tmpdir(), 'hist-')));
  const base = (id, criadoEm, problemas) => ({ id, criadoEm, duracaoMs: 1, projeto: { nome: 'P', chave: 'p' }, testesRodados: ['codigo'], contagem: { grave: problemas.filter(p => p.nivel === 'grave').length, medio: 0, leve: 0 }, notaGeral: 50, problemas });
  h.gravar(base('20260101-000000-aaaa', '2026-01-01T00:00:00Z', [{ id: 'a', area: 'seguranca', nivel: 'grave', titulo: 'Chave', onde: 'x.js:1', estado: 'aberto' }]));
  const novo = base('20260102-000000-bbbb', '2026-01-02T00:00:00Z', [{ id: 'b', area: 'codigo', nivel: 'grave', titulo: 'Novo', onde: 'y.js:2', estado: 'aberto' }]);
  const cmp = h.comparar(novo);
  assert.equal(cmp.totalResolvidos, 1);
  assert.equal(cmp.totalNovos, 1);
  h.gravar(novo);
  assert.deepEqual(h.listar().map(x => x.id), ['20260102-000000-bbbb', '20260101-000000-aaaa']);
  assert.equal(h.marcar('20260102-000000-bbbb', 'b', 'resolvido').estado, 'resolvido');
  assert.throws(() => h.ler('../../etc'), /inválida/);
  assert.throws(() => h.caminhoPrint('20260102-000000-bbbb', '../x.png'), /inválido/);
});

test('utilidades', () => {
  assert.equal(mascararSegredo('abcdefghijklmnop'), 'abcdef••••••mnop');
  assert.equal(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
  assert.equal(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50), 5);
  const t = trechoDe('a\nb\nc\nd\ne', 3, { antes: 1, depois: 1 });
  assert.deepEqual(t.linhas.map(l => [l.n, l.marcada]), [[2, false], [3, true], [4, false]]);
});

test('banco local de teste não é tratado como senha vazada', () => {
  const dir = projeto({
    '.github/workflows/testes.yml': 'env:\n  PG: postgres://postgres:postgres@localhost:5432/teste\n',
    'src/db.js': "const url = 'postgres://app:segredo@localhost:5432/app';\n",
    'src/prod.js': "const url = 'postgres://app:S3gredo@db.empresa.com:5432/app';\n"
  });
  const p = procurarSegredos(dir, listarArquivos(dir)).map(x => `${x.nivel} ${x.onde}`).sort();
  assert.deepEqual(p, ['grave src/prod.js:1', 'leve src/db.js:1']);
});

test('passo a passo para subir: Express com porta no código, Vite e Supabase', () => {
  const { comoSubir } = require('../src/comoSubir');
  const api = projeto({ 'package.json': JSON.stringify({ dependencies: { express: '5' }, scripts: { dev: 'nodemon server.js' } }), 'server.js': "app.listen(process.env.PORT || 4000);\n" });
  assert.deepEqual(comoSubir(api).map(p => [p.papel, p.comando, p.endereco]), [['api', 'npm run dev', 'http://127.0.0.1:4000']]);
  const mono = projeto({
    'frontend/package.json': JSON.stringify({ devDependencies: { vite: '6' }, scripts: { dev: 'vite' } }),
    'backend/package.json': JSON.stringify({ dependencies: { fastify: '5', '@supabase/supabase-js': '2' }, scripts: { start: 'node index.js' } }),
    'backend/index.js': 'fastify.listen({ port: 3333 });\n'
  });
  const passos = comoSubir(mono);
  assert.ok(passos.some(p => p.papel === 'site' && p.pasta === 'frontend' && p.endereco === 'http://localhost:5173'));
  assert.ok(passos.some(p => p.papel === 'api' && p.pasta === 'backend' && p.comando === 'npm start' && p.endereco === 'http://127.0.0.1:3333'));
  assert.equal(passos.filter(p => p.papel === 'info').length, 1);
});
