// Funções usadas por todos os testes: rodar comandos, varrer arquivos, montar problemas.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// Pastas que nunca entram na varredura (dependências, builds, controle de versão).
const IGNORAR = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.expo', 'out', 'coverage', '.cache', 'vendor', '.turbo', '.vercel', '.netlify', 'android', 'ios', '__pycache__', '.venv', 'venv']);

const NIVEIS = ['grave', 'medio', 'leve'];
const AREAS = ['codigo', 'seguranca', 'api', 'tenant', 'estresse', 'site'];

let contador = 0;
// Um problema encontrado. "trecho" mostra as linhas do arquivo; "sugestao" é a dica fixa de correção.
function problema({ nivel, area, titulo, onde = '', detalhe = '', sugestao = '', trecho = null, regra = '' }) {
  if (!NIVEIS.includes(nivel)) throw new Error(`Nível inválido: ${nivel}`);
  if (!AREAS.includes(area)) throw new Error(`Área inválida: ${area}`);
  contador += 1;
  return { id: `p${Date.now().toString(36)}${contador}`, nivel, area, titulo, onde, detalhe, sugestao, trecho, regra, estado: 'aberto' };
}

// Roda um programa sem shell (nada de injeção por nome de pasta) e devolve a saída.
// shell: só para o npm.cmd no Windows, sempre com argumentos fixos.
// Nunca rejeita: devolve { codigo, saida, erro, estourou }.
function rodar(comando, args, { cwd, tempoMs = 180000, env, shell = false } = {}) {
  return new Promise((resolve) => {
    let saida = '';
    let erro = '';
    let estourou = false;
    let filho;
    try {
      filho = spawn(comando, args, { cwd, shell, env: { ...process.env, ...env, FORCE_COLOR: '0', NO_COLOR: '1' }, windowsHide: true });
    } catch (e) {
      resolve({ codigo: -1, saida: '', erro: e.message, estourou: false });
      return;
    }
    const limite = 20 * 1024 * 1024;
    filho.stdout.on('data', (d) => { if (saida.length < limite) saida += d; });
    filho.stderr.on('data', (d) => { if (erro.length < limite) erro += d; });
    const relogio = setTimeout(() => { estourou = true; filho.kill(); }, tempoMs);
    filho.on('error', (e) => { clearTimeout(relogio); resolve({ codigo: -1, saida, erro: erro + e.message, estourou }); });
    filho.on('close', (codigo) => { clearTimeout(relogio); resolve({ codigo, saida, erro, estourou }); });
  });
}

// Lista os arquivos do projeto (caminhos relativos, com "/"), sem as pastas de IGNORAR.
function listarArquivos(raiz, { limite = 20000 } = {}) {
  const lista = [];
  const pilha = [''];
  while (pilha.length && lista.length < limite) {
    const rel = pilha.pop();
    let itens;
    try { itens = fs.readdirSync(path.join(raiz, rel), { withFileTypes: true }); } catch { continue; }
    for (const item of itens) {
      const r = rel ? `${rel}/${item.name}` : item.name;
      if (item.isDirectory()) {
        if (!IGNORAR.has(item.name)) pilha.push(r);
      } else if (item.isFile()) {
        lista.push(r);
        if (lista.length >= limite) break;
      }
    }
  }
  return lista.sort();
}

function tamanho(raiz, rel) {
  try { return fs.statSync(path.join(raiz, rel)).size; } catch { return 0; }
}

function lerTexto(raiz, rel, maxBytes = 1024 * 1024) {
  try {
    const caminho = path.join(raiz, rel);
    if (fs.statSync(caminho).size > maxBytes) return null;
    const buf = fs.readFileSync(caminho);
    if (buf.includes(0)) return null; // binário
    return buf.toString('utf8');
  } catch { return null; }
}

// Linhas em volta de uma linha do arquivo, para mostrar no relatório.
function trechoDe(texto, linha, { antes = 2, depois = 2, arquivo = '', mascarar = null } = {}) {
  const linhas = texto.split(/\r?\n/);
  const ini = Math.max(1, linha - antes);
  const fim = Math.min(linhas.length, linha + depois);
  const out = [];
  for (let n = ini; n <= fim; n++) {
    let t = linhas[n - 1] ?? '';
    if (mascarar) t = mascarar(t);
    if (t.length > 220) t = t.slice(0, 217) + '…';
    out.push({ n, texto: t, marcada: n === linha });
  }
  return { arquivo, linhas: out };
}

// Esconde o meio de um segredo: "eyJhbGciOi…Xk9a"
function mascararSegredo(s) {
  const t = String(s);
  if (t.length <= 10) return '••••••';
  return `${t.slice(0, 6)}••••••${t.slice(-4)}`;
}

function linhaDoIndice(texto, indice) {
  let n = 1;
  for (let i = 0; i < indice && i < texto.length; i++) if (texto.charCodeAt(i) === 10) n++;
  return n;
}

function lerJson(raiz, rel) {
  try { return JSON.parse(fs.readFileSync(path.join(raiz, rel), 'utf8')); } catch { return null; }
}

function existe(raiz, rel) {
  try { fs.accessSync(path.join(raiz, rel)); return true; } catch { return false; }
}

function percentil(ordenados, p) {
  if (!ordenados.length) return 0;
  const i = Math.min(ordenados.length - 1, Math.max(0, Math.ceil((p / 100) * ordenados.length) - 1));
  return ordenados[i];
}

module.exports = { problema, rodar, listarArquivos, tamanho, lerTexto, trechoDe, mascararSegredo, linhaDoIndice, lerJson, existe, percentil, IGNORAR, NIVEIS, AREAS };
