// Descobre as rotas da API sozinho, para quando ninguém configurou nada:
//  1. lendo o código (Express, Fastify, Koa, Hono, NestJS e rotas do Next.js);
//  2. procurando o Swagger/OpenAPI da API no ar.
const path = require('path');
const { listarArquivos, lerTexto } = require('../util');
const { importarRotas } = require('./api');

const CODIGO = /\.(js|jsx|ts|tsx|mjs|cjs)$/i;
const METODOS = ['get', 'post', 'put', 'patch', 'delete'];

function normalizar(caminho) {
  let c = String(caminho || '').trim();
  if (!c.startsWith('/')) c = '/' + c;
  c = c.replace(/\/+/g, '/');
  if (c.length > 1) c = c.replace(/\/$/, '');
  // Parâmetros viram ":nome" (Express), venham como {id}, [id] ou :id.
  return c.replace(/\{(\w+)\}/g, ':$1').replace(/\[\.{3}(\w+)\]/g, ':$1').replace(/\[(\w+)\]/g, ':$1');
}

function descobrirNoCodigo(raiz) {
  const rotas = [];
  const vistas = new Set();
  const add = (metodo, caminho, arquivo, deRouter = false) => {
    const m = metodo.toUpperCase();
    const c = normalizar(caminho);
    if (!METODOS.includes(metodo.toLowerCase()) || /[*()]/.test(c) || c.length > 200) return;
    const chave = `${m} ${c}`;
    if (vistas.has(chave)) return;
    vistas.add(chave);
    rotas.push({ metodo: m, caminho: c, origem: arquivo, deRouter });
  };
  const arquivos = listarArquivos(raiz).filter(a => CODIGO.test(a) && !/(^|\/)(test|tests|__tests__|public|static|assets)\//.test(a) && !/\.(test|spec|d)\./.test(a));

  for (const a of arquivos) {
    // Next.js: app/api/**/route.ts e pages/api/**.ts
    const appRoute = a.match(/(?:^|\/)app\/(api\/.*?)\/route\.(?:js|ts|mjs)$/);
    const pagesApi = a.match(/(?:^|\/)pages\/(api\/.*?)\.(?:js|ts|jsx|tsx)$/);
    if (appRoute || pagesApi) {
      const texto = lerTexto(raiz, a, 256 * 1024) || '';
      const base = '/' + (appRoute ? appRoute[1] : pagesApi[1].replace(/\/index$/, ''));
      const exportados = [...texto.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map(m => m[1]);
      for (const m of exportados.length ? exportados : ['GET']) add(m, base, a);
      continue;
    }
    const texto = lerTexto(raiz, a, 512 * 1024);
    if (!texto || !/(express|fastify|koa|hono|Router|@nestjs|\.get\()/.test(texto)) continue;

    // Prefixos: app.use('/api', algumRouter) ou fastify.register(x, { prefix: '/api' })
    // Express/Fastify/Koa/Hono: app.get('/x', …), router.post("/y", …)
    const re = /\b(app|router|server|api|routes?|fastify|instance|r)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*(['"`])(\/[^'"`]*)\3/gi;
    let m;
    while ((m = re.exec(texto))) add(m[2], m[4], a, /^(router|routes?|r|api)$/i.test(m[1]));
    // router.route('/x').get(…).post(…)
    const reRoute = /\.route\(\s*(['"`])(\/[^'"`]*)\1\s*\)((?:\s*\.\s*(?:get|post|put|patch|delete)\s*\([^)]*\))+)/gi;
    while ((m = reRoute.exec(texto))) for (const x of m[3].matchAll(/(get|post|put|patch|delete)/gi)) add(x[1], m[2], a, true);
    // NestJS: @Controller('prefixo') + @Get('x')
    const ctrl = texto.match(/@Controller\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/);
    if (ctrl) {
      const prefixo = ctrl[1] || '';
      const reNest = /@(Get|Post|Put|Patch|Delete)\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/g;
      while ((m = reNest.exec(texto))) add(m[1], `/${prefixo}/${m[2] || ''}`, a);
    }
  }
  // Prefixo montado com app.use('/api', router): vale para todas as rotas de routers.
  const prefixos = new Set();
  for (const a of arquivos) {
    const t = lerTexto(raiz, a, 512 * 1024) || '';
    // só app.use('/api', algumRouter): express.static e funções não contam
    for (const m of t.matchAll(/\b(?:app|server)\.use\(\s*['"`](\/[\w/-]+)['"`]\s*,\s*([A-Za-z_$][\w$]*)\s*\)/g)) prefixos.add(normalizar(m[1]));
    for (const m of t.matchAll(/register\([^)]*prefix\s*:\s*['"`](\/[\w/-]+)['"`]/g)) prefixos.add(normalizar(m[1]));
  }
  return { rotas, prefixos: [...prefixos] };
}

// Ajusta o caminho ao endereço base: se a base termina em /api e a rota começa com /api, tira a repetição.
function ajustarAoBase(caminho, base) {
  let p = '';
  try { p = new URL(base).pathname.replace(/\/$/, ''); } catch { return caminho; }
  if (p && p !== '/' && (caminho === p || caminho.startsWith(p + '/'))) return caminho.slice(p.length) || '/';
  return caminho;
}

const LUGARES_SWAGGER = ['/openapi.json', '/swagger.json', '/api-docs', '/api-docs.json', '/v3/api-docs', '/docs/json', '/docs-json', '/swagger/v1/swagger.json', '/api/openapi.json', '/api/swagger.json', '/api/docs-json'];

async function descobrirNaApi(base) {
  let origem;
  try { origem = new URL(base); } catch { return null; }
  const candidatos = [...new Set([...LUGARES_SWAGGER.map(l => String(base).replace(/\/+$/, '') + l), ...LUGARES_SWAGGER.map(l => origem.origin + l)])];
  for (const url of candidatos) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(4000), headers: { Accept: 'application/json' } });
      if (!r.ok) continue;
      const dados = await r.json().catch(() => null);
      if (dados && (dados.openapi || dados.swagger)) return { url, ...importarRotas(dados) };
    } catch { /* tenta o próximo */ }
  }
  return null;
}

// Junta tudo: primeiro o Swagger (mais confiável), depois o código.
async function descobrirRotas({ pasta, base }, log = () => {}) {
  let rotas = [];
  let fonte = '';
  if (base) {
    const sw = await descobrirNaApi(base);
    if (sw && sw.rotas.length) {
      rotas = sw.rotas.map(r => ({ ...r, caminho: ajustarAoBase(normalizar(r.caminho.replace(/\/1(\/|$)/g, '/:id$1')), base), esperado: null, origem: 'swagger' }));
      fonte = `Swagger (${sw.url})`;
    }
  }
  if (!rotas.length && pasta) {
    const c = descobrirNoCodigo(pasta);
    let lista = c.rotas;
    // Se as rotas estão num router montado em /api, junta o prefixo quando a base não tem.
    if (c.prefixos.length === 1 && base) {
      const pref = c.prefixos[0];
      lista = lista.map(r => (!r.deRouter || r.caminho.startsWith(pref) ? r : { ...r, caminho: normalizar(pref + r.caminho) }));
    }
    rotas = lista.map(r => ({ metodo: r.metodo, caminho: base ? ajustarAoBase(r.caminho, base) : r.caminho, esperado: null, tempoMax: 1000, comToken: false, origem: path.basename(r.origem), descricao: `achada em ${r.origem}` }));
    if (rotas.length) fonte = 'código do projeto';
  }
  log(rotas.length ? `${rotas.length} rota(s) achadas sozinho no ${fonte}` : 'Não achei rotas no código nem um Swagger na API', rotas.length ? 'ok' : 'aviso');
  return { rotas: rotas.slice(0, 80).map(r => ({ tempoMax: 1000, comToken: false, ...r, metodo: r.metodo })), fonte };
}

// Para o estresse automático: a rota GET mais simples (sem parâmetro).
function escolherRotaDeEstresse(rotas) {
  const gets = (rotas || []).filter(r => r.metodo === 'GET' && r.caminho && !/[:{[]/.test(r.caminho) && !/(login|logout|auth|token|health|status|docs|swagger|metrics)/i.test(r.caminho));
  gets.sort((a, b) => a.caminho.split('/').length - b.caminho.split('/').length);
  return gets[0] || null;
}

module.exports = { descobrirRotas, descobrirNoCodigo, descobrirNaApi, escolherRotaDeEstresse, ajustarAoBase, normalizar };
