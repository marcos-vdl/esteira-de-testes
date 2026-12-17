// Relatório em HTML, num arquivo só (prints embutidos), para mandar para alguém ou virar PDF.
const fs = require('fs');

const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NOMES_AREA = { codigo: 'Código', seguranca: 'Segurança', api: 'API', tenant: 'Multi-tenant', estresse: 'Estresse', site: 'Site e telas' };
const NOMES_NIVEL = { grave: 'Grave', medio: 'Médio', leve: 'Leve' };
const corNota = (n) => (n >= 80 ? '#1e7b34' : n >= 50 ? '#9a6a00' : '#b3261e');

function dataBr(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function gerarHtml(rel, { caminhoPrint } = {}) {
  const c = rel.contagem;
  const areas = Object.entries(rel.areas).map(([a, n]) => `<div class="area"><div class="an">${esc(NOMES_AREA[a] || a)}</div><div class="av" style="color:${corNota(n)}">${n}<small>/100</small></div></div>`).join('');
  const problemas = rel.problemas.map((p, i) => `
<section class="p ${p.nivel}">
  <h3><span class="tag ${p.nivel}">${NOMES_NIVEL[p.nivel]}</span> ${i + 1}. ${esc(p.titulo)}</h3>
  <div class="onde">${esc(NOMES_AREA[p.area])} · <code>${esc(p.onde)}</code>${p.estado !== 'aberto' ? ` · <strong>${p.estado === 'resolvido' ? 'resolvido' : 'ignorado'}</strong>` : ''}</div>
  ${p.detalhe ? `<p>${esc(p.detalhe).replace(/\n/g, '<br>')}</p>` : ''}
  ${p.trecho ? `<pre>${p.trecho.arquivo ? `<span class="arq">${esc(p.trecho.arquivo)}</span>\n` : ''}${p.trecho.linhas.map(l => `<span class="${l.marcada ? 'm' : ''}">${String(l.n).padStart(4)} │ ${esc(l.texto)}</span>`).join('\n')}</pre>` : ''}
  ${p.sugestaoIa ? `<p class="dica"><strong>Como corrigir (Gemini):</strong> ${esc(p.sugestaoIa)}</p>` : p.sugestao ? `<p class="dica"><strong>Como corrigir:</strong> ${esc(p.sugestao)}</p>` : ''}
</section>`).join('');

  let estresse = '';
  if (rel.estresse) {
    const e = rel.estresse;
    const max = Math.max(1, ...e.segundos.map(s => s.ok + s.erro));
    const barras = e.segundos.map((s, i) => {
      const x = 40 + i * (600 / Math.max(1, e.segundos.length));
      const w = Math.max(2, 600 / Math.max(1, e.segundos.length) - 2);
      const hOk = (s.ok / max) * 150; const hEr = (s.erro / max) * 150;
      return `<rect x="${x.toFixed(1)}" y="${(170 - hOk).toFixed(1)}" width="${w.toFixed(1)}" height="${hOk.toFixed(1)}" fill="#3a9a4a"/>${hEr ? `<rect x="${x.toFixed(1)}" y="${(170 - hOk - hEr).toFixed(1)}" width="${w.toFixed(1)}" height="${hEr.toFixed(1)}" fill="#c0392b"/>` : ''}`;
    }).join('');
    estresse = `<h2>Estresse</h2>
<p>${e.quebra && e.quebra.desdeInicio ? '<strong>A rota falhou desde o começo do estresse</strong> (não é limite de carga).' : e.quebra ? `<strong>Aguenta ${e.quebra.usuarios} usuários ao mesmo tempo.</strong> Depois disso, ${e.quebra.motivo === 'erros' ? `${String(e.quebra.pctErro).replace('.', ',')}% das chamadas deram erro` : 'a resposta ficou lenta demais'}.` : `<strong>Aguentou os ${e.usuarios} usuários sem passar do limite.</strong>`}
${esc(e.metodo)} ${esc(e.url)} · ${e.total.toLocaleString('pt-BR')} chamadas · ${e.rpsPico}/s no pico · mediana ${e.p50} ms · p95 ${e.p95} ms · ${String(e.pctErro).replace('.', ',')}% de erro</p>
<svg viewBox="0 0 660 190" width="100%" role="img" aria-label="Chamadas por segundo"><line x1="40" y1="170" x2="640" y2="170" stroke="#999"/>${barras}<text x="40" y="186" font-size="11" fill="#555">0 s</text><text x="640" y="186" font-size="11" fill="#555" text-anchor="end">${e.segundos.length} s</text></svg>
<p class="leg"><span style="color:#3a9a4a">■</span> respondeu certo <span style="color:#c0392b">■</span> erro</p>`;
  }

  let site = '';
  if (rel.site) {
    const n = rel.site.notas;
    const prints = (rel.site.prints || []).map(p => {
      let src = '';
      try { if (caminhoPrint) src = 'data:image/png;base64,' + fs.readFileSync(caminhoPrint(p.arquivo)).toString('base64'); } catch { /* sem print */ }
      return src ? `<figure class="${p.tipo}"><img src="${src}" alt="Print de ${esc(p.pagina)} no ${esc(p.tipo)}"><figcaption>${esc(p.pagina)} · ${esc(p.tipo)}</figcaption></figure>` : '';
    }).join('');
    site = `<h2>Site e telas</h2>
<div class="areas">${[['Velocidade', n.velocidade], ['Acessibilidade', n.acessibilidade], ['Boas práticas', n.boasPraticas], ['SEO', n.seo]].filter(x => x[1] !== null).map(([t, v]) => `<div class="area"><div class="an">${t}</div><div class="av" style="color:${corNota(v)}">${v}</div></div>`).join('')}</div>
<div class="prints">${prints}</div>`;
  }

  const cmp = rel.comparacao ? `<p class="cmp">Comparado com ${dataBr(rel.comparacao.anteriorEm)}: ${rel.comparacao.totalResolvidos} resolvido(s), ${rel.comparacao.totalNovos} novo(s). Nota ${rel.comparacao.notaAntes ?? '—'} → ${rel.notaGeral ?? '—'}.</p>` : '';

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Relatório · ${esc(rel.projeto.nome)} · ${dataBr(rel.criadoEm)}</title>
<style>
body{font-family:Tahoma,Segoe UI,Arial,sans-serif;color:#1a1a1a;max-width:960px;margin:0 auto;padding:28px;line-height:1.5;font-size:14px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:32px 0 10px;border-bottom:2px solid #0a246a;padding-bottom:4px;color:#0a246a}
.sub{color:#555;margin:0 0 16px}.resumo{font-size:16px;margin:12px 0}
.areas{display:flex;flex-wrap:wrap;gap:10px;margin:10px 0}.area{border:1px solid #c9c9c9;border-radius:6px;padding:8px 14px;min-width:110px}
.an{font-size:12px;color:#444}.av{font-size:26px;font-weight:700}.av small{font-size:12px;color:#666;font-weight:400}
.p{border:1px solid #d6d6d6;border-left:5px solid #999;border-radius:4px;padding:10px 14px;margin:10px 0;break-inside:avoid}
.p.grave{border-left-color:#c0392b}.p.medio{border-left-color:#d68910}.p h3{font-size:15px;margin:0 0 4px}
.tag{display:inline-block;font-size:11px;padding:1px 7px;border-radius:9px;color:#fff;background:#777;vertical-align:2px}.tag.grave{background:#c0392b}.tag.medio{background:#b9770e}
.onde{font-size:12px;color:#555}code{font-family:Consolas,monospace;font-size:12px}
pre{background:#f4f4f4;border:1px solid #ddd;padding:8px 10px;font-size:12px;overflow-x:auto;font-family:Consolas,monospace}pre .m{background:#fde2e1;display:inline-block;width:100%}pre .arq{color:#666}
.dica{background:#eef4ff;border:1px solid #c7d7f5;padding:8px 10px;border-radius:4px}
.prints{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}.prints figure{margin:0}.prints img{border:1px solid #bbb;max-width:100%}.prints .celular img{width:180px}.prints .computador img{width:420px}
figcaption{font-size:11px;color:#555}.leg{font-size:12px;color:#555}.cmp{background:#f6f6f0;border:1px solid #ddd;padding:8px 10px}
footer{margin-top:40px;font-size:11px;color:#777;border-top:1px solid #ddd;padding-top:8px}
@media print{body{padding:0}.p{page-break-inside:avoid}}
</style></head><body>
<h1>${esc(rel.projeto.nome)}</h1>
<p class="sub">Relatório da Esteira de Testes · ${dataBr(rel.criadoEm)} · ${Math.round(rel.duracaoMs / 1000)} s${rel.parado ? ' · parado antes do fim' : ''}</p>
<p class="resumo"><strong>${c.grave + c.medio + c.leve} problemas</strong>: ${c.grave} grave(s), ${c.medio} médio(s), ${c.leve} leve(s).${rel.notaGeral !== null ? ` Nota geral: <strong style="color:${corNota(rel.notaGeral)}">${rel.notaGeral}</strong>/100.` : ''}</p>
${cmp}
<div class="areas">${areas}</div>
<h2>Problemas</h2>
${problemas || '<p>Nenhum problema encontrado.</p>'}
${estresse}
${site}
<footer>Gerado pela Esteira de Testes · por Marcos Dutra</footer>
</body></html>`;
}

module.exports = { gerarHtml, dataBr };
