/* DP Park Sul · app do colaborador */
(function () {
  'use strict';
  const { sb, esc, $, br, DOW, ORD, ORDL, erroMsg, ok, carregar, enviarArquivo, abrirArquivo, tema, comprovanteHTML } = window.DP;
  const P = window.PontoCalc;
  let ctx = null, eu = null, marcando = false, geo = null, view = 'ponto';

  tema();

  /* ---------- navegação ---------- */
  const telas = ['login', 'senha', 'ponto', 'espelho', 'atestados', 'comprovantes'];
  function mostrar(v) {
    view = v;
    telas.forEach(t => { $('#v-' + t).hidden = t !== v; });
    const logado = !['login', 'senha'].includes(v);
    $('#tabs').hidden = !logado; $('#sair').hidden = !logado;
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.v === v ? 'page' : 'false'));
    scrollTo(0, 0);
    if (ctx) render();
  }
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => mostrar(b.dataset.v)));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  /* ---------- login ---------- */
  $('#fLogin').addEventListener('submit', async e => {
    e.preventDefault(); $('#lMsg').textContent = '';
    const { error } = await sb.auth.signInWithPassword({ email: $('#lEmail').value.trim(), password: $('#lSenha').value });
    if (error) $('#lMsg').textContent = /invalid/i.test(error.message) ? 'E-mail ou senha incorretos.' : erroMsg(error);
    else { try { localStorage.setItem('dp-salvou','1'); if (window.PasswordCredential) navigator.credentials.store(new PasswordCredential({ id: $('#lEmail').value.trim(), password: $('#lSenha').value })); } catch (err) {} }
  });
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
  $('#fSenha').addEventListener('submit', async e => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: $('#nSenha').value });
    if (error) { $('#nMsg').textContent = erroMsg(error); return; }
    recuperando = false; history.replaceState(null, '', location.pathname); iniciar();
  });
  $('#sair').addEventListener('click', async () => { await sb.auth.signOut(); ctx = eu = null; mostrar('login'); });

  let recuperando = /type=(recovery|invite)/.test(window.DP.HASH_INICIAL) || new URLSearchParams(location.search).has('primeiro');
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') { recuperando = true; mostrar('senha'); return; }
    if (ev === 'SIGNED_IN' && !recuperando && !eu) iniciar();
    if (ev === 'SIGNED_OUT') mostrar('login');
  });

  async function iniciar() {
    const { data } = await sb.auth.getSession();
    if (!data.session) { mostrar('login'); return; }
    if (recuperando) { mostrar('senha'); return; }
    $('#status').textContent = 'Carregando…';
    try {
      const id = ok(await sb.rpc('vincular_conta'));
      if (!id) { $('#status').textContent = ''; await sb.auth.signOut(); mostrar('login'); $('#lMsg').textContent = 'Seu e-mail ainda não foi cadastrado. Fale com a gerência.'; return; }
      await recarregar(id);
      mostrar(view === 'login' || view === 'senha' ? 'ponto' : view);
      sb.channel('meu-ponto').on('postgres_changes', { event: '*', schema: 'public', table: 'ajustes' }, () => recarregar())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'abonos' }, () => recarregar()).subscribe();
    } catch (e) { $('#status').textContent = 'Não foi possível carregar: ' + erroMsg(e); }
  }
  async function recarregar(id) {
    const hoje = P.hojeSP();
    const desde = P.addDia(hoje, -400) < '2026-12-01' ? '2026-12-01' : P.addDia(hoje, -400);
    ctx = await carregar(desde);
    eu = ctx.colaboradores.find(c => c.id === (id || (eu && eu.id))) || ctx.colaboradores[0];
    $('#status').textContent = '';
    render();
  }
  addEventListener('focus', () => { if (eu && !marcando) recarregar().catch(() => {}); });

  function render() {
    if (!ctx || !eu) return;
    if (view === 'ponto') renderPonto();
    if (view === 'espelho') renderEspelho();
    if (view === 'atestados') renderAtestados();
    if (view === 'comprovantes') renderComprovantes();
  }

  /* ---------- bater ponto ---------- */
  setInterval(() => {
    const n = new Date(); const t = n.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false });
    const c = $('#pClock'); if (c) c.innerHTML = `${t.slice(0, 5)}<small>${t.slice(6, 8)}</small>`;
    const h = $('#cfH'); if (h) h.textContent = t.slice(0, 5);
  }, 1000);

  function renderPonto() {
    const hoje = P.hojeSP(); const d = P.calcDia(ctx, eu, hoje, hoje);
    const primeiro = eu.nome.split(' ')[0];
    const h = +new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hour12: false });
    $('#pOla').textContent = `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}, ${primeiro.charAt(0) + primeiro.slice(1).toLowerCase()}.`;
    $('#pData').textContent = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: 'numeric', month: 'long' });
    const k = d.regs.filter(r => r.avaliacao !== 'desconsiderada').length;
    const folga = !d.J;
    $('#pDia').textContent = d.feriado ? d.feriado.nome.toUpperCase() : folga ? 'DIA DE FOLGA' : '';
    if (!marcando) {
      const b = $('#pBater'); b.hidden = false;
      b.textContent = k >= 4 ? 'Ponto do dia completo' : 'Registrar ' + ORDL[k];
      b.disabled = k >= 4 || d.abonos.some(a => a.status === 'aprovado' && !a.inicio);
    }
    $('#pNext').innerHTML = k >= 4 ? 'Todas as marcações de hoje foram feitas.'
      : folga ? 'Hoje é dia de folga. Se marcar, só conta depois que o RH autorizar.'
      : `Próxima: <b>${ORDL[k]}</b>` + (k === 0 ? ` · previsto ${P.hhmm(d.J.ini)}` : k === 3 ? ` · previsto ${P.hhmm(d.J.fim)}` : k === 2 ? ' · almoço de ' + d.J.intervalo + ' min' : '');
    $('#pMarks').innerHTML = d.slots.map((s, i) => `<div class="${s.ajuste ? 'adj ' : ''}${s.marcacao && s.marcacao.dentro_local === false ? 'fora' : ''}"><small>${ORD[i]}</small><b>${esc(s.hora) || '—'}</b></div>`).join('');

    const total = P.bancoAte(ctx, eu, hoje, hoje);
    $('#bTotal').innerHTML = `<span class="${total > 0 ? 'pos' : total < 0 ? 'neg' : ''}">${P.sinal(total)}</span>`;
    $('#bTxt').textContent = total > 0 ? 'Horas a mais, para compensar com folga.' : total < 0 ? 'Horas a repor.' : 'Banco zerado.';
    let mt = 0, cr = 0, db = 0;
    P.diasDoMes(hoje.slice(0, 7)).filter(ds => ds <= hoje).forEach(ds => { const s = P.calcDia(ctx, eu, ds, hoje).saldo; mt += s; if (s > 0) cr += s; else db += s; });
    $('#bMes').innerHTML = `<div><small>Este mês</small><b class="${mt > 0 ? 'pos' : mt < 0 ? 'neg' : ''}">${P.sinal(mt)}</b></div><div><small>A mais</small><b class="pos">${P.sinal(cr)}</b></div><div><small>A menos</small><b class="neg">${P.sinal(db)}</b></div>`;
    $('#bJor').textContent = d.J ? 'Sua jornada hoje: ' + d.J.texto + '.' : '';
  }

  function pegarLocal() {
    return new Promise(res => {
      if (!navigator.geolocation) return res({ erro: 'Este aparelho não informa a localização.' });
      navigator.geolocation.getCurrentPosition(
        p => res({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), prec: Math.round(p.coords.accuracy) }),
        e => res({ erro: e.code === 1 ? 'Você não permitiu a localização.' : 'Não foi possível obter a localização.' }),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
    });
  }
  function previaLocal(g) {
    const c = ctx.config;
    if (g.erro) return { st: 'na', txt: g.erro, aviso: 'Sem a localização, a marcação vai para o RH conferir. Para corrigir, permita a localização nas configurações do navegador.' };
    if (c.local_lat == null) return { st: 'na', txt: 'Local da imobiliária ainda não configurado' };
    const R = 6371000, t = x => x * Math.PI / 180;
    const h = Math.sin(t(g.lat - c.local_lat) / 2) ** 2 + Math.cos(t(c.local_lat)) * Math.cos(t(g.lat)) * Math.sin(t(g.lng - c.local_lng) / 2) ** 2;
    const d = Math.round(2 * R * Math.asin(Math.sqrt(h)));
    const dentro = d <= c.raio_m + Math.min(g.prec || 0, 100);
    return dentro ? { st: 'in', txt: `Na imobiliária (a ${d} m)` }
      : { st: 'out', txt: `Fora da imobiliária (a ${d >= 1000 ? (d / 1000).toFixed(1).replace('.', ',') + ' km' : d + ' m'})`, aviso: 'Se você estiver na internet da imobiliária, a marcação é aceita mesmo assim. Senão, vai para o RH avaliar.' };
  }

  $('#pBater').addEventListener('click', async () => {
    if (marcando) return;
    marcando = true; $('#pMsg').textContent = '';
    const b = $('#pBater'); b.disabled = true; b.textContent = 'Conferindo sua localização…';
    geo = await pegarLocal(); const loc = previaLocal(geo);
    const k = P.marcasDoDia(ctx, eu.id, P.hojeSP()).regs.filter(r => r.avaliacao !== 'desconsiderada').length;
    b.hidden = true;
    $('#pConf').innerHTML = `<div class="conf"><p>Registrar <b>${ORDL[Math.min(k, 3)]}</b> às <b id="cfH">--:--</b></p>
      <p><span class="loc ${loc.st}"><i></i>${esc(loc.txt)}</span></p>${loc.aviso ? `<p class="note" style="margin:0 0 8px">${esc(loc.aviso)}</p>` : ''}
      <div class="row" style="margin-top:12px"><button class="btn ghost" type="button" id="cfNo">Cancelar</button><button class="btn" type="button" id="cfOk">Confirmar</button></div></div>`;
  });
  function fim() { marcando = false; geo = null; $('#pConf').innerHTML = ''; render(); }
  $('#pConf').addEventListener('click', async e => {
    if (e.target.id === 'cfNo') { fim(); return; }
    if (e.target.id !== 'cfOk') return;
    e.target.disabled = true; e.target.textContent = 'Registrando…';
    try {
      const g = geo && !geo.erro ? geo : {};
      const m = ok(await sb.rpc('bater_ponto', { p_lat: g.lat ?? null, p_lng: g.lng ?? null, p_precisao: g.prec ?? null, p_aparelho: navigator.userAgent }));
      ctx.marcacoes.push(m); fim();
      $('#pMsg').textContent = `Marcação registrada às ${m.hora.slice(0, 5)}. Comprovante nº ${String(m.nsr).padStart(9, '0')}.`;
      verComprovante(m);
    } catch (err) { fim(); $('#pMsg').textContent = erroMsg(err); $('#pMsg').className = 'msg err'; setTimeout(() => { $('#pMsg').className = 'msg'; }, 6000); }
  });

  /* ---------- comprovantes ---------- */
  function verComprovante(m) { $('#compB').innerHTML = comprovanteHTML(m, eu); $('#dComp').showModal(); }
  $('#compP').addEventListener('click', () => print());
  function renderComprovantes() {
    const l = ctx.marcacoes.filter(m => m.colaborador_id === eu.id).slice().reverse();
    $('#cList').innerHTML = l.length ? l.slice(0, 120).map(m => `<button type="button" data-nsr="${esc(m.nsr)}"><span><b>${DOW[P.dow(m.data)]} ${br(m.data)} · ${esc(m.hora.slice(0, 5))}</b><br><small>${m.dentro_local === false ? 'Fora da imobiliária' : m.origem === 'rh' ? 'Lançado pelo RH' : 'App'}${m.avaliacao === 'desconsiderada' ? ' · desconsiderada' : ''}</small></span><small class="r">nº ${String(m.nsr).padStart(9, '0')}</small></button>`).join('') : '<p class="note">Nenhuma marcação ainda.</p>';
  }
  $('#cList').addEventListener('click', e => { const b = e.target.closest('[data-nsr]'); if (!b) return; const m = ctx.marcacoes.find(x => String(x.nsr) === b.dataset.nsr); if (m) verComprovante(m); });

  /* ---------- espelho ---------- */
  $('#eMes').value = P.hojeSP().slice(0, 7);
  $('#eMes').addEventListener('change', renderEspelho);
  function renderEspelho() {
    const hoje = P.hojeSP(); const ym = $('#eMes').value || hoje.slice(0, 7);
    $('#eTb').innerHTML = P.diasDoMes(ym).map(ds => {
      const d = P.calcDia(ctx, eu, ds, hoje);
      const off = ['folga', 'extra'].includes(d.tipo) || (d.tipo === 'futuro' && !d.J);
      const cel = d.slots.map(s => `<td class="h${s.ajuste ? ' adj' : ''}${s.marcacao && s.marcacao.dentro_local === false && s.marcacao.avaliacao !== 'aceita' ? ' fora' : ''}${s.pendente ? ' pend' : ''}" title="${esc([s.ajuste ? `Ajustado de ${s.original || 'vazio'} (${s.ajuste.motivo})` : '', s.pendente ? `Ajuste pedido: ${(s.pendente.hora || '').slice(0, 5)}` : ''].filter(Boolean).join(' · '))}">${esc(s.hora) || ''}</td>`).join('');
      const cls = d.saldo > 0 ? 'pos' : d.saldo < 0 ? 'neg' : '';
      const pode = ds <= hoje && !['fora', 'antes'].includes(d.tipo);
      return `<tr class="${off ? 'off' : ''}"><td><b>${DOW[P.dow(ds)]} ${ds.slice(8)}</b></td>${cel}<td>${d.worked > 0 ? P.fmt(d.worked) : ''}</td><td class="${cls}">${d.saldo ? P.sinal(d.saldo) : ''}</td><td>${esc(d.txt)}</td><td>${pode ? `<button class="btn ghost sm" data-aj="${ds}">Ajustar</button>` : ''}</td></tr>`;
    }).join('');
  }
  $('#eTb').addEventListener('click', e => { const b = e.target.closest('[data-aj]'); if (b) abrirAjuste(b.dataset.aj); });

  function abrirAjuste(ds) {
    $('#ajData').value = ds; $('#ajData').max = P.hojeSP();
    const d = P.marcasDoDia(ctx, eu.id, ds); const k = d.m.findIndex(v => !v);
    $('#ajOrdem').value = String(k < 0 ? 1 : k + 1); $('#ajHora').value = ''; $('#ajTxt').value = ''; $('#ajMsg').textContent = '';
    ajInfo(); $('#dAj').showModal();
  }
  function ajInfo() { const d = P.marcasDoDia(ctx, eu.id, $('#ajData').value); const s = d.slots[+$('#ajOrdem').value - 1]; $('#ajInfo').textContent = `Hoje no espelho: ${s.hora || 'vazio'}. O RH vai aprovar ou recusar.`; }
  $('#ajData').addEventListener('change', ajInfo); $('#ajOrdem').addEventListener('change', ajInfo);
  $('#fAj').addEventListener('submit', async e => {
    e.preventDefault(); $('#ajOk').disabled = true;
    try {
      const motivo = $('#ajMotivo').value + ($('#ajTxt').value.trim() ? ': ' + $('#ajTxt').value.trim() : '');
      ok(await sb.rpc('salvar_ajuste', { p_colaborador: eu.id, p_data: $('#ajData').value, p_ordem: +$('#ajOrdem').value, p_hora: $('#ajHora').value, p_motivo: motivo }));
      $('#dAj').close(); await recarregar();
    } catch (err) { $('#ajMsg').textContent = erroMsg(err); } finally { $('#ajOk').disabled = false; }
  });

  /* ---------- atestados ---------- */
  $('#aData').value = P.hojeSP();
  $('#aDia').addEventListener('change', () => { $('#aHoras').hidden = $('#aDia').checked; });
  function renderAtestados() {
    const l = ctx.abonos.filter(a => a.colaborador_id === eu.id).slice().sort((a, b) => b.data.localeCompare(a.data));
    const st = { pendente: '<span class="pill warn">aguardando RH</span>', aprovado: '<span class="pill ok">abonado</span>', recusado: '<span class="pill mute">recusado</span>' };
    $('#aList').innerHTML = l.length ? l.map(a => `<div><span><b>${br(a.data)}</b> · ${esc(a.motivo)}<br><small>${a.inicio ? `${a.inicio.slice(0, 5)} às ${a.fim.slice(0, 5)}` : 'Dia inteiro'}${a.anexo_drive_id ? ` · <button type="button" class="link" data-arq="${esc(a.anexo_drive_id)}">ver arquivo</button>` : ''}</small></span><span class="r">${st[a.status] || ''}</span></div>`).join('') : '<p class="note" style="margin:0">Nada enviado ainda.</p>';
  }
  $('#aList').addEventListener('click', e => { const b = e.target.closest('[data-arq]'); if (b) abrirArquivo(b.dataset.arq); });
  $('#fAb').addEventListener('submit', async e => {
    e.preventDefault(); const msg = $('#aMsg'); msg.className = 'msg';
    const dia = $('#aDia').checked, f = $('#aArq').files[0];
    if (!dia && (!$('#aIni').value || !$('#aFim').value || $('#aFim').value <= $('#aIni').value)) { msg.className = 'msg err'; msg.textContent = 'Informe o horário de início e de fim.'; return; }
    if ($('#aMotivo').value !== 'Outro' && !f) { msg.className = 'msg err'; msg.textContent = 'Anexe o atestado ou a declaração.'; return; }
    $('#aOk').disabled = true;
    try {
      let anexo = null;
      if (f) { msg.textContent = 'Enviando o arquivo…'; anexo = await enviarArquivo(f, eu.id); }
      msg.textContent = 'Registrando…';
      ok(await sb.rpc('salvar_abono', { p_colaborador: eu.id, p_data: $('#aData').value, p_inicio: dia ? null : $('#aIni').value, p_fim: dia ? null : $('#aFim').value,
        p_motivo: $('#aMotivo').value, p_observacao: $('#aObs').value, p_anexo_drive_id: anexo ? anexo.id : null, p_anexo_nome: anexo ? anexo.nome : null }));
      $('#fAb').reset(); $('#aData').value = P.hojeSP(); $('#aHoras').hidden = true;
      msg.textContent = 'Enviado. O RH vai conferir.'; await recarregar();
    } catch (err) { msg.className = 'msg err'; msg.textContent = erroMsg(err); } finally { $('#aOk').disabled = false; }
  });

  iniciar();
})();
