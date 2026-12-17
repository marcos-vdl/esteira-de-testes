// Testes de segurança no código: senhas e chaves esquecidas, .env no git,
// dependências com falha conhecida (npm audit), tabelas do Supabase sem RLS,
// Electron inseguro e outros padrões perigosos.
const { problema, rodar, listarArquivos, lerTexto, trechoDe, mascararSegredo, linhaDoIndice, existe } = require('../util');

const TEXTO = /\.(js|jsx|ts|tsx|mjs|cjs|json|ya?ml|env|py|php|rb|go|java|cs|kt|swift|dart|vue|svelte|html|sql|toml|ini|cfg|properties|txt|sh|ps1|bat|xml|gradle)$|(^|\/)\.env[^/]*$/i;

// Cada regra: padrão, nível, título e como corrigir. O segredo achado aparece mascarado.
const REGRAS = [
  { id: 'chave-privada', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g, nivel: 'grave', titulo: 'Chave privada dentro do projeto', sugestao: 'Tire o arquivo do projeto, gere uma chave nova e guarde fora do repositório.' },
  { id: 'aws', re: /\bAKIA[0-9A-Z]{16}\b/g, nivel: 'grave', titulo: 'Chave de acesso da AWS no código', sugestao: 'Desative essa chave no painel da AWS agora e crie outra, lida de variável de ambiente.' },
  { id: 'github', re: /\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{50,}\b/g, nivel: 'grave', titulo: 'Token do GitHub no código', sugestao: 'Revogue o token em github.com/settings/tokens e crie outro fora do código.' },
  { id: 'stripe', re: /\bsk_live_[0-9a-zA-Z]{20,}\b/g, nivel: 'grave', titulo: 'Chave secreta do Stripe (produção) no código', sugestao: 'Gire a chave no painel do Stripe. Chave secreta só no servidor, em variável de ambiente.' },
  { id: 'mercadopago', re: /\bAPP_USR-\d{6,}-\d{6}-[0-9a-f]{32}-\d{6,}\b/g, nivel: 'grave', titulo: 'Access Token do Mercado Pago no código', sugestao: 'Gere um token novo no Mercado Pago e guarde só no servidor (ex.: Supabase Edge Function).' },
  { id: 'banco-com-senha', re: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp):\/\/[^:\s/'"]+:[^@\s'"]{3,}@[^\s'"]+/g, nivel: 'grave', titulo: 'Endereço do banco com usuário e senha no código', sugestao: 'Troque a senha do banco e leia o endereço de uma variável de ambiente (process.env).' },
  { id: 'google-api', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, nivel: 'medio', titulo: 'Chave de API do Google no código', sugestao: 'Se for do Firebase, ela pode ficar no app, mas restrinja no Google Cloud (por app e por API). Se for de outra API, mova para o servidor.' },
  { id: 'openai', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/g, nivel: 'grave', titulo: 'Chave de API de IA (sk-…) no código', sugestao: 'Revogue a chave e chame a IA pelo servidor, nunca pelo app.' },
  { id: 'slack', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, nivel: 'grave', titulo: 'Token do Slack no código', sugestao: 'Revogue o token e use variável de ambiente.' }
];

// Senha "solta": senha = "algo123". Ignora exemplos óbvios e leitura de variável de ambiente.
const SENHA_SOLTA = /(?<![-\w.])(password|passwd|senha|secret|segredo|api[_-]?key|apikey|access[_-]?token|client[_-]?secret)\b["']?\s*[:=]\s*["'`]([^"'`\s]{8,})["'`]/gi;
const EXEMPLO = /^(x+|\*+|•+|sua[-_ ]|seu[-_ ]|your[-_ ]|example|exemplo|changeme|password|senha|teste?|test|dummy|placeholder|<|\$\{|process\.env)/i;

// JWT do Supabase com papel "service_role": ignora todas as regras do banco.
const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
function papelDoJwt(token) {
  try {
    const meio = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(Buffer.from(meio, 'base64').toString('utf8')).role || null;
  } catch { return null; }
}

function mascararLinha(linha) {
  return linha
    .replace(JWT, (t) => mascararSegredo(t))
    .replace(/(["'`])([A-Za-z0-9_\-+/=.:@]{16,})\1/g, (m, q, s) => q + mascararSegredo(s) + q)
    .replace(/(:\/\/[^:\s/]+:)([^@\s]+)(@)/g, (m, a, s, b) => a + '••••' + b);
}

function procurarSegredos(raiz, arquivos) {
  const problemas = [];
  const vistos = new Set();
  const ehTeste = (a) => /(^|\/)(test|tests|__tests__|fixtures?|mocks?|exemplos?|examples?)\//i.test(a) || /\.(test|spec)\./i.test(a);
  for (const a of arquivos) {
    if (!TEXTO.test(a) || /(package-lock|yarn\.lock|pnpm-lock)/.test(a) || /\.env\.(exemplo|example|sample|modelo)$/i.test(a)) continue;
    const texto = lerTexto(raiz, a, 768 * 1024);
    if (!texto) continue;
    const add = (indice, nivel, titulo, sugestao, detalhe, regra) => {
      const linha = linhaDoIndice(texto, indice);
      const chave = `${regra}:${a}:${linha}`;
      if (vistos.has(chave)) return;
      vistos.add(chave);
      // Em arquivo de teste/exemplo, rebaixa: pode ser falso, mas vale olhar.
      const n = ehTeste(a) ? (nivel === 'grave' ? 'medio' : 'leve') : nivel;
      problemas.push(problema({ nivel: n, area: 'seguranca', regra, titulo, onde: `${a}:${linha}`, detalhe, sugestao, trecho: trechoDe(texto, linha, { arquivo: a, mascarar: mascararLinha }) }));
    };
    for (const r of REGRAS) {
      r.re.lastIndex = 0;
      let m;
      while ((m = r.re.exec(texto))) {
        // Banco local (localhost, 127.0.0.1, serviço do CI): senha de teste, não de produção.
        if (r.id === 'banco-com-senha' && /@(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|postgres|mysql|db|database|redis)(:\d+)?(\/|$)/i.test(m[0])) {
          if (/(^|\/)\.github\/|docker-compose|(^|\/)(test|tests|__tests__)\//i.test(a) || /\.(test|spec)\./i.test(a)) continue;
          add(m.index, 'leve', 'Senha de banco local no código', 'Mesmo sendo local, prefira ler de variável de ambiente (process.env) para não acostumar a deixar senha no código.', `Encontrado: ${mascararSegredo(m[0])} (banco local, provavelmente de teste).`, 'banco-local');
          continue;
        }
        add(m.index, r.nivel, r.titulo, r.sugestao, `Encontrado: ${mascararSegredo(m[0])}. Quem tiver acesso ao código (ou ao app publicado) consegue usar.`, r.id);
      }
    }
    JWT.lastIndex = 0;
    let j;
    while ((j = JWT.exec(texto))) {
      const papel = papelDoJwt(j[0]);
      if (papel === 'service_role') {
        add(j.index, 'grave', 'Chave service_role do Supabase no código', 'Gere uma chave nova no Supabase (a atual já vazou). No app use só a chave anon; o que precisa da service_role vai para uma Edge Function.',
          'A chave service_role ignora todas as regras de segurança do banco (RLS). Quem baixar o app ou ler o código consegue ler e apagar os dados de todos.', 'supabase-service-role');
      }
    }
    SENHA_SOLTA.lastIndex = 0;
    let s;
    while ((s = SENHA_SOLTA.exec(texto))) {
      if (EXEMPLO.test(s[2]) || /^[A-Z_]+$/.test(s[2])) continue;
      add(s.index, 'medio', `Senha ou chave escrita direto no código (${s[1]})`, 'Leia de uma variável de ambiente (process.env.NOME) e deixe o valor no arquivo .env, fora do git.',
        `Valor: ${mascararSegredo(s[2])}.`, 'senha-solta');
    }
  }
  return problemas;
}

async function envNoGit(raiz, arquivos) {
  const problemas = [];
  const envs = arquivos.filter(a => /(^|\/)\.env(\.[^/]*)?$/.test(a) && !/\.(exemplo|example|sample|modelo|template)$/i.test(a));
  if (!envs.length) return problemas;
  const gitignore = lerTexto(raiz, '.gitignore') || '';
  const ignora = /^\s*\/?\.env(\*|\..*)?\s*$/m.test(gitignore) || /^\s*\*\.env\s*$/m.test(gitignore);
  if (existe(raiz, '.git')) {
    const r = await rodar('git', ['ls-files', '--', ...envs], { cwd: raiz, tempoMs: 20000 });
    const versionados = r.codigo === 0 ? r.saida.split('\n').map(x => x.trim()).filter(Boolean) : [];
    for (const a of versionados) {
      problemas.push(problema({ nivel: 'grave', area: 'seguranca', regra: 'env-no-git', titulo: `O arquivo ${a} está no git`, onde: a,
        detalhe: 'Tudo que está nesse arquivo (senhas, chaves) vai junto para o GitHub e fica no histórico, mesmo se apagar depois.',
        sugestao: `Rode "git rm --cached ${a}", coloque ".env" no .gitignore e troque as senhas que estavam nele.` }));
    }
    if (versionados.length) return problemas;
  }
  if (!ignora) {
    problemas.push(problema({ nivel: 'medio', area: 'seguranca', regra: 'env-sem-gitignore', titulo: 'O .gitignore não protege o arquivo .env', onde: '.gitignore',
      detalhe: 'Num "git add ." o .env (com as senhas) vai junto.', sugestao: 'Adicione uma linha ".env" e outra ".env.*" no .gitignore.' }));
  }
  return problemas;
}

// npm audit: dependências com falha conhecida. Precisa de internet.
async function auditar(raiz, log) {
  if (!existe(raiz, 'package-lock.json')) return { pulou: 'sem package-lock.json (o npm audit precisa dele)' };
  log('Consultando vulnerabilidades das dependências (npm audit)…');
  const windows = process.platform === 'win32';
  const r = await rodar(windows ? 'npm.cmd' : 'npm', ['audit', '--json'], { cwd: raiz, tempoMs: 120000, ...(windows ? { shell: true } : {}) });
  let dados;
  try { dados = JSON.parse(r.saida); } catch { return { pulou: 'npm audit não respondeu (sem internet?)' }; }
  if (dados.error) return { pulou: `npm audit: ${dados.error.summary || 'erro'}` };
  const problemas = [];
  const nivelDe = { critical: 'grave', high: 'grave', moderate: 'medio', low: 'leve', info: 'leve' };
  const nomes = { critical: 'crítica', high: 'alta', moderate: 'média', low: 'baixa', info: 'informativa' };
  for (const [nome, v] of Object.entries(dados.vulnerabilities || {})) {
    if (!v.isDirect && v.severity !== 'critical' && v.severity !== 'high') continue; // indiretas leves viram resumo
    const via = (v.via || []).filter(x => typeof x === 'object');
    const titulos = [...new Set(via.map(x => x.title).filter(Boolean))].slice(0, 2);
    const correcao = v.fixAvailable === true ? 'Rode "npm audit fix".' : (v.fixAvailable && v.fixAvailable.name) ? `Atualize ${v.fixAvailable.name} para ${v.fixAvailable.version}${v.fixAvailable.isSemVerMajor ? ' (versão maior: confira se nada quebra)' : ''}.` : 'Ainda não há correção: veja se dá para trocar de pacote.';
    problemas.push(problema({
      // Falha alta numa dependência indireta (de outra dependência) vira médio: você não usa direto.
      nivel: !v.isDirect && v.severity === 'high' ? 'medio' : nivelDe[v.severity] || 'leve', area: 'seguranca', regra: 'npm-audit',
      titulo: `Dependência com falha ${nomes[v.severity] || v.severity}: ${nome} ${v.range || ''}`.trim(),
      onde: v.isDirect ? 'package.json' : `package-lock.json (via ${(v.effects || [])[0] || 'outra dependência'})`,
      detalhe: titulos.length ? `Falha conhecida: ${titulos.join('; ')}.` : 'Há falha de segurança publicada para essa versão.',
      sugestao: correcao
    }));
  }
  const m = (dados.metadata && dados.metadata.vulnerabilities) || {};
  const total = (m.critical || 0) + (m.high || 0) + (m.moderate || 0) + (m.low || 0);
  log(`npm audit: ${total} vulnerabilidade(s) (${m.critical || 0} crítica, ${m.high || 0} alta, ${m.moderate || 0} média, ${m.low || 0} baixa)`, total ? 'erro' : 'ok');
  return { problemas };
}

// Padrões perigosos no código (não são segredos, mas abrem brecha).
function padroes(raiz, arquivos) {
  const problemas = [];
  const regras = [
    { re: /nodeIntegration\s*:\s*true/g, nivel: 'grave', titulo: 'Electron com nodeIntegration ligado', detalhe: 'Qualquer página ou script que a janela abrir consegue mexer nos arquivos do computador.', sugestao: 'Use nodeIntegration: false, contextIsolation: true e um preload que exponha só o necessário.' },
    { re: /contextIsolation\s*:\s*false/g, nivel: 'grave', titulo: 'Electron com contextIsolation desligado', detalhe: 'A página consegue alcançar o Node pelo preload.', sugestao: 'Ligue contextIsolation: true e use contextBridge no preload.' },
    { re: /\beval\s*\(/g, nivel: 'medio', titulo: 'Uso de eval()', detalhe: 'eval roda texto como código: se esse texto vier do usuário, ele roda o que quiser.', sugestao: 'Troque por JSON.parse ou por uma função específica.' },
    { re: /dangerouslySetInnerHTML/g, nivel: 'leve', titulo: 'HTML inserido direto na tela (dangerouslySetInnerHTML)', detalhe: 'Se o conteúdo vier do usuário, dá para injetar script (XSS).', sugestao: 'Prefira texto puro. Se precisar de HTML, limpe antes com DOMPurify.' },
    { re: /\.innerHTML\s*=(?!=)/g, nivel: 'leve', titulo: 'innerHTML recebendo conteúdo', detalhe: 'Se o conteúdo vier do usuário, dá para injetar script (XSS).', sugestao: 'Use textContent, ou monte os elementos com createElement.' },
    { re: /\bcors\(\s*\)/g, nivel: 'leve', titulo: 'CORS liberado para qualquer site', detalhe: 'cors() sem opções deixa qualquer site chamar a sua API pelo navegador de quem estiver logado.', sugestao: 'Informe a lista de origens: cors({ origin: ["https://seusite.com"] }).' },
    { re: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/g, nivel: 'medio', titulo: 'Verificação de certificado HTTPS desligada', detalhe: 'Qualquer um no meio do caminho consegue ler e alterar a conexão.', sugestao: 'Remova essa opção. Se for certificado próprio, informe o certificado (ca) em vez de desligar.' },
    { re: /\b(?:query|execute|raw|exec)\s*\(\s*[`'"][^`'"]*\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^`]*\$\{/gi, nivel: 'grave', titulo: 'SQL montado com texto do usuário (risco de SQL injection)', detalhe: 'Juntar valores direto no SQL deixa alguém mandar um comando no lugar do valor.', sugestao: 'Use parâmetros: query("... WHERE id = $1", [id]).' }
  ];
  const ehTeste = (a) => /(^|\/)(test|tests|__tests__)\//i.test(a) || /\.(test|spec)\./i.test(a);
  for (const a of arquivos.filter(x => /\.(js|jsx|ts|tsx|mjs|cjs)$/i.test(x) && !ehTeste(x))) {
    const texto = lerTexto(raiz, a, 512 * 1024);
    if (!texto) continue;
    for (const r of regras) {
      r.re.lastIndex = 0;
      const m = r.re.exec(texto);
      if (!m) continue;
      const linha = linhaDoIndice(texto, m.index);
      problemas.push(problema({ nivel: r.nivel, area: 'seguranca', regra: 'padrao', titulo: r.titulo, onde: `${a}:${linha}`, detalhe: r.detalhe, sugestao: r.sugestao, trecho: trechoDe(texto, linha, { arquivo: a }) }));
    }
  }
  return problemas;
}

// Supabase: tabela criada sem "enable row level security" fica aberta para a chave anon.
function supabaseSemRls(raiz, arquivos) {
  const problemas = [];
  const sqls = arquivos.filter(a => /\.sql$/i.test(a));
  if (!sqls.length) return problemas;
  const tudo = sqls.map(a => ({ a, t: lerTexto(raiz, a, 2 * 1024 * 1024) || '' }));
  const comRls = new Set();
  for (const { t } of tudo) {
    const re = /alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:"?public"?\.)?"?(\w+)"?\s+enable\s+row\s+level\s+security/gi;
    let m;
    while ((m = re.exec(t))) comRls.add(m[1].toLowerCase());
  }
  const usaSupabase = existe(raiz, 'supabase') || tudo.some(x => /auth\.uid\(\)/i.test(x.t));
  if (!usaSupabase) return problemas;
  for (const { a, t } of tudo) {
    const re = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?(\w+)"?/gi;
    let m;
    while ((m = re.exec(t))) {
      const tabela = m[1].toLowerCase();
      if (comRls.has(tabela)) continue;
      const linha = linhaDoIndice(t, m.index);
      problemas.push(problema({ nivel: 'grave', area: 'seguranca', regra: 'supabase-rls', titulo: `Tabela "${m[1]}" sem RLS no Supabase`, onde: `${a}:${linha}`,
        detalhe: 'Sem Row Level Security, qualquer pessoa com a chave anon (que vai dentro do app) lê e altera essa tabela inteira.',
        sugestao: `Adicione "alter table ${m[1]} enable row level security;" e crie as policies de quem pode ver e mudar cada linha.`, trecho: trechoDe(t, linha, { arquivo: a, depois: 1 }) }));
    }
  }
  return problemas;
}

async function testarSeguranca(raiz, { log = () => {}, auditoria = true } = {}) {
  const arquivos = listarArquivos(raiz);
  log(`Procurando senhas e chaves em ${arquivos.length} arquivos…`);
  const problemas = [...procurarSegredos(raiz, arquivos)];
  log(problemas.length ? `${problemas.length} segredo(s) no código` : 'Nenhuma senha ou chave à vista', problemas.length ? 'erro' : 'ok');
  problemas.push(...await envNoGit(raiz, arquivos));
  problemas.push(...padroes(raiz, arquivos));
  problemas.push(...supabaseSemRls(raiz, arquivos));
  const pulados = [];
  if (auditoria) {
    const r = await auditar(raiz, log);
    if (r.pulou) { pulados.push(r.pulou); log(`Pulado: ${r.pulou}`, 'aviso'); }
    if (r.problemas) problemas.push(...r.problemas);
  }
  return { problemas, pulados };
}

module.exports = { testarSeguranca, procurarSegredos, papelDoJwt, mascararLinha, supabaseSemRls, padroes };
