// Passo a passo para deixar o sistema no ar antes de testar: lê o package.json e o código
// e sugere o comando e o endereço (API e site). Só sugere: quem roda o comando é a pessoa.
const fs = require('fs');
const path = require('path');
const { lerJson, lerTexto, listarArquivos, existe } = require('./util');

function portaNoCodigo(raiz) {
  const arquivos = listarArquivos(raiz, { limite: 3000 }).filter(a => /\.(js|ts|mjs|cjs)$/.test(a) && !/(^|\/)(test|tests|public|dist)\//.test(a)).slice(0, 400);
  for (const a of arquivos) {
    const t = lerTexto(raiz, a, 256 * 1024) || '';
    if (!/\b(listen|PORT|PORTA)\b/.test(t)) continue;
    const m = t.match(/process\.env\.PORT\)?\s*\|\|\s*(\d{4,5})/) || t.match(/\bPORTA?\w*\s*=\s*(?:Number\([^)]*\)\s*\|\|\s*)?(\d{4,5})\b/) || t.match(/\.listen\(\s*(\d{4,5})/) || t.match(/\.listen\(\s*\{[^}]*\bport\s*:\s*(\d{4,5})/);
    if (m) return Number(m[1]);
  }
  return null;
}

// Um projeto (pasta com package.json): o que ele é, como sobe e em que endereço.
function analisar(raiz, rel = '') {
  const pacote = lerJson(raiz, 'package.json');
  const passos = [];
  const onde = rel ? `pasta ${rel}` : 'pasta do projeto';
  if (!pacote) {
    if (existe(raiz, 'requirements.txt') || existe(raiz, 'pyproject.toml')) {
      const req = (lerTexto(raiz, 'requirements.txt') || '') + (lerTexto(raiz, 'pyproject.toml') || '');
      if (/fastapi/i.test(req)) passos.push({ papel: 'api', pasta: rel, comando: 'uvicorn main:app --reload', endereco: 'http://127.0.0.1:8000', obs: 'Troque "main" pelo nome do arquivo que cria o app (FastAPI).' });
      else if (/flask/i.test(req)) passos.push({ papel: 'api', pasta: rel, comando: 'flask run', endereco: 'http://127.0.0.1:5000', obs: 'Projeto Flask.' });
      else if (/django/i.test(req)) passos.push({ papel: 'ambos', pasta: rel, comando: 'python manage.py runserver', endereco: 'http://127.0.0.1:8000', obs: 'Projeto Django.' });
    } else if (existe(raiz, 'index.html')) {
      passos.push({ papel: 'site', pasta: rel, comando: 'npx serve .', endereco: 'http://localhost:3000', obs: 'Site estático: o "serve" sobe a pasta como site.' });
    }
    return passos;
  }
  const deps = { ...(pacote.dependencies || {}), ...(pacote.devDependencies || {}) };
  const tem = (n) => Object.prototype.hasOwnProperty.call(deps, n);
  const scripts = pacote.scripts || {};
  const roda = (nome) => (nome === 'start' ? 'npm start' : `npm run ${nome}`);
  const portaScript = (nome) => { const m = String(scripts[nome] || '').match(/(?:--port[ =]|-p |PORT=)(\d{4,5})/); return m ? Number(m[1]) : null; };

  if (tem('expo')) {
    passos.push({ papel: 'site', pasta: rel, comando: scripts.web ? roda('web') : 'npx expo start --web', endereco: 'http://localhost:8081', obs: 'App Expo: o modo web abre o app no navegador para a esteira testar as telas.' });
  } else if (tem('next')) {
    const n = scripts.dev ? 'dev' : 'start';
    const porta = portaScript(n) || 3000;
    passos.push({ papel: 'ambos', pasta: rel, comando: roda(n), endereco: `http://localhost:${porta}`, obs: `Next.js: o site fica na raiz e a API em /api (use http://localhost:${porta}/api como endereço da API).` });
  } else if (tem('vite')) {
    const n = scripts.dev ? 'dev' : 'start';
    passos.push({ papel: 'site', pasta: rel, comando: roda(n), endereco: `http://localhost:${portaScript(n) || 5173}`, obs: 'Vite.' });
  } else if (tem('react-scripts')) {
    passos.push({ papel: 'site', pasta: rel, comando: 'npm start', endereco: `http://localhost:${portaScript('start') || 3000}`, obs: 'Create React App.' });
  } else if (tem('@angular/core')) {
    passos.push({ papel: 'site', pasta: rel, comando: scripts.start ? 'npm start' : 'npx ng serve', endereco: 'http://localhost:4200', obs: 'Angular.' });
  }
  const servidor = ['express', 'fastify', 'koa', 'hono', '@nestjs/core', '@hapi/hapi'].find(tem);
  if (servidor) {
    const nome = ['dev', 'start:dev', 'server', 'api', 'start'].find(n => scripts[n] && !/electron|expo|vite|next|react-scripts/.test(scripts[n])) || null;
    const porta = (nome && portaScript(nome)) || portaNoCodigo(raiz) || (servidor === '@nestjs/core' ? 3000 : 3000);
    const eletron = tem('electron');
    passos.push({
      papel: 'api', pasta: rel,
      comando: nome ? roda(nome) : 'node server.js',
      endereco: `http://127.0.0.1:${porta}`,
      obs: eletron ? 'App Electron com servidor interno: esse comando sobe só o servidor, sem abrir a janela do app.' : `Servidor ${servidor.replace('@nestjs/core', 'NestJS')}. Se as rotas ficam em /api, use o endereço com /api no fim.`
    });
  }
  if (!passos.length && (scripts.dev || scripts.start)) {
    const n = scripts.dev ? 'dev' : 'start';
    passos.push({ papel: 'ambos', pasta: rel, comando: roda(n), endereco: portaScript(n) ? `http://localhost:${portaScript(n)}` : '', obs: 'Olhe no terminal o endereço que aparece depois de rodar.' });
  }
  if (tem('@supabase/supabase-js') || existe(raiz, 'supabase')) {
    passos.push({ papel: 'info', pasta: rel, comando: '', endereco: '', obs: `Usa Supabase: não há API própria para subir. Para testar a separação entre empresas, use a aba Multi-tenant em "Supabase direto" (${onde}).` });
  }
  return passos.map(p => ({ ...p, precisaInstalar: !existe(raiz, 'node_modules') && !!pacote }));
}

function comoSubir(raiz) {
  let passos = analisar(raiz);
  // Monorepo simples: frontend/ e backend/ (ou apps/*, packages/*) com package.json próprio.
  const subpastas = [];
  for (const base of ['', 'apps', 'packages']) {
    let itens = [];
    try { itens = fs.readdirSync(path.join(raiz, base), { withFileTypes: true }); } catch { continue; }
    for (const it of itens) {
      if (!it.isDirectory() || /^(node_modules|\.|dist|build|public|src|test|tests|docs|supabase)/.test(it.name)) continue;
      const rel = base ? `${base}/${it.name}` : it.name;
      if (existe(raiz, `${rel}/package.json`) || existe(raiz, `${rel}/requirements.txt`)) subpastas.push(rel);
    }
  }
  for (const rel of subpastas.slice(0, 6)) passos = passos.concat(analisar(path.join(raiz, rel), rel));
  // Sem duplicar o aviso do Supabase.
  let viuSupabase = false;
  return passos.filter(p => (p.papel === 'info' ? (viuSupabase ? false : (viuSupabase = true)) : true));
}

// O endereço responde? Qualquer resposta HTTP (até 404) conta como "no ar".
async function conferir(url) {
  if (!url) return null;
  const inicio = Date.now();
  try {
    const r = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(5000) });
    return { ok: true, status: r.status, ms: Date.now() - inicio };
  } catch (e) {
    const codigo = (e.cause && e.cause.code) || '';
    const erro = codigo === 'ECONNREFUSED' ? 'ninguém respondendo nesse endereço (o sistema está ligado?)' : e.name === 'TimeoutError' ? 'não respondeu em 5 s' : codigo === 'ENOTFOUND' ? 'endereço não existe' : (codigo || e.message);
    return { ok: false, erro, ms: Date.now() - inicio };
  }
}

module.exports = { comoSubir, conferir, portaNoCodigo };
