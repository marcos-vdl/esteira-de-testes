// Testes de código: o que o projeto é, erros de tipo (TypeScript), lint (ESLint),
// arquivos pesados, console.log esquecidos e dependências não instaladas.
const path = require('path');
const { problema, rodar, listarArquivos, tamanho, lerTexto, trechoDe, lerJson, existe } = require('../util');

const CODIGO = /\.(js|jsx|ts|tsx|mjs|cjs|vue|svelte)$/i;
const MAX_POR_TIPO = 40; // não enche o relatório: depois disso, um resumo

// Roda um script Node com o mesmo executável do app (no Electron, como Node puro).
function node(script, args, opcoes) {
  return rodar(process.execPath, [script, ...args], { ...opcoes, env: { ...(opcoes && opcoes.env), ELECTRON_RUN_AS_NODE: '1' } });
}

// O que é o projeto: usado na tela ("Detectado na pasta") e para escolher os testes.
function detectar(raiz) {
  const pacote = lerJson(raiz, 'package.json');
  const deps = { ...(pacote && pacote.dependencies), ...(pacote && pacote.devDependencies) };
  const tem = (n) => Object.prototype.hasOwnProperty.call(deps, n);
  const tags = [];
  if (tem('expo')) tags.push('Expo / React Native');
  else if (tem('react-native')) tags.push('React Native');
  else if (tem('next')) tags.push('Next.js');
  else if (tem('react')) tags.push('React');
  if (tem('vue')) tags.push('Vue');
  if (tem('svelte')) tags.push('Svelte');
  if (tem('@angular/core')) tags.push('Angular');
  if (tem('electron')) tags.push('Electron');
  if (tem('express')) tags.push('Express');
  if (tem('fastify')) tags.push('Fastify');
  if (tem('@nestjs/core')) tags.push('NestJS');
  if (tem('@supabase/supabase-js') || existe(raiz, 'supabase')) tags.push('Supabase');
  if (tem('firebase')) tags.push('Firebase');
  if (tem('prisma') || tem('@prisma/client')) tags.push('Prisma');
  if (existe(raiz, 'tsconfig.json') || tem('typescript')) tags.push('TypeScript');
  if (!pacote) {
    if (existe(raiz, 'requirements.txt') || existe(raiz, 'pyproject.toml')) tags.push('Python');
    if (existe(raiz, 'composer.json')) tags.push('PHP');
    if (existe(raiz, 'index.html')) tags.push('Site estático');
  }
  const arquivos = listarArquivos(raiz);
  return {
    nome: (pacote && pacote.name) || path.basename(raiz),
    tags,
    arquivos: arquivos.length,
    arquivosCodigo: arquivos.filter(a => CODIGO.test(a)).length,
    temPackage: !!pacote,
    temLock: existe(raiz, 'package-lock.json'),
    temNodeModules: existe(raiz, 'node_modules'),
    temGit: existe(raiz, '.git'),
    scripts: Object.keys((pacote && pacote.scripts) || {})
  };
}

// "src/a.ts(12,5): error TS2322: Type 'x' is not ..." -> { arquivo, linha, codigo, mensagem }
function lerSaidaTsc(saida) {
  const erros = [];
  const re = /^(.+?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s+(.+)$/gm;
  let m;
  while ((m = re.exec(saida))) erros.push({ arquivo: m[1].replace(/\\/g, '/'), linha: Number(m[2]), coluna: Number(m[3]), codigo: m[4], mensagem: m[5].trim() });
  return erros;
}

async function tipos(raiz, log) {
  if (!existe(raiz, 'tsconfig.json')) return { pulou: 'sem tsconfig.json' };
  const tsc = path.join(raiz, 'node_modules', 'typescript', 'bin', 'tsc');
  if (!existe(raiz, 'node_modules/typescript/bin/tsc')) return { pulou: 'TypeScript não instalado (rode npm install no projeto)' };
  log('Conferindo os tipos (tsc --noEmit)…');
  const r = await node(tsc, ['--noEmit', '--pretty', 'false', '-p', '.'], { cwd: raiz, tempoMs: 300000 });
  if (r.estourou) return { problemas: [problema({ nivel: 'leve', area: 'codigo', titulo: 'A checagem de tipos passou de 5 minutos e foi parada', onde: 'tsconfig.json' })] };
  const erros = lerSaidaTsc(r.saida + '\n' + r.erro);
  log(erros.length ? `${erros.length} erro(s) de tipo` : 'Tipos sem erro', erros.length ? 'erro' : 'ok');
  const problemas = erros.slice(0, MAX_POR_TIPO).map(e => {
    const texto = lerTexto(raiz, e.arquivo);
    return problema({
      nivel: 'medio', area: 'codigo', regra: e.codigo,
      titulo: `Erro de tipo: ${e.mensagem.length > 110 ? e.mensagem.slice(0, 107) + '…' : e.mensagem}`,
      onde: `${e.arquivo}:${e.linha}`,
      detalhe: `O TypeScript acusou ${e.codigo}. Erros de tipo costumam virar erro de verdade quando o app roda (valor indefinido, campo com nome errado, função chamada do jeito errado).`,
      sugestao: 'Abra o arquivo na linha indicada e ajuste o tipo ou o valor. Rode "npx tsc --noEmit" para conferir.',
      trecho: texto ? trechoDe(texto, e.linha, { arquivo: e.arquivo }) : null
    });
  });
  if (erros.length > MAX_POR_TIPO) problemas.push(problema({ nivel: 'medio', area: 'codigo', titulo: `Mais ${erros.length - MAX_POR_TIPO} erros de tipo`, onde: 'vários arquivos', detalhe: 'Mostrei os primeiros. Corrija esses e rode de novo.' }));
  return { problemas, total: erros.length };
}

function temConfigEslint(raiz) {
  return ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', '.eslintrc', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.json', '.eslintrc.yml', '.eslintrc.yaml'].some(a => existe(raiz, a))
    || !!(lerJson(raiz, 'package.json') || {}).eslintConfig;
}

async function lint(raiz, log) {
  if (!temConfigEslint(raiz)) return { pulou: 'projeto sem configuração do ESLint' };
  if (!existe(raiz, 'node_modules/eslint/bin/eslint.js')) return { pulou: 'ESLint não instalado (rode npm install no projeto)' };
  log('Rodando o ESLint…');
  const r = await node(path.join(raiz, 'node_modules', 'eslint', 'bin', 'eslint.js'), ['.', '-f', 'json'], { cwd: raiz, tempoMs: 300000 });
  let resultado;
  try { resultado = JSON.parse(r.saida); } catch {
    return { problemas: [problema({ nivel: 'leve', area: 'codigo', titulo: 'O ESLint não conseguiu rodar', onde: 'configuração do ESLint', detalhe: (r.erro || r.saida).split('\n').slice(0, 6).join('\n') })] };
  }
  const achados = [];
  for (const arq of resultado) {
    const rel = path.relative(raiz, arq.filePath).replace(/\\/g, '/');
    for (const m of arq.messages) achados.push({ rel, ...m, fonte: arq.source });
  }
  const erros = achados.filter(a => a.severity === 2);
  const avisos = achados.filter(a => a.severity === 1);
  log(`ESLint: ${erros.length} erro(s), ${avisos.length} aviso(s)`, erros.length ? 'erro' : 'ok');
  const mapa = (a, nivel) => {
    const texto = lerTexto(raiz, a.rel);
    return problema({
      nivel, area: 'codigo', regra: a.ruleId || '',
      titulo: `${a.message.length > 110 ? a.message.slice(0, 107) + '…' : a.message}`,
      onde: `${a.rel}:${a.line || 1}`,
      detalhe: a.ruleId ? `Regra do ESLint: ${a.ruleId}.` : 'Erro do ESLint.',
      sugestao: a.fix ? 'O próprio ESLint sabe corrigir: rode "npx eslint . --fix".' : 'Ajuste o código na linha indicada.',
      trecho: texto && a.line ? trechoDe(texto, a.line, { arquivo: a.rel }) : null
    });
  };
  const problemas = [...erros.slice(0, MAX_POR_TIPO).map(a => mapa(a, 'medio')), ...avisos.slice(0, 20).map(a => mapa(a, 'leve'))];
  if (avisos.length > 20) problemas.push(problema({ nivel: 'leve', area: 'codigo', titulo: `Mais ${avisos.length - 20} avisos do ESLint`, onde: 'vários arquivos' }));
  return { problemas, total: erros.length + avisos.length };
}

// Varredura simples dos arquivos: pesados, console.log esquecidos, TODO/FIXME.
function varrer(raiz, info) {
  const problemas = [];
  const arquivos = listarArquivos(raiz);
  const pesados = arquivos.map(a => ({ a, t: tamanho(raiz, a) }))
    .filter(x => (/\.(png|jpe?g|gif|webp|mp4|mov|mp3|wav|svg)$/i.test(x.a) ? x.t > 800 * 1024 : x.t > 2 * 1024 * 1024) && !/\.(lock|zip|rar|7z|apk|exe)$/i.test(x.a))
    .sort((x, y) => y.t - x.t);
  for (const { a, t } of pesados.slice(0, 10)) {
    const mb = (t / 1024 / 1024).toFixed(1).replace('.', ',');
    problemas.push(problema({
      nivel: 'leve', area: 'codigo', titulo: `Arquivo pesado: ${path.basename(a)} (${mb} MB)`, onde: a,
      detalhe: 'Arquivos grandes deixam o app ou o site mais lentos para baixar e abrir.',
      sugestao: /\.(png|jpe?g)$/i.test(a) ? 'Converta para WebP ou comprima (squoosh.app). Para fotos, 200 KB costuma bastar.' : 'Veja se esse arquivo precisa mesmo estar no projeto.'
    }));
  }
  let logs = 0;
  let exemplo = null;
  for (const a of arquivos.filter(x => CODIGO.test(x) && !/(^|\/)(test|tests|__tests__|scripts)\//.test(x) && !/\.(test|spec)\./.test(x))) {
    const texto = lerTexto(raiz, a, 512 * 1024);
    if (!texto) continue;
    const re = /\bconsole\.log\(/g;
    let m;
    while ((m = re.exec(texto))) {
      logs++;
      if (!exemplo) exemplo = { a, linha: texto.slice(0, m.index).split('\n').length, texto };
    }
  }
  if (logs >= 5) {
    problemas.push(problema({
      nivel: 'leve', area: 'codigo', titulo: `${logs} console.log esquecidos no código`, onde: `${exemplo.a}:${exemplo.linha} e outros`,
      detalhe: 'Mensagens de depuração deixam o app mais lento e podem mostrar dados no console do navegador.',
      sugestao: 'Apague os que eram só para testar. Para os que importam, use um logger que desliga em produção.',
      trecho: trechoDe(exemplo.texto, exemplo.linha, { arquivo: exemplo.a })
    }));
  }
  if (info.temPackage && !info.temNodeModules) {
    problemas.push(problema({ nivel: 'leve', area: 'codigo', titulo: 'Dependências não instaladas', onde: 'node_modules', detalhe: 'Sem a pasta node_modules não dá para conferir tipos nem rodar o ESLint.', sugestao: 'Rode "npm install" na pasta do projeto e passe a esteira de novo.' }));
  }
  return problemas;
}

async function testarCodigo(raiz, { log = () => {} } = {}) {
  const info = detectar(raiz);
  log(`Projeto: ${info.nome} · ${info.arquivos} arquivos${info.tags.length ? ' · ' + info.tags.join(', ') : ''}`);
  const problemas = [];
  const pulados = [];
  for (const etapa of [tipos, lint]) {
    const r = await etapa(raiz, log);
    if (r.pulou) { pulados.push(r.pulou); log(`Pulado: ${r.pulou}`, 'aviso'); }
    if (r.problemas) problemas.push(...r.problemas);
  }
  problemas.push(...varrer(raiz, info));
  return { info, problemas, pulados };
}

module.exports = { testarCodigo, detectar, lerSaidaTsc, varrer, node };
