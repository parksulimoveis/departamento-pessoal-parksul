/* DP Park Sul · documentos: holerites, folha de ponto assinada, assinatura no dedo, férias e exames */
(function () {
  'use strict';
  const { esc, br, DOW } = window.DP;
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

  const nomeMes = ym => MESES[+ym.slice(5, 7) - 1] + ' de ' + ym.slice(0, 4);
  const tituloDoc = d => d.tipo === '13º salário' ? `13º salário · ${d.ano}${d.mes ? ' · ' + MESES[d.mes - 1] : ''}`
    : `${d.tipo} · ${d.mes ? MESES[d.mes - 1] + ' de ' : ''}${d.ano}`;
  const mesAnterior = hoje => { const [a, m] = hoje.slice(0, 7).split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };

  /** Quadro de assinatura com o dedo ou o mouse. Devolve {vazio(), png(), limpar()}. */
  function quadro(canvas) {
    const ctx2 = canvas.getContext('2d'); let riscou = false, des = false, ult = null;
    function ajustar() {
      const r = canvas.getBoundingClientRect(), k = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, r.width * k); canvas.height = Math.max(1, r.height * k);
      ctx2.setTransform(k, 0, 0, k, 0, 0); ctx2.lineWidth = 2.2; ctx2.lineCap = 'round'; ctx2.lineJoin = 'round'; ctx2.strokeStyle = '#0B1628';
      riscou = false;
    }
    const pt = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener('pointerdown', e => { des = true; ult = pt(e); canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
    canvas.addEventListener('pointermove', e => { if (!des) return; const p = pt(e); ctx2.beginPath(); ctx2.moveTo(ult.x, ult.y); ctx2.lineTo(p.x, p.y); ctx2.stroke(); ult = p; riscou = true; e.preventDefault(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => canvas.addEventListener(t, () => { des = false; }));
    canvas.style.touchAction = 'none';
    return {
      iniciar: () => requestAnimationFrame(ajustar),
      limpar: ajustar,
      vazio: () => !riscou,
      png: () => {
        // reduz e põe fundo branco, para o arquivo ficar leve
        const w = 600, h = Math.round(canvas.height * w / canvas.width) || 200, c = document.createElement('canvas');
        c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(canvas, 0, 0, w, h);
        return c.toDataURL('image/png');
      }
    };
  }

  let logoCache = null;
  async function logoDataUrl() {
    if (logoCache) return logoCache;
    const b = await fetch('logo-branco.png').then(r => r.blob());
    logoCache = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
    return logoCache;
  }

  /** Resumo do mês para a folha de ponto. */
  function resumoMes(P, ctx, colab, ym, hoje) {
    let trab = 0, saldo = 0, faltas = 0;
    const dias = P.diasDoMes(ym).map(ds => { const d = P.calcDia(ctx, colab, ds, hoje); trab += Math.max(0, d.worked || 0); saldo += d.saldo || 0; if (d.tipo === 'falta') faltas++; return { ds, d }; });
    const fim = P.diasDoMes(ym).slice(-1)[0];
    return { dias, trab, saldo, faltas, banco: P.bancoAte(ctx, colab, fim, hoje) };
  }

  /** Página da folha de ponto no visual da Park Sul, pronta para virar PDF. */
  async function folhaHTML(P, ctx, colab, ym, hoje, assinatura, quando, aparelho) {
    const r = resumoMes(P, ctx, colab, ym, hoje); const logo = await logoDataUrl();
    const linhas = r.dias.map(({ ds, d }) => `<tr${['folga', 'extra'].includes(d.tipo) ? ' style="background:#F4F1EA;color:#6B7A99"' : ''}><td><b>${DOW[P.dow(ds)]} ${ds.slice(8)}</b></td>${d.slots.map(s => `<td>${esc(s.hora) || ''}</td>`).join('')}<td>${d.worked > 0 ? P.fmt(d.worked) : ''}</td><td style="color:${d.saldo > 0 ? '#1F7A4D' : d.saldo < 0 ? '#B4441C' : '#0B1628'}">${d.saldo ? P.sinal(d.saldo) : ''}</td><td>${esc(d.txt || '')}</td></tr>`).join('');
    const th = 'style="text-align:left;font-size:9px;letter-spacing:1px;text-transform:uppercase;color:#6B7A99;border-bottom:1.5px solid #C1652F;padding:6px 5px"';
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      body{font-family:Arial,Helvetica,sans-serif;color:#0B1628;margin:0;font-size:10.5px}
      td{padding:4px 5px;border-bottom:1px solid #E4DCCD}
      .k{display:inline-block;margin-right:22px}.k small{display:block;font-size:8.5px;letter-spacing:1px;text-transform:uppercase;color:#6B7A99}.k b{font-size:14px}
    </style></head><body>
      <div style="background:#0B1628;padding:16px 22px;color:#fff">
        <table style="width:100%;border-collapse:collapse"><tr>
          <td style="border:0;padding:0;width:120px"><img src="${logo}" style="width:105px"></td>
          <td style="border:0;padding:0;text-align:right"><div style="font-size:9px;letter-spacing:1px;color:#D9733A">Departamento Pessoal</div><div style="font-size:17px;margin-top:4px">Folha de ponto · ${nomeMes(ym)}</div></td>
        </tr></table>
      </div>
      <div style="height:3px;background:#C1652F"></div>
      <div style="padding:16px 22px">
        <table style="width:100%;border-collapse:collapse;margin-bottom:12px"><tr>
          <td style="border:0;padding:0"><b style="font-size:13px">${esc(colab.nome)}</b><br><span style="color:#6B7A99">${esc(colab.cargo || '')}${colab.matricula ? ' · Matrícula ' + esc(colab.matricula) : ''} · Admissão ${br(colab.admissao)}</span></td>
        </tr></table>
        <div style="background:#F8F8F6;border:1px solid #E4DCCD;border-radius:8px;padding:10px 14px;margin-bottom:12px">
          <span class="k"><small>Trabalhado</small><b>${P.fmt(r.trab)}</b></span>
          <span class="k"><small>Saldo do mês</small><b>${P.sinal(r.saldo)}</b></span>
          <span class="k"><small>Banco de horas</small><b>${P.sinal(r.banco)}</b></span>
          <span class="k"><small>Faltas</small><b>${r.faltas}</b></span>
        </div>
        <table style="width:100%;border-collapse:collapse">
          <thead><tr><th ${th}>Dia</th><th ${th}>Entrada</th><th ${th}>Almoço</th><th ${th}>Volta</th><th ${th}>Saída</th><th ${th}>Trabalhado</th><th ${th}>Saldo</th><th ${th}>Situação</th></tr></thead>
          <tbody>${linhas}</tbody>
        </table>
        <div style="margin-top:22px;border:1px solid #E4DCCD;border-radius:8px;padding:12px 14px">
          <div style="font-size:9px;letter-spacing:1px;text-transform:uppercase;color:#6B7A99">Declaro que os horários acima conferem com a minha jornada</div>
          <img src="${assinatura}" style="height:70px;margin:6px 0 2px">
          <div style="border-top:1px solid #0B1628;padding-top:4px;width:260px"><b>${esc(colab.nome)}</b><br><span style="color:#6B7A99">Assinado em ${esc(quando)}${aparelho ? ' · ' + esc(aparelho) : ''}</span></div>
        </div>
        <p style="color:#6B7A99;font-size:8.5px;margin-top:14px">Park Sul Imóveis · Departamento Pessoal · Documento gerado pelo app do DP. Os registros originais e os ajustes ficam guardados.</p>
      </div></body></html>`;
  }

  const aparelhoCurto = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'Navegador'; };
  const agoraBR = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  /** Próximo exame de cada pessoa: devolve {vence, dias} a partir do último exame com validade. */
  function proximoExame(exames, cid, hoje) {
    const l = exames.filter(e => e.colaborador_id === cid && e.validade_meses > 0).sort((a, b) => b.data.localeCompare(a.data))[0];
    if (!l) return null;
    const d = new Date(l.data + 'T12:00:00'); d.setMonth(d.getMonth() + l.validade_meses);
    const vence = d.toISOString().slice(0, 10);
    return { vence, dias: Math.round((new Date(vence + 'T12:00:00') - new Date(hoje + 'T12:00:00')) / 864e5), ultimo: l };
  }

  /** Período aquisitivo atual e prazo para tirar as férias (cada 12 meses dão 30 dias, a tirar nos 12 seguintes). */
  function periodoFerias(colab, ferias, hoje) {
    if (!colab.admissao) return null;
    const add = (ds, m) => { const d = new Date(ds + 'T12:00:00'); d.setMonth(d.getMonth() + m); return d.toISOString().slice(0, 10); };
    let ini = colab.admissao, n = 0;
    while (add(ini, 12) <= hoje && n < 60) { ini = add(ini, 12); n++; }
    if (n === 0) return { completou: false, proximo: add(colab.admissao, 12) };
    const aqIni = add(ini, -12), aqFim = ini, limite = add(ini, 12);
    const usados = ferias.filter(f => f.colaborador_id === colab.id && f.inicio >= aqFim && f.inicio < limite).reduce((s, f) => s + f.dias, 0);
    return { completou: true, aqIni, aqFim, limite, usados, faltam: Math.max(0, 30 - usados), diasAteLimite: Math.round((new Date(limite + 'T12:00:00') - new Date(hoje + 'T12:00:00')) / 864e5) };
  }

  window.DPDocs = { MESES, nomeMes, tituloDoc, mesAnterior, quadro, folhaHTML, resumoMes, aparelhoCurto, agoraBR, proximoExame, periodoFerias };
})();
