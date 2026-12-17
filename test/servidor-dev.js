// Sobe o servidor com o navegador do Playwright (para testar a tela toda fora do Electron).
// PLAYWRIGHT_CORE=/caminho/playwright-core node test/servidor-dev.js
const { iniciarServidor } = require('../server');
const { criarNavegador } = require('./navegador-playwright');
(async () => {
  const navegador = await criarNavegador();
  const { porta } = await iniciarServidor(Number(process.env.PORT) || 3100, { dadosDir: process.env.DADOS || require('path').join(__dirname, '..', 'dados-dev'), navegador });
  console.log('dev em', porta);
})();
