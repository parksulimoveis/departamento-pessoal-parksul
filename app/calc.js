/* DP Park Sul · regras de cálculo do ponto
   Usado pelo app do colaborador, pelo painel do RH e pelo sistema principal.

   - Tolerância (CLT, art. 58, §1º): variações de até 5 minutos por marcação, somando até 10 no dia,
     não contam. Se a soma passar de 10, conta tudo.
   - Banco de horas a partir de config.inicio_banco (04/12/2026), somado ao saldo inicial de cada pessoa.
   - Fim de semana, feriado e dia fora da jornada: a marcação fica registrada, mas só conta
     depois que o RH autoriza.
   - Abono aprovado: dia inteiro zera o dia; abono parcial (ex.: 08:30–10:30) cobre o débito
     até o número de minutos abonados.
   - Marcação "desconsiderada" pelo RH não entra no cálculo. Ajuste aprovado substitui o horário,
     mas o original continua guardado. */
(function (root) {
  'use strict';
  const min = t => { if (!t) return null; const [h, m] = String(t).slice(0, 5).split(':').map(Number); return h * 60 + m; };
  const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDia = (ds, n) => { const d = new Date(ds + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const dow = ds => new Date(ds + 'T12:00:00').getDay();
  const fmt = m => { const a = Math.abs(Math.round(m)); return `${Math.floor(a / 60)}h${String(a % 60).padStart(2, '0')}`; };
  const sinal = m => m === 0 ? '0h00' : (m > 0 ? '+' : '−') + fmt(m);
  const hojeSP = () => iso(new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })));

  /** Jornada do dia: a própria da pessoa (mais recente até a data) ou a geral. */
  function jornadaDoDia(jornadas, colabId, ds) {
    const ultima = l => l.filter(j => j.vigente_desde <= ds).sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde))[0];
    const j = ultima(jornadas.filter(j => j.colaborador_id === colabId)) || ultima(jornadas.filter(j => !j.colaborador_id));
    const d = j && j.dias && j.dias[String(dow(ds))];
    if (!d) return null;
    const ini = min(d.ini), fim = min(d.fim), intervalo = +d.intervalo || 0;
    return { ini, fim, intervalo, esperado: fim - ini - intervalo, texto: `${d.ini}–${d.fim}, ${intervalo} min de intervalo` };
  }

  /** As 4 marcações que valem no dia, com a origem de cada uma. */
  function marcasDoDia(ctx, colabId, ds) {
    const regs = ctx.marcacoes.filter(m => m.colaborador_id === colabId && m.data === ds)
      .sort((a, b) => a.registrado_em.localeCompare(b.registrado_em));
    const validas = regs.filter(m => m.avaliacao !== 'desconsiderada');
    const slots = [0, 1, 2, 3].map(i => {
      const r = validas[i];
      return { hora: r ? r.hora.slice(0, 5) : '', original: r ? r.hora.slice(0, 5) : '', marcacao: r || null, ajuste: null, pendente: null };
    });
    const ajs = ctx.ajustes.filter(a => a.colaborador_id === colabId && a.data === ds);
    ajs.filter(a => a.status === 'aprovado').sort((a, b) => String(a.decidido_em).localeCompare(String(b.decidido_em)))
      .forEach(a => { const s = slots[a.ordem - 1]; s.hora = a.hora ? a.hora.slice(0, 5) : ''; s.ajuste = a; });
    ajs.filter(a => a.status === 'pendente').forEach(a => { slots[a.ordem - 1].pendente = a; });
    return { slots, m: slots.map(s => s.hora), regs };
  }

  /** Cálculo de um dia. */
  function calcDia(ctx, colab, ds, hoje) {
    hoje = hoje || hojeSP();
    const cfg = ctx.config || {};
    const tol = cfg.tolerancia_marcacao ?? 5, tolDia = cfg.tolerancia_dia ?? 10;
    const { slots, m, regs } = marcasDoDia(ctx, colab.id, ds);
    const feriado = (ctx.feriados || []).find(f => f.data === ds);
    const J = feriado ? null : jornadaDoDia(ctx.jornadas || [], colab.id, ds);
    const abonos = (ctx.abonos || []).filter(a => a.colaborador_id === colab.id && a.data === ds);
    const abonoOk = abonos.filter(a => a.status === 'aprovado');
    const abonoDia = abonoOk.find(a => !a.inicio);
    const abonoMin = abonoOk.filter(a => a.inicio).reduce((s, a) => s + (min(a.fim) - min(a.inicio)), 0);
    const filled = m.filter(Boolean).length;
    let worked = null;
    if (m[0] && m[3]) worked = (m[1] && m[2]) ? (min(m[1]) - min(m[0])) + (min(m[3]) - min(m[2])) : (min(m[3]) - min(m[0])) - (J ? J.intervalo : 0);
    const base = { ds, slots, m, regs, J, feriado, abonos, worked, esperado: J ? J.esperado : 0, saldo: 0 };
    const D = (tipo, txt, saldo = 0, extra = {}) => ({ ...base, tipo, txt, saldo, ...extra });

    if (ds < colab.admissao || (colab.desligamento && ds > colab.desligamento)) return D('fora', '—');
    if (ds < (cfg.inicio_banco || '2026-12-04')) return D('antes', filled ? 'Antes do banco de horas' : '');
    if (ds > hoje) return D('futuro', feriado ? feriado.nome : J ? '' : 'Folga');

    if (!J) { // folga, fim de semana ou feriado
      if (!filled) return D('folga', feriado ? feriado.nome : 'Folga');
      const aut = (ctx.folgas || []).find(f => f.colaborador_id === colab.id && f.data === ds);
      const st = aut ? aut.status : 'pendente';
      // em folga vale a soma dos pares completos (entrada–saída), mesmo sem almoço
      const pares = (m[0] && m[1] ? min(m[1]) - min(m[0]) : 0) + (m[2] && m[3] ? min(m[3]) - min(m[2]) : 0);
      const w = (m[0] && m[3] && !m[1] && !m[2]) ? min(m[3]) - min(m[0]) : pares;
      return D('extra', st === 'aprovado' ? 'Trabalho em folga autorizado' : st === 'recusado' ? 'Trabalho em folga recusado' : 'Aguardando autorização do RH',
        st === 'aprovado' && w > 0 ? w : 0, { autorizacao: st, worked: w || null });
    }
    if (abonoDia) return D('abono', 'Abonado: ' + abonoDia.motivo);
    if (!filled) {
      if (ds === hoje) return D('andamento', 'Sem marcação ainda');
      const s = Math.min(0, -J.esperado + abonoMin);
      return D('falta', abonoMin ? 'Falta com abono parcial' : 'Falta', s);
    }
    const incompleta = !(m[0] && m[3]) || (!!m[1] !== !!m[2]);
    if (incompleta) return D(ds === hoje ? 'andamento' : 'incompleta', ds === hoje ? 'Em andamento' : 'Marcação incompleta: peça ajuste');

    // variações: entrada antes = crédito; saída depois = crédito; intervalo menor = crédito
    const dev = [J.ini - min(m[0]), min(m[3]) - J.fim];
    if (m[1] && m[2]) dev.push(J.intervalo - (min(m[2]) - min(m[1])));
    const pequenas = dev.filter(x => Math.abs(x) <= tol);
    const somaPeq = pequenas.reduce((a, x) => a + Math.abs(x), 0);
    const contam = somaPeq <= tolDia ? dev.map(x => Math.abs(x) <= tol ? 0 : x) : dev;
    let saldo = contam.reduce((a, x) => a + x, 0);
    if (saldo < 0 && abonoMin) {
      saldo = Math.min(0, saldo + abonoMin);
      return D('ok', saldo === 0 ? 'Abonado (parcial)' : 'Débito (com abono parcial)', saldo);
    }
    const txt = saldo === 0 ? (dev.some(Boolean) ? 'Dentro da tolerância' : 'Normal') : saldo > 0 ? 'Crédito' : 'Débito';
    return D('ok', txt, saldo);
  }

  /** Banco de horas acumulado até "ate" (inclusive). */
  function bancoAte(ctx, colab, ate, hoje) {
    hoje = hoje || hojeSP();
    const inicio = [ctx.config?.inicio_banco || '2026-12-04', colab.admissao].sort().pop();
    let t = +colab.saldo_inicial_min || 0;
    for (let ds = inicio; ds <= ate; ds = addDia(ds, 1)) t += calcDia(ctx, colab, ds, hoje).saldo;
    return t;
  }

  /** Dias de um mês ("2026-12"). */
  function diasDoMes(ym) {
    const [y, mo] = ym.split('-').map(Number); const n = new Date(y, mo, 0).getDate();
    return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);
  }

  /** Tudo que precisa de decisão do RH. */
  function pendencias(ctx, colabs, hoje) {
    hoje = hoje || hojeSP();
    const nome = id => (colabs.find(c => c.id === id) || {}).nome || '—';
    const out = [];
    ctx.ajustes.filter(a => a.status === 'pendente').forEach(a => out.push({ tipo: 'ajuste', data: a.data, colaborador_id: a.colaborador_id, nome: nome(a.colaborador_id), item: a }));
    (ctx.abonos || []).filter(a => a.status === 'pendente').forEach(a => out.push({ tipo: 'abono', data: a.data, colaborador_id: a.colaborador_id, nome: nome(a.colaborador_id), item: a }));
    ctx.marcacoes.filter(m => m.dentro_local === false && !m.avaliacao).forEach(m => out.push({ tipo: 'local', data: m.data, colaborador_id: m.colaborador_id, nome: nome(m.colaborador_id), item: m }));
    const vistos = new Set();
    ctx.marcacoes.forEach(m => {
      const k = m.colaborador_id + m.data; if (vistos.has(k)) return; vistos.add(k);
      const c = colabs.find(x => x.id === m.colaborador_id); if (!c) return;
      const d = calcDia(ctx, c, m.data, hoje);
      if (d.tipo === 'extra' && d.autorizacao === 'pendente') out.push({ tipo: 'folga', data: m.data, colaborador_id: c.id, nome: c.nome, item: d });
      if (d.tipo === 'incompleta' && !d.slots.some(s => s.pendente)) out.push({ tipo: 'incompleta', data: m.data, colaborador_id: c.id, nome: c.nome, item: d });
    });
    return out.sort((a, b) => a.data.localeCompare(b.data));
  }

  root.PontoCalc = { min, hhmm, iso, addDia, dow, fmt, sinal, hojeSP, jornadaDoDia, marcasDoDia, calcDia, bancoAte, diasDoMes, pendencias };
  if (typeof module !== 'undefined') module.exports = root.PontoCalc;
})(typeof window !== 'undefined' ? window : globalThis);
