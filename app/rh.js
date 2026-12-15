/* DP Park Sul · painel do RH */
(function () {
  'use strict';
  const { sb, esc, $, br, DOW, ORD, ORDL, erroMsg, ok, carregar, enviarArquivo, abrirArquivo, tema, comprovanteHTML } = window.DP;
  const P = window.PontoCalc;
  const D = window.DPDocs;
  let ctx = null, aba = 'inicio';
  const ativos = () => ctx.colaboradores.filter(c => c.ativo).sort((a, b) => a.nome.localeCompare(b.nome));
  const col = id => (ctx.todos || ctx.colaboradores).find(c => c.id === id);
  const primeiro = c => c ? c.nome.split(' ')[0] : '—';
  const sinalCls = m => m > 0 ? 'pos' : m < 0 ? 'neg' : '';
  const parseSaldo = s => { s = String(s || '').trim(); if (!s) return 0; if (!/^-?\d{1,4}(:\d{2})?$/.test(s)) throw new Error('Saldo inválido. Use o formato -18:00 ou 4:30.'); const neg = s.startsWith('-'); const [h, m] = s.replace('-', '').split(':').map(Number); return (neg ? -1 : 1) * (h * 60 + (m || 0)); };
  const fmtSaldo = m => (m < 0 ? '-' : '') + Math.floor(Math.abs(m) / 60) + ':' + String(Math.abs(m) % 60).padStart(2, '0');

  tema();
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  /* ---------- login ---------- */
  $('#fLogin').addEventListener('submit', async e => {
    e.preventDefault(); $('#lMsg').textContent = '';
    const { error } = await sb.auth.signInWithPassword({ email: $('#lEmail').value.trim(), password: $('#lSenha').value });
    if (error) $('#lMsg').textContent = /invalid/i.test(error.message) ? 'E-mail ou senha incorretos.' : erroMsg(error); else { try { localStorage.setItem('dp-salvou','1'); if (window.PasswordCredential) navigator.credentials.store(new PasswordCredential({ id: $('#lEmail').value.trim(), password: $('#lSenha').value })); } catch (err) {} iniciar(); }
  });
  $('#sair').addEventListener('click', async () => { await sb.auth.signOut(); location.reload(); });
  // Esqueci minha senha: o link chega no e-mail cadastrado e volta para esta tela
  ['#lReset', '#lPrim'].forEach(id => $(id).addEventListener('click', async () => {
    const prim = id === '#lPrim';
    const m = $('#lMsg'), email = $('#lEmail').value.trim(); m.classList.remove('ok');
    if (!email) { m.textContent = 'Digite seu e-mail acima.'; $('#lEmail').focus(); return; }
    const volta = location.origin + location.pathname + (prim ? '?primeiro=1' : '');
    const { error } = prim
      ? await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: volta } })
      : await sb.auth.resetPasswordForEmail(email, { redirectTo: volta });
    if (error && /sem acesso|hook|not allowed|signups/i.test(error.message)) { m.textContent = 'Tá sem acesso? Fale com a gerência.'; return; }
    if (error && !/rate|seconds/i.test(error.message)) { m.textContent = erroMsg(error); return; }
    if (error) { m.textContent = 'Aguarde um minutinho e tente de novo.'; return; }
    m.classList.add('ok'); m.textContent = 'Pronto! Se o seu e-mail estiver cadastrado, o link para criar a senha chega em instantes. Não chegou? Fale com a gerência.';
  }));
  let recuperando = /type=(recovery|invite)/.test(window.DP.HASH_INICIAL || '') || new URLSearchParams(location.search).has('primeiro');
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') { recuperando = true; $('#v-login').hidden = true; $('#v-senha').hidden = false; } });
  $('#fSenha').addEventListener('submit', async e => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: $('#nSenha').value });
    if (error) { $('#nMsg').textContent = erroMsg(error); return; }
    recuperando = false; history.replaceState(null, '', location.pathname); location.reload();
  });

  /* Login automático da gerência: quem já entrou no Sistema Park Sul como master abre o DP sem senha.
     O servidor do DP confere o acesso no Sistema Park Sul; o navegador não decide nada sozinho. */
  async function entrarPeloSistema() {
    let tk = null;
    try { const x = JSON.parse(localStorage.getItem('qc_api') || 'null'); if (x && x.tk && x.ate > Date.now()) tk = x.tk; } catch (e) {}
    if (!tk || !window.DP.driveLigado()) return false;
    $('#status').textContent = 'Entrando com o seu acesso do Sistema Park Sul…';
    try {
      const j = await window.DP.ssoSistema(tk);
      const { error } = await sb.auth.verifyOtp({ token_hash: j.token_hash, type: 'magiclink' });
      $('#status').textContent = '';
      return !error;
    } catch (e) { $('#status').textContent = ''; return false; }
  }
  async function iniciar() {
    let { data } = await sb.auth.getSession();
    if (!data.session && !recuperando && await entrarPeloSistema()) ({ data } = await sb.auth.getSession());
    if (!data.session) { $('#v-login').hidden = false; return; }
    if (recuperando) { $('#v-login').hidden = true; $('#v-senha').hidden = false; return; }
    try {
      await sb.rpc('vincular_conta');
      const rh = ok(await sb.rpc('sou_rh'));
      if (!rh) { $('#v-login').hidden = false; $('#lMsg').textContent = 'Este acesso é só da gestão. Para o seu ponto, use o app do colaborador.'; await sb.auth.signOut(); return; }
      $('#v-login').hidden = true; $('#v-rh').hidden = false; $('#sair').hidden = false; $('#modo').hidden = false;
      await recarregar();
      try { const { data: s } = await sb.auth.getSession(); const me = (ctx.todos || ctx.colaboradores).find(c => c.user_id === s.session.user.id); window.__dpEu = me ? me.nome : ''; render(); if (window.DPMenu) window.DPMenu.usuario(me ? me.nome : s.session.user.email, s.session.user.email, 'Gestão'); } catch (e) {}
      ['marcacoes', 'ajustes', 'abonos', 'autorizacoes_folga'].reduce((ch, t) => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, agendar), sb.channel('rh')).subscribe();
      setInterval(() => recarregar().catch(() => {}), 120000);
    } catch (e) { $('#status').textContent = 'Não foi possível carregar: ' + erroMsg(e); }
  }
  let tAg = null; function agendar() { clearTimeout(tAg); tAg = setTimeout(() => recarregar().catch(() => {}), 800); }
  async function recarregar() {
    const hoje = P.hojeSP();
    const desde = [P.addDia(hoje, -400), '2026-12-01'].sort().pop();
    ctx = await carregar(desde);
    ctx.todos = ctx.colaboradores; ctx.colaboradores = ctx.todos.filter(c => c.bate_ponto !== false); // acesso só de gestão não entra no ponto
    $('#status').textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    render();
  }

  /* ---------- abas ---------- */
  document.querySelectorAll('#rhnav button').forEach(b => b.addEventListener('click', () => { aba = b.dataset.t; render(); }));
  function render() {
    if (!ctx) return;
    document.querySelectorAll('#rhnav button').forEach(b => b.setAttribute('aria-current', b.dataset.t === aba ? 'page' : 'false'));
    ['inicio', 'hoje', 'pend', 'espelho', 'docs', 'ferias', 'equipe', 'config'].forEach(t => { $('#t-' + t).hidden = t !== aba; });
    $('#rhCab').hidden = aba === 'inicio'; $('#rhnav').hidden = aba === 'inicio';
    const TIT = { hoje: 'Ponto de hoje', pend: 'Pendências', espelho: 'Espelho de ponto', docs: 'Holerites e folhas', ferias: 'Férias e exames', equipe: 'Colaboradores', config: 'Local e feriados' };
    $('#rhT').textContent = TIT[aba] || ''; $('#rhSub').hidden = !['hoje', 'espelho'].includes(aba);
    $('#hData').textContent = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: 'numeric', month: 'long' });
    $('#hIni').textContent = br(ctx.config.inicio_banco);
    const pend = P.pendencias(ctx, ctx.colaboradores);
    $('#nPend').textContent = pend.length ? `(${pend.length})` : '';
    if (aba === 'inicio') renderInicio(pend);
    if (aba === 'hoje') renderHoje();
    if (aba === 'pend') renderPend(pend);
    if (aba === 'espelho') renderEspelho();
    if (aba === 'equipe') renderEquipe();
    if (aba === 'docs') renderDocs();
    if (aba === 'ferias') renderFerias();
    if (aba === 'config') renderConfig();
  }

  /* ---------- início (igual ao protótipo) ---------- */
  document.addEventListener('click', e => { const b = e.target.closest('[data-ir]'); if (!b) return; aba = b.dataset.ir; render(); scrollTo(0, 0); });
  const IC = {
    ponto: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    pend: '<svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
    esp: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7 13h4M7 17h8"/></svg>',
    equipe: '<svg viewBox="0 0 24 24"><path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.8M16 4.2a3 3 0 0 1 0 5.6"/></svg>',
    ferias: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    docs: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>',
    config: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>'
  };
  function renderInicio(pendL) {
    const hoje = P.hojeSP(); const at = ativos();
    const h = +new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hour12: false });
    let nome = ''; try { nome = window.__dpEu || ''; } catch (e) {}
    const pn = nome && !/^gest/i.test(nome) ? nome.split(' ')[0] : '';
    $('#iOla').textContent = (h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite') + (pn ? ', ' + pn.charAt(0) + pn.slice(1).toLowerCase() : '') + '.';
    $('#iAv').textContent = (pn || 'DP').slice(0, pn ? 1 : 2).toUpperCase();
    $('#iData').textContent = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: 'numeric', month: 'long' });
    // números do dia
    let marcaram = 0, vence = 0; const exN = [];
    at.forEach(c => {
      const d = P.calcDia(ctx, c, hoje, hoje); if (d.m.filter(Boolean).length) marcaram++;
      const pf = D.periodoFerias(c, ctx.ferias || [], hoje); if (pf && pf.completou && pf.faltam && pf.diasAteLimite <= 90) vence++;
      const ex = D.proximoExame(ctx.exames || [], c.id, hoje); if (ex && ex.dias <= 30) exN.push(c.nome.split(' ')[0]);
    });
    const pend = pendL.length;
    const al = [];
    if (exN.length) al.push(['ferias', `<b>${exN.length}</b>&nbsp;exame(s) periódico(s) para pedir no Agios: ${esc(exN.join(', '))}`]);
    if (pend) al.push(['pend', `<b>${pend}</b>&nbsp;pendência(s) para você avaliar`]);
    if (vence) al.push(['ferias', `<b>${vence}</b>&nbsp;férias vencendo em até 90 dias`]);
    $('#iAlert').innerHTML = al.map(([t, x]) => `<button type="button" class="hrow" data-ir="${t}"><i></i><span>${x}</span><em>›</em></button>`).join('');
    // férias nos próximos 30 dias
    const lim = P.addDia(hoje, 30);
    const fer = (ctx.ferias || []).filter(f => f.tipo !== 'venda' && f.inicio <= lim && P.addDia(f.inicio, f.dias - 1) >= hoje).sort((a, b) => a.inicio.localeCompare(b.inicio));
    $('#iFer').innerHTML = fer.length ? fer.map(f => `<div class="hw-row"><b>${f.dias}d</b><span>${esc((col(f.colaborador_id) || {}).nome || '—')} · ${br(f.inicio)} a ${br(P.addDia(f.inicio, f.dias - 1))}</span></div>`).join('') : '<div class="hw-row">Ninguém de férias nos próximos 30 dias.</div>';
    $('#iHoje').innerHTML = [[marcaram, 'Marcaram hoje', `ponto · de ${at.length} colaboradores`, 'hoje'], [pend, 'Pendências', 'para avaliar · ajustes, atestados e folgas', 'pend'], [vence, 'Vencendo', 'férias · em até 90 dias', 'ferias'], [exN.length, 'A pedir', 'exames · no Agios (SESI)', 'ferias']]
      .map(([n, t, s, a]) => `<button type="button" class="hw-c" data-ir="${a}"><span class="n">${n}</span><span><b>${t}</b><small>${s}</small></span></button>`).join('');
    const tiles = [['hoje', IC.ponto, 'Ponto · banco de horas', 'Ponto de hoje', ''], ['pend', IC.pend, 'Ajustes · atestados · folgas', 'Pendências', pend ? pend + ' para ver' : ''], ['espelho', IC.esp, 'Mês a mês', 'Espelho de ponto', ''],
      ['equipe', IC.equipe, 'Pessoas', 'Colaboradores', at.length + ' ativos'], ['ferias', IC.ferias, 'Calendário · exames', 'Férias e exames', ''], ['docs', IC.docs, 'Holerites · folhas assinadas', 'Holerites e folhas', ''], ['config', IC.config, 'Local do ponto · feriados', 'Local e feriados', '']];
    renderOcorr();
    $('#iTiles').innerHTML = tiles.map(([a, ic, k, t, bd]) => `<button type="button" class="tile" data-ir="${a}">${bd ? `<span class="bd">${esc(bd)}</span>` : ''}<span class="tic">${ic}</span><small>${k}</small><b>${t}</b><span class="chev">›</span></button>`).join('');
  }

  /* ---------- calendário de ocorrências da equipe (pessoas x dias) ---------- */
  let ocYm = null;
  $('#ocAnt').addEventListener('click', () => { ocYm = P.addDia(ocYm + '-01', -1).slice(0, 7); renderOcorr(); });
  $('#ocProx').addEventListener('click', () => { ocYm = P.addDia(ocYm + '-28', 7).slice(0, 7); renderOcorr(); });
  $('#ocW').addEventListener('click', e => { const t = e.target.closest('[data-oc]'); if (!t) return; const [c, ds] = t.dataset.oc.split('|'); aba = 'espelho'; render(); $('#eCol').value = c; $('#eMes').value = ds.slice(0, 7); renderEspelho(); scrollTo(0, 0); });
  function situacaoDia(c, ds, hoje) {
    const f = (ctx.ferias || []).find(x => x.colaborador_id === c.id && x.tipo !== 'venda' && x.inicio <= ds && P.addDia(x.inicio, x.dias - 1) >= ds);
    const d = P.calcDia(ctx, c, ds, hoje);
    if (d.tipo === 'fora') return ['s-out', 'Fora do período de contrato'];
    if (f) return ['s-fer', `Férias (${br(f.inicio)} a ${br(P.addDia(f.inicio, f.dias - 1))})`];
    if (d.feriado && !d.m.some(Boolean)) return ['s-hol', d.feriado.nome];
    const pend = (d.abonos || []).find(a => a.status === 'pendente');
    if (d.tipo === 'extra') return ['s-ext', d.txt];
    if (d.tipo === 'abono') return ['s-abo', d.txt];
    if (d.tipo === 'falta') return [pend ? 's-abo pend' : 's-fal', pend ? 'Faltou · atestado enviado, aguardando você' : 'Faltou: nenhuma batida no dia'];
    if (d.tipo === 'incompleta') return ['s-inc', d.txt + ' · ' + d.m.map(x => x || '—').join(' ')];
    if (d.tipo === 'ok') return ['s-ok' + (d.saldo < 0 ? ' deb' : d.saldo > 0 ? ' cred' : ''), `${d.txt} · ${d.m.filter(Boolean).join(' ')}${d.saldo ? ' · ' + P.sinal(d.saldo) : ''}`];
    if (d.tipo === 'andamento') return ['s-and', d.txt];
    if (!d.J) return ['s-fds', d.txt || 'Folga'];
    return ['', ''];
  }
  function renderOcorr() {
    const hoje = P.hojeSP(); if (!ocYm) ocYm = hoje.slice(0, 7);
    const [y, m] = ocYm.split('-').map(Number);
    $('#ocT').textContent = MES[m - 1].charAt(0).toUpperCase() + MES[m - 1].slice(1) + ' ' + y;
    const dias = P.diasDoMes(ocYm); const L = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
    const exm = {}; (ctx.exames || []).forEach(e => { exm[e.colaborador_id + '|' + e.data] = e.tipo; });
    let h = `<table class="oc-t"><thead><tr><th class="oc-n">Colaborador</th>${dias.map(ds => { const w = P.dow(ds); return `<th class="${w === 0 || w === 6 ? 'we' : ''}${ds === hoje ? ' hj' : ''}"><small>${L[w]}</small>${+ds.slice(8)}</th>`; }).join('')}</tr></thead><tbody>`;
    ativos().forEach(c => {
      h += `<tr><th class="oc-n">${esc(c.nome.split(' ')[0])}<small>${esc(/^gerente/i.test(c.cargo || '') ? 'Gerente' : (c.cargo || ''))}</small></th>`;
      let antF = false;
      dias.forEach((ds, i) => {
        const fut = ds > hoje; let [cls, tip] = fut ? ['', ''] : situacaoDia(c, ds, hoje);
        if (fut) { const f = (ctx.ferias || []).find(x => x.colaborador_id === c.id && x.tipo !== 'venda' && x.inicio <= ds && P.addDia(x.inicio, x.dias - 1) >= ds); if (f) { cls = 's-fer'; tip = `Férias (${br(f.inicio)} a ${br(P.addDia(f.inicio, f.dias - 1))})`; } else if (P.calcDia(ctx, c, ds, hoje).feriado) { cls = 's-hol'; tip = P.calcDia(ctx, c, ds, hoje).feriado.nome; } else if (!P.jornadaDoDia(ctx.jornadas || [], c.id, ds)) cls = 's-fds'; }
        const ex = exm[c.id + '|' + ds]; if (ex) tip = (tip ? tip + ' · ' : '') + 'Exame ' + ex;
        const ehF = cls === 's-fer', ini = ehF && !antF; antF = ehF;
        h += `<td class="${ds === hoje ? 'hj' : ''}"><button type="button" class="oc-c ${cls}${ini ? ' ini' : ''}${ex ? ' exa' : ''}" data-oc="${esc(c.id)}|${ds}" title="${esc(br(ds) + (tip ? ' · ' + tip : ''))}" aria-label="${esc(c.nome + ', ' + br(ds) + (tip ? ': ' + tip : ''))}">${ini ? 'Férias' : ''}</button></td>`;
      });
      h += '</tr>';
    });
    $('#ocW').innerHTML = h + '</tbody></table>';
  }

  /* ---------- hoje ---------- */
  function renderHoje() {
    const hoje = P.hojeSP(); let trabalhando = 0, semMarca = 0, fora = 0;
    const rows = ativos().map(c => {
      const d = P.calcDia(ctx, c, hoje, hoje); const n = d.m.filter(Boolean).length;
      if (n && n < 4 && n !== 2) trabalhando++; if (!n && d.J && d.tipo !== 'abono') semMarca++;
      if (d.slots.some(s => s.marcacao && s.marcacao.dentro_local === false)) fora++;
      const banco = P.bancoAte(ctx, c, hoje, hoje);
      const sit = d.tipo === 'abono' ? d.txt : !d.J ? (n ? d.txt : 'Folga') : !n ? 'Ainda não marcou' : n === 1 || n === 3 ? 'Trabalhando' : n === 2 ? 'No almoço' : 'Encerrou o dia';
      return `<tr><td><b>${esc(c.nome)}</b><br><small style="color:var(--mute)">${esc(c.cargo || '')}</small></td>${d.slots.map(s => `<td class="h${s.marcacao && s.marcacao.dentro_local === false ? ' fora' : ''}">${esc(s.hora)}</td>`).join('')}<td>${esc(sit)}</td><td class="${sinalCls(banco)}">${P.sinal(banco)}</td></tr>`;
    });
    $('#hTb').innerHTML = rows.join('') || '<tr><td colspan="7" class="note">Nenhum colaborador cadastrado.</td></tr>';
    const pend = P.pendencias(ctx, ctx.colaboradores).length;
    $('#hStats').innerHTML = [[trabalhando, 'trabalhando agora'], [semMarca, 'ainda não marcaram hoje'], [fora, 'marcaram fora do local hoje'], [pend, 'pendências para você']].map(([n, t]) => `<div class="stat"><b>${n}</b><span>${t}</span></div>`).join('');
  }

  /* ---------- pendências ---------- */
  function renderPend(l) {
    const dd = ds => `${DOW[P.dow(ds)]} ${br(ds)}`;
    $('#pList').innerHTML = l.length ? l.map(x => {
      const nm = `<b>${esc(primeiro(col(x.colaborador_id)))}</b> · ${dd(x.data)}`;
      if (x.tipo === 'ajuste') { const a = x.item; const atual = P.marcasDoDia(ctx, a.colaborador_id, a.data).slots[a.ordem - 1].hora || 'vazio';
        return `<div><span class="t">${nm} · pede ${ORDL[a.ordem - 1]} às <b>${esc((a.hora || '').slice(0, 5))}</b> (no espelho: ${esc(atual)}) · ${esc(a.motivo)}</span><button class="btn sm" data-ajok="${a.id}">Aprovar</button><button class="btn ghost sm" data-ajno="${a.id}">Recusar</button></div>`; }
      if (x.tipo === 'abono') { const a = x.item;
        return `<div><span class="t">${nm} · ${esc(a.motivo)} · ${a.inicio ? `${a.inicio.slice(0, 5)} às ${a.fim.slice(0, 5)}` : 'dia inteiro'}${a.observacao ? ' · ' + esc(a.observacao) : ''}${a.anexo_drive_id ? ` · <button class="link" data-arq="${esc(a.anexo_drive_id)}">ver ${esc(a.anexo_nome || 'arquivo')}</button>` : ' · sem anexo'}</span><button class="btn sm" data-abok="${a.id}">Abonar</button><button class="btn ghost sm" data-abno="${a.id}">Recusar</button></div>`; }
      if (x.tipo === 'local') { const m = x.item;
        return `<div><span class="t">${nm} · ${esc(m.hora.slice(0, 5))} fora da imobiliária${m.distancia_m != null ? ` (a ${m.distancia_m >= 1000 ? (m.distancia_m / 1000).toFixed(1).replace('.', ',') + ' km' : m.distancia_m + ' m'})` : ' (sem localização)'}${m.ip ? ' · IP ' + esc(m.ip) : ''}${m.lat != null ? ` · <a class="link" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q=${encodeURIComponent(m.lat + ',' + m.lng)}">ver no mapa</a>` : ''}</span><button class="btn sm" data-mok="${m.id}">Aceitar</button><button class="btn ghost sm" data-mno="${m.id}">Desconsiderar</button></div>`; }
      if (x.tipo === 'folga') { const d = x.item;
        return `<div><span class="t">${nm} · trabalhou em ${d.feriado ? 'feriado (' + esc(d.feriado.nome) + ')' : 'dia de folga'} · ${esc(d.m.filter(Boolean).join(' – '))}${d.worked > 0 ? ' · ' + P.fmt(d.worked) : ''}</span><button class="btn sm" data-fok="${esc(x.colaborador_id)}|${x.data}">Autorizar</button><button class="btn ghost sm" data-fno="${esc(x.colaborador_id)}|${x.data}">Recusar</button></div>`; }
      return `<div><span class="t">${nm} · marcação incompleta (${esc(x.item.m.map(v => v || '—').join(' · '))})</span><button class="btn ghost sm" data-ver="${esc(x.colaborador_id)}|${x.data}">Abrir no espelho</button></div>`;
    }).join('') : '<div><span class="t">Nada pendente. Tudo em dia.</span></div>';
  }
  async function acao(fn, args, b) { b.disabled = true; try { ok(await sb.rpc(fn, args)); await recarregar(); } catch (e) { alert(erroMsg(e)); b.disabled = false; } }
  document.addEventListener('click', e => {
    const b = e.target.closest('button,a'); if (!b || !b.dataset) return; const d = b.dataset;
    if (d.ajok) acao('decidir_ajuste', { p_id: +d.ajok, p_aprovar: true }, b);
    if (d.ajno) acao('decidir_ajuste', { p_id: +d.ajno, p_aprovar: false }, b);
    if (d.abok) acao('decidir_abono', { p_id: +d.abok, p_aprovar: true }, b);
    if (d.abno) acao('decidir_abono', { p_id: +d.abno, p_aprovar: false }, b);
    if (d.mok) acao('avaliar_marcacao', { p_id: +d.mok, p_aceitar: true }, b);
    if (d.mno) { if (confirm('Desconsiderar esta marcação? Ela continua guardada, mas sai do cálculo.')) acao('avaliar_marcacao', { p_id: +d.mno, p_aceitar: false }, b); }
    if (d.fok || d.fno) { const [c, ds] = (d.fok || d.fno).split('|'); acao('decidir_folga', { p_colaborador: c, p_data: ds, p_aprovar: !!d.fok }, b); }
    if (d.arq) abrirArquivo(d.arq);
    if (d.ver) { const [c, ds] = d.ver.split('|'); aba = 'espelho'; $('#eCol').value = c; $('#eMes').value = ds.slice(0, 7); render(); }
    if (d.nsr) { const m = ctx.marcacoes.find(x => String(x.nsr) === d.nsr); if (m) { $('#compB').innerHTML = comprovanteHTML(m, col(m.colaborador_id)); $('#dComp').showModal(); } }
  });

  /* ---------- espelho ---------- */
  $('#eMes').value = P.hojeSP().slice(0, 7);
  $('#eCol').addEventListener('change', renderEspelho); $('#eMes').addEventListener('change', renderEspelho);
  function linhasEspelho(c, ym) { const hoje = P.hojeSP(); return P.diasDoMes(ym).map(ds => P.calcDia(ctx, c, ds, hoje)); }
  function renderEspelho() {
    const sel = $('#eCol'); const cur = sel.value;
    sel.innerHTML = ativos().map(c => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join(''); if (cur) sel.value = cur;
    const c = col(sel.value); if (!c) { $('#eTb').innerHTML = ''; return; }
    const ym = $('#eMes').value || P.hojeSP().slice(0, 7); const hoje = P.hojeSP();
    const dias = linhasEspelho(c, ym); let tot = 0, cr = 0, db = 0, trab = 0;
    $('#eTb').innerHTML = dias.map(d => {
      tot += d.saldo; if (d.saldo > 0) cr += d.saldo; else db += d.saldo; if (d.worked > 0 && !['fora', 'antes'].includes(d.tipo)) trab += d.worked;
      const off = ['folga', 'extra'].includes(d.tipo) || (d.tipo === 'futuro' && !d.J);
      const cel = d.slots.map((s, i) => {
        const tip = [s.marcacao ? `Registrado ${s.marcacao.hora.slice(0, 5)} · nº ${s.marcacao.nsr}${s.marcacao.ip ? ' · IP ' + s.marcacao.ip : ''}` : '', s.ajuste ? `Ajustado de ${s.original || 'vazio'} para ${s.hora || 'vazio'} (${s.ajuste.motivo})` : '', s.pendente ? `Pedido: ${(s.pendente.hora || '').slice(0, 5)} (${s.pendente.motivo})` : ''].filter(Boolean).join(' · ');
        const cls = `h${s.ajuste ? ' adj' : ''}${s.marcacao && s.marcacao.dentro_local === false && s.marcacao.avaliacao !== 'aceita' ? ' fora' : ''}${s.pendente ? ' pend' : ''}`;
        return `<td class="${cls}" title="${esc(tip)}">${s.marcacao && !s.ajuste ? `<button class="link" style="padding:0;text-decoration:none;color:inherit" data-nsr="${esc(s.marcacao.nsr)}">${esc(s.hora)}</button>` : esc(s.hora)}</td>`;
      }).join('');
      const pode = d.ds <= hoje && !['fora'].includes(d.tipo);
      return `<tr class="${off ? 'off' : ''}"><td><b>${DOW[P.dow(d.ds)]} ${d.ds.slice(8)}</b></td>${cel}<td>${d.worked > 0 ? P.fmt(d.worked) : ''}</td><td class="${sinalCls(d.saldo)}">${d.saldo ? P.sinal(d.saldo) : ''}</td><td>${esc(d.txt)}</td><td class="noprint">${pode ? `<button class="btn ghost sm" data-aj="${d.ds}">Ajustar</button> <button class="btn ghost sm" data-ab="${d.ds}">Abonar</button>` : ''}</td></tr>`;
    }).join('');
    const ult = [P.diasDoMes(ym).pop(), hoje].sort()[0];
    const banco = P.bancoAte(ctx, c, ult, hoje);
    $('#eStats').innerHTML = [[P.fmt(trab), 'trabalhadas no mês'], [P.sinal(tot), 'saldo do mês', sinalCls(tot)], [P.sinal(cr), 'a mais'], [P.sinal(db), 'a menos'], [P.sinal(banco), `banco em ${br(ult)}`, sinalCls(banco)]]
      .map(([v, t, k]) => `<div class="stat"><b class="${k || ''}">${v}</b><span>${t}</span></div>`).join('');
    const abs = ctx.abonos.filter(a => a.colaborador_id === c.id && a.data.startsWith(ym));
    $('#eAbList').innerHTML = abs.length ? abs.map(a => `<div><span><b>${br(a.data)}</b> · ${esc(a.motivo)} · ${a.inicio ? `${a.inicio.slice(0, 5)} às ${a.fim.slice(0, 5)}` : 'dia inteiro'}${a.observacao ? '<br><small>' + esc(a.observacao) + '</small>' : ''}</span><span class="r">${a.anexo_drive_id ? `<button class="link" data-arq="${esc(a.anexo_drive_id)}">ver anexo</button> · ` : ''}<span class="pill ${a.status === 'aprovado' ? 'ok' : a.status === 'pendente' ? 'warn' : 'mute'}">${esc(a.status)}</span></span></div>`).join('') : '<p class="note" style="margin:0">Nenhum abono neste mês.</p>';
  }
  $('#eTb').addEventListener('click', e => { const b = e.target.closest('[data-aj],[data-ab]'); if (!b) return; if (b.dataset.aj) abrirAjuste(b.dataset.aj); else abrirAbono(b.dataset.ab); });
  $('#eAb').addEventListener('click', () => abrirAbono(P.hojeSP()));
  $('#ePrint').addEventListener('click', () => print());
  $('#eCsv').addEventListener('click', () => {
    const c = col($('#eCol').value); if (!c) return; const ym = $('#eMes').value;
    const q = v => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@\t\r])/, "'$1")}"`;
    const linhas = [['Data', 'Dia', 'Entrada', 'Saída almoço', 'Volta', 'Saída', 'Trabalhado', 'Saldo (min)', 'Situação']]
      .concat(linhasEspelho(c, ym).map(d => [br(d.ds), DOW[P.dow(d.ds)], ...d.m, d.worked > 0 ? P.fmt(d.worked) : '', d.saldo, d.txt]));
    const blob = new Blob(['﻿' + linhas.map(l => l.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `ponto-${c.nome.split(' ')[0].toLowerCase()}-${ym}.csv`; a.click();
  });

  function abrirAjuste(ds) {
    const c = col($('#eCol').value); if (!c) return;
    $('#ajData').value = ds; $('#ajData').max = P.hojeSP();
    const k = P.marcasDoDia(ctx, c.id, ds).m.findIndex(v => !v);
    $('#ajOrdem').value = String(k < 0 ? 1 : k + 1); $('#ajHora').value = ''; $('#ajMotivo').value = ''; $('#ajMsg').textContent = '';
    ajInfo(); $('#dAj').showModal();
  }
  function ajInfo() { const c = col($('#eCol').value); const s = P.marcasDoDia(ctx, c.id, $('#ajData').value).slots[+$('#ajOrdem').value - 1];
    $('#ajInfo').textContent = `${c.nome} · no espelho: ${s.hora || 'vazio'}${s.original && s.original !== s.hora ? ` (registrado originalmente às ${s.original})` : ''}. O registro original nunca é apagado.`;
    if (!$('#ajHora').value) $('#ajHora').value = s.hora || ''; }
  $('#ajData').addEventListener('change', ajInfo); $('#ajOrdem').addEventListener('change', () => { $('#ajHora').value = ''; ajInfo(); });
  $('#fAj').addEventListener('submit', async e => {
    e.preventDefault(); $('#ajOk').disabled = true;
    try { ok(await sb.rpc('salvar_ajuste', { p_colaborador: $('#eCol').value, p_data: $('#ajData').value, p_ordem: +$('#ajOrdem').value, p_hora: $('#ajHora').value || null, p_motivo: $('#ajMotivo').value }));
      $('#dAj').close(); await recarregar(); }
    catch (err) { $('#ajMsg').textContent = erroMsg(err); } finally { $('#ajOk').disabled = false; }
  });

  function abrirAbono(ds) { $('#fAb').reset(); $('#abData').value = ds; $('#abHoras').hidden = true; $('#abMsg').textContent = ''; $('#dAb').showModal(); }
  $('#abDia').addEventListener('change', () => { $('#abHoras').hidden = $('#abDia').checked; });
  $('#fAb').addEventListener('submit', async e => {
    e.preventDefault(); const msg = $('#abMsg'); msg.className = 'msg'; const dia = $('#abDia').checked; const cid = $('#eCol').value;
    if (!dia && (!$('#abIni').value || !$('#abFim').value || $('#abFim').value <= $('#abIni').value)) { msg.className = 'msg err'; msg.textContent = 'Informe o horário de início e de fim.'; return; }
    $('#abOk').disabled = true;
    try {
      let anexo = null; const f = $('#abArq').files[0];
      if (f) { msg.textContent = 'Enviando o arquivo para o Drive…'; anexo = await enviarArquivo(f, cid); }
      ok(await sb.rpc('salvar_abono', { p_colaborador: cid, p_data: $('#abData').value, p_inicio: dia ? null : $('#abIni').value, p_fim: dia ? null : $('#abFim').value,
        p_motivo: $('#abMotivo').value, p_observacao: $('#abObs').value, p_anexo_drive_id: anexo ? anexo.id : null, p_anexo_nome: anexo ? anexo.nome : null }));
      $('#dAb').close(); await recarregar();
    } catch (err) { msg.className = 'msg err'; msg.textContent = erroMsg(err); } finally { $('#abOk').disabled = false; }
  });


  /* ---------- holerites e folhas assinadas ---------- */
  const opcoesCol = () => ativos().map(c => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
  $('#dMes').innerHTML = '<option value="">—</option>' + D.MESES.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  { const [a, m] = D.mesAnterior(P.hojeSP()).split('-'); $('#dAno').value = a; $('#dMes').value = String(+m); $('#dAnoF').value = P.hojeSP().slice(0, 4); $('#fMesF').value = D.mesAnterior(P.hojeSP()); }
  $('#dTipo').addEventListener('change', () => { if ($('#dTipo').value === '13º salário') $('#dMes').value = ''; });
  ['#dAnoF', '#fMesF'].forEach(k => $(k).addEventListener('change', () => renderDocs()));
  function renderDocs() {
    const sel = $('#dCol').value; $('#dCol').innerHTML = opcoesCol(); if (sel) $('#dCol').value = sel;
    const ano = +$('#dAnoF').value || +P.hojeSP().slice(0, 4);
    const docs = (ctx.documentos || []).filter(d => d.ano === ano).sort((a, b) => (col(a.colaborador_id)?.nome || '').localeCompare(col(b.colaborador_id)?.nome || '') || (b.mes || 13) - (a.mes || 13));
    const vis = id => (ctx.vistos || []).find(v => v.documento_id === id);
    $('#dTb').innerHTML = docs.length ? docs.map(d => { const v = vis(d.id);
      return `<tr><td><b>${esc(col(d.colaborador_id)?.nome || '—')}</b></td><td>${esc(D.tituloDoc(d))}</td><td>${br(d.enviado_em.slice(0, 10))}</td><td>${v ? `<button class="link" type="button" data-vis="${d.id}">${v.de_acordo ? '<span class="pill ok">De acordo</span>' : '<span class="pill warn">Apontou problema</span>'}</button>` : '<span class="pill">Aguardando</span>'}</td><td><button class="btn ghost sm" type="button" data-abrir="${esc(d.drive_id)}">Abrir</button> <button class="btn ghost sm" type="button" data-apagar="${d.id}">Apagar</button></td></tr>`; }).join('')
      : `<tr><td colspan="5" class="note">Nenhum holerite enviado em ${ano}.</td></tr>`;
    const ym = $('#fMesF').value || D.mesAnterior(P.hojeSP());
    const fs = ctx.folhasAss || [];
    $('#fFolhas').innerHTML = ativos().map(c => { const f = fs.find(x => x.colaborador_id === c.id && x.ym === ym);
      return `<div><span><b>${esc(c.nome)}</b><br><small>${f ? 'Assinou em ' + esc(new Date(f.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })) : 'Ainda não assinou'}</small></span>${f ? (f.drive_id ? `<button class="btn ghost sm" type="button" data-abrir="${esc(f.drive_id)}">PDF</button>` : `<button class="btn ghost sm" type="button" data-fass="${esc(c.id)}|${ym}">Ver assinatura</button>`) : '<span class="pill warn">Pendente</span>'}</div>`; }).join('');
  }
  $('#t-docs').addEventListener('click', async e => {
    const a = e.target.closest('[data-abrir]'); if (a) { abrirArquivo(a.dataset.abrir); return; }
    const v = e.target.closest('[data-vis]');
    if (v) {
      const d = ctx.documentos.find(x => x.id === +v.dataset.vis);
      const r = await sb.from('vistos').select('*').eq('documento_id', d.id).single();
      if (r.error) { alert(erroMsg(r.error)); return; }
      const x = r.data;
      $('#vT').textContent = D.tituloDoc(d) + ' · ' + (col(d.colaborador_id)?.nome || '');
      $('#vB').innerHTML = `<p><b>${x.de_acordo ? 'De acordo' : 'Apontou um problema'}</b> em ${esc(new Date(x.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}${x.aparelho ? ' · ' + esc(x.aparelho) : ''}</p>${x.obs ? `<p>"${esc(x.obs)}"</p>` : ''}<img alt="Assinatura" style="max-width:100%;border:1px solid var(--line);border-radius:10px;background:#fff" src="${esc(x.assinatura)}">`;
      $('#dVisto').showModal(); return;
    }
    const f = e.target.closest('[data-fass]');
    if (f) {
      const [cid, ym] = f.dataset.fass.split('|');
      const r = await sb.from('folhas').select('*').eq('colaborador_id', cid).eq('ym', ym).single();
      if (r.error) { alert(erroMsg(r.error)); return; }
      $('#vT').textContent = 'Folha de ' + D.nomeMes(ym) + ' · ' + (col(cid)?.nome || '');
      $('#vB').innerHTML = `<p>Assinada em ${esc(new Date(r.data.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}${r.data.aparelho ? ' · ' + esc(r.data.aparelho) : ''}</p><img alt="Assinatura" style="max-width:100%;border:1px solid var(--line);border-radius:10px;background:#fff" src="${esc(r.data.assinatura)}"><p class="note">O PDF vai para o Drive quando o Drive estiver ligado.</p>`;
      $('#dVisto').showModal(); return;
    }
    const x = e.target.closest('[data-apagar]');
    if (x && confirm('Apagar este holerite do app? O arquivo continua no Drive.')) {
      try { ok(await sb.from('documentos').delete().eq('id', +x.dataset.apagar)); await recarregar(); } catch (err) { alert(erroMsg(err)); }
    }
  });
  $('#fDoc').addEventListener('submit', async e => {
    e.preventDefault(); const m = $('#dMsg'); m.className = 'msg'; m.textContent = '';
    const file = $('#dArq').files[0]; const cid = $('#dCol').value; const tipo = $('#dTipo').value; const ano = +$('#dAno').value; const mes = $('#dMes').value ? +$('#dMes').value : null;
    if (!file || file.type !== 'application/pdf') { m.textContent = 'Escolha o PDF.'; return; }
    if (tipo !== '13º salário' && !mes) { m.textContent = 'Escolha o mês.'; return; }
    const b = $('#dOk'); b.disabled = true; b.textContent = 'Enviando…';
    try {
      const titulo = D.tituloDoc({ tipo, ano, mes });
      const j = await enviarArquivo(file, cid, { categoria: 'Folha de pagamento', ano, titulo });
      const velho = (ctx.documentos || []).find(d => d.colaborador_id === cid && d.tipo === tipo && d.ano === ano && (d.mes || null) === mes);
      if (velho) ok(await sb.from('documentos').delete().eq('id', velho.id));
      ok(await sb.from('documentos').insert({ colaborador_id: cid, tipo, ano, mes, drive_id: j.id, nome: j.nome }));
      m.textContent = `Pronto: ${titulo} de ${col(cid)?.nome.split(' ')[0]} enviado.`; $('#dArq').value = '';
      await recarregar();
    } catch (err) { m.className = 'msg err'; m.textContent = erroMsg(err); }
    finally { b.disabled = false; b.textContent = 'Enviar PDF'; }
  });

  /* ---------- férias e exames ---------- */
  /* ---------- calendário do mês: férias em faixas, exames e feriados ---------- */
  let calYm = null;
  const CORES = ['#0B1628', '#C1652F', '#3A5279', '#8A4B2A', '#5B7299', '#6B4530', '#2A3E63', '#A3562A'];
  const corDe = id => { const i = ativos().findIndex(c => c.id === id); return CORES[(i < 0 ? 0 : i) % CORES.length]; };
  const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  $('#calAnt').addEventListener('click', () => { calYm = P.addDia(calYm + '-01', -1).slice(0, 7); renderCal(); });
  $('#calProx').addEventListener('click', () => { calYm = P.addDia(calYm + '-28', 7).slice(0, 7); renderCal(); });
  $('#calHoje').addEventListener('click', () => { calYm = P.hojeSP().slice(0, 7); renderCal(); });
  function renderCal() {
    const hoje = P.hojeSP(); if (!calYm) calYm = hoje.slice(0, 7);
    const [y, m] = calYm.split('-').map(Number);
    $('#calT').textContent = MES[m - 1].charAt(0).toUpperCase() + MES[m - 1].slice(1) + ' de ' + y;
    const ini = calYm + '-01', primeiroDow = P.dow(ini);
    const g0 = P.addDia(ini, -primeiroDow); const fimMes = P.addDia(P.addDia(calYm + '-28', 7).slice(0, 7) + '-01', -1);
    const g1 = P.addDia(fimMes, 6 - P.dow(fimMes));
    const nome = id => { const c = col(id); return c ? c.nome.split(' ')[0] : '—'; };
    // férias que tocam a grade, com faixa fixa (lane) para ficarem alinhadas
    const fer = (ctx.ferias || []).filter(f => f.tipo !== 'venda').map(f => ({ ...f, fim: P.addDia(f.inicio, f.dias - 1) })).filter(f => f.inicio <= g1 && f.fim >= g0).sort((a, b) => a.inicio.localeCompare(b.inicio));
    const lanes = []; fer.forEach(f => { let l = lanes.findIndex(fim => fim < f.inicio); if (l < 0) { l = lanes.length; lanes.push(''); } lanes[l] = f.fim; f.lane = l; });
    const exs = [];
    (ctx.exames || []).forEach(e => { exs.push({ data: e.data, txt: 'Exame · ' + nome(e.colaborador_id), cid: e.colaborador_id }); });
    ativos().forEach(c => { const ex = D.proximoExame(ctx.exames || [], c.id, hoje); if (ex) exs.push({ data: ex.vence, txt: 'Vence exame · ' + nome(c.id), cid: c.id, vence: true }); });
    let h = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => `<div class="cal-d">${d}</div>`).join('');
    for (let ds = g0; ds <= g1; ds = P.addDia(ds, 1)) {
      const dw = P.dow(ds), fora = ds.slice(0, 7) !== calYm, fer0 = ctx.feriados.find(f => f.data === ds);
      const faixas = lanes.map((_, l) => { const f = fer.find(x => x.lane === l && x.inicio <= ds && x.fim >= ds); if (!f) return '<span class="cal-f vazio"></span>';
        const comeca = ds === f.inicio || dw === 0, acaba = ds === f.fim || dw === 6;
        return `<span class="cal-f${ds === f.inicio ? ' ini' : ''}${ds === f.fim ? ' fim' : ''}" style="background:${corDe(f.colaborador_id)}" title="${esc((col(f.colaborador_id) || {}).nome || '')} de férias: ${br(f.inicio)} a ${br(f.fim)} (${f.dias} dias)">${comeca ? esc(nome(f.colaborador_id)) + (ds === f.inicio ? ' · ' + f.dias + ' dias' : '') : ''}</span>`; }).join('');
      const ev = exs.filter(x => x.data === ds).map(x => `<span class="cal-e${x.vence ? ' v' : ''}">${esc(x.txt)}</span>`).join('');
      h += `<div class="cal-c${fora ? ' fora' : ''}${dw === 0 || dw === 6 ? ' fds' : ''}${ds === hoje ? ' hoje' : ''}${fer0 ? ' fer' : ''}"><b>${+ds.slice(8)}</b>${fer0 ? `<span class="cal-h0">${esc(fer0.nome)}</span>` : ''}<div class="cal-fs">${faixas}</div>${ev}</div>`;
    }
    $('#calG').innerHTML = h;
  }

  function renderFerias() {
    const hoje = P.hojeSP(); renderCal();
    ['#feCol', '#exCol'].forEach(k => { const v = $(k).value; $(k).innerHTML = opcoesCol(); if (v) $(k).value = v; });
    let vencendo = 0, exames = 0;
    $('#feTb').innerHTML = ativos().map(c => {
      const pf = D.periodoFerias(c, ctx.ferias || [], hoje); const ex = D.proximoExame(ctx.exames || [], c.id, hoje);
      const prox = (ctx.ferias || []).filter(f => f.colaborador_id === c.id && f.inicio >= hoje && f.tipo === 'gozo').sort((a, b) => a.inicio.localeCompare(b.inicio))[0];
      if (pf && pf.completou && pf.faltam && pf.diasAteLimite <= 60) vencendo++;
      if (ex && ex.dias <= 30) exames++;
      return `<tr><td><b>${esc(c.nome)}</b></td><td>${pf ? (pf.completou ? pf.faltam + ' dias' : '—') : '—'}</td><td>${pf && pf.completou ? br(pf.limite) + (pf.faltam && pf.diasAteLimite <= 60 ? ' <span class="pill warn">perto</span>' : '') : pf ? 'Completa 12 meses em ' + br(pf.proximo) : ''}</td><td>${prox ? br(prox.inicio) + ' · ' + prox.dias + ' dias' : ''}</td><td>${ex ? br(ex.vence) + (ex.dias < 0 ? ' <span class="pill warn">vencido</span>' : ex.dias <= 30 ? ' <span class="pill warn">pedir no Agios</span>' : '') : '<span class="note">sem exame lançado</span>'}</td></tr>`;
    }).join('');
    $('#feAlert').innerHTML = `<div class="stat"><b>${vencendo}</b><span>férias com prazo perto (60 dias)</span></div><div class="stat"><b>${exames}</b><span>exames para pedir no Agios</span></div>`;
    const fs = (ctx.ferias || []).slice().sort((a, b) => b.inicio.localeCompare(a.inicio));
    $('#feList').innerHTML = fs.length ? fs.map(f => `<div><span><b>${esc(col(f.colaborador_id)?.nome || '—')}</b> · ${br(f.inicio)} · ${f.dias} dias${f.tipo === 'venda' ? ' vendidos' : ''}</span><span><span class="pill">${esc(f.status)}</span> <button class="btn ghost sm" type="button" data-fdel="${f.id}">Apagar</button></span></div>`).join('') : '<p class="note">Nenhuma férias lançada.</p>';
  }
  $('#fFe').addEventListener('submit', async e => {
    e.preventDefault(); $('#feMsg').className = 'msg'; $('#feMsg').textContent = '';
    try { ok(await sb.from('ferias').insert({ colaborador_id: $('#feCol').value, inicio: $('#feIni').value, dias: +$('#feDias').value, tipo: $('#feTipo').value, status: $('#feSt').value }));
      $('#feMsg').textContent = 'Férias salvas.'; await recarregar(); } catch (err) { $('#feMsg').className = 'msg err'; $('#feMsg').textContent = erroMsg(err); }
  });
  $('#fEx').addEventListener('submit', async e => {
    e.preventDefault(); $('#exMsg').className = 'msg'; $('#exMsg').textContent = '';
    try { ok(await sb.from('exames').insert({ colaborador_id: $('#exCol').value, tipo: $('#exTipo').value, data: $('#exData').value, validade_meses: +$('#exVal').value }));
      $('#exMsg').textContent = 'Exame salvo.'; await recarregar(); } catch (err) { $('#exMsg').className = 'msg err'; $('#exMsg').textContent = erroMsg(err); }
  });
  $('#feList').addEventListener('click', async e => {
    const b = e.target.closest('[data-fdel]'); if (!b || !confirm('Apagar estas férias?')) return;
    try { ok(await sb.from('ferias').delete().eq('id', +b.dataset.fdel)); await recarregar(); } catch (err) { alert(erroMsg(err)); }
  });

  /* ---------- equipe e jornada ---------- */
  let editando = null;
  function renderEquipe() {
    $('#qTb').innerHTML = ctx.todos.slice().sort((a, b) => (b.ativo - a.ativo) || a.nome.localeCompare(b.nome)).map(c => `<tr style="${c.ativo ? '' : 'opacity:.55'}"><td><b>${esc(c.nome)}</b></td><td>${esc(c.email)}${c.user_id ? '' : ' <span class="pill warn">sem login ainda</span>'}</td><td>${esc(c.telefone || '')}</td><td>${esc(c.cargo || '')}</td><td>${esc(c.regime || 'CLT')}</td><td>${br(c.admissao)}</td><td>${fmtSaldo(c.saldo_inicial_min || 0)}</td><td>${c.rh ? '<span class="pill ok">Gestão</span>' : ''}${c.bate_ponto !== false ? (c.rh ? ' + ponto' : 'Colaborador') : ''}${c.ativo ? '' : ' · inativo'}</td><td><button class="btn ghost sm" data-ed="${esc(c.id)}">Editar</button></td></tr>`).join('');
    const js = ctx.jornadas.slice().sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde));
    $('#qJList').innerHTML = js.map(j => `<div><span><b>${j.colaborador_id ? esc(col(j.colaborador_id)?.nome || '—') : 'Toda a equipe'}</b> · a partir de ${br(j.vigente_desde)}<br><small>${[1, 2, 3, 4, 5, 6, 0].filter(d => j.dias[d]).map(d => `${DOW[d]} ${esc(j.dias[d].ini)}–${esc(j.dias[d].fim)}`).join(' · ')} · almoço ${esc((Object.values(j.dias)[0] || {}).intervalo || 0)} min</small></span></div>`).join('');
  }
  $('#qTb').addEventListener('click', e => { const b = e.target.closest('[data-ed]'); if (b) abrirCol(col(b.dataset.ed)); });
  $('#qNovo').addEventListener('click', () => abrirCol(null));
  function abrirCol(c) {
    editando = c; $('#colT').textContent = c ? c.nome : 'Novo colaborador'; $('#qMsg').textContent = '';
    $('#qNome').value = c?.nome || ''; $('#qEmail').value = c?.email || ''; $('#qMat').value = c?.matricula || ''; $('#qCargo').value = c?.cargo || ''; $('#qTel').value = c?.telefone || ''; $('#qReg').value = c?.regime || 'CLT';
    $('#qAdm').value = c?.admissao || ''; $('#qDem').value = c?.desligamento || ''; $('#qSaldo').value = c ? fmtSaldo(c.saldo_inicial_min || 0) : '0:00';
    $('#qRh').checked = !!c?.rh; $('#qPonto').checked = c ? c.bate_ponto !== false : true; $('#qAtivo').checked = c ? c.ativo : true; $('#dCol').showModal();
  }
  $('#fCol').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const d = { nome: $('#qNome').value.trim(), email: $('#qEmail').value.trim().toLowerCase(), matricula: $('#qMat').value.trim() || null, cargo: $('#qCargo').value.trim() || null, telefone: $('#qTel').value.trim() || null, regime: $('#qReg').value,
        admissao: $('#qAdm').value, desligamento: $('#qDem').value || null, saldo_inicial_min: parseSaldo($('#qSaldo').value), rh: $('#qRh').checked, bate_ponto: $('#qPonto').checked, ativo: $('#qAtivo').checked };
      if (d.desligamento) d.ativo = false;
      const r = editando ? await sb.from('colaboradores').update(d).eq('id', editando.id) : await sb.from('colaboradores').insert(d);
      ok(r); $('#dCol').close(); await recarregar();
    } catch (err) { $('#qMsg').textContent = /duplicate/.test(erroMsg(err)) ? 'Já existe alguém com este e-mail.' : erroMsg(err); }
  });

  $('#qJor').addEventListener('click', () => {
    $('#jPara').innerHTML = '<option value="">Toda a equipe</option>' + ativos().map(c => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
    $('#jDesde').value = P.hojeSP(); $('#jMsg').textContent = '';
    const base = ctx.jornadas.filter(j => !j.colaborador_id).sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde))[0]?.dias || {};
    $('#jDias').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => `<div class="row" style="align-items:flex-end"><label style="flex:0 0 50px;padding-bottom:14px">${DOW[d]}</label><label>Início<input type="time" data-d="${d}" data-k="ini" value="${esc(base[d]?.ini || '')}"></label><label>Fim<input type="time" data-d="${d}" data-k="fim" value="${esc(base[d]?.fim || '')}"></label><label>Almoço (min)<input type="number" min="0" max="240" data-d="${d}" data-k="intervalo" value="${esc(base[d]?.intervalo ?? '')}"></label></div>`).join('');
    $('#dJor').showModal();
  });
  $('#fJor').addEventListener('submit', async e => {
    e.preventDefault(); const dias = {};
    try {
      for (let d = 0; d < 7; d++) {
        const g = k => $(`#jDias [data-d="${d}"][data-k="${k}"]`).value; const ini = g('ini'), fim = g('fim');
        if (!ini && !fim) continue; if (!ini || !fim || fim <= ini) throw new Error(`Confira o horário de ${DOW[d]}.`);
        dias[d] = { ini, fim, intervalo: +g('intervalo') || 0 };
      }
      if (!Object.keys(dias).length) throw new Error('Preencha pelo menos um dia.');
      ok(await sb.from('jornadas').upsert({ colaborador_id: $('#jPara').value || null, vigente_desde: $('#jDesde').value, dias }, { onConflict: 'colaborador_id,vigente_desde' }));
      $('#dJor').close(); await recarregar();
    } catch (err) { $('#jMsg').textContent = erroMsg(err); }
  });

  /* ---------- local e feriados ---------- */
  function renderConfig() {
    const c = ctx.config;
    if (!$('#fLoc').dataset.ok) { $('#cEnd').value = c.endereco || ''; $('#cLat').value = c.local_lat ?? ''; $('#cLng').value = c.local_lng ?? ''; $('#cRaio').value = c.raio_m; $('#cIps').value = (c.ips_permitidos || []).join(', '); $('#fLoc').dataset.ok = 1; }
    const ips = [...new Set(ctx.marcacoes.slice(-60).map(m => m.ip).filter(Boolean))].slice(-5);
    $('#cIpDica').textContent = ips.length ? 'IPs das marcações mais recentes: ' + ips.join(', ') + '. Bata um ponto de dentro da imobiliária para descobrir o IP de lá.' : 'Bata um ponto de dentro da imobiliária e o IP de lá aparece aqui.';
    $('#fList').innerHTML = ctx.feriados.filter(f => f.data >= P.addDia(P.hojeSP(), -30)).map(f => `<div><span><b>${br(f.data)}</b> · ${esc(f.nome)}</span><button class="btn ghost sm r" data-fdel="${f.data}">Remover</button></div>`).join('') || '<p class="note">Nenhum feriado cadastrado.</p>';
  }
  $('#cAqui').addEventListener('click', () => {
    $('#cMsg').textContent = 'Buscando sua localização…';
    navigator.geolocation.getCurrentPosition(p => { $('#cLat').value = p.coords.latitude.toFixed(6); $('#cLng').value = p.coords.longitude.toFixed(6); $('#cMsg').textContent = `Localização obtida (precisão de ${Math.round(p.coords.accuracy)} m). Clique em Salvar.`; },
      () => { $('#cMsg').textContent = 'Não foi possível obter a localização.'; }, { enableHighAccuracy: true, timeout: 15000 });
  });
  $('#fLoc').addEventListener('submit', async e => {
    e.preventDefault(); const num = v => v === '' ? null : +String(v).replace(',', '.');
    const lat = num($('#cLat').value), lng = num($('#cLng').value);
    if ((lat !== null && (!isFinite(lat) || Math.abs(lat) > 90)) || (lng !== null && (!isFinite(lng) || Math.abs(lng) > 180)) || (lat === null) !== (lng === null)) { $('#cMsg').textContent = 'Latitude ou longitude inválida.'; return; }
    const ips = $('#cIps').value.split(/[\s,;]+/).filter(Boolean);
    if (ips.some(ip => !/^[0-9a-f:.]{3,45}$/i.test(ip))) { $('#cMsg').textContent = 'Algum IP está em formato inválido.'; return; }
    try { ok(await sb.from('config').update({ endereco: $('#cEnd').value.trim() || null, local_lat: lat, local_lng: lng, raio_m: +$('#cRaio').value || 150, ips_permitidos: ips }).eq('id', 1));
      $('#cMsg').textContent = 'Salvo.'; delete $('#fLoc').dataset.ok; await recarregar(); }
    catch (err) { $('#cMsg').textContent = erroMsg(err); }
  });
  $('#fFer').addEventListener('submit', async e => {
    e.preventDefault();
    try { ok(await sb.from('feriados').upsert({ data: $('#fData').value, nome: $('#fNome').value.trim() })); $('#fFer').reset(); await recarregar(); } catch (err) { alert(erroMsg(err)); }
  });
  $('#fList').addEventListener('click', async e => { const b = e.target.closest('[data-fdel]'); if (!b) return; try { ok(await sb.from('feriados').delete().eq('data', b.dataset.fdel)); await recarregar(); } catch (err) { alert(erroMsg(err)); } });

  iniciar();
})();
