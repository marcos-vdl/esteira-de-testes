// Navegador para o teste de site: janelas escondidas do próprio Electron (Chromium).
// Cada página abre numa janela nova, isolada (sessão própria, sem acesso ao computador),
// e é fechada logo depois. Nada do site testado tem acesso ao app.
const { BrowserWindow, session } = require('electron');

const UA_CELULAR = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const ESPERA_DEPOIS_DE_CARREGAR_MS = 1200;
const TEMPO_MAX_MS = 30000;

function criarNavegador() {
  const sessao = session.fromPartition('esteira-site'); // sem "persist:": some ao fechar o app
  sessao.setPermissionRequestHandler((wc, permissao, cb) => cb(false));
  sessao.setPermissionCheckHandler(() => false);
  sessao.on('will-download', (e) => e.preventDefault());

  // Falhas de arquivos (imagens, scripts…) por janela.
  const falhasPorJanela = new Map();
  sessao.webRequest.onCompleted((d) => {
    const lista = falhasPorJanela.get(d.webContentsId);
    if (lista && d.statusCode >= 400 && d.resourceType !== 'mainFrame') lista.push({ url: d.url, status: d.statusCode });
  });
  sessao.webRequest.onErrorOccurred((d) => {
    const lista = falhasPorJanela.get(d.webContentsId);
    if (lista && d.resourceType !== 'mainFrame' && d.error !== 'net::ERR_ABORTED') lista.push({ url: d.url, erro: d.error });
  });

  async function abrir(url, { largura = 1366, altura = 820, celular = false } = {}) {
    const janela = new BrowserWindow({
      show: false, paintWhenInitiallyHidden: true, width: largura, height: altura, useContentSize: true,
      webPreferences: { partition: 'esteira-site', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
    });
    const wc = janela.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    // Celular: janela na largura do celular e identificação de celular. (enableDeviceEmulation
    // derrubava o app em alguns computadores, então fica só o tamanho e o user agent.)
    if (celular) wc.setUserAgent(UA_CELULAR);
    const consoleMsgs = [];
    const falhas = [];
    falhasPorJanela.set(wc.id, falhas);
    // Electron 35+: o evento traz level ('error'…) e message.
    wc.on('console-message', (e) => {
      if (e.level === 'error') consoleMsgs.push({ nivel: 'erro', texto: String(e.message) });
    });
    let status = 0;
    wc.on('did-navigate', (e, u, codigo) => { status = codigo || status; });
    const inicio = Date.now();
    let erro = '';
    try {
      await Promise.race([
        janela.loadURL(url),
        new Promise((_, rej) => setTimeout(() => rej(new Error('a página não terminou de carregar em 30 s')), TEMPO_MAX_MS))
      ]);
      await new Promise(r => setTimeout(r, ESPERA_DEPOIS_DE_CARREGAR_MS));
    } catch (e) {
      erro = String(e.message || e).replace(/^.*?(ERR_[A-Z_]+).*$/, '$1');
      if (status >= 400) erro = ''; // página de erro carregou: o status já diz
    }
    const tempoMs = Date.now() - inicio;
    let fechada = false;
    return {
      status, erro, console: consoleMsgs, falhas, tempoMs,
      avaliar: (js) => wc.executeJavaScript(js, true),
      print: process.env.ESTEIRA_SEM_PRINTS === '1' ? null : async () => (await wc.capturePage()).toPNG(),
      fechar: async () => {
        if (fechada) return;
        fechada = true;
        falhasPorJanela.delete(wc.id);
        if (janela.isDestroyed()) return;
        // close() e esperar o "closed": destroy() no meio do caminho deixava a próxima janela sem rede.
        await new Promise((resolve) => {
          const reserva = setTimeout(() => { if (!janela.isDestroyed()) janela.destroy(); resolve(); }, 5000);
          janela.once('closed', () => { clearTimeout(reserva); resolve(); });
          janela.close();
        });
      }
    };
  }

  return { abrir };
}

module.exports = { criarNavegador };
