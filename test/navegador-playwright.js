// Navegador para testar o teste de site fora do Electron (só em desenvolvimento).
// Usa o playwright-core de PLAYWRIGHT_CORE (caminho) e o Chrome do sistema.
async function criarNavegador() {
  const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  return {
    async abrir(url, { largura, altura, celular }) {
      const ctx = await browser.newContext({ viewport: { width: largura, height: altura }, isMobile: !!celular, deviceScaleFactor: 1 });
      const pg = await ctx.newPage();
      const consoleMsgs = [];
      const falhas = [];
      pg.on('console', m => { if (m.type() === 'error') consoleMsgs.push({ nivel: 'erro', texto: m.text() }); });
      pg.on('pageerror', e => consoleMsgs.push({ nivel: 'erro', texto: String(e) }));
      pg.on('response', r => { if (r.status() >= 400 && r.url() !== url) falhas.push({ url: r.url(), status: r.status() }); });
      const inicio = Date.now();
      let status = 0; let erro = '';
      try { const r = await pg.goto(url, { waitUntil: 'load', timeout: 30000 }); status = r ? r.status() : 0; await pg.waitForTimeout(800); }
      catch (e) { erro = e.message.split('\n')[0]; }
      return {
        status, erro, console: consoleMsgs, falhas, tempoMs: Date.now() - inicio,
        avaliar: (js) => pg.evaluate(js),
        print: () => pg.screenshot({ type: 'png' }),
        fechar: () => ctx.close()
      };
    },
    fechar: () => browser.close()
  };
}
module.exports = { criarNavegador };
