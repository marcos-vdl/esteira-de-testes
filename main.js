// Processo principal do Electron: cria as janelas, sobe o backend local e empresta
// o navegador (janelas escondidas) para o teste de site.
const { app, BrowserWindow, shell, ipcMain, dialog, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { iniciarServidor, HOST } = require('./server.js');
const { configurarAtualizacoes } = require('./atualizacao.js');
const { criarNavegador } = require('./navegador.js');

const PORTA_DESEJADA = Number(process.env.PORT) || 3100;
// Tempo mínimo da tela de abertura (em milissegundos). A barra de progresso enche nesse tempo.
const TEMPO_MINIMO_SPLASH_MS = 3000;

let janelaPrincipal = null;
let janelaSplash = null;
let enderecoApp = null;

// Só uma instância do app: abrir de novo traz a janela que já está aberta para a frente,
// em vez de subir um segundo servidor e uma segunda janela.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!janelaPrincipal) return;
    if (janelaPrincipal.isMinimized()) janelaPrincipal.restore();
    janelaPrincipal.show();
    janelaPrincipal.focus();
  });
  app.whenReady().then(iniciar);
}

const opcoesSeguras = {
  nodeIntegration: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true
};

// Links externos (ex: o do portfólio) abrem no navegador, e só se forem https.
// Qualquer outro protocolo (file://, ms-*, etc.) é ignorado.
function abrirExterno(url) {
  try {
    if (new URL(url).protocol === 'https:') shell.openExternal(url);
  } catch { /* URL inválida: ignora */ }
}

function protegerJanela(janela) {
  janela.webContents.setWindowOpenHandler(({ url }) => {
    abrirExterno(url);
    return { action: 'deny' };
  });
  // A janela nunca navega para fora do próprio app.
  janela.webContents.on('will-navigate', (evento, url) => {
    if (!enderecoApp || !url.startsWith(enderecoApp)) {
      evento.preventDefault();
      abrirExterno(url);
    }
  });
  // O app não pede câmera, microfone, localização, notificações...
  // Só a escrita na área de transferência é liberada (botões "Copiar").
  janela.webContents.session.setPermissionRequestHandler((wc, permissao, callback) => callback(permissao === 'clipboard-sanitized-write'));
  janela.webContents.session.setPermissionCheckHandler((wc, permissao) => permissao === 'clipboard-sanitized-write');
}

function criarSplash() {
  janelaSplash = new BrowserWindow({
    width: 400,
    height: 280,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    backgroundColor: '#3a6ea5',
    icon: path.join(__dirname, 'public', 'icon.ico'),
    webPreferences: opcoesSeguras
  });
  protegerJanela(janelaSplash);
  janelaSplash.loadFile(path.join(__dirname, 'public', 'splash.html'), {
    query: { versao: app.getVersion(), tempo: String(TEMPO_MINIMO_SPLASH_MS) }
  });
  janelaSplash.center();
  janelaSplash.setMenuBarVisibility(false);
}

// Os botões da barra estilo Windows 98 pedem minimizar/maximizar/fechar por IPC.
// Só aceitamos o pedido se ele vier da janela principal.
function registrarControlesDeJanela() {
  const daJanelaPrincipal = (evento) => janelaPrincipal && evento.sender === janelaPrincipal.webContents;
  ipcMain.on('janela-minimizar', (e) => { if (daJanelaPrincipal(e)) janelaPrincipal.minimize(); });
  ipcMain.on('janela-maximizar', (e) => {
    if (!daJanelaPrincipal(e)) return;
    if (janelaPrincipal.isMaximized()) janelaPrincipal.unmaximize();
    else janelaPrincipal.maximize();
  });
  ipcMain.on('janela-fechar', (e) => { if (daJanelaPrincipal(e)) janelaPrincipal.close(); });

  // Copiar pelo processo principal: funciona sempre, sem depender da permissão do navegador.
  ipcMain.handle('copiar-texto', (e, texto) => {
    if (!daJanelaPrincipal(e) || typeof texto !== 'string' || texto.length > 50 * 1024 * 1024) return false;
    clipboard.writeText(texto);
    return true;
  });

  // Escolher a pasta do projeto pela janela do Windows.
  ipcMain.handle('escolher-pasta', async (e) => {
    if (!daJanelaPrincipal(e)) return null;
    const r = await dialog.showOpenDialog(janelaPrincipal, { title: 'Pasta do projeto', properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  // Abrir o arquivo do problema no VS Code, na linha certa. Só arquivos dentro da pasta testada.
  ipcMain.handle('abrir-no-editor', (e, pasta, arquivo, linha) => {
    if (!daJanelaPrincipal(e) || typeof pasta !== 'string' || typeof arquivo !== 'string') return false;
    const raiz = path.resolve(pasta);
    const alvo = path.resolve(raiz, arquivo);
    if (alvo !== raiz && !alvo.startsWith(raiz + path.sep)) return false;
    if (!fs.existsSync(alvo)) return false;
    const n = Math.max(1, Number(linha) || 1);
    shell.openExternal(`vscode://file/${alvo.replace(/\\/g, '/')}:${n}`);
    return true;
  });

  // Salvar o relatório como PDF ou HTML (o HTML vem do servidor local).
  ipcMain.handle('salvar-relatorio', async (e, id, formato) => {
    if (!daJanelaPrincipal(e) || !/^[a-z0-9-]{6,40}$/.test(String(id)) || !['pdf', 'html'].includes(formato)) return false;
    const url = `${enderecoApp}api/historico/${id}/exportar`;
    const destino = await dialog.showSaveDialog(janelaPrincipal, {
      title: 'Salvar relatório', defaultPath: `relatorio-${id}.${formato}`,
      filters: [formato === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Página HTML', extensions: ['html'] }]
    });
    if (destino.canceled || !destino.filePath) return false;
    if (formato === 'html') {
      const html = await (await fetch(url)).text();
      fs.writeFileSync(destino.filePath, html, 'utf8');
    } else {
      const janela = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
      await janela.loadURL(url);
      const pdf = await janela.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } });
      janela.destroy();
      fs.writeFileSync(destino.filePath, pdf);
    }
    shell.showItemInFolder(destino.filePath);
    return true;
  });
}

async function criarJanelaPrincipal(porta, inicioSplash) {
  enderecoApp = `http://${HOST}:${porta}/`;

  janelaPrincipal = new BrowserWindow({
    width: 1120,
    height: 800,
    minWidth: 820,
    minHeight: 600,
    title: 'Esteira de Testes',
    backgroundColor: '#0a246a',
    icon: path.join(__dirname, 'public', 'icon.ico'),
    frame: false,
    show: false,
    webPreferences: { ...opcoesSeguras, preload: path.join(__dirname, 'preload.js') }
  });
  protegerJanela(janelaPrincipal);
  janelaPrincipal.setMenuBarVisibility(false);

  janelaPrincipal.once('ready-to-show', () => {
    const espera = Math.max(0, TEMPO_MINIMO_SPLASH_MS - (Date.now() - inicioSplash));
    setTimeout(() => {
      if (janelaSplash) { janelaSplash.close(); janelaSplash = null; }
      janelaPrincipal.show();
    }, espera);
  });
  janelaPrincipal.on('closed', () => { janelaPrincipal = null; });

  await janelaPrincipal.loadURL(enderecoApp);
}

let porta = null;

async function iniciar() {
  registrarControlesDeJanela();
  configurarAtualizacoes(() => janelaPrincipal);
  criarSplash();
  const inicioSplash = Date.now();

  try {
    ({ porta } = await iniciarServidor(PORTA_DESEJADA, { dadosDir: app.getPath('userData'), navegador: criarNavegador() }));
  } catch (err) {
    if (janelaSplash) janelaSplash.close();
    dialog.showErrorBox('Erro ao iniciar', `Não foi possível iniciar o servidor interno do app.\n\n${err.message}`);
    app.quit();
    return;
  }

  await criarJanelaPrincipal(porta, inicioSplash);
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// macOS: clicar no ícone do dock reabre a janela, reaproveitando o servidor que já está no ar.
app.on('activate', () => {
  if (!janelaPrincipal && porta) criarJanelaPrincipal(porta, Date.now() - TEMPO_MINIMO_SPLASH_MS);
});
