// Teste do site: abre cada página num navegador de verdade (o do próprio app),
// no computador e no celular. Mede velocidade, acessibilidade, boas práticas e SEO,
// tira prints e confere links quebrados.
//
// O navegador vem de fora (veja navegador.js no app Electron):
//   navegador.abrir(url, { largura, altura, celular }) -> {
//     status, erro, console: [{ nivel, texto }], falhas: [{ url, status, erro }], tempoMs,
//     avaliar(js) -> valor, print() -> Buffer PNG, fechar()
//   }
const { problema } = require('../util');

// Roda dentro da página. Não pode usar nada de fora (vai como texto).
function auditoriaNaPagina() {
  const nomeDe = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || (el.getAttribute('aria-labelledby') && Array.from(el.getAttribute('aria-labelledby').split(/\s+/)).map(id => (document.getElementById(id) || {}).textContent || '').join(' ')) || el.textContent || (el.querySelector('img[alt]') && el.querySelector('img[alt]').alt) || el.value || '').trim();
  const visivel = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
  const curto = (el) => el.outerHTML.replace(/\s+/g, ' ').slice(0, 140);
  const rgb = (c) => { const m = String(c).match(/rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/); return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : null; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const fundoDe = (el) => { let e = el; while (e) { const s = getComputedStyle(e); if (s.backgroundImage && s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c && c[3] > 0.9) return c; e = e.parentElement; } return [255, 255, 255, 1]; };
  const hex = (c) => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

  const imgsSemAlt = Array.from(document.images).filter(i => visivel(i) && !i.hasAttribute('alt') && i.getAttribute('role') !== 'presentation').map(i => i.currentSrc || i.src).slice(0, 20);
  const botoesSemNome = Array.from(document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"]')).filter(b => visivel(b) && !nomeDe(b)).map(curto).slice(0, 20);
  const linksSemNome = Array.from(document.querySelectorAll('a[href]')).filter(a => visivel(a) && !nomeDe(a)).map(curto).slice(0, 20);
  const camposSemRotulo = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="button"]):not([type="submit"]), select, textarea')).filter(c => {
    if (!visivel(c)) return false;
    if (c.getAttribute('aria-label') || c.getAttribute('aria-labelledby') || c.getAttribute('title')) return false;
    if (c.id && document.querySelector(`label[for="${CSS.escape(c.id)}"]`)) return false;
    return !c.closest('label');
  }).map(curto).slice(0, 20);

  const contraste = [];
  const vistos = new Set();
  const andar = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  let n;
  let conferidos = 0;
  while ((n = andar.nextNode()) && conferidos < 500) {
    const texto = n.textContent.trim();
    const el = n.parentElement;
    if (!texto || !el || vistos.has(el) || !visivel(el)) continue;
    vistos.add(el);
    conferidos++;
    const s = getComputedStyle(el);
    const cor = rgb(s.color);
    const fundo = fundoDe(el);
    if (!cor || !fundo) continue;
    const a = cor[3];
    const real = [0, 1, 2].map(i => cor[i] * a + fundo[i] * (1 - a));
    const l1 = lum(real); const l2 = lum(fundo);
    const razao = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const tam = parseFloat(s.fontSize);
    const grande = tam >= 24 || (tam >= 18.66 && Number(s.fontWeight) >= 700);
    if (razao < (grande ? 3 : 4.5)) contraste.push({ texto: texto.slice(0, 60), razao: Math.round(razao * 10) / 10, cor: hex(real), fundo: hex(fundo), minimo: grande ? 3 : 4.5 });
  }

  const nav = performance.getEntriesByType('navigation')[0];
  const recursos = performance.getEntriesByType('resource').map(r => ({ url: r.name, tamanho: r.transferSize || r.encodedBodySize || 0, tipo: r.initiatorType }));
  const peso = recursos.reduce((s, r) => s + r.tamanho, 0) + ((nav && nav.transferSize) || 0);
  const imagensGrandes = recursos.filter(r => (r.tipo === 'img' || /\.(png|jpe?g|gif|webp)(\?|$)/i.test(r.url)) && r.tamanho > 400 * 1024).slice(0, 10);
  const links = Array.from(new Set(Array.from(document.querySelectorAll('a[href]')).map(a => a.href).filter(h => /^https?:/i.test(h)))).slice(0, 200);
  const meta = (nome) => { const m = document.querySelector(`meta[name="${nome}"]`); return m ? m.getAttribute('content') || '' : null; };
  return {
    titulo: document.title || '', lang: document.documentElement.getAttribute('lang') || '',
    descricao: meta('description'), viewport: meta('viewport'),
    h1: document.querySelectorAll('h1').length,
    imgsSemAlt, botoesSemNome, linksSemNome, camposSemRotulo, contraste: contraste.slice(0, 15), contrasteTotal: contraste.length,
    peso, imagensGrandes, links,
    carregarMs: nav ? Math.round(nav.loadEventEnd || nav.domComplete || 0) : 0,
    domMs: nav ? Math.round(nav.domContentLoadedEventEnd || 0) : 0,
    protocolo: location.protocol, host: location.hostname,
    passaLargura: document.documentElement.scrollWidth > window.innerWidth + 4
  };
}
const AUDITORIA = `(${auditoriaNaPagina.toString()})()`;

// Erros do Chromium em português.
const ERROS_NAVEGADOR = {
  ERR_CONNECTION_REFUSED: 'nada rodando nesse endereço (o site está ligado?)',
  ERR_NAME_NOT_RESOLVED: 'esse endereço não existe',
  ERR_CONNECTION_TIMED_OUT: 'o site não respondeu a tempo',
  ERR_TIMED_OUT: 'o site não respondeu a tempo',
  ERR_INTERNET_DISCONNECTED: 'sem internet',
  ERR_ADDRESS_UNREACHABLE: 'endereço inalcançável',
  ERR_CONNECTION_RESET: 'a conexão caiu no meio',
  ERR_SSL_PROTOCOL_ERROR: 'erro no HTTPS do site',
  ERR_CERT_AUTHORITY_INVALID: 'certificado HTTPS inválido',
  ERR_CERT_DATE_INVALID: 'certificado HTTPS vencido',
  ERR_CERT_COMMON_NAME_INVALID: 'certificado HTTPS de outro endereço'
};
const traduzir = (e) => { const c = String(e || '').match(/ERR_[A-Z_]+/); return c ? `${ERROS_NAVEGADOR[c[0]] || c[0]} (${c[0]})` : String(e || ''); };

const kb = (b) => b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.round(b / 1024)} KB`;
const caminhoDe = (u) => { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return u; } };
const limitar = (n, min = 0) => Math.max(min, Math.min(100, Math.round(n)));

// Print é bônus: se falhar, o teste segue sem ele.
async function tirarPrint(aba, log) {
  if (!aba.print) return null;
  try {
    const png = await aba.print();
    return png && png.length > 100 ? png : null;
  } catch (e) {
    log(`Não deu para tirar o print: ${e.message}`, 'aviso');
    return null;
  }
}

async function conferirLink(url) {
  try {
    let r = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(8000) });
    if (r.status === 405 || r.status === 403) r = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(8000) });
    return r.status;
  } catch { return 0; }
}

async function testarSite(entrada, { navegador, log = () => {}, parar = () => false } = {}) {
  if (!navegador) return { problemas: [], pulou: 'o teste de site só roda dentro do app (precisa do navegador)' };
  let inicio;
  try { inicio = new URL(entrada.url); } catch { return { problemas: [], pulou: 'endereço do site inválido' }; }
  const maxPaginas = Math.min(30, Math.max(1, Number(entrada.maxPaginas) || 8));
  const fila = [inicio.href];
  const visitadas = new Set();
  const paginas = [];
  const prints = [];
  const problemas = [];
  const todosLinks = new Set();
  const local = /^(localhost|127\.|0\.0\.0\.0|192\.168\.|10\.)/.test(inicio.hostname);

  while (fila.length && paginas.length < maxPaginas && !parar()) {
    const url = fila.shift().split('#')[0];
    if (visitadas.has(url)) continue;
    visitadas.add(url);
    const caminho = caminhoDe(url);
    log(`Abrindo ${caminho}…`);
    const aba = await navegador.abrir(url, { largura: 1366, altura: 820 });
    try {
      if (aba.erro || aba.status >= 400) {
        const motivo = aba.status ? `respondeu ${aba.status}` : traduzir(aba.erro);
        log(`${caminho} → ${motivo}`, 'erro');
        const primeira = paginas.length === 0;
        const foraDoAr = !aba.status && /REFUSED|NOT_RESOLVED|TIMED_OUT|UNREACHABLE|DISCONNECTED/.test(String(aba.erro));
        problemas.push(problema({
          nivel: primeira ? 'grave' : 'medio', area: 'site', regra: 'pagina',
          titulo: primeira && foraDoAr ? `O site não abriu: ${motivo}` : `A página ${caminho} não abriu: ${motivo}`,
          onde: url,
          detalhe: primeira && foraDoAr ? 'Sem o site no ar, não dá para medir velocidade, acessibilidade nem tirar os prints.' : '',
          sugestao: primeira && foraDoAr ? 'Suba o site antes de testar (Novo teste → "Passo a passo: deixar o sistema no ar") ou use o endereço do site publicado, como o da Netlify ou do GitHub Pages.' : 'Confira se o endereço está certo e se a página existe.'
        }));
        paginas.push({ caminho, status: aba.status || 0, erro: aba.status ? '' : traduzir(aba.erro) });
        if (primeira && foraDoAr) break; // sem o site no ar, não adianta continuar
        continue;
      }
      const a = await aba.avaliar(AUDITORIA);
      const pagina = { caminho, status: aba.status, titulo: a.titulo, carregarMs: a.carregarMs || aba.tempoMs, peso: a.peso, auditoria: a, console: aba.console.filter(c => c.nivel === 'erro').slice(0, 10), falhas: aba.falhas.slice(0, 10) };
      paginas.push(pagina);
      log(`${caminho}: ${(pagina.carregarMs / 1000).toFixed(1).replace('.', ',')} s, ${kb(a.peso)}, ${pagina.console.length} erro(s) no console`, pagina.console.length ? 'aviso' : 'ok');
      if (paginas.length <= 4) {
        const png = await tirarPrint(aba, log);
        if (png) prints.push({ pagina: caminho, tipo: 'computador', largura: 1366, png });
      }
      for (const l of a.links) {
        todosLinks.add(l);
        try { const u = new URL(l); if (u.origin === inicio.origin && !visitadas.has(l.split('#')[0]) && !/\.(pdf|zip|png|jpe?g|svg|webp|mp4)$/i.test(u.pathname)) fila.push(l.split('#')[0]); } catch { /* ignora */ }
      }
    } finally {
      await aba.fechar();
    }
    // No celular: print das 3 primeiras e confere se a página cabe na largura.
    if (paginas.length <= 3) {
      const cel = await navegador.abrir(url, { largura: 390, altura: 844, celular: true });
      try {
        if (!cel.erro) {
          const largura = await cel.avaliar('document.documentElement.scrollWidth > window.innerWidth + 4');
          paginas[paginas.length - 1].passaLarguraCelular = !!largura;
          const png = await tirarPrint(cel, log);
          if (png) prints.push({ pagina: caminho, tipo: 'celular', largura: 390, png });
        }
      } finally { await cel.fechar(); }
    }
  }

  // Links quebrados (internos e externos), no máximo 60.
  const paraConferir = [...todosLinks].filter(l => !visitadas.has(l.split('#')[0])).slice(0, 60);
  if (paraConferir.length && !parar()) {
    log(`Conferindo ${paraConferir.length} links…`);
    const quebrados = [];
    for (let i = 0; i < paraConferir.length; i += 8) {
      const lote = paraConferir.slice(i, i + 8);
      const st = await Promise.all(lote.map(conferirLink));
      lote.forEach((l, j) => { if (st[j] === 404 || st[j] === 410 || st[j] >= 500) quebrados.push({ l, s: st[j] }); });
    }
    for (const { l, s } of quebrados.slice(0, 15)) problemas.push(problema({ nivel: 'leve', area: 'site', regra: 'link', titulo: `Link quebrado: ${caminhoDe(l)} (${s})`, onde: l, sugestao: 'Corrija o endereço do link ou crie a página.' }));
    log(quebrados.length ? `${quebrados.length} link(s) quebrado(s)` : 'Nenhum link quebrado', quebrados.length ? 'aviso' : 'ok');
  }

  // Problemas por página e notas (0 a 100).
  const notas = { velocidade: [], acessibilidade: [], boasPraticas: [], seo: [] };
  for (const p of paginas.filter(x => x.auditoria)) {
    const a = p.auditoria;
    const onde = p.caminho;
    let v = 100;
    if (p.carregarMs > 2000) v -= Math.min(50, ((p.carregarMs - 2000) / 1000) * 12);
    if (a.peso > 5 * 1024 * 1024) v -= 30; else if (a.peso > 2 * 1024 * 1024) v -= 15;
    v -= Math.min(20, a.imagensGrandes.length * 6);
    notas.velocidade.push(limitar(v, 5));
    if (p.carregarMs > 4000) problemas.push(problema({ nivel: 'medio', area: 'site', regra: 'lento', titulo: `${onde} leva ${(p.carregarMs / 1000).toFixed(1).replace('.', ',')} s para abrir`, onde, detalhe: `A página baixa ${kb(a.peso)}.`, sugestao: 'Comprima imagens, carregue scripts com defer e veja o que dá para tirar da primeira tela.' }));
    for (const img of a.imagensGrandes.slice(0, 3)) problemas.push(problema({ nivel: 'leve', area: 'site', regra: 'imagem', titulo: `Imagem pesada: ${caminhoDe(img.url).split('/').pop()} (${kb(img.tamanho)})`, onde, sugestao: 'Converta para WebP e no tamanho em que aparece na tela.' }));

    let ac = 100;
    const grupo = (lista, nivel, titulo, detalhe, sugestao) => {
      if (!lista.length) return;
      ac -= 10 + Math.min(10, lista.length * 2);
      problemas.push(problema({ nivel, area: 'site', regra: 'acessibilidade', titulo: `${titulo}${lista.length > 1 ? ` (${lista.length})` : ''}`, onde, detalhe: `${detalhe}\n\n${lista.slice(0, 3).map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('\n')}`, sugestao }));
    };
    grupo(a.botoesSemNome, 'medio', 'Botão sem nome para leitor de tela', 'Quem usa leitor de tela ouve só "botão", sem saber o que ele faz.', 'Coloque um texto no botão ou aria-label="O que ele faz".');
    grupo(a.camposSemRotulo, 'medio', 'Campo sem rótulo', 'O campo não tem um <label> ligado a ele.', 'Use <label for="id-do-campo"> ou aria-label.');
    grupo(a.imgsSemAlt, 'leve', 'Imagem sem texto alternativo (alt)', 'Leitores de tela não sabem o que a imagem mostra.', 'Coloque alt="descrição" (ou alt="" se for só enfeite).');
    grupo(a.linksSemNome, 'leve', 'Link sem texto', 'O link não diz para onde vai.', 'Coloque texto ou aria-label no link.');
    if (a.contraste.length) {
      ac -= 10 + Math.min(10, a.contrasteTotal);
      const pior = a.contraste.reduce((m, x) => (x.razao < m.razao ? x : m));
      problemas.push(problema({ nivel: 'leve', area: 'site', regra: 'contraste', titulo: `Texto com pouco contraste (${String(pior.razao).replace('.', ',')}:1, mínimo ${String(pior.minimo).replace('.', ',')}:1)`, onde, detalhe: `"${pior.texto}" em ${pior.cor} sobre ${pior.fundo}. ${a.contrasteTotal} trecho(s) assim na página.`, sugestao: 'Escureça o texto (ou clareie o fundo) até passar de 4,5:1. Teste em webaim.org/resources/contrastchecker.' }));
    }
    if (!a.lang) ac -= 8;
    notas.acessibilidade.push(limitar(ac));

    let bp = 100;
    if (p.console.length) {
      bp -= Math.min(40, p.console.length * 10);
      problemas.push(problema({ nivel: p.console.length > 2 ? 'medio' : 'leve', area: 'site', regra: 'console', titulo: `${p.console.length} erro(s) no console em ${onde}`, onde, detalhe: p.console.slice(0, 3).map(c => c.texto.slice(0, 300)).join('\n\n'), sugestao: 'Abra o site com F12 → Console para ver o erro completo.' }));
    }
    if (p.falhas.length) {
      bp -= 10;
      problemas.push(problema({ nivel: 'leve', area: 'site', regra: 'recurso', titulo: `${p.falhas.length} arquivo(s) não carregaram em ${onde}`, onde, detalhe: p.falhas.slice(0, 5).map(f => `${f.status || f.erro} ${f.url}`).join('\n'), sugestao: 'Confira o caminho desses arquivos (imagens, scripts, fontes).' }));
    }
    if (a.protocolo === 'http:' && !local) { bp -= 15; problemas.push(problema({ nivel: 'medio', area: 'site', regra: 'https', titulo: 'Site sem HTTPS', onde, sugestao: 'Ative o HTTPS na hospedagem (Netlify e Vercel fazem de graça).' })); }
    if (p.passaLarguraCelular) { bp -= 10; problemas.push(problema({ nivel: 'medio', area: 'site', regra: 'celular', titulo: `${onde} passa da largura no celular`, onde, detalhe: 'Aparece barra de rolagem para o lado no celular.', sugestao: 'Procure elementos com largura fixa em px; use max-width: 100%.' })); }
    notas.boasPraticas.push(limitar(bp));

    let seo = 100;
    const faltas = [];
    if (!a.titulo) { seo -= 20; faltas.push('título (<title>)'); }
    if (!a.descricao) { seo -= 15; faltas.push('descrição (meta description)'); }
    if (!a.viewport) { seo -= 15; faltas.push('meta viewport (o celular mostra a página miniatura)'); }
    if (!a.lang) { seo -= 10; faltas.push('idioma (<html lang="pt-BR">)'); }
    if (a.h1 !== 1) seo -= 5;
    notas.seo.push(limitar(seo));
    if (faltas.length && p === paginas.find(x => x.auditoria)) problemas.push(problema({ nivel: !a.viewport ? 'medio' : 'leve', area: 'site', regra: 'seo', titulo: `Falta no HTML: ${faltas.join(', ')}`, onde, sugestao: 'Coloque essas tags no <head> da página.' }));
  }
  const media = (l) => (l.length ? Math.round(l.reduce((s, x) => s + x, 0) / l.length) : null);
  const resultado = {
    url: inicio.href,
    notas: { velocidade: media(notas.velocidade), acessibilidade: media(notas.acessibilidade), boasPraticas: media(notas.boasPraticas), seo: media(notas.seo) },
    paginas: paginas.map(p => ({ caminho: p.caminho, status: p.status, titulo: p.titulo, carregarMs: p.carregarMs, peso: p.peso, erro: p.erro })),
    linksConferidos: paraConferir.length
  };
  // Mesma falha repetida em várias páginas vira uma só, com as páginas juntas.
  const unidos = [];
  const porChave = new Map();
  for (const pr of problemas) {
    const chave = pr.regra === 'link' || pr.regra === 'pagina' ? pr.id : `${pr.regra}|${pr.titulo.replace(/ \(\d+\)$/, '').replace(/ em \/.*$/, '').replace(/^\/\S* /, '')}`;
    const ja = porChave.get(chave);
    if (ja) { if (!ja.onde.includes(pr.onde)) ja.onde += `, ${pr.onde}`; continue; }
    porChave.set(chave, pr);
    unidos.push(pr);
  }
  return { problemas: unidos, resultado, prints };
}

module.exports = { testarSite, AUDITORIA };
