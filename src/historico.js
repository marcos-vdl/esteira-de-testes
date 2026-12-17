// Histórico das rodadas: cada uma numa pasta com relatorio.json e os prints.
// Fica na pasta de dados do app (não se perde ao atualizar).
const fs = require('fs');
const path = require('path');

const ID = /^[a-z0-9-]{6,40}$/;
const ARQ_PRINT = /^[a-z0-9-]{1,80}\.png$/;

function criarHistorico(pasta) {
  fs.mkdirSync(pasta, { recursive: true });
  const dir = (id) => {
    if (!ID.test(String(id))) throw Object.assign(new Error('Rodada inválida.'), { status: 400 });
    return path.join(pasta, id);
  };

  function salvarPrint(id, nome, png) {
    if (!ARQ_PRINT.test(nome)) throw new Error('Nome de print inválido.');
    const d = path.join(dir(id), 'prints');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, nome), png);
  }

  function gravar(rel) {
    const d = dir(rel.id);
    fs.mkdirSync(d, { recursive: true });
    const tmp = path.join(d, 'relatorio.json.tmp');
    fs.writeFileSync(tmp, JSON.stringify(rel));
    fs.renameSync(tmp, path.join(d, 'relatorio.json'));
  }

  function ler(id) {
    try { return JSON.parse(fs.readFileSync(path.join(dir(id), 'relatorio.json'), 'utf8')); } catch (e) {
      if (e.status) throw e;
      throw Object.assign(new Error('Relatório não encontrado.'), { status: 404 });
    }
  }

  function listar() {
    let ids = [];
    try { ids = fs.readdirSync(pasta).filter(x => ID.test(x)); } catch { /* vazio */ }
    const lista = [];
    for (const id of ids) {
      try {
        const r = JSON.parse(fs.readFileSync(path.join(pasta, id, 'relatorio.json'), 'utf8'));
        lista.push({ id: r.id, criadoEm: r.criadoEm, duracaoMs: r.duracaoMs, projeto: r.projeto && r.projeto.nome, chave: r.projeto && r.projeto.chave, testes: r.testesRodados, contagem: r.contagem, notaGeral: r.notaGeral, parado: !!r.parado });
      } catch { /* rodada incompleta: ignora */ }
    }
    return lista.sort((a, b) => String(b.criadoEm).localeCompare(String(a.criadoEm)));
  }

  function caminhoPrint(id, nome) {
    if (!ARQ_PRINT.test(String(nome))) throw Object.assign(new Error('Print inválido.'), { status: 400 });
    return path.join(dir(id), 'prints', nome);
  }

  function apagar(id) {
    fs.rmSync(dir(id), { recursive: true, force: true });
  }

  function marcar(id, problemaId, estado) {
    if (!['aberto', 'resolvido', 'ignorado'].includes(estado)) throw Object.assign(new Error('Estado inválido.'), { status: 400 });
    const rel = ler(id);
    const p = rel.problemas.find(x => x.id === problemaId);
    if (!p) throw Object.assign(new Error('Problema não encontrado.'), { status: 404 });
    p.estado = estado;
    gravar(rel);
    return p;
  }

  // Compara com a rodada anterior do mesmo projeto: o que foi resolvido e o que é novo.
  function comparar(rel) {
    const anterior = listar().find(x => x.chave === rel.projeto.chave && x.id !== rel.id && !x.parado);
    if (!anterior) return null;
    let antes;
    try { antes = ler(anterior.id); } catch { return null; }
    // Estresse e contagens mudam de número a cada rodada: comparam pela regra.
    const chave = (p) => (p.area === 'estresse' || /^\d+ /.test(p.titulo) ? `${p.area}|${p.regra}|${p.onde}` : `${p.area}|${p.titulo}|${String(p.onde).replace(/:\d+$/, '')}`);
    const agora = new Set(rel.problemas.map(chave));
    const eram = new Set(antes.problemas.map(chave));
    const areasAgora = new Set(rel.testesRodados || []);
    const resolvidos = antes.problemas.filter(p => !agora.has(chave(p)) && areasAgora.has(areaParaTeste(p.area)) && p.nivel !== 'leve');
    const novos = rel.problemas.filter(p => !eram.has(chave(p)) && p.nivel !== 'leve');
    return {
      anteriorId: antes.id, anteriorEm: antes.criadoEm, notaAntes: antes.notaGeral,
      gravesAntes: (antes.contagem || {}).grave || 0,
      resolvidos: resolvidos.slice(0, 20).map(p => ({ nivel: p.nivel, titulo: p.titulo })), totalResolvidos: resolvidos.length,
      novos: novos.slice(0, 20).map(p => ({ nivel: p.nivel, titulo: p.titulo })), totalNovos: novos.length,
      estresseAntes: antes.estresse && antes.estresse.quebra ? antes.estresse.quebra.usuarios : antes.estresse ? `sem quebra até ${antes.estresse.usuarios}` : null
    };
  }

  return { gravar, ler, listar, salvarPrint, caminhoPrint, apagar, marcar, comparar };
}

function areaParaTeste(area) {
  return area === 'seguranca' ? 'codigo' : area;
}

module.exports = { criarHistorico };
