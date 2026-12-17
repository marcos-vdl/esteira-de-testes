const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { iniciarServidor } = require('../server');

test('servidor: só responde ao próprio app e roda uma esteira de código', async (t) => {
  const dadosDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dados-'));
  const { servidor, porta } = await iniciarServidor(3900, { dadosDir });
  t.after(() => servidor.close());
  const url = `http://127.0.0.1:${porta}`;
  assert.equal((await fetch(`${url}/api/info`)).status, 403, 'sem o cabeçalho do app');
  const h = { 'X-Esteira': '1', 'Content-Type': 'application/json' };
  const info = await (await fetch(`${url}/api/info`, { headers: h })).json();
  assert.equal(info.siteDisponivel, false);

  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  fs.writeFileSync(path.join(proj, 'app.js'), "const conexao = 'mysql://root:Segredo123@db.minhaloja.com.br/loja';\n");
  const r = await (await fetch(`${url}/api/rodadas`, { method: 'POST', headers: h, body: JSON.stringify({ pasta: proj, testes: { codigo: true }, auditoria: false }) })).json();
  assert.ok(r.id);
  let rel;
  for (let i = 0; i < 50 && !rel; i++) {
    await new Promise(res => setTimeout(res, 200));
    const lista = await (await fetch(`${url}/api/historico`, { headers: h })).json();
    if (lista.length) rel = await (await fetch(`${url}/api/historico/${lista[0].id}`, { headers: h })).json();
  }
  assert.ok(rel, 'o relatório ficou pronto');
  assert.equal(rel.contagem.grave, 1);
  assert.match(rel.problemas[0].titulo, /banco com usuário e senha/);
  const html = await (await fetch(`${url}/api/historico/${rel.id}/exportar`)).text();
  assert.match(html, /<h1>/);
  assert.ok(!html.includes('Segredo123'), 'a senha não aparece no relatório exportado');
});
