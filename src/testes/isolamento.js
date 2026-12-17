// Multi-tenant: confere se os dados de uma empresa (tenant) ficam mesmo separados dos de outra.
// Usa duas contas de empresas diferentes (A e B) e compara o que cada uma consegue ver.
//  - Pela API do sistema: listagens e abrir registro por id.
//  - Direto no Supabase: cada tabela, com a conta A, com a conta B e sem login.
// Só faz leituras (GET). Nada é criado, alterado ou apagado.
const { problema, listarArquivos, lerTexto } = require('../util');
const { chamar, juntarUrl, concreto } = require('./api');

const COLUNA_TENANT = /^(tenant|empresa|estabelecimento|organizacao|organization|org|company|loja|conta|account|workspace|clinica|unidade|filial)_?id$/i;
const DADO_PESSOAL = /^(email|e_mail|telefone|phone|celular|cpf|cnpj|documento|endereco|address|nascimento|senha|password)$/i;
const MAX_TABELAS = 40;

// Linhas de uma resposta: array direto ou dentro de data/items/results/rows.
function linhasDe(json) {
  if (Array.isArray(json)) return json.filter(x => x && typeof x === 'object');
  if (json && typeof json === 'object') {
    for (const k of ['data', 'items', 'results', 'rows', 'registros', 'lista', 'content']) if (Array.isArray(json[k])) return json[k].filter(x => x && typeof x === 'object');
  }
  return [];
}
const idDe = (l) => l.id ?? l.uuid ?? l._id ?? null;
function colunaTenant(linhas) {
  const chaves = new Set(linhas.slice(0, 20).flatMap(l => Object.keys(l)));
  return [...chaves].find(k => COLUNA_TENANT.test(k.replace(/([a-z])([A-Z])/g, '$1_$2'))) || null;
}
const valores = (linhas, col) => new Set(linhas.map(l => l[col]).filter(v => v !== null && v !== undefined).map(String));
const comum = (a, b) => [...a].filter(x => b.has(x));

// ---------------- Pela API do sistema ----------------

async function tokenDaConta(conta, cfg, nome, log) {
  if (conta.token) return /^(Bearer|Basic|Token)\s/i.test(conta.token) ? conta.token : `Bearer ${conta.token}`;
  const caminho = (cfg.login && cfg.login.caminho) || '';
  if (!caminho || (!conta.email && !conta.corpo)) return '';
  let corpo = conta.corpo;
  if (!corpo) corpo = { email: conta.email, senha: conta.senha, password: conta.senha };
  const r = await chamar({ metodo: 'POST', url: juntarUrl(cfg.base, caminho), corpo, cabecalhos: { ...(cfg.cabecalhos || {}) } });
  if (!r.ok || Math.floor(r.status / 100) !== 2) { log(`Login da conta ${nome} falhou (${r.status || r.erro})`, 'erro'); return ''; }
  const achar = (o) => {
    if (!o || typeof o !== 'object') return '';
    for (const k of ['access_token', 'accessToken', 'token', 'jwt', 'id_token']) if (typeof o[k] === 'string') return o[k];
    for (const v of Object.values(o)) { const t = achar(v); if (t) return t; }
    return '';
  };
  const t = achar(r.json);
  if (!t) log(`Login da conta ${nome} respondeu, mas sem token`, 'aviso');
  return t ? `Bearer ${t}` : '';
}

async function isolamentoApi(cfg, { log, parar }) {
  const problemas = [];
  const t = cfg.tenant || {};
  const tokenA = await tokenDaConta(t.contaA || {}, cfg, 'A', log);
  const tokenB = await tokenDaConta(t.contaB || {}, cfg, 'B', log);
  if (!tokenA || !tokenB) return { problemas, pulou: 'faltam as duas contas (token ou login) para comparar' };
  log('Contas A e B prontas. Comparando o que cada uma vê…', 'ok');
  const cab = (token) => ({ Accept: 'application/json', ...(cfg.cabecalhos || {}), Authorization: token });
  const gets = (cfg.rotas || []).filter(r => String(r.metodo || 'GET').toUpperCase() === 'GET' && r.caminho);
  const listas = gets.filter(r => !/[:{]/.test(r.caminho));
  const detalhes = gets.filter(r => /[:{]/.test(r.caminho));
  const idsPorLista = new Map();
  let comparadas = 0;

  for (const rota of listas) {
    if (parar()) break;
    const url = juntarUrl(cfg.base, rota.caminho);
    const [a, b] = await Promise.all([chamar({ url, cabecalhos: cab(tokenA) }), chamar({ url, cabecalhos: cab(tokenB) })]);
    if (!a.ok || !b.ok || Math.floor(a.status / 100) !== 2 || Math.floor(b.status / 100) !== 2) continue;
    const la = linhasDe(a.json); const lb = linhasDe(b.json);
    if (!la.length && !lb.length) continue;
    comparadas++;
    idsPorLista.set(rota.caminho, la.map(idDe).filter(x => x !== null));
    const col = colunaTenant([...la, ...lb]);
    const onde = `GET ${rota.caminho}`;
    if (col) {
      const iguais = comum(valores(la, col), valores(lb, col));
      if (iguais.length) {
        log(`${onde}: as duas contas veem dados de ${col}=${iguais[0]}`, 'erro');
        problemas.push(problema({ nivel: 'grave', area: 'tenant', regra: 'lista-cruzada', titulo: `${onde}: a empresa B vê dados da empresa A`, onde,
          detalhe: `As contas A e B receberam linhas com o mesmo ${col} (${iguais.slice(0, 3).join(', ')}). Se as contas são de empresas diferentes, uma está vendo os dados da outra.`,
          sugestao: `Filtre a consulta pela empresa de quem está logado (where ${col} = empresa do usuário), pegando a empresa do token e nunca de um parâmetro que o usuário manda.` }));
      } else log(`${onde}: separado (${col})`, 'ok');
    } else {
      const ia = new Set(la.map(idDe).filter(x => x !== null).map(String));
      const ib = new Set(lb.map(idDe).filter(x => x !== null).map(String));
      const iguais = comum(ia, ib);
      if (iguais.length && iguais.length === ia.size && ia.size === ib.size) {
        log(`${onde}: lista igual para as duas contas`, 'aviso');
        problemas.push(problema({ nivel: rota.comToken ? 'medio' : 'leve', area: 'tenant', regra: 'lista-igual', titulo: `${onde}: devolve a mesma lista para as duas empresas`, onde,
          detalhe: `As ${ia.size} linhas são as mesmas para A e B. Se for um dado público (catálogo, cidades), tudo bem. Se for dado da empresa, não está separado.`,
          sugestao: 'Se esse dado é de cada empresa, filtre pela empresa do usuário logado.' }));
      } else if (iguais.length) {
        log(`${onde}: ${iguais.length} registro(s) em comum`, 'erro');
        problemas.push(problema({ nivel: 'grave', area: 'tenant', regra: 'lista-cruzada', titulo: `${onde}: ${iguais.length} registro(s) aparecem para as duas empresas`, onde,
          detalhe: `Os ids ${iguais.slice(0, 5).join(', ')} aparecem tanto para a conta A quanto para a B, mas o resto da lista é diferente: sinal de que parte dos dados vaza entre empresas.`,
          sugestao: 'Confira o filtro por empresa dessa consulta.' }));
      } else log(`${onde}: separado`, 'ok');
    }
  }

  // Abrir pelo id um registro que é da empresa A, logado como B.
  for (const rota of detalhes) {
    if (parar()) break;
    const pai = rota.caminho.replace(/\/(:\w+|\{\w+\})(\/.*)?$/, '');
    const ids = idsPorLista.get(pai) || [...idsPorLista.values()].find(l => l.length) || [];
    if (!ids.length) continue;
    comparadas++;
    let achou = null;
    for (const id of ids.slice(0, 3)) {
      const url = juntarUrl(cfg.base, concreto(rota.caminho, String(id)));
      const rA = await chamar({ url, cabecalhos: cab(tokenA) });
      if (!rA.ok || Math.floor(rA.status / 100) !== 2) continue; // nem A abre: id não serve
      const rB = await chamar({ url, cabecalhos: cab(tokenB) });
      if (rB.ok && Math.floor(rB.status / 100) === 2 && String(rB.texto).includes(String(id))) { achou = { id, status: rB.status }; break; }
    }
    const onde = `GET ${rota.caminho}`;
    if (achou) {
      log(`${onde}: a conta B abriu o registro ${achou.id} da conta A`, 'erro');
      problemas.push(problema({ nivel: 'grave', area: 'tenant', regra: 'id-cruzado', titulo: `${onde}: a empresa B abre registros da empresa A pelo id`, onde,
        detalhe: `Logado como B, pedi o registro ${achou.id}, que é da empresa A, e a API entregou (${achou.status}). Basta trocar o número no endereço para ver dados de outra empresa.`,
        sugestao: 'Ao buscar pelo id, confira também a empresa: where id = :id and empresa_id = empresa do usuário. Se não for dele, responda 404.' }));
    } else log(`${onde}: B não abre registros de A`, 'ok');
  }
  if (!comparadas) return { problemas, pulou: 'nenhuma rota GET devolveu uma lista para comparar' };
  return { problemas };
}

// ---------------- Direto no Supabase ----------------

async function loginSupabase(base, anon, conta, nome, log) {
  if (conta.token) return conta.token.replace(/^Bearer\s+/i, '');
  if (!conta.email || !conta.senha) return '';
  const r = await chamar({ metodo: 'POST', url: `${base}/auth/v1/token?grant_type=password`, cabecalhos: { apikey: anon }, corpo: { email: conta.email, password: conta.senha } });
  if (!r.ok || r.status !== 200 || !r.json || !r.json.access_token) { log(`Login da conta ${nome} no Supabase falhou (${r.status || r.erro}${r.json && r.json.error_description ? ': ' + r.json.error_description : ''})`, 'erro'); return ''; }
  return r.json.access_token;
}

function tabelasDoSql(pasta) {
  if (!pasta) return [];
  const nomes = new Set();
  for (const a of listarArquivos(pasta).filter(x => /\.sql$/i.test(x))) {
    const t = lerTexto(pasta, a, 2 * 1024 * 1024) || '';
    for (const m of t.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?(\w+)"?/gi)) nomes.add(m[1]);
  }
  return [...nomes];
}

async function isolamentoSupabase(cfg, { log, parar, pasta }) {
  const problemas = [];
  const t = cfg.tenant || {};
  const base = String(t.supabaseUrl || '').replace(/\/+$/, '');
  const anon = String(t.supabaseAnon || '').trim();
  if (!base || !anon) return { problemas, pulou: 'falta o endereço do Supabase ou a chave anon' };
  const tokenA = await loginSupabase(base, anon, t.contaA || {}, 'A', log);
  const tokenB = await loginSupabase(base, anon, t.contaB || {}, 'B', log);
  if (!tokenA || !tokenB) return { problemas, pulou: 'não consegui entrar com as duas contas no Supabase' };
  log('Contas A e B entraram no Supabase', 'ok');

  // Tabelas: pela descrição da API do Supabase (PostgREST) ou pelos .sql do projeto.
  let tabelas = [];
  const raiz = await chamar({ url: `${base}/rest/v1/`, cabecalhos: { apikey: anon, Authorization: `Bearer ${anon}`, Accept: 'application/openapi+json' } });
  if (raiz.ok && raiz.status === 200) {
    try {
      const doc = raiz.json || JSON.parse(raiz.texto);
      tabelas = Object.keys(doc.definitions || {}).length ? Object.keys(doc.definitions) : Object.keys(doc.paths || {}).map(p => p.replace(/^\//, '')).filter(p => p && !p.startsWith('rpc/'));
    } catch { /* usa o SQL */ }
  }
  if (!tabelas.length) tabelas = tabelasDoSql(pasta);
  tabelas = tabelas.filter(x => /^\w+$/.test(x)).slice(0, MAX_TABELAS);
  if (!tabelas.length) return { problemas, pulou: 'não achei as tabelas (nem pela API do Supabase, nem nos arquivos .sql)' };
  log(`Conferindo ${tabelas.length} tabela(s)…`);

  const ler = (tabela, token) => chamar({ url: `${base}/rest/v1/${encodeURIComponent(tabela)}?select=*&limit=500`, cabecalhos: { apikey: anon, Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  for (const tabela of tabelas) {
    if (parar()) break;
    const [a, b, sem] = await Promise.all([ler(tabela, tokenA), ler(tabela, tokenB), ler(tabela, anon)]);
    const la = a.ok && a.status === 200 ? linhasDe(a.json) : [];
    const lb = b.ok && b.status === 200 ? linhasDe(b.json) : [];
    const ls = sem.ok && sem.status === 200 ? linhasDe(sem.json) : [];
    const todas = [...la, ...lb, ...ls];
    const col = colunaTenant(todas);
    const pessoais = [...new Set(todas.slice(0, 20).flatMap(l => Object.keys(l)))].filter(k => DADO_PESSOAL.test(k));
    let ok = true;

    if (ls.length) {
      ok = false;
      const grave = pessoais.length > 0;
      problemas.push(problema({ nivel: grave ? 'grave' : 'medio', area: 'tenant', regra: 'supabase-sem-login', titulo: `Tabela "${tabela}" pode ser lida sem login (${ls.length}${ls.length === 500 ? '+' : ''} linhas)`, onde: `supabase: ${tabela}`,
        detalhe: grave ? `Qualquer pessoa com a chave anon (que vai dentro do app) lê essa tabela, inclusive ${pessoais.join(', ')}.` : 'Qualquer pessoa com a chave anon (que vai dentro do app) lê essa tabela. Se for catálogo público (serviços, horários), tudo bem. Se for dado de cliente, é vazamento.',
        sugestao: `Revise a policy de select de "${tabela}": troque "using (true)" por uma regra com auth.uid() ou com a empresa do usuário.` }));
    }
    // Tabela que abre sem login é pública de propósito (ou já foi apontada acima): não compara empresas.
    if (col && la.length && lb.length && !ls.length) {
      const iguais = comum(valores(la, col), valores(lb, col));
      if (iguais.length) {
        ok = false;
        problemas.push(problema({ nivel: 'grave', area: 'tenant', regra: 'supabase-cruzado', titulo: `Tabela "${tabela}": as duas empresas veem dados com o mesmo ${col}`, onde: `supabase: ${tabela}`,
          detalhe: `A conta A e a conta B leram linhas com ${col} = ${iguais.slice(0, 3).join(', ')}. Se as contas são de empresas diferentes, uma está vendo a outra.${ls.length ? '' : ' (Sem login a tabela não abre, então o problema está na policy de quem está logado.)'}`,
          sugestao: `Na policy de select, limite às empresas do usuário: using (${col} in (select ${col} from membros where user_id = auth.uid())).` }));
      }
    } else if (!col && la.length && lb.length && !ls.length) {
      const ia = new Set(la.map(idDe).filter(x => x !== null).map(String));
      const iguais = comum(ia, new Set(lb.map(idDe).filter(x => x !== null).map(String)));
      if (iguais.length && iguais.length < ia.size) {
        ok = false;
        problemas.push(problema({ nivel: 'medio', area: 'tenant', regra: 'supabase-comum', titulo: `Tabela "${tabela}": ${iguais.length} linha(s) aparecem para as duas contas`, onde: `supabase: ${tabela}`,
          detalhe: 'A tabela não tem coluna de empresa, então não dá para ter certeza. Confira se essas linhas deviam ser vistas pelas duas contas.' }));
      }
    }
    log(`${tabela}: A ${la.length} · B ${lb.length} · sem login ${ls.length}${col ? ` · separa por ${col}` : ''}`, ok ? 'ok' : 'erro');
  }
  return { problemas, tabelas: tabelas.length };
}

async function testarIsolamento(cfg, { log = () => {}, parar = () => false, pasta = '' } = {}) {
  const modo = (cfg.tenant || {}).modo === 'supabase' ? 'supabase' : 'api';
  if (modo === 'supabase') return isolamentoSupabase(cfg, { log, parar, pasta });
  if (!cfg.base) return { problemas: [], pulou: 'sem endereço da API' };
  return isolamentoApi(cfg, { log, parar });
}

module.exports = { testarIsolamento, linhasDe, colunaTenant };
