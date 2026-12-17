// Gráficos em SVG (sem bibliotecas). Recebem só números e textos já escapados.
(function () {
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => String(n).replace('.', ',');

  // Usuários ao longo do teste, conforme o cenário (igual à regra do servidor).
  function alvoDe(cenario, t, { usuarios, duracaoS, rampaS }) {
    if (cenario === 'pico') { const terco = duracaoS / 3; const base = Math.max(1, Math.round(usuarios * 0.1)); return t >= terco && t < terco * 2 ? usuarios : base; }
    if (cenario === 'resistencia') return Math.max(1, Math.round(usuarios * 0.5));
    if (!rampaS || t >= rampaS) return usuarios;
    return Math.max(1, Math.ceil((t / rampaS) * usuarios));
  }

  function curvaCarga(cfg) {
    const W = 520, H = 170, x0 = 44, y0 = 140, w = W - x0 - 14, h = 120;
    const pts = [];
    for (let i = 0; i <= 100; i++) {
      const t = (i / 100) * cfg.duracaoS;
      pts.push(`${(x0 + (i / 100) * w).toFixed(1)},${(y0 - (alvoDe(cfg.cenario, t, cfg) / cfg.usuarios) * h).toFixed(1)}`);
    }
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Usuários sobem até ${cfg.usuarios} em ${cfg.duracaoS} segundos">
<g stroke="#e3e1d5"><line x1="${x0}" y1="${y0 - h}" x2="${x0 + w}" y2="${y0 - h}"/><line x1="${x0}" y1="${y0 - h / 2}" x2="${x0 + w}" y2="${y0 - h / 2}"/><line x1="${x0}" y1="${y0}" x2="${x0 + w}" y2="${y0}" stroke="#999"/></g>
<g font-size="10" fill="#555" font-family="Tahoma, Segoe UI, sans-serif"><text x="${x0 - 6}" y="${y0 - h + 4}" text-anchor="end">${cfg.usuarios}</text><text x="${x0 - 6}" y="${y0 - h / 2 + 4}" text-anchor="end">${Math.round(cfg.usuarios / 2)}</text><text x="${x0 - 6}" y="${y0 + 4}" text-anchor="end">0</text>
<text x="${x0}" y="${y0 + 16}">0 s</text><text x="${x0 + w}" y="${y0 + 16}" text-anchor="end">${cfg.duracaoS} s</text></g>
<polyline points="${x0},${y0} ${pts.join(' ')} ${x0 + w},${y0}" fill="#316ac5" fill-opacity=".12" stroke="none"/>
<polyline points="${pts.join(' ')}" fill="none" stroke="#316ac5" stroke-width="2"/></svg>`;
  }

  // Estresse: tempo de resposta ao longo do teste, com os usuários ao fundo e a quebra marcada.
  function latencia(e) {
    const W = 560, H = 210, x0 = 54, y0 = 170, w = W - x0 - 46, h = 150;
    const seg = e.segundos.filter(s => s.ok + s.erro > 0);
    if (!seg.length) return '<div class="vazio">Sem dados.</div>';
    const n = seg.length;
    const maxU = Math.max(...seg.map(s => s.usuarios), 1);
    const maxMs = Math.max(...seg.map(s => s.p95), 100) * 1.1;
    const X = (i) => x0 + (n === 1 ? w / 2 : (i / (n - 1)) * w);
    const Y = (ms) => y0 - (ms / maxMs) * h;
    const YU = (u) => y0 - (u / maxU) * h;
    const linha = (k) => seg.map((s, i) => `${X(i).toFixed(1)},${Y(s[k]).toFixed(1)}`).join(' ');
    const usuarios = seg.map((s, i) => `${X(i).toFixed(1)},${YU(s.usuarios).toFixed(1)}`).join(' ');
    const q = e.quebra;
    const iq = q ? Math.max(0, seg.findIndex(s => s.t >= q.segundo)) : -1;
    const xq = iq >= 0 ? X(iq) : 0;
    const perto = xq > x0 + w * 0.6;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Tempo de resposta ao longo do teste" font-family="Tahoma, Segoe UI, sans-serif">
<g stroke="#e3e1d5"><line x1="${x0}" y1="${y0 - h}" x2="${x0 + w}" y2="${y0 - h}"/><line x1="${x0}" y1="${y0 - h / 2}" x2="${x0 + w}" y2="${y0 - h / 2}"/><line x1="${x0}" y1="${y0}" x2="${x0 + w}" y2="${y0}" stroke="#999"/></g>
<polyline points="${x0},${y0} ${usuarios} ${X(n - 1).toFixed(1)},${y0}" fill="#9cbcf0" fill-opacity=".25" stroke="none"/>
${q ? `<line x1="${xq.toFixed(1)}" y1="${y0 - h}" x2="${xq.toFixed(1)}" y2="${y0}" stroke="#c0392b" stroke-dasharray="3 3"/><text x="${(perto ? xq - 5 : xq + 5).toFixed(1)}" y="${y0 - h + 12}" text-anchor="${perto ? 'end' : 'start'}" font-size="11" font-weight="700" fill="#c0392b">Quebra · ${q.usuarios} usuários</text>` : ''}
<g font-size="10" fill="#555"><text x="${x0 - 6}" y="${y0 - h + 4}" text-anchor="end">${Math.round(maxMs)} ms</text><text x="${x0 - 6}" y="${y0 + 4}" text-anchor="end">0</text>
<text x="${x0 + w + 6}" y="${y0 - h + 4}" fill="#4a6fb5">${maxU} us.</text><text x="${x0}" y="${y0 + 16}">0 s</text><text x="${x0 + w}" y="${y0 + 16}" text-anchor="end">${seg[n - 1].t} s</text></g>
<polyline points="${linha('p50')}" fill="none" stroke="#7aa7e6" stroke-width="1.5" stroke-dasharray="4 3"/>
<polyline points="${linha('p95')}" fill="none" stroke="#0a246a" stroke-width="2"/></svg>
<div class="dica"><span style="color:#0a246a">━</span> p95 (95% respondem abaixo) &nbsp; <span style="color:#7aa7e6">┅</span> mediana &nbsp; <span style="color:#9cbcf0">■</span> usuários</div>`;
  }

  // Estresse: chamadas por segundo, certas e com erro.
  function barras(e) {
    const W = 560, H = 200, x0 = 44, y0 = 165, w = W - x0 - 10, h = 145;
    const seg = e.segundos;
    if (!seg.length) return '<div class="vazio">Sem dados.</div>';
    const max = Math.max(...seg.map(s => s.ok + s.erro), 1);
    const lw = w / seg.length;
    const b = seg.map((s, i) => {
      const x = x0 + i * lw; const ho = (s.ok / max) * h; const he = (s.erro / max) * h; const bw = Math.max(1, lw - 1.5);
      return `<rect x="${x.toFixed(1)}" y="${(y0 - ho).toFixed(1)}" width="${bw.toFixed(1)}" height="${ho.toFixed(1)}" fill="#36b31f"/>${he > 0 ? `<rect x="${x.toFixed(1)}" y="${(y0 - ho - he).toFixed(1)}" width="${bw.toFixed(1)}" height="${he.toFixed(1)}" fill="#c0392b"/>` : ''}`;
    }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Chamadas por segundo, certas e com erro" font-family="Tahoma, Segoe UI, sans-serif">
<line x1="${x0}" y1="${y0}" x2="${x0 + w}" y2="${y0}" stroke="#999"/><line x1="${x0}" y1="${y0 - h}" x2="${x0 + w}" y2="${y0 - h}" stroke="#e3e1d5"/>
<g font-size="10" fill="#555" font-family="Tahoma, Segoe UI, sans-serif"><text x="${x0 - 6}" y="${y0 - h + 4}" text-anchor="end">${max}/s</text><text x="${x0 - 6}" y="${y0 + 4}" text-anchor="end">0</text><text x="${x0}" y="${y0 + 15}">0 s</text><text x="${x0 + w}" y="${y0 + 15}" text-anchor="end">${seg.length} s</text></g>
${b}</svg><div class="dica"><span style="color:#36b31f">■</span> respondeu certo &nbsp; <span style="color:#c0392b">■</span> erro</div>`;
  }

  function corNota(n) { return n >= 90 ? '#1e7b34' : n >= 50 ? '#9a6a00' : '#c00000'; }

  function anel(nota, nome) {
    if (nota === null || nota === undefined) return '';
    const r = 30, c = 2 * Math.PI * r, d = (c * nota) / 100, cor = corNota(nota);
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px;min-width:96px"><svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label="${esc(nome)}: ${nota} de 100"><circle cx="38" cy="38" r="${r}" fill="none" stroke="#e3e1d5" stroke-width="7"/><circle cx="38" cy="38" r="${r}" fill="none" stroke="${cor}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${d.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 38 38)"/><text x="38" y="44" text-anchor="middle" font-family="Tahoma, Segoe UI, sans-serif" font-size="18" font-weight="700" fill="${cor}">${nota}</text></svg><span>${esc(nome)}</span></div>`;
  }

  // Evolução de um projeto: graves por rodada (barras) e a nota embaixo.
  function evolucao(lista) {
    const itens = lista.slice(0, 8).reverse();
    if (itens.length < 2) return '<div class="dica" style="padding:8px">Rode a esteira mais vezes neste projeto para ver a evolução.</div>';
    const W = 420, H = 170, x0 = 20, base = 120, h = 90;
    const max = Math.max(1, ...itens.map(i => (i.contagem || {}).grave || 0));
    const passo = (W - x0 * 2) / itens.length;
    const g = itens.map((it, k) => {
      const v = (it.contagem || {}).grave || 0; const bh = (v / max) * h; const x = x0 + k * passo + passo * 0.25; const bw = passo * 0.5;
      const d = new Date(it.criadoEm);
      return `<rect x="${x.toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, bh).toFixed(1)}" fill="#c0392b" fill-opacity=".85"/><text x="${(x + bw / 2).toFixed(1)}" y="${(base - bh - 4).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#c00000">${v}</text><text x="${(x + bw / 2).toFixed(1)}" y="${base + 14}" text-anchor="middle" font-size="10" fill="#555">${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}</text><text x="${(x + bw / 2).toFixed(1)}" y="${base + 30}" text-anchor="middle" font-size="11" font-weight="700" fill="#0046d5">${it.notaGeral ?? '—'}</text>`;
    }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Erros graves por rodada" font-family="Tahoma, Segoe UI, sans-serif"><line x1="${x0}" y1="${base}" x2="${W - x0}" y2="${base}" stroke="#999"/><g font-family="Tahoma, Segoe UI, sans-serif">${g}</g></svg><div class="dica">Barras: erros graves. Embaixo: data e nota geral.</div>`;
  }

  window.Graficos = { curvaCarga, latencia, barras, anel, evolucao, corNota, esc, num };
})();
