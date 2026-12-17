// Preload roda ANTES da página carregar, com um pé em cada mundo (Node + navegador),
// mas de forma isolada. Como contextIsolation está ativado, a página (index.html)
// não tem acesso direto ao Node — só ao que a gente expor explicitamente aqui.
// Isso evita que um bug no front consiga rodar código Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  minimizar: () => ipcRenderer.send('janela-minimizar'),
  maximizar: () => ipcRenderer.send('janela-maximizar'),
  fechar: () => ipcRenderer.send('janela-fechar'),
  copiarTexto: (texto) => ipcRenderer.invoke('copiar-texto', String(texto)),
  escolherPasta: () => ipcRenderer.invoke('escolher-pasta'),
  abrirNoEditor: (pasta, arquivo, linha) => ipcRenderer.invoke('abrir-no-editor', String(pasta), String(arquivo), Number(linha) || 1),
  salvarRelatorio: (id, formato) => ipcRenderer.invoke('salvar-relatorio', String(id), String(formato)),

  // Atualização automática (veja atualizacao.js)
  verificarAtualizacao: () => ipcRenderer.send('atualizacao-verificar'),
  baixarAtualizacao: () => ipcRenderer.send('atualizacao-baixar'),
  instalarAtualizacao: () => ipcRenderer.send('atualizacao-instalar'),
  aoAtualizar: (callback) => {
    const ouvinte = (_evento, dados) => callback(dados);
    ipcRenderer.on('atualizacao', ouvinte);
    return () => ipcRenderer.removeListener('atualizacao', ouvinte);
  }
});