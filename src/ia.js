// Sugestões de correção com o Gemini (opcional). Os testes e os erros não dependem disso:
// a IA só reescreve "como corrigir" para cada problema, usando o trecho de código.
// A chave fica só no computador (configuração do app) e vai direto para o Google.
const MODELO_PADRAO = 'gemini-flash-latest';
const MAX_PROBLEMAS = 15;

function urlDo(modelo) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo || MODELO_PADRAO)}:generateContent`;
}

async function perguntar({ chave, modelo, texto, json = true, tempoMs = 60000 }) {
  const r = await fetch(urlDo(modelo), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: texto }] }],
      generationConfig: { temperature: 0.2, ...(json ? { responseMimeType: 'application/json' } : {}) }
    }),
    signal: AbortSignal.timeout(tempoMs)
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (dados.error && dados.error.message) || `HTTP ${r.status}`;
    if (r.status === 400 && /API key/i.test(msg)) throw new Error('Chave do Gemini inválida.');
    if (r.status === 429) throw new Error('Limite gratuito do Gemini atingido. Tente de novo mais tarde.');
    if (r.status === 404) throw new Error(`Modelo "${modelo}" não encontrado. Troque o modelo nas Configurações.`);
    throw new Error(`Gemini: ${msg}`);
  }
  const partes = (((dados.candidates || [])[0] || {}).content || {}).parts || [];
  return partes.map(p => p.text || '').join('');
}

async function testarChave({ chave, modelo }) {
  if (!chave) throw new Error('Informe a chave.');
  const t = await perguntar({ chave, modelo, texto: 'Responda só: ok', json: false, tempoMs: 20000 });
  return { ok: true, resposta: t.trim().slice(0, 40) };
}

// Pede ao Gemini uma sugestão curta para os problemas mais graves. Devolve { id: texto }.
async function sugerir(problemas, { chave, modelo, projeto }) {
  const escolhidos = problemas.filter(p => p.nivel !== 'leve').slice(0, MAX_PROBLEMAS);
  if (!escolhidos.length) return {};
  const lista = escolhidos.map(p => ({
    id: p.id, nivel: p.nivel, area: p.area, titulo: p.titulo, onde: p.onde,
    detalhe: String(p.detalhe || '').slice(0, 600),
    codigo: p.trecho ? p.trecho.linhas.map(l => `${l.n}${l.marcada ? '>' : ' '} ${l.texto}`).join('\n').slice(0, 1200) : undefined
  }));
  const texto = [
    'Você revisa sistemas para um desenvolvedor brasileiro. Para cada problema da lista, escreva como corrigir.',
    'Regras: português do Brasil, no máximo 3 frases, direto e prático. Se ajudar, inclua um exemplo curto de código entre crases.',
    'Não repita o título. Não invente arquivos que não aparecem. Não use markdown além das crases.',
    `Projeto: ${projeto || 'não informado'}.`,
    'Responda SÓ um JSON no formato [{"id": "...", "sugestao": "..."}], um item por problema.',
    '',
    JSON.stringify(lista)
  ].join('\n');
  const resposta = await perguntar({ chave, modelo, texto });
  let itens;
  try { itens = JSON.parse(resposta.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new Error('O Gemini respondeu num formato inesperado.'); }
  const ids = new Set(escolhidos.map(p => p.id));
  const saida = {};
  for (const it of Array.isArray(itens) ? itens : []) {
    if (it && ids.has(it.id) && typeof it.sugestao === 'string') saida[it.id] = it.sugestao.trim().slice(0, 1200);
  }
  return saida;
}

module.exports = { sugerir, testarChave, MODELO_PADRAO };
