// Tela da Esteira de Testes (visual Windows XP). Conversa com o servidor local por /api.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const { esc, num } = window.Graficos;
  const eletron = window.electronAPI || null;

  const NOMES_AREA = { codigo: 'Código', seguranca: 'Segurança', api: 'API', tenant: 'Multi-tenant', estresse: 'Estresse', site: 'Site e telas' };
  const NOMES_NIVEL = { grave: 'Grave', medio: 'Médio', leve: 'Leve' };
  const ICONES = {
    preparar: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="#ffd94a" stroke="#b58b00"/>',
    codigo: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5" fill="none" stroke="#0a246a" stroke-width="2.2"/>',
    seguranca: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" fill="#7fb3ff" stroke="#0a246a"/>',
    tenant: '<rect x="2" y="8" width="8" height="13" fill="#7fb3ff" stroke="#0a246a"/><rect x="14" y="4" width="8" height="17" fill="#ffd94a" stroke="#b58b00"/><path d="M10 14h4" stroke="#c0392b" stroke-width="2" stroke-dasharray="1.5 1.5"/>',
    api: '<circle cx="6" cy="12" r="3" fill="#36b31f"/><circle cx="18" cy="6" r="3" fill="#316ac5"/><circle cx="18" cy="18" r="3" fill="#e97f62"/><path d="M8.5 11l7-4M8.5 13l7 4" stroke="#555" stroke-width="1.6"/>',
    estresse: '<path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="#ffcf33" stroke="#b58b00"/>',
    site: '<rect x="3" y="4" width="18" height="13" rx="1.5" fill="#cfe2ff" stroke="#0a246a"/><path d="M8 21h8M12 17v4" stroke="#0a246a" stroke-width="1.6"/>',
    relatorio: '<rect x="5" y="3" width="14" height="18" rx="1" fill="#fff" stroke="#555"/><path d="M8 8h8M8 12h8M8 16h5" stroke="#316ac5" stroke-width="1.6"/>'
  };

  let info = { versao: '', etapas: [], siteDisponivel: true };
  let estado = { rotas: [] };
  let rodadaAtual = null;
  let fonte = null;
  let relatorio = null;
  let selecionado = null;
  let inicioRodada = 0;
  let relogio = null;

  // ---------- Chamadas ao servidor ----------
  async function api(url, opcoes = {}) {
    const r = await fetch(url, { ...opcoes, headers: { 'X-Esteira': '1', ...(opcoes.body ? { 'Content-Type': 'application/json' } : {}), ...(opcoes.headers || {}) } });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(dados.erro || `Erro ${r.status}`);
    return dados;
  }
  const status = (t) => { $('statusTexto').textContent = t; };
  const dataBr = (iso) => { const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const duracao = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };

  // ---------- Janela de diálogo ----------
  let respostaModal = null;
  function dialogo({ titulo = 'Esteira de Testes', icone = 'ℹ', texto, notas = '', sim = 'OK', nao = null, progresso }) {
    $('modalTitulo').textContent = titulo;
    $('modalIcone').textContent = icone;
    $('modalTexto').textContent = texto;
    $('modalNotas').textContent = notas;
    $('modalNotas').classList.toggle('escondido', !notas);
    $('modalProgresso').classList.toggle('escondido', progresso === undefined);
    if (progresso !== undefined) $('modalBarra').style.width = `${progresso}%`;
    $('modalSim').textContent = sim || '';
    $('modalSim').classList.toggle('escondido', !sim);
    $('modalNao').textContent = nao || '';
    $('modalNao').classList.toggle('escondido', !nao);
    $('modal').style.display = 'flex';
    (sim ? $('modalSim') : $('modalNao')).focus();
    return new Promise((resolve) => { respostaModal = resolve; });
  }
  function fecharDialogo(valor) { $('modal').style.display = 'none'; if (respostaModal) { const r = respostaModal; respostaModal = null; r(valor); } }
  $('modalSim').addEventListener('click', () => fecharDialogo(true));
  $('modalNao').addEventListener('click', () => fecharDialogo(false));
  $('modal').addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('modalNao').classList.contains('escondido')) fecharDialogo(false); });
  const avisar = (texto, icone = '⚠') => dialogo({ texto, icone });

  // ---------- Janela (botões do título) ----------
  if (eletron) {
    $('btnMin').addEventListener('click', () => eletron.minimizar());
    $('btnMax').addEventListener('click', () => eletron.maximizar());
    $('btnFechar').addEventListener('click', () => eletron.fechar());
    document.querySelector('.barra-titulo').addEventListener('dblclick', () => eletron.maximizar());
  } else {
    $('controlesJanela').classList.add('escondido');
  }

  // ---------- Abas ----------
  const abas = Array.from(document.querySelectorAll('.aba'));
  function irPara(nome) {
    for (const a of abas) {
      const on = a.id === `tab-${nome}`;
      a.setAttribute('aria-selected', String(on));
      a.tabIndex = on ? 0 : -1;
      $(a.getAttribute('aria-controls')).classList.toggle('ativo', on);
    }
    if (nome === 'historico') carregarHistorico();
    if (nome === 'estresse') desenharCarga();
  }
  abas.forEach((a, i) => {
    a.addEventListener('click', () => irPara(a.id.replace('tab-', '')));
    a.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const prox = abas[(i + (e.key === 'ArrowRight' ? 1 : abas.length - 1)) % abas.length];
      prox.focus(); prox.click();
    });
  });

  // ---------- Menu ----------
  const fecharMenus = () => document.querySelectorAll('.menu-lista').forEach(m => { m.classList.remove('aberto'); document.querySelector(`[data-menu="${m.id}"]`).setAttribute('aria-expanded', 'false'); });
  document.querySelectorAll('.menu-btn').forEach(b => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const lista = $(b.dataset.menu);
    const abrir = !lista.classList.contains('aberto');
    fecharMenus();
    if (abrir) { lista.classList.add('aberto'); b.setAttribute('aria-expanded', 'true'); lista.querySelector('button').focus(); }
  }));
  document.addEventListener('click', fecharMenus);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenus(); });
  document.querySelectorAll('.menu-lista button').forEach(b => b.addEventListener('click', () => {
    fecharMenus();
    const a = b.dataset.acao;
    if (a === 'novo') irPara('novo');
    else if (a === 'rodar') rodar();
    else if (a === 'pdf' || a === 'html') salvarRelatorio(a);
    else if (a === 'sair') { if (eletron) eletron.fechar(); }
    else if (a.startsWith('aba-')) irPara(a.slice(4));
    else if (a === 'passo') { irPara('novo'); abrirPassoAPasso(true); }
    else if (a === 'atualizar') procurarAtualizacao();
    else if (a === 'sobre') dialogo({ titulo: 'Sobre', icone: '🛠', texto: `Esteira de Testes ${info.versao ? 'v' + info.versao : ''}\nTesta código, segurança, API, estresse e site, e mostra os erros do mais grave para o mais leve.\n\nPor Marcos Dutra.` });
  }));

  // ---------- Formulário (salvo para a próxima vez) ----------
  const camposSimples = ['pasta', 'siteUrl', 'apiBase', 'token', 'loginCaminho', 'loginCorpo', 'cabecalhos', 'eMetodo', 'eCaminho', 'eUsuarios', 'eDuracao', 'eRampa', 'eCorpo', 'eErroPct', 'eTempoMs', 'sbUrl', 'sbAnon', 'aEmail', 'aSenha', 'aToken', 'bEmail', 'bSenha', 'bToken'];
  const caixas = ['tCodigo', 'tApi', 'tTenant', 'tEstresse', 'tSite', 'tIa', 'automaticos', 'eLimErro', 'eLimTempo', 'ePararNoLimite', 'eComToken'];
  function lerFormulario() {
    const f = { rotas: estado.rotas, cenario: (document.querySelector('input[name="cenario"]:checked') || {}).value || 'rampa', tModo: (document.querySelector('input[name="tModo"]:checked') || {}).value || 'api' };
    for (const c of camposSimples) f[c] = $(c).value;
    for (const c of caixas) f[c] = $(c).checked;
    return f;
  }
  function preencherFormulario(f) {
    if (!f) return;
    for (const c of camposSimples) if (f[c] !== undefined) $(c).value = f[c];
    for (const c of caixas) if (f[c] !== undefined) $(c).checked = !!f[c];
    $('apiBase2').value = $('apiBase').value;
    const r = document.querySelector(`input[name="cenario"][value="${f.cenario}"]`);
    if (r) r.checked = true;
    const m = document.querySelector(`input[name="tModo"][value="${f.tModo}"]`);
    if (m) m.checked = true;
    mostrarModoTenant();
    estado.rotas = Array.isArray(f.rotas) ? f.rotas : [];
    desenharRotas();
  }
  let salvarDepois = null;
  function salvarFormulario() {
    clearTimeout(salvarDepois);
    salvarDepois = setTimeout(() => api('/api/config', { method: 'POST', body: JSON.stringify({ formulario: lerFormulario() }) }).catch(() => {}), 600);
  }
  function mostrarModoTenant() {
    const supa = ((document.querySelector('input[name="tModo"]:checked') || {}).value) === 'supabase';
    $('camposSupabase').classList.toggle('escondido', !supa);
  }
  document.querySelectorAll('input[name="tModo"]').forEach(r => r.addEventListener('change', mostrarModoTenant));
  document.querySelectorAll('#painel-novo input, #painel-requisicoes input:not([type="file"]), #painel-requisicoes textarea, #painel-tenant input, #painel-estresse input, #painel-estresse select').forEach(el => {
    el.addEventListener('change', () => { salvarFormulario(); atualizarDicas(); if (el.closest('#painel-estresse')) desenharCarga(); });
    if (el.type === 'number' || el.type === 'text' || !el.type) el.addEventListener('input', () => { if (el.closest('#painel-estresse')) desenharCarga(); });
  });
  // Os dois campos do endereço da API ficam iguais.
  $('apiBase').addEventListener('input', () => { $('apiBase2').value = $('apiBase').value; });
  $('apiBase2').addEventListener('input', () => { $('apiBase').value = $('apiBase2').value; salvarFormulario(); });

  function atualizarDicas() {
    const n = estado.rotas.filter(r => r.caminho).length;
    $('dicaApi').textContent = n ? `${n} rota(s) configurada(s) + testes automáticos de segurança.` : 'Sem rotas configuradas: acha sozinho no código ou no Swagger (só as GET).';
    $('dicaEstresse').textContent = $('eCaminho').value ? `${$('eUsuarios').value} usuários · ${$('eDuracao').value} s em ${$('eMetodo').value} ${$('eCaminho').value}` : `Automático: ${$('eUsuarios').value} usuários · ${$('eDuracao').value} s na rota GET mais simples.`;
    const supa = ((document.querySelector('input[name="tModo"]:checked') || {}).value) === 'supabase';
    const contas = ($('aEmail').value || $('aToken').value) && ($('bEmail').value || $('bToken').value);
    $('dicaTenant').textContent = contas ? `Contas A e B prontas · ${supa ? 'direto no Supabase' : 'pela API'}.` : 'Uma empresa vê os dados da outra? Precisa de duas contas (aba Multi-tenant).';
    $('totalRotas').textContent = n ? `· ${n} rota(s)` : '';
  }

  // ---------- Passo a passo: deixar o sistema no ar ----------
  let ultimoComoSubir = [];
  function desenharPassoAPasso() {
    const caixa = $('passoAPasso');
    const lista = ultimoComoSubir.filter(p => p.papel !== 'info');
    const infos = ultimoComoSubir.filter(p => p.papel === 'info');
    const nomePapel = { api: 'a API', site: 'o site', ambos: 'o site e a API' };
    const instalar = ultimoComoSubir.some(p => p.precisaInstalar);
    let n = 1;
    const passo = (html) => `<li style="margin:4px 0">${html}</li>`;
    const itens = [];
    itens.push(passo(`<strong>Abra um terminal na pasta do projeto.</strong> No VS Code: menu <em>Terminal → Novo terminal</em>. No Windows Explorer: abra a pasta, clique na barra de endereço, digite <span class="mono">cmd</span> e Enter.`));
    if (instalar) itens.push(passo(`<strong>Instale as dependências</strong> (só na primeira vez): <span class="mono">npm install</span>`));
    if (lista.length) {
      for (const p of lista) {
        itens.push(passo(`<strong>Suba ${nomePapel[p.papel] || 'o sistema'}</strong>${p.pasta ? ` (na pasta <span class="mono">${esc(p.pasta)}</span>)` : ''}: <span class="mono" style="background:#fff;border:1px solid #c9c7ba;padding:0 4px">${esc(p.comando)}</span> <button type="button" class="btn pequeno" data-copiar="${esc(p.comando)}">Copiar</button>
          ${p.endereco ? `<br>Fica em <span class="mono">${esc(p.endereco)}</span> <button type="button" class="btn pequeno" data-usar="${esc(p.papel)}" data-endereco="${esc(p.endereco)}">Usar este endereço</button>` : ''}
          ${p.obs ? `<br><span class="dica">${esc(p.obs)}</span>` : ''}`));
      }
    } else {
      itens.push(passo(`<strong>Suba o sistema</strong> do jeito que você usa no dia a dia (por exemplo <span class="mono">npm run dev</span> ou <span class="mono">npm start</span>). O terminal mostra o endereço, como <span class="mono">http://localhost:3000</span>: copie para os campos acima.`));
    }
    itens.push(passo(`<strong>Deixe esse terminal aberto</strong> e clique em <em>Conferir se está no ar</em>. Precisa ficar verde.`));
    itens.push(passo(`<strong>Rode a esteira.</strong> Quando terminar, volte no terminal e aperte <span class="mono">Ctrl+C</span> para desligar.`));
    caixa.innerHTML = `<strong>Antes de testar a API e o site, o sistema precisa estar rodando.</strong>
      <ol style="margin:6px 0 0;padding-left:20px;line-height:1.5">${itens.join('')}</ol>
      ${infos.map(i => `<div class="dica" style="margin-top:6px">ℹ ${esc(i.obs)}</div>`).join('')}
      <div class="dica" style="margin-top:6px">Site já publicado (Netlify, Vercel)? Não precisa subir nada: coloque o endereço dele. Código e segurança não precisam do sistema rodando, só da pasta.</div>`;
    caixa.querySelectorAll('[data-copiar]').forEach(b => b.addEventListener('click', async () => {
      if (eletron) await eletron.copiarTexto(b.dataset.copiar); else await navigator.clipboard.writeText(b.dataset.copiar).catch(() => {});
      status(`Copiado: ${b.dataset.copiar}`);
    }));
    caixa.querySelectorAll('[data-usar]').forEach(b => b.addEventListener('click', () => {
      const papel = b.dataset.usar; const end = b.dataset.endereco;
      if (papel === 'site' || papel === 'ambos') $('siteUrl').value = end;
      if (papel === 'api') { $('apiBase').value = end; $('apiBase2').value = end; }
      if (papel === 'ambos' && !$('apiBase').value) { $('apiBase').value = end + '/api'; $('apiBase2').value = end + '/api'; }
      salvarFormulario();
      status('Endereço preenchido');
    }));
  }
  function abrirPassoAPasso(abrir = true) {
    if (!ultimoComoSubir.length && !$('passoAPasso').innerHTML) desenharPassoAPasso();
    $('passoAPasso').classList.toggle('escondido', !abrir);
    $('btnPassoAPasso').setAttribute('aria-expanded', String(abrir));
  }
  $('btnPassoAPasso').addEventListener('click', () => abrirPassoAPasso($('passoAPasso').classList.contains('escondido')));

  // Site e API respondem? Mostra verde ou vermelho ao lado do botão.
  async function conferirNoAr() {
    const siteUrl = $('siteUrl').value.trim(); const apiBase = $('apiBase').value.trim();
    if (!siteUrl && !apiBase) { $('situacaoSite').textContent = ''; $('situacaoApi').textContent = ''; return { site: null, api: null }; }
    $('situacaoSite').textContent = 'Conferindo…'; $('situacaoApi').textContent = '';
    let r;
    try { r = await api('/api/conferir', { method: 'POST', body: JSON.stringify({ siteUrl, apiBase }) }); } catch { return { site: null, api: null }; }
    const marca = (x, nome) => (!x ? '' : x.ok ? `<span class="nivel" style="color:#1e7b34">● ${nome} no ar</span>` : `<span class="nivel grave" title="${esc(x.erro)}">● ${nome} fora do ar</span>`);
    $('situacaoSite').innerHTML = marca(r.site, 'Site');
    $('situacaoApi').innerHTML = (r.site && r.api ? ' &nbsp; ' : '') + marca(r.api, 'API');
    return r;
  }
  $('btnConferir').addEventListener('click', conferirNoAr);

  // Detecta o projeto quando a pasta muda.
  let detectarDepois = null;
  async function detectar() {
    const pasta = $('pasta').value.trim();
    const alvo = $('detectado');
    if (!pasta) { alvo.innerHTML = '<span class="dica">Deixe em branco o que não quiser testar.</span>'; return; }
    try {
      const r = await api('/api/detectar', { method: 'POST', body: JSON.stringify({ pasta }) });
      if (!r.ok) { alvo.innerHTML = `<span class="nivel grave">${esc(r.erro || 'Pasta não encontrada.')}</span>`; return; }
      ultimoComoSubir = r.comoSubir || [];
      desenharPassoAPasso();
      alvo.innerHTML = `<span class="dica">Detectado:</span> <strong>${esc(r.nome)}</strong> ${r.tags.map(t => `<span class="etiqueta">${esc(t)}</span>`).join(' ')} <span class="etiqueta">${r.arquivos} arquivos</span>${r.temPackage && !r.temNodeModules ? ' <span class="nivel medio">· sem node_modules (rode npm install para checar tipos e lint)</span>' : ''}`;
    } catch { /* ignora */ }
  }
  $('pasta').addEventListener('input', () => { clearTimeout(detectarDepois); detectarDepois = setTimeout(detectar, 500); });
  $('btnPasta').addEventListener('click', async () => {
    if (!eletron) return avisar('No navegador, digite o caminho da pasta. O botão funciona no app.', 'ℹ');
    const p = await eletron.escolherPasta();
    if (p) { $('pasta').value = p; salvarFormulario(); detectar(); }
  });

  // ---------- Rotas da API ----------
  function desenharRotas() {
    const corpo = document.querySelector('#tabelaRotas tbody');
    corpo.innerHTML = '';
    if (!estado.rotas.length) {
      corpo.innerHTML = '<tr><td colspan="8" class="vazio">Nenhuma rota. Use "Adicionar rota" ou importe do Postman / Swagger.</td></tr>';
    }
    estado.rotas.forEach((r, i) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><select class="campo" data-k="metodo" aria-label="Método">${['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => `<option${m === r.metodo ? ' selected' : ''}>${m}</option>`).join('')}</select></td>
        <td><input class="campo mono" data-k="caminho" value="${esc(r.caminho || '')}" placeholder="/rota" aria-label="Rota" spellcheck="false"></td>
        <td><input class="campo" data-k="esperado" type="number" min="100" max="599" value="${esc(r.esperado || 200)}" aria-label="Status esperado"></td>
        <td><input class="campo" data-k="tempoMax" type="number" min="0" step="50" value="${esc(r.tempoMax || 500)}" aria-label="Tempo máximo em ms"></td>
        <td style="text-align:center"><input type="checkbox" data-k="comToken"${r.comToken ? ' checked' : ''} aria-label="Precisa de login"></td>
        <td><input class="campo mono" data-k="corpo" value="${esc(r.corpo ? JSON.stringify(r.corpo) : '')}" placeholder="${['POST', 'PUT', 'PATCH'].includes(r.metodo) ? '{"campo":"valor"}' : ''}" aria-label="Corpo JSON" spellcheck="false"></td>
        <td><input class="campo" data-k="descricao" value="${esc(r.descricao || '')}" placeholder="ex: só os do cliente" aria-label="O que confere"></td>
        <td><button type="button" class="btn pequeno" data-apagar aria-label="Apagar rota" title="Apagar">✕</button></td>`;
      tr.querySelectorAll('[data-k]').forEach(el => el.addEventListener('change', () => {
        const k = el.dataset.k;
        if (k === 'comToken') r[k] = el.checked;
        else if (k === 'esperado' || k === 'tempoMax') r[k] = Number(el.value) || 0;
        else if (k === 'corpo') {
          if (!el.value.trim()) { delete r.corpo; el.classList.remove('nivel', 'grave'); }
          else { try { r.corpo = JSON.parse(el.value); el.style.borderColor = ''; } catch { el.style.borderColor = '#c00000'; el.title = 'JSON inválido'; return; } }
        } else r[k] = el.value;
        salvarFormulario(); atualizarDicas();
      }));
      tr.querySelector('[data-apagar]').addEventListener('click', () => { estado.rotas.splice(i, 1); desenharRotas(); salvarFormulario(); });
      corpo.appendChild(tr);
    });
    atualizarDicas();
  }
  $('btnAddRota').addEventListener('click', () => {
    estado.rotas.push({ metodo: 'GET', caminho: '', esperado: 200, tempoMax: 500, comToken: false });
    desenharRotas();
    const campos = document.querySelectorAll('#tabelaRotas [data-k="caminho"]');
    if (campos.length) campos[campos.length - 1].focus();
  });
  $('btnDescobrir').addEventListener('click', async () => {
    if (!$('pasta').value.trim() && !$('apiBase').value.trim()) return avisar('Preencha a pasta do projeto ou o endereço da API (aba Novo teste) para eu procurar as rotas.', 'ℹ');
    status('Procurando rotas…');
    try {
      const r = await api('/api/descobrir', { method: 'POST', body: JSON.stringify({ pasta: $('pasta').value.trim(), base: $('apiBase').value.trim() }) });
      if (!r.rotas.length) { status('Nenhuma rota achada'); return avisar('Não achei rotas no código nem um Swagger na API. Adicione na mão ou importe do Postman.', 'ℹ'); }
      const novas = r.rotas.filter(x => !estado.rotas.some(y => y.metodo === x.metodo && y.caminho === x.caminho)).map(x => ({ ...x, esperado: x.metodo === 'POST' ? 201 : 200, tempoMax: 500 }));
      estado.rotas = [...estado.rotas, ...novas];
      desenharRotas(); salvarFormulario();
      status(`${novas.length} rota(s) achadas no ${r.fonte}`);
      avisar(`Achei ${r.rotas.length} rota(s) no ${r.fonte} e coloquei ${novas.length} nova(s) na tabela.\n\nConfira o status esperado, marque "Com login" nas que precisam e apague as que não quer testar. Rotas POST, PUT e DELETE são chamadas de verdade.`, '✔');
    } catch (e) { avisar(e.message); }
  });

  $('arquivoImportar').addEventListener('change', async (e) => {
    const arq = e.target.files[0];
    e.target.value = '';
    if (!arq) return;
    try {
      const dados = JSON.parse(await arq.text());
      const r = await api('/api/importar', { method: 'POST', body: JSON.stringify(dados) });
      if (!r.rotas.length) return avisar('Não achei rotas nesse arquivo.');
      const ok = estado.rotas.length ? await dialogo({ icone: '?', texto: `Achei ${r.rotas.length} rota(s). Somar às ${estado.rotas.length} que já estão aqui?`, sim: 'Somar', nao: 'Substituir' }) : true;
      estado.rotas = ok ? [...estado.rotas, ...r.rotas] : r.rotas;
      if (r.base && !$('apiBase').value) { $('apiBase').value = r.base; $('apiBase2').value = r.base; }
      desenharRotas(); salvarFormulario();
      status(`${r.rotas.length} rota(s) importada(s)`);
    } catch (err) { avisar(err instanceof SyntaxError ? 'O arquivo não é um JSON válido.' : err.message); }
  });

  // ---------- Estresse: gráfico da carga ----------
  function cfgEstresse() {
    return {
      cenario: (document.querySelector('input[name="cenario"]:checked') || {}).value || 'rampa',
      usuarios: Math.min(1000, Math.max(1, Number($('eUsuarios').value) || 50)),
      duracaoS: Math.min(600, Math.max(5, Number($('eDuracao').value) || 60)),
      rampaS: Math.max(0, Number($('eRampa').value) || 0)
    };
  }
  function desenharCarga() { $('graficoCarga').innerHTML = window.Graficos.curvaCarga(cfgEstresse()); }
  document.querySelectorAll('input[name="cenario"]').forEach(r => r.addEventListener('change', () => { desenharCarga(); salvarFormulario(); }));

  // ---------- Rodar ----------
  function montarConfig() {
    const f = lerFormulario();
    let loginCorpo;
    if (f.loginCorpo.trim()) { try { loginCorpo = JSON.parse(f.loginCorpo); } catch { throw new Error('O corpo do login (aba Requisições) não é um JSON válido.'); } }
    let eCorpo;
    if (f.eCorpo.trim()) { try { eCorpo = JSON.parse(f.eCorpo); } catch { throw new Error('O corpo do estresse não é um JSON válido.'); } }
    const ec = f.eCaminho.trim();
    const cabecalhos = {};
    for (const linha of f.cabecalhos.split('\n')) {
      const i = linha.indexOf(':');
      if (i > 0 && linha.slice(0, i).trim()) cabecalhos[linha.slice(0, i).trim()] = linha.slice(i + 1).trim();
    }
    return {
      pasta: f.pasta.trim(), siteUrl: f.siteUrl.trim(), apiBase: f.apiBase.trim(),
      testes: { codigo: f.tCodigo, api: f.tApi, tenant: f.tTenant, estresse: f.tEstresse, site: f.tSite },
      tenant: { modo: f.tModo, supabaseUrl: f.sbUrl.trim(), supabaseAnon: f.sbAnon.trim(), contaA: { email: f.aEmail.trim(), senha: f.aSenha, token: f.aToken.trim() }, contaB: { email: f.bEmail.trim(), senha: f.bSenha, token: f.bToken.trim() } },
      ia: f.tIa,
      api: { token: f.token.trim(), cabecalhos, login: f.loginCaminho.trim() ? { caminho: f.loginCaminho.trim(), corpo: loginCorpo || {} } : null, rotas: estado.rotas.filter(r => r.caminho), automaticos: f.automaticos },
      estresse: {
        ...(/^https?:\/\//i.test(ec) ? { url: ec } : { caminho: ec }), metodo: f.eMetodo, corpo: eCorpo,
        ...cfgEstresse(), pararErroPct: f.eLimErro ? Number(f.eErroPct) || 5 : 0, pararTempoMs: f.eLimTempo ? Number(f.eTempoMs) || 3000 : 0,
        pararNoLimite: f.ePararNoLimite, comToken: f.eComToken
      }
    };
  }

  function desenharEsteira(etapas) {
    const el = $('esteira');
    el.innerHTML = '';
    etapas.forEach((e, i) => {
      if (i) { const t = document.createElement('div'); t.className = 'trilho'; t.dataset.antes = e.id; el.appendChild(t); }
      const d = document.createElement('div');
      d.className = `estacao ${e.estado || 'fila'}`;
      d.dataset.etapa = e.id;
      d.innerHTML = `<div class="caixa"><svg class="icone-gira" aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">${ICONES[e.id] || ''}</svg><span class="selo" aria-hidden="true">${e.estado === 'ok' ? '✓' : '✕'}</span></div><div class="nome">${esc(e.nome)}</div><div class="info">${esc(e.info || '')}</div>`;
      el.appendChild(d);
    });
  }
  function marcarEtapa(id, est, inf) {
    const d = document.querySelector(`.estacao[data-etapa="${id}"]`);
    if (!d) return;
    d.className = `estacao ${est}`;
    d.querySelector('.info').textContent = est === 'rodando' ? 'rodando…' : (inf || '');
    d.querySelector('.selo').textContent = est === 'ok' ? '✓' : '✕';
    const icone = d.querySelector('svg');
    icone.classList.toggle('icone-gira', est === 'rodando' && id !== 'estresse');
    const trilho = document.querySelector(`.trilho[data-antes="${id}"]`);
    if (trilho && est !== 'fila') trilho.classList.add('feito');
    const todas = Array.from(document.querySelectorAll('.estacao'));
    const feitas = todas.filter(x => /\b(ok|erro|falhou|pulada)\b/.test(x.className)).length;
    const pct = Math.round((feitas / todas.length) * 100);
    $('barra').style.width = `${pct}%`;
    document.querySelector('.progresso').setAttribute('aria-valuenow', String(pct));
    if (est === 'rodando') $('textoProgresso').textContent = `${pct}% · ${d.querySelector('.nome').textContent}`;
  }
  function escreverLog(texto, nivel, etapa) {
    const log = $('log');
    const linha = document.createElement('div');
    if (nivel) linha.className = nivel;
    const nome = (info.etapas.find(x => x.id === etapa) || {}).nome;
    linha.textContent = `${nivel === 'ok' ? '✓' : nivel === 'erro' ? '✕' : nivel === 'aviso' ? '!' : '›'} ${nome ? `[${nome}] ` : ''}${texto}`;
    const noFim = log.scrollTop + log.clientHeight >= log.scrollHeight - 30;
    log.appendChild(linha);
    while (log.childNodes.length > 1500) log.removeChild(log.firstChild);
    if (noFim) log.scrollTop = log.scrollHeight;
  }
  const contagem = { grave: 0, medio: 0, leve: 0 };
  function mostrarContagem() {
    $('cGrave').textContent = `${contagem.grave} grave${contagem.grave === 1 ? '' : 's'}`;
    $('cMedio').textContent = `${contagem.medio} médio${contagem.medio === 1 ? '' : 's'}`;
    $('cLeve').textContent = `${contagem.leve} leve${contagem.leve === 1 ? '' : 's'}`;
  }
  function adicionarAoVivo(p) {
    contagem[p.nivel]++;
    mostrarContagem();
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="nivel ${p.nivel}">${NOMES_NIVEL[p.nivel]}</td><td>${esc(NOMES_AREA[p.area])}</td><td>${esc(p.titulo)}</td>`;
    const corpo = $('listaAoVivo');
    // Graves primeiro.
    const ordem = { grave: 0, medio: 1, leve: 2 };
    const depois = Array.from(corpo.children).find(x => ordem[x.firstChild.className.split(' ')[1]] > ordem[p.nivel]);
    corpo.insertBefore(tr, depois || null);
  }
  function modoRodando(sim) {
    $('btnRodar').disabled = sim;
    $('btnParar').disabled = !sim;
    document.querySelectorAll('#painel-novo fieldset input, #painel-novo fieldset button').forEach(el => { el.disabled = sim; });
  }

  async function rodar() {
    if (rodadaAtual) return;
    let cfg;
    try { cfg = montarConfig(); } catch (e) { return avisar(e.message); }
    const t = cfg.testes;
    if (!t.codigo && !t.api && !t.tenant && !t.estresse && !t.site) return avisar('Marque pelo menos um teste.');
    const faltas = [];
    if (t.codigo && !cfg.pasta) faltas.push('Código e segurança precisa da pasta do projeto');
    if (t.api && !cfg.apiBase) faltas.push('Requisições precisa do endereço da API');
    const tn = cfg.tenant;
    const temContas = (tn.contaA.email || tn.contaA.token) && (tn.contaB.email || tn.contaB.token);
    if (t.tenant && (!temContas || (tn.modo === 'supabase' ? !(tn.supabaseUrl && tn.supabaseAnon) : !cfg.apiBase))) faltas.push(tn.modo === 'supabase' ? 'Multi-tenant precisa do Supabase (endereço e chave anon) e das duas contas' : 'Multi-tenant precisa do endereço da API e das duas contas (aba Multi-tenant)');
    if (t.estresse && !(cfg.estresse.url || cfg.apiBase || cfg.siteUrl)) faltas.push('Estresse precisa do endereço da API ou do site');
    if (t.site && !cfg.siteUrl) faltas.push('Site e telas precisa do endereço do site');
    // O sistema está no ar? Sem isso, API, multi-tenant, estresse e site dariam erro em tudo.
    const precisaApi = (t.api || (t.tenant && cfg.tenant.modo !== 'supabase') || t.estresse) && cfg.apiBase;
    const precisaSite = (t.site || (t.estresse && !cfg.apiBase)) && cfg.siteUrl;
    if (precisaApi || precisaSite) {
      status('Conferindo se o sistema está no ar…');
      const no = await conferirNoAr();
      const fora = [];
      if (precisaApi && no.api && !no.api.ok) fora.push(`a API (${cfg.apiBase}): ${no.api.erro}`);
      if (precisaSite && no.site && !no.site.ok) fora.push(`o site (${cfg.siteUrl}): ${no.site.erro}`);
      if (fora.length) {
        const ver = await dialogo({ icone: '⚠', texto: `Não consegui falar com ${fora.join(' e com ')}.\n\nSuba o sistema antes de testar: o passo a passo está na aba Novo teste. Se rodar assim, só Código e segurança vão funcionar.`, sim: 'Ver passo a passo', nao: 'Rodar assim mesmo' });
        if (ver) { irPara('novo'); abrirPassoAPasso(true); $('passoAPasso').scrollIntoView({ block: 'nearest' }); status('Suba o sistema e confira se está no ar'); return; }
      }
    }
    if (faltas.length && !(await dialogo({ icone: '?', texto: `Alguns testes vão ser pulados:\n\n• ${faltas.join('\n• ')}\n\nRodar o resto assim mesmo?`, sim: 'Rodar', nao: 'Voltar' }))) return;
    if (t.estresse && cfg.estresse.usuarios > 200 && !/localhost|127\.0\.0\.1/.test(cfg.apiBase + cfg.siteUrl + (cfg.estresse.url || '')) &&
      !(await dialogo({ icone: '⚠', texto: `O estresse vai mandar ${cfg.estresse.usuarios} usuários para um servidor que não é o seu PC. Se for um servidor pago, pode gastar a cota. Continuar?`, sim: 'Continuar', nao: 'Cancelar' }))) return;
    salvarFormulario();
    try {
      const r = await api('/api/rodadas', { method: 'POST', body: JSON.stringify(cfg) });
      acompanhar(r.id);
    } catch (e) { avisar(e.message); }
  }

  function acompanhar(id) {
    rodadaAtual = id;
    contagem.grave = contagem.medio = contagem.leve = 0;
    mostrarContagem();
    $('listaAoVivo').innerHTML = '';
    $('log').innerHTML = '';
    $('btnVerRelatorio').classList.add('escondido');
    modoRodando(true);
    irPara('novo');
    inicioRodada = Date.now();
    clearInterval(relogio);
    relogio = setInterval(() => { $('statusTempo').textContent = duracao(Date.now() - inicioRodada); }, 1000);
    status('Rodando a esteira…');
    if (fonte) fonte.close();
    fonte = new EventSource(`/api/rodadas/${id}/eventos`);
    fonte.onmessage = (m) => {
      const e = JSON.parse(m.data);
      if (e.tipo === 'inicio') { desenharEsteira(e.etapas); inicioRodada = Date.now(); }
      else if (e.tipo === 'etapa') { marcarEtapa(e.etapa, e.estado, e.info); if (e.estado === 'rodando') escreverLog(`— ${(info.etapas.find(x => x.id === e.etapa) || {}).nome || e.etapa} —`, 'etapa'); }
      else if (e.tipo === 'log') escreverLog(e.texto, e.nivel, e.etapa);
      else if (e.tipo === 'problema') adicionarAoVivo(e.problema);
      else if (e.tipo === 'estresse') $('textoProgresso').textContent = `Estresse · ${e.segundo.usuarios} usuários · ${e.segundo.ok + e.segundo.erro}/s`;
      else if (e.tipo === 'fim') terminou(e);
    };
    fonte.onerror = () => { if (rodadaAtual) status('Conexão com a esteira caiu. Tentando de novo…'); };
  }

  async function terminou(e) {
    if (fonte) { fonte.close(); fonte = null; }
    clearInterval(relogio);
    rodadaAtual = null;
    modoRodando(false);
    $('barra').style.width = '100%';
    $('textoProgresso').textContent = e.erro ? 'Parou com erro' : 'Pronto';
    if (e.erro) { status('A esteira parou com erro'); return avisar(`A esteira parou: ${e.erro}`); }
    const c = e.contagem || contagem;
    status(`Terminou: ${c.grave} graves, ${c.medio} médios, ${c.leve} leves`);
    $('btnVerRelatorio').classList.remove('escondido');
    await abrirRelatorio(e.id);
    irPara('relatorio');
  }
  $('btnRodar').addEventListener('click', rodar);
  $('btnParar').addEventListener('click', () => { if (rodadaAtual) api(`/api/rodadas/${rodadaAtual}/parar`, { method: 'POST' }).catch(() => {}); });
  $('btnVerRelatorio').addEventListener('click', () => irPara('relatorio'));

  // ---------- Relatório ----------
  async function abrirRelatorio(id) {
    try { relatorio = await api(`/api/historico/${id}`); } catch (e) { return avisar(e.message); }
    selecionado = null;
    desenharRelatorio();
  }

  function desenharRelatorio() {
    const r = relatorio;
    $('relVazio').classList.toggle('escondido', !!r);
    $('relConteudo').classList.toggle('escondido', !r);
    if (!r) return;
    const c = r.contagem;
    const total = c.grave + c.medio + c.leve;
    $('relTitulo').textContent = total === 0 ? `${r.projeto.nome}: nenhum problema encontrado` : c.grave ? `${r.projeto.nome}: ${total} problemas, ${c.grave} grave${c.grave > 1 ? 's' : ''}. Comece pelos graves.` : `${r.projeto.nome}: ${total} problemas, nenhum grave.`;
    $('relSub').textContent = `${dataBr(r.criadoEm)} · ${duracao(r.duracaoMs)}${r.parado ? ' · parado antes do fim' : ''}${r.notaGeral !== null ? ` · nota geral ${r.notaGeral}/100` : ''}${r.comIa ? ' · com sugestões do Gemini' : ''}${r.rotasDescobertas ? ` · ${r.rotasDescobertas.total} rotas achadas sozinho (${r.rotasDescobertas.fonte})` : ''}`;
    const graves = c.grave;
    $('contaGraves').textContent = graves;
    $('contaGraves').classList.toggle('escondido', !graves);

    const descr = {
      codigo: () => descreverArea(r, 'codigo'), seguranca: () => descreverArea(r, 'seguranca'), api: () => descreverArea(r, 'api'), tenant: () => descreverArea(r, 'tenant'),
      estresse: () => r.estresse ? (r.estresse.quebra ? (r.estresse.quebra.desdeInicio ? 'falhou desde o começo' : `quebra com ${r.estresse.quebra.usuarios} usuários`) : `aguentou ${r.estresse.usuarios} usuários`) : '',
      site: () => r.site ? `${r.site.paginas.length} página(s)` : ''
    };
    $('relNotas').innerHTML = Object.entries(r.areas).map(([a, n]) => `<div class="nota"><div class="r">${esc(NOMES_AREA[a])}</div><div class="n" style="color:${window.Graficos.corNota(n)}">${n}<small style="font-size:11px;color:#666;font-weight:400">/100</small></div><div class="barra"><div style="width:${n}%;background:${window.Graficos.corNota(n)}"></div></div><div class="dica">${esc(descr[a] ? descr[a]() : '')}</div>${r.pulados && r.pulados[a] ? `<div class="dica" style="margin-top:3px" title="${esc(r.pulados[a])}">Parte pulada: ${esc(r.pulados[a])}</div>` : ''}</div>`).join('')
      + Object.entries(r.pulados || {}).filter(([a]) => !(a in r.areas)).map(([a, m]) => `<div class="nota" style="opacity:.75"><div class="r">${esc(NOMES_AREA[a] || a)}</div><div class="dica" style="margin-top:6px">Pulado: ${esc(m)}</div></div>`).join('');

    const cmp = r.comparacao;
    $('relComparacao').classList.toggle('escondido', !cmp);
    if (cmp) {
      $('relComparacao').innerHTML = `<span aria-hidden="true">↔</span><span>Comparado com a rodada de ${esc(dataBr(cmp.anteriorEm))}: <strong>${cmp.totalResolvidos} resolvido(s)</strong>${cmp.totalResolvidos ? ` (${cmp.resolvidos.slice(0, 3).map(x => esc(x.titulo)).join('; ')}${cmp.totalResolvidos > 3 ? '…' : ''})` : ''}, <strong>${cmp.totalNovos} novo(s)</strong>${cmp.totalNovos ? ` (${cmp.novos.slice(0, 3).map(x => esc(x.titulo)).join('; ')}${cmp.totalNovos > 3 ? '…' : ''})` : ''}. Graves: ${cmp.gravesAntes} → ${c.grave}. Nota: ${cmp.notaAntes ?? '—'} → ${r.notaGeral ?? '—'}.</span>`;
    }
    desenharProblemas();
    desenharEstresse();
    desenharSite();
    desenharChamadas();
    document.querySelectorAll('.sub-aba').forEach(b => {
      const vazio = (b.dataset.sub === 'estresse' && !r.estresse) || (b.dataset.sub === 'site' && !r.site) || (b.dataset.sub === 'chamadas' && !(r.chamadas || []).length);
      b.classList.toggle('escondido', vazio);
    });
    trocarSub('problemas');
  }
  function descreverArea(r, a) {
    const l = r.problemas.filter(p => p.area === a);
    const g = l.filter(p => p.nivel === 'grave').length; const m = l.filter(p => p.nivel === 'medio').length; const v = l.filter(p => p.nivel === 'leve').length;
    return l.length ? [g && `${g} grave${g > 1 ? 's' : ''}`, m && `${m} médio${m > 1 ? 's' : ''}`, v && `${v} leve${v > 1 ? 's' : ''}`].filter(Boolean).join(' · ') : 'nada encontrado';
  }

  function trocarSub(nome) {
    document.querySelectorAll('.sub-aba').forEach(b => b.setAttribute('aria-selected', String(b.dataset.sub === nome)));
    document.querySelectorAll('[data-subpainel]').forEach(p => { const on = p.dataset.subpainel === nome; p.classList.toggle('escondido', !on); if (on) p.style.display = 'flex'; });
  }
  document.querySelectorAll('.sub-aba').forEach(b => b.addEventListener('click', () => trocarSub(b.dataset.sub)));

  function problemasFiltrados() {
    const nivel = $('filtroNivel').value; const area = $('filtroArea').value; const todos = $('filtroResolvidos').checked;
    return relatorio.problemas.filter(p => (!nivel || p.nivel === nivel) && (!area || p.area === area) && (todos || p.estado === 'aberto'));
  }
  function desenharProblemas() {
    const lista = problemasFiltrados();
    const corpo = $('listaProblemas');
    corpo.innerHTML = '';
    $('filtroTotal').textContent = `${lista.length} de ${relatorio.problemas.length}`;
    if (!lista.length) corpo.innerHTML = `<tr><td colspan="4" class="vazio">${relatorio.problemas.length ? 'Nada com esse filtro.' : 'Nenhum problema encontrado. 🎉'}</td></tr>`;
    lista.forEach(p => {
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      tr.dataset.id = p.id;
      if (p.estado !== 'aberto') tr.classList.add('riscada');
      if (selecionado === p.id) tr.classList.add('selecionada');
      tr.innerHTML = `<td class="nivel ${p.nivel}">${NOMES_NIVEL[p.nivel]}</td><td>${esc(NOMES_AREA[p.area])}</td><td>${esc(p.titulo)}${p.sugestaoIa ? ' <span title="Tem sugestão do Gemini" aria-label="Tem sugestão do Gemini">✨</span>' : ''}</td><td class="mono" style="font-size:11px">${esc(p.onde)}</td>`;
      tr.addEventListener('click', () => selecionar(p.id));
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const alvo = e.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling; if (alvo && alvo.dataset.id) { alvo.focus(); selecionar(alvo.dataset.id); } }
      });
      corpo.appendChild(tr);
    });
    if (!selecionado && lista.length) selecionar(lista[0].id, false);
    else if (!lista.length) $('detalhe').innerHTML = '<div class="vazio">Clique num problema para ver o detalhe.</div>';
  }
  ['filtroNivel', 'filtroArea', 'filtroResolvidos'].forEach(id => $(id).addEventListener('change', () => { selecionado = null; desenharProblemas(); }));

  function selecionar(id) {
    selecionado = id;
    document.querySelectorAll('#listaProblemas tr').forEach(tr => tr.classList.toggle('selecionada', tr.dataset.id === id));
    const p = relatorio.problemas.find(x => x.id === id);
    if (!p) return;
    const arquivoLinha = String(p.onde).match(/^([^\s:]+\.[\w]+):(\d+)/);
    const podeAbrir = eletron && relatorio.projeto.pasta && arquivoLinha;
    const d = $('detalhe');
    d.innerHTML = `
      <div class="linha"><span class="nivel ${p.nivel}">${NOMES_NIVEL[p.nivel]}</span><span class="dica">${esc(NOMES_AREA[p.area])}${p.regra ? ' · ' + esc(p.regra) : ''}</span>${p.estado !== 'aberto' ? `<span class="etiqueta">${p.estado === 'resolvido' ? 'resolvido' : 'ignorado'}</span>` : ''}</div>
      <h3>${esc(p.titulo)}</h3>
      <div class="mono dica">${esc(p.onde)}</div>
      ${p.detalhe ? `<p>${esc(p.detalhe)}</p>` : ''}
      ${p.trecho ? `<div class="trecho mono">${p.trecho.arquivo ? `<div class="arq">${esc(p.trecho.arquivo)}</div>` : ''}${p.trecho.linhas.map(l => `<div class="${l.marcada ? 'marcada' : ''}"><span class="n">${l.n}</span>${esc(l.texto)}</div>`).join('')}</div>` : ''}
      ${p.sugestao ? `<div class="sugestao"><span class="t">Como corrigir</span>${esc(p.sugestao)}</div>` : ''}
      ${p.sugestaoIa ? `<div class="sugestao ia"><span class="t">✨ Sugestão do Gemini</span>${esc(p.sugestaoIa)}</div>` : ''}
      <div class="linha">
        ${podeAbrir ? '<button type="button" class="btn" data-acao="editor">Abrir no VS Code</button>' : ''}
        ${p.estado === 'aberto' ? '<button type="button" class="btn" data-acao="resolvido">Marcar como resolvido</button><button type="button" class="btn" data-acao="ignorado">Ignorar</button>' : '<button type="button" class="btn" data-acao="aberto">Reabrir</button>'}
        <button type="button" class="btn" data-acao="copiar">Copiar</button>
      </div>`;
    d.querySelectorAll('[data-acao]').forEach(b => b.addEventListener('click', async () => {
      const a = b.dataset.acao;
      if (a === 'editor') {
        const ok = await eletron.abrirNoEditor(relatorio.projeto.pasta, arquivoLinha[1], arquivoLinha[2]);
        if (!ok) avisar('Não consegui abrir o arquivo. Confira se o VS Code está instalado e se o arquivo ainda existe.');
      } else if (a === 'copiar') {
        const texto = [`[${NOMES_NIVEL[p.nivel]}] ${p.titulo}`, `Onde: ${p.onde}`, p.detalhe, p.sugestaoIa || p.sugestao ? `Como corrigir: ${p.sugestaoIa || p.sugestao}` : ''].filter(Boolean).join('\n');
        if (eletron) await eletron.copiarTexto(texto); else await navigator.clipboard.writeText(texto).catch(() => {});
        status('Problema copiado');
      } else {
        try {
          await api(`/api/historico/${relatorio.id}/problemas/${p.id}`, { method: 'POST', body: JSON.stringify({ estado: a }) });
          p.estado = a;
          const lista = problemasFiltrados();
          const i = lista.findIndex(x => x.id === p.id);
          if (a !== 'aberto' && !$('filtroResolvidos').checked) selecionado = (lista[i + 1] || lista[i - 1] || {}).id || null;
          desenharProblemas();
          if (selecionado) selecionar(selecionado);
        } catch (e) { avisar(e.message); }
      }
    }));
  }

  function desenharEstresse() {
    const alvo = document.querySelector('[data-subpainel="estresse"]');
    const e = relatorio.estresse;
    if (!e) { alvo.innerHTML = ''; return; }
    const titulo = e.quebra && e.quebra.desdeInicio ? `A rota falhou desde o começo (com ${e.quebra.usuarios} usuário${e.quebra.usuarios > 1 ? 's' : ''}): não é limite de carga, veja o problema no relatório.` : e.quebra ? `Aguenta ${e.quebra.usuarios} pessoas ao mesmo tempo. Depois disso, ${e.quebra.motivo === 'erros' ? `${num(e.quebra.pctErro)}% das chamadas dão erro` : 'a resposta fica lenta demais'}.` : `Aguentou os ${e.usuarios} usuários sem passar do limite.`;
    alvo.innerHTML = `
      <div style="font-weight:700;font-size:13px">${esc(titulo)}</div>
      <div class="dica mono">${e.automatico ? 'automático · ' : ''}${esc(e.metodo)} ${esc(e.url)} · ${esc({ rampa: 'rampa', pico: 'pico', resistencia: 'resistência' }[e.cenario])} até ${e.usuarios} usuários · ${e.duracaoS} s${e.parouPor && e.parouPor !== 'fim' ? ` · parou: ${esc(e.parouPor)}` : ''}</div>
      <div class="notas">
        <div class="nota"><div class="n">${e.quebra ? (e.quebra.desdeInicio ? '—' : e.quebra.usuarios) : e.usuarios + '+'}</div><div class="r">${e.quebra && e.quebra.desdeInicio ? 'falhou desde o começo' : 'usuários antes de quebrar'}</div></div>
        <div class="nota"><div class="n">${e.rpsPico}/s</div><div class="r">chamadas no pico</div></div>
        <div class="nota"><div class="n">${e.p95 >= 1000 ? num((e.p95 / 1000).toFixed(1)) + ' s' : e.p95 + ' ms'}</div><div class="r">p95 (95% abaixo disso)</div></div>
        <div class="nota"><div class="n" style="color:${e.pctErro > 1 ? '#c00000' : '#1e7b34'}">${num(e.pctErro)}%</div><div class="r">de erro (${e.total.toLocaleString('pt-BR')} chamadas)</div></div>
      </div>
      <div class="grade g2"><fieldset><legend>Tempo de resposta ao longo do teste</legend><div class="grafico">${window.Graficos.latencia(e)}</div></fieldset><fieldset><legend>Chamadas por segundo</legend><div class="grafico">${window.Graficos.barras(e)}</div></fieldset></div>`;
  }

  function desenharSite() {
    const alvo = document.querySelector('[data-subpainel="site"]');
    const s = relatorio.site;
    if (!s) { alvo.innerHTML = ''; return; }
    const n = s.notas;
    const A = window.Graficos.anel;
    const abriu = s.paginas.some(p => p.status && p.status < 400);
    if (!abriu) {
      const p = s.paginas[0] || {};
      alvo.innerHTML = `<div class="aviso-xp erro-xp"><span aria-hidden="true">⚠</span><span><strong>O site não abriu</strong>${p.erro ? `: ${esc(p.erro)}` : p.status ? `: respondeu ${p.status}` : ''}.<br>Endereço testado: <span class="mono">${esc(s.url)}</span><br>Sem o site no ar não há notas nem prints. Suba o site (Novo teste → <em>Passo a passo</em>) ou use o endereço publicado, e rode de novo.</span></div>
        <div class="linha"><button type="button" class="btn" id="btnPassoDoSite">Ver passo a passo</button></div>`;
      $('btnPassoDoSite').addEventListener('click', () => { irPara('novo'); abrirPassoAPasso(true); });
      return;
    }
    alvo.innerHTML = `
      <div class="linha" style="justify-content:space-around;background:#fff;border:1px solid #d0d0bf;padding:10px">${A(n.velocidade, 'Velocidade')}${A(n.acessibilidade, 'Acessibilidade')}${A(n.boasPraticas, 'Boas práticas')}${A(n.seo, 'SEO')}</div>
      <fieldset><legend>Prints automáticos</legend><div class="prints">${(s.prints || []).map(p => `<figure class="${esc(p.tipo)}"><img src="/api/historico/${esc(relatorio.id)}/print/${esc(p.arquivo)}" alt="Print de ${esc(p.pagina)} no ${esc(p.tipo)}" loading="lazy"><figcaption>${esc(p.pagina)} · ${esc(p.tipo)}</figcaption></figure>`).join('') || '<span class="dica">Sem prints.</span>'}</div></fieldset>
      <div class="lista"><table class="tabela"><thead><tr><th scope="col" style="width:40%">Página</th><th scope="col" style="width:12%" class="num">Status</th><th scope="col" style="width:16%" class="num">Abriu em</th><th scope="col" style="width:16%" class="num">Peso</th><th scope="col">Título</th></tr></thead><tbody>
      ${s.paginas.map(p => `<tr><td class="mono">${esc(p.caminho)}</td><td class="num">${p.status || esc(p.erro)}</td><td class="num">${p.carregarMs ? num((p.carregarMs / 1000).toFixed(1)) + ' s' : '—'}</td><td class="num">${p.peso ? (p.peso > 1048576 ? num((p.peso / 1048576).toFixed(1)) + ' MB' : Math.round(p.peso / 1024) + ' KB') : '—'}</td><td>${esc(p.titulo || '')}</td></tr>`).join('')}
      </tbody></table></div>`;
    alvo.querySelectorAll('.prints img').forEach(img => img.addEventListener('click', () => { $('ampliarImg').src = img.src; $('ampliarImg').alt = img.alt; $('ampliar').style.display = 'flex'; }));
  }
  $('ampliar').addEventListener('click', () => { $('ampliar').style.display = 'none'; });

  function desenharChamadas() {
    const alvo = document.querySelector('[data-subpainel="chamadas"]');
    const l = relatorio.chamadas || [];
    alvo.innerHTML = l.length ? `<div class="lista" style="max-height:none"><table class="tabela"><thead><tr><th scope="col" style="width:34%">Rota</th><th scope="col" style="width:26%">Teste</th><th scope="col" class="num" style="width:10%">Status</th><th scope="col" class="num" style="width:12%">Tempo</th><th scope="col">Resultado</th></tr></thead><tbody>
      ${l.map(c => `<tr><td class="mono">${esc(c.rota)}</td><td>${esc(c.teste || 'como configurado')}</td><td class="num">${c.status || '—'}</td><td class="num">${c.ms} ms</td><td class="nivel ${c.situacao === 'erro' ? 'grave' : c.situacao === 'ok' ? '' : 'medio'}">${c.situacao === 'ok' ? '✓ ok' : c.situacao === 'erro' ? `✕ esperava ${esc(c.esperado || '')}` : c.situacao === 'lento' ? '! lento' : `! ${esc(c.esperado ? 'esperava ' + c.esperado : c.situacao)}`}</td></tr>`).join('')}
      </tbody></table></div>` : '';
  }

  async function salvarRelatorio(formato) {
    if (!relatorio) return avisar('Abra um relatório primeiro.', 'ℹ');
    if (eletron) { await eletron.salvarRelatorio(relatorio.id, formato).catch(e => avisar(e.message)); return; }
    window.open(`/api/historico/${relatorio.id}/exportar${formato === 'html' ? '?baixar=1' : ''}`, '_blank');
  }
  $('btnPdf').addEventListener('click', () => salvarRelatorio('pdf'));
  $('btnHtml').addEventListener('click', () => salvarRelatorio('html'));
  $('btnRodarDeNovo').addEventListener('click', () => { irPara('novo'); rodar(); });

  // ---------- Histórico ----------
  async function carregarHistorico() {
    let lista = [];
    try { lista = await api('/api/historico'); } catch (e) { return status(e.message); }
    const corpo = $('listaHistorico');
    corpo.innerHTML = lista.length ? '' : '<tr><td colspan="8" class="vazio">Nenhuma rodada ainda.</td></tr>';
    const nomes = { codigo: 'Código', api: 'API', tenant: 'Multi-tenant', estresse: 'Estresse', site: 'Site' };
    for (const h of lista) {
      const tr = document.createElement('tr');
      const c = h.contagem || {};
      tr.innerHTML = `<td>${esc(dataBr(h.criadoEm))}</td><td><strong>${esc(h.projeto)}</strong></td><td>${esc((h.testes || []).map(t => nomes[t] || t).join(', ') || '—')}${h.parado ? ' (parado)' : ''}</td><td class="num nivel grave">${c.grave || 0}</td><td class="num nivel medio">${c.medio || 0}</td><td class="num">${c.leve || 0}</td><td class="num"><strong>${h.notaGeral ?? '—'}</strong></td><td><button type="button" class="btn pequeno" data-abrir>Abrir</button> <button type="button" class="btn pequeno" data-apagar aria-label="Apagar rodada">✕</button></td>`;
      tr.querySelector('[data-abrir]').addEventListener('click', async () => { await abrirRelatorio(h.id); irPara('relatorio'); });
      tr.addEventListener('dblclick', async () => { await abrirRelatorio(h.id); irPara('relatorio'); });
      tr.querySelector('[data-apagar]').addEventListener('click', async () => {
        if (!(await dialogo({ icone: '?', texto: `Apagar a rodada de ${dataBr(h.criadoEm)} (${h.projeto})?`, sim: 'Apagar', nao: 'Cancelar' }))) return;
        await api(`/api/historico/${h.id}`, { method: 'DELETE' }).catch(e => avisar(e.message));
        if (relatorio && relatorio.id === h.id) { relatorio = null; desenharRelatorio(); }
        carregarHistorico();
      });
      corpo.appendChild(tr);
    }
    // Evolução dos projetos com mais rodadas.
    const porProjeto = new Map();
    for (const h of lista) { if (!porProjeto.has(h.chave)) porProjeto.set(h.chave, []); porProjeto.get(h.chave).push(h); }
    const top = [...porProjeto.values()].sort((a, b) => b.length - a.length).slice(0, 2);
    $('historicoTopo').innerHTML = top.map(l => `<fieldset><legend>Evolução · ${esc(l[0].projeto)}</legend>${window.Graficos.evolucao(l)}</fieldset>`).join('');
  }
  $('btnAtualizarHistorico').addEventListener('click', carregarHistorico);

  // ---------- Configurações (Gemini) ----------
  async function carregarConfigIa() {
    const c = await api('/api/config');
    $('modeloIa').value = c.modeloIa || '';
    $('chaveAtual').textContent = c.temChaveIa ? `Chave salva (termina em ${c.chaveIaFinal}).` : 'Nenhuma chave salva.';
    $('dicaIa').textContent = c.temChaveIa ? '— só escreve como corrigir; os erros saem iguais sem ela' : '— coloque a chave em Configurações';
    return c;
  }
  function resultadoIa(texto, ok) {
    const el = $('resultadoIa');
    el.textContent = texto;
    el.classList.remove('escondido', 'erro-xp', 'ok-xp');
    el.classList.add(ok ? 'ok-xp' : 'erro-xp');
  }
  $('btnSalvarIa').addEventListener('click', async () => {
    const corpo = { modeloIa: $('modeloIa').value };
    if ($('chaveIa').value.trim()) corpo.chaveIa = $('chaveIa').value.trim();
    await api('/api/config', { method: 'POST', body: JSON.stringify(corpo) });
    $('chaveIa').value = '';
    await carregarConfigIa();
    resultadoIa('Salvo.', true);
  });
  $('btnTestarIa').addEventListener('click', async () => {
    resultadoIa('Testando…', true);
    const r = await api('/api/ia/testar', { method: 'POST', body: JSON.stringify({ chaveIa: $('chaveIa').value.trim() || undefined, modeloIa: $('modeloIa').value.trim() || undefined }) }).catch(e => ({ ok: false, erro: e.message }));
    resultadoIa(r.ok ? `Funcionou. O Gemini respondeu: "${r.resposta}". Clique em Salvar para guardar a chave.` : r.erro, r.ok);
  });
  $('btnApagarIa').addEventListener('click', async () => {
    if (!(await dialogo({ icone: '?', texto: 'Apagar a chave do Gemini deste computador?', sim: 'Apagar', nao: 'Cancelar' }))) return;
    await api('/api/config', { method: 'POST', body: JSON.stringify({ chaveIa: '' }) });
    await carregarConfigIa();
    resultadoIa('Chave apagada.', true);
  });

  // ---------- Atualização automática (igual ao Migrador) ----------
  function procurarAtualizacao() {
    if (!eletron || !eletron.verificarAtualizacao) return avisar('A atualização automática só funciona no app instalado.', 'ℹ');
    dialogo({ icone: '🔎', texto: 'Procurando versão nova…', sim: null, nao: 'Fechar' });
    eletron.verificarAtualizacao();
  }
  $('btnVerificarAtualizacao').addEventListener('click', procurarAtualizacao);
  if (eletron && eletron.aoAtualizar) {
    eletron.aoAtualizar(async (d) => {
      if (d.estado === 'disponivel') {
        if (await dialogo({ titulo: 'Atualização', icone: '💾', texto: `Saiu a versão ${d.versao} da Esteira de Testes (você está na ${info.versao}). Quer atualizar agora?`, notas: d.notas, sim: 'Sim, atualizar', nao: 'Agora não' })) eletron.baixarAtualizacao();
      } else if (d.estado === 'baixando') {
        dialogo({ titulo: 'Atualização', icone: '⏳', texto: `Baixando a atualização… ${d.porcentagem}%`, progresso: d.porcentagem, sim: null, nao: null });
      } else if (d.estado === 'pronto') {
        if (await dialogo({ titulo: 'Atualização', icone: '✅', texto: 'Atualização baixada. O app vai fechar e abrir de novo já na versão nova. Se preferir depois, ela é instalada quando você fechar o app.', sim: 'Reiniciar agora', nao: 'Depois' })) eletron.instalarAtualizacao();
      } else if (d.estado === 'atualizado') {
        dialogo({ titulo: 'Atualização', icone: '👍', texto: `Você já está na versão mais nova (${d.versao}).` });
      } else if (d.estado === 'erro') {
        dialogo({ titulo: 'Atualização', icone: '⚠', texto: d.mensagem });
      }
    });
  }

  // ---------- Início ----------
  (async function iniciar() {
    try { info = await api('/api/info'); } catch { /* servidor fora */ }
    $('statusVersao').textContent = `v${info.versao || '—'}`;
    $('versaoApp').textContent = info.versao ? `v${info.versao}` : '';
    desenharEsteira((info.etapas || []).map(e => ({ ...e, estado: 'fila' })));
    if (!info.siteDisponivel) $('tSite').closest('label').querySelector('.dica').textContent = 'Só funciona no app instalado (precisa do navegador interno).';
    try { const c = await carregarConfigIa(); preencherFormulario(c.formulario); if (!c.formulario) { estado.rotas = []; desenharRotas(); } } catch { desenharRotas(); }
    detectar();
    desenharCarga();
    atualizarDicas();
    mostrarContagem();
    // Se uma esteira já estava rodando (ex.: a tela recarregou), volta a acompanhar.
    try {
      const r = await api('/api/rodando');
      if (r.id) acompanhar(r.id);
      else { const lista = await api('/api/historico'); if (lista[0]) { await abrirRelatorio(lista[0].id); } }
    } catch { /* nada */ }
  })();
})();
