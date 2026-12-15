/* DP Park Sul · app do colaborador */
(function () {
  'use strict';
  const { sb, esc, $, br, DOW, ORD, ORDL, erroMsg, ok, carregar, enviarArquivo, abrirArquivo, tema, comprovanteHTML } = window.DP;
  const P = window.PontoCalc;
  let ctx = null, eu = null, meuId = null, folhaYm = null, previa = false, marcando = false, geo = null, view = 'ponto', olho = false;

  tema();

  /* ---------- navegação ---------- */
  // Colaborador entra com a senha uma vez por dia; a gestão fica conectada.
  const marcarDiaLogin = () => { try { localStorage.setItem('dp-dia-login', P.hojeSP()); } catch (e) {} };
  const entrouHoje = () => { try { return localStorage.getItem('dp-dia-login') === P.hojeSP(); } catch (e) { return true; } };
  const telas = ['login', 'senha', 'ponto', 'espelho', 'folha', 'atestados', 'docs', 'ferias', 'comprovantes'];
  function mostrar(v) {
    view = v;
    telas.forEach(t => { $('#v-' + t).hidden = t !== v; });
    const logado = !['login', 'senha'].includes(v);
    $('#tabs').hidden = !logado; $('#sair').hidden = !logado;
    if (!logado && window.DPMenu) window.DPMenu.esconder();
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.v === v ? 'page' : 'false'));
    document.body.classList.toggle('logado', logado);
    scrollTo(0, 0);
    if (ctx) render();
  }
  function irPara(v) {
    if (v === 'bater') { mostrar('ponto'); setTimeout(() => { $('#pCard').scrollIntoView({ behavior: 'smooth', block: 'center' }); const b = $('#pBater'); if (!b.disabled && !b.hidden) b.focus(); }, 60); return; }
    if (v === 'folha') { folhaYm = null; mostrar('folha'); return; }
    if (v === 'ajuste') { if (previa) return; abrirAjuste(P.hojeSP()); return; }
    if (v === 'espelho' && view !== 'espelho') $('#eMes').value = P.hojeSP().slice(0, 7);
    mostrar(v);
  }
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => irPara(b.dataset.v)));
  document.addEventListener('click', e => { const b = e.target.closest('[data-ir]'); if (b) irPara(b.dataset.ir); });
  $('#pAlert').addEventListener('click', () => irPara('espelho'));
  $('#pFolhaAl').addEventListener('click', () => irPara('folha'));
  $('#pOlho').addEventListener('click', () => { olho = !olho; $('#pOlho').setAttribute('aria-pressed', olho); render(); });
  $('#pDet').addEventListener('click', () => { const m = $('#pMarks'); m.hidden = !m.hidden; $('#pDet').setAttribute('aria-expanded', !m.hidden); $('#pDet').textContent = m.hidden ? 'Detalhes ▾' : 'Fechar ▴'; });
  $('#pvSel').addEventListener('change', () => { eu = ctx.colaboradores.find(c => c.id === $('#pvSel').value) || eu; previa = eu.id !== meuId; document.body.classList.toggle('previa', previa); render(); });
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  /* ---------- login ---------- */
  $('#fLogin').addEventListener('submit', async e => {
    e.preventDefault(); $('#lMsg').textContent = '';
    marcarDiaLogin();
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
    marcarDiaLogin(); recuperando = false; history.replaceState(null, '', location.pathname); iniciar();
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
      meuId = id; await recarregar(id);
      if (!(eu && eu.rh) && !entrouHoje()) { $('#status').textContent = ''; ctx = eu = null; await sb.auth.signOut(); mostrar('login'); $('#lMsg').textContent = 'Bom dia! Por segurança, entre com a sua senha a cada novo dia.'; return; }
      if (eu && eu.rh) {
        $('#modo').hidden = false;
        const lista = ctx.colaboradores.filter(c => c.ativo && c.bate_ponto !== false).sort((a, b) => a.nome.localeCompare(b.nome));
        if (lista.length) {
          $('#pvBox').hidden = false;
          $('#pvSel').innerHTML = lista.map(c => `<option value="${esc(c.id)}">Ver como: ${esc(c.nome)}</option>`).join('');
          if (eu.bate_ponto === false) { eu = lista[0]; previa = true; document.body.classList.add('previa'); }
          $('#pvSel').value = eu.id;
        }
      }
      mostrar(view === 'login' || view === 'senha' ? 'ponto' : view);
      if (window.DPMenu && eu) window.DPMenu.usuario(eu.nome, eu.email, eu.cargo || 'Colaborador');
      sb.channel('meu-ponto').on('postgres_changes', { event: '*', schema: 'public', table: 'ajustes' }, () => recarregar())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'abonos' }, () => recarregar()).subscribe();
    } catch (e) { $('#status').textContent = 'Não foi possível carregar: ' + erroMsg(e); }
  }
  async function recarregar(id) {
    const hoje = P.hojeSP();
    const desde = P.addDia(hoje, -400) < '2026-12-01' ? '2026-12-01' : P.addDia(hoje, -400);
    ctx = await carregar(desde);
    eu = ctx.colaboradores.find(c => c.id === ((eu && eu.id) || id)) || ctx.colaboradores[0];
    $('#status').textContent = '';
    render();
  }
  addEventListener('focus', () => { if (eu && !marcando) recarregar().catch(() => {}); });

  function render() {
    if (!ctx || !eu) return;
    if (view === 'ponto') renderPonto();
    if (view === 'espelho') renderEspelho();
    if (view === 'folha') renderFolhaView();
    if (view === 'atestados') renderAtestados();
    if (view === 'comprovantes') renderComprovantes();
    if (view === 'docs' || view === 'ferias') renderDocs();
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
    $('#pDia').textContent = d.feriado ? d.feriado.nome : folga ? 'Dia de folga' : '';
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
    renderInicioExtras(hoje, d, primeiro);
  }
  function renderInicioExtras(hoje, d, primeiro) {
    const D = window.DPDocs;
    const ini = eu.nome.split(' ').filter(Boolean); $('#pAv').textContent = ((ini[0] || '')[0] || '') + ((ini[1] || '')[0] || '');
    const regs = d.slots.filter(s => s.hora); $('#pUlt').textContent = regs.length ? regs[regs.length - 1].hora : '--:--';
    $('#pHoras').textContent = olho ? (d.worked > 0 ? P.fmt(d.worked) : '0h00') : '••••';
    $('#pOlho').innerHTML = olho ? '<svg viewBox="0 0 24 24"><path d="M17.9 17.9A10 10 0 0 1 12 20C5 20 1 12 1 12a18 18 0 0 1 5.1-5.9M9.9 4.2A9 9 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2M1 1l22 22"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    // pontos em aberto no mês
    const desde = [hoje.slice(0, 7) + '-01', ctx.config.inicio_banco || '', eu.admissao || ''].sort().pop();
    let aberto = 0;
    P.diasDoMes(hoje.slice(0, 7)).filter(ds => ds >= desde && ds < hoje).forEach(ds => { const x = P.calcDia(ctx, eu, ds, hoje); if (x.J && x.tipo !== 'abono' && x.m.filter(Boolean).length < 4) aberto++; });
    $('#pAlert').hidden = !aberto; $('#pAlertT').innerHTML = `${String(aberto).padStart(2, '0')} ponto(s) encontrado(s),<br><b>clique para ajustar.</b>`;
    const nb = $('#nAberto'); nb.hidden = !aberto; nb.textContent = aberto;
    // folha do mês passado
    const ant = P.addDia(hoje.slice(0, 7) + '-01', -1).slice(0, 7);
    const assinada = (ctx.folhasAss || []).some(x => x.colaborador_id === eu.id && x.ym === ant);
    const podeFolha = !assinada && ant >= '2026-12' && ant >= (eu.admissao || '').slice(0, 7);
    $('#pFolhaAl').hidden = !podeFolha; $('#pFolhaT').textContent = podeFolha ? 'Folha de ' + D.nomeMes(ant) + '. Confira e assine com o dedo.' : '';
    // exame
    const ex = D.proximoExame(ctx.exames || [], eu.id, hoje);
    $('#pExame').hidden = !(ex && ex.dias <= 30);
    if (ex && ex.dias <= 30) $('#pExame').innerHTML = `<div><small>Exame periódico</small><b>${ex.dias < 0 ? 'Seu exame venceu em ' + br(ex.vence) : 'Seu exame vence em ' + br(ex.vence)}</b><span>A gestão vai marcar no SESI e te avisa o dia.</span></div>`;
    // férias agendadas
    const fs = (ctx.ferias || []).filter(f => f.colaborador_id === eu.id && f.tipo !== 'venda' && P.addDia(f.inicio, f.dias - 1) >= hoje).sort((a, b) => a.inicio.localeCompare(b.inicio));
    $('#pFer').innerHTML = fs.length ? fs.map(f => `<div class="ferag"><b>${br(f.inicio)} a ${br(P.addDia(f.inicio, f.dias - 1))}</b><small>${f.dias} dias · ${esc(f.status)}</small></div>`).join('') : '<p class="ferno">Nenhuma férias agendada.</p>';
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
    if (previa) { $('#pMsg').textContent = 'Isto é só uma pré-visualização. O ponto é batido pela própria pessoa.'; return; }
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
      // 4º ponto do dia: pede o e-mail com o resumo (o servidor confere e manda uma vez só)
      if (window.DP.driveLigado() && ctx.marcacoes.filter(x => x.colaborador_id === eu.id && x.data === m.data).length >= 4) window.DP.resumoDia().catch(() => {});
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


  /* ---------- documentos: holerites, férias, exames ---------- */
  const D = window.DPDocs;
  function renderDocs() {
    const hoje = P.hojeSP();
    const meus = (ctx.documentos || []).filter(d => d.colaborador_id === eu.id);
    const visto = id => (ctx.vistos || []).find(v => v.documento_id === id);
    const anos = [...new Set(meus.map(d => d.ano))].sort((a, b) => b - a);
    $('#dHol').innerHTML = anos.length ? anos.map((a, i) => `<details class="ano"${i === 0 ? ' open' : ''}><summary>${a}<small>${meus.filter(d => d.ano === a).length} de 14</small></summary>${meus.filter(d => d.ano === a).map(d => {
      const v = visto(d.id);
      return `<div class="hol"><span class="pdf">PDF</span><span class="t"><b>${esc(D.tituloDoc(d))}</b><small>${v ? (v.de_acordo ? 'Visto dado em ' : 'Você apontou um problema em ') + br(v.em.slice(0, 10)) : 'Aguardando o seu visto'}</small></span>
        <button class="btn ghost sm" type="button" data-abrir="${esc(d.drive_id)}">Abrir</button>${v ? `<span class="pill ${v.de_acordo ? 'ok' : 'warn'}">${v.de_acordo ? 'De acordo' : 'Em análise'}</span>` : `<button class="btn sm" type="button" data-visto="${d.id}">Dar visto</button>`}</div>`;
    }).join('')}</details>`).join('') : '<p class="note">Quando o Financeiro enviar o seu holerite, ele aparece aqui, separado por ano.</p>';

    const pf = D.periodoFerias(eu, ctx.ferias || [], hoje);
    const fs = (ctx.ferias || []).filter(f => f.colaborador_id === eu.id).sort((a, b) => b.inicio.localeCompare(a.inicio));
    const prox = fs.filter(f => f.inicio >= hoje && f.tipo === 'gozo').slice(-1)[0];
    $('#dFer').innerHTML = (pf && pf.completou
      ? `<p class="kpi-l"><b>${pf.faltam} dias</b> para tirar até <b>${br(pf.limite)}</b>${pf.faltam && pf.diasAteLimite <= 60 ? ' <span class="pill warn">prazo perto</span>' : ''}</p>`
      : pf ? `<p class="note">Você completa 12 meses de casa em ${br(pf.proximo)}. Aí ganha 30 dias de férias.</p>` : '')
      + (prox ? `<p>Próximas: <b>${br(prox.inicio)}</b>, ${prox.dias} dias <span class="pill">${esc(prox.status)}</span></p>` : '')
      + (fs.length ? `<div class="list">${fs.slice(0, 6).map(f => `<div><span>${br(f.inicio)} · ${f.dias} dias ${f.tipo === 'venda' ? 'vendidos' : ''}</span><small class="r">${esc(f.status)}</small></div>`).join('')}</div>` : '<p class="note">Nenhuma férias lançada ainda.</p>');

    const ex = D.proximoExame(ctx.exames || [], eu.id, hoje);
    $('#dExa').innerHTML = ex ? `<p>Último: ${esc(ex.ultimo.tipo)} em ${br(ex.ultimo.data)}</p><p>Próximo até <b>${br(ex.vence)}</b>${ex.dias < 0 ? ' <span class="pill warn">vencido</span>' : ex.dias <= 30 ? ' <span class="pill warn">em ' + ex.dias + ' dias</span>' : ''}</p><p class="note">A gestão marca o exame para você.</p>` : '<p class="note">Nenhum exame lançado ainda.</p>';
  }
  $('#v-docs').addEventListener('click', e => {
    const a = e.target.closest('[data-abrir]'); if (a) { abrirArquivo(a.dataset.abrir); return; }
    const v = e.target.closest('[data-visto]'); if (v) abrirAssinatura({ doc: +v.dataset.visto });
  });

  /* ---------- assinatura: visto no holerite e folha de ponto ---------- */
  const pad = D.quadro($('#assC')); let assAlvo = null;
  function abrirAssinatura(alvo) {
    assAlvo = alvo; $('#assMsg').textContent = ''; $('#assObs').value = ''; $('#assObsL').hidden = true;
    document.querySelector('[name=assOk][value="1"]').checked = true;
    if (alvo.doc) {
      const d = ctx.documentos.find(x => x.id === alvo.doc);
      $('#assT').textContent = 'Visto no ' + D.tituloDoc(d).split(' · ')[0].toLowerCase();
      $('#assInfo').innerHTML = `Abra o PDF e confira. Se estiver tudo certo, assine. A sua assinatura vale para todos os documentos do arquivo de <b>${esc(D.tituloDoc(d))}</b>.`;
      $('#assVisto').hidden = false; $('#assOk').textContent = 'Dar visto';
    } else {
      $('#assT').textContent = 'Assinar folha de ponto';
      $('#assInfo').innerHTML = `Confira os horários de <b>${esc(D.nomeMes(alvo.ym))}</b>. Se precisar corrigir algo, peça o ajuste antes de assinar.`;
      $('#assVisto').hidden = true; $('#assOk').textContent = 'Assinar folha';
    }
    $('#dAss').showModal(); pad.iniciar();
  }
  $('#assLimpar').addEventListener('click', () => pad.limpar());
  $('#fAss').addEventListener('change', e => { if (e.target.name === 'assOk') $('#assObsL').hidden = e.target.value === '1'; });
  $('#fAss').addEventListener('submit', async e => {
    e.preventDefault(); $('#assMsg').textContent = '';
    if (pad.vazio()) { $('#assMsg').textContent = 'Assine no quadro antes de salvar.'; return; }
    const b = $('#assOk'); b.disabled = true; const txt = b.textContent; b.textContent = 'Salvando…';
    try {
      const png = pad.png();
      if (assAlvo.doc) {
        const deAcordo = document.querySelector('[name=assOk]:checked').value === '1';
        ok(await sb.rpc('dar_visto', { p_documento: assAlvo.doc, p_de_acordo: deAcordo, p_obs: $('#assObs').value.trim() || null, p_assinatura: png, p_aparelho: D.aparelhoCurto() }));
        $('#dAss').close(); await recarregar();
      } else {
        const hoje = P.hojeSP(); const r = D.resumoMes(P, ctx, eu, assAlvo.ym, hoje);
        ok(await sb.rpc('assinar_folha', { p_ym: assAlvo.ym, p_assinatura: png, p_resumo: { trabalhado: r.trab, saldo: r.saldo, banco: r.banco, faltas: r.faltas }, p_aparelho: D.aparelhoCurto() }));
        $('#dAss').close();
        if (window.DP.driveLigado()) {
          try {
            const html = await D.folhaHTML(P, ctx, eu, assAlvo.ym, hoje, png, D.agoraBR(), D.aparelhoCurto());
            const j = await window.DP.gerarPdf({ categoria: 'Folha de ponto assinada', ano: +assAlvo.ym.slice(0, 4), mes: +assAlvo.ym.slice(5), colaborador_id: eu.id, html });
            ok(await sb.rpc('folha_no_drive', { p_colaborador: eu.id, p_ym: assAlvo.ym, p_drive_id: j.id }));
          } catch (err) { $('#status').textContent = 'Folha assinada. O PDF vai para o Drive assim que a conexão voltar.'; }
        }
        await recarregar();
      }
    } catch (err) { $('#assMsg').textContent = erroMsg(err); }
    finally { b.disabled = false; b.textContent = txt; }
  });

  function renderFolha(ym, hoje) {
    const el = $('#eFolha'); if (!el) return;
    const f = (ctx.folhasAss || []).find(x => x.colaborador_id === eu.id && x.ym === ym);
    if (f) { el.innerHTML = `<div class="folha ok"><span><b>Folha de ${esc(D.nomeMes(ym))} assinada</b><small>em ${esc(new Date(f.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}</small></span>${f.drive_id ? `<button class="btn ghost sm" type="button" data-abrir="${esc(f.drive_id)}">Abrir PDF</button>` : ''}</div>`; return; }
    if (ym >= hoje.slice(0, 7) || ym < (eu.admissao || '').slice(0, 7) || ym < '2026-12') { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="folha"><span><b>Folha de ${esc(D.nomeMes(ym))} pronta para assinar</b><small>Abra a folha em PDF, confira e assine com o dedo.</small></span><button class="btn sm" type="button" data-verfolha="${ym}">Ver folha</button></div>`;
  }
  $('#eFolha').addEventListener('click', e => {
    const a = e.target.closest('[data-abrir]'); if (a) { abrirArquivo(a.dataset.abrir); return; }
    const f = e.target.closest('[data-verfolha]'); if (f) { folhaYm = f.dataset.verfolha; mostrar('folha'); }
  });

  /* ---------- folha de ponto do mês (prévia em PDF, assinatura e arquivo no Drive) ---------- */
  function mesesFolha(hoje) {
    const ini = [(ctx.config && ctx.config.inicio_banco) || '2026-12-01', eu.admissao || '', '2026-12-01'].sort().pop().slice(0, 7);
    const l = []; for (let ym = hoje.slice(0, 7); ym >= ini && l.length < 24; ym = D.mesAnterior(ym)) l.push(ym);
    return l;
  }
  let folhaVez = 0;
  async function renderFolhaView() {
    const hoje = P.hojeSP(); const meses = mesesFolha(hoje); const atual = hoje.slice(0, 7);
    const assinadas = (ctx.folhasAss || []).filter(x => x.colaborador_id === eu.id);
    if (!folhaYm || !meses.includes(folhaYm)) {
      const ant = D.mesAnterior(atual);
      folhaYm = meses.includes(ant) && !assinadas.some(x => x.ym === ant) ? ant : meses[0];
    }
    const ym = folhaYm;
    $('#fMeses').innerHTML = meses.map(m => { const a = assinadas.some(x => x.ym === m); return `<button type="button" role="tab" aria-selected="${m === ym}" data-fym="${m}">${esc(D.nomeMes(m))}<small>${a ? 'Assinada' : m === atual ? 'Em andamento' : 'Para assinar'}</small></button>`; }).join('');
    const f = assinadas.find(x => x.ym === ym);
    const quando = f ? new Date(f.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    if (f) $('#fAviso').innerHTML = `<div class="folha ok"><span><b>Folha de ${esc(D.nomeMes(ym))} assinada</b><small>Em ${esc(quando)}. ${f.drive_id ? 'Guardada no Drive, não muda mais. Abaixo, uma cópia para consulta.' : 'O PDF está sendo guardado no Drive.'}</small></span>${f.drive_id ? `<button class="btn sm" type="button" data-abrir="${esc(f.drive_id)}">Abrir PDF</button>` : ''}</div>`;
    else if (ym === atual) $('#fAviso').innerHTML = `<div class="folha"><span><b>${esc(D.nomeMes(ym))} ainda está em andamento</b><small>Você assina no começo do mês que vem. Abaixo, como a folha está até hoje.</small></span></div>`;
    else $('#fAviso').innerHTML = `<div class="folha"><span><b>Folha de ${esc(D.nomeMes(ym))} pronta para assinar</b><small>Confira os horários e os saldos. Se estiver tudo certo, assine com o dedo.</small></span><button class="btn sm" type="button" data-folha="${ym}">Assinar</button></div>`;
    const vez = ++folhaVez;
    const doc = await D.folhaPartes(P, ctx, eu, ym, hoje, null);
    if (vez !== folhaVez) return;
    const host = $('#fDoc'); const raiz = host.shadowRoot || host.attachShadow({ mode: 'open' });
    raiz.innerHTML = `<style>:host{display:block}.pg{width:720px;transform-origin:0 0}${doc.css}</style><div class="pg">${doc.body}</div>`;
    ajustarFolha();
    if (f) host.classList.add('copia'); else host.classList.remove('copia');
  }
  function ajustarFolha() {
    const host = $('#fDoc'); const pg = host.shadowRoot && host.shadowRoot.querySelector('.pg'); if (!pg) return;
    const cheio = host.classList.contains('zoom');
    const z = cheio ? 1 : Math.min(1, (host.clientWidth - 2) / 720); pg.style.transform = `scale(${z})`;
    host.style.height = Math.ceil(pg.offsetHeight * z) + 'px';
  }
  addEventListener('resize', () => { if (view === 'folha') ajustarFolha(); });
  $('#fDoc').addEventListener('click', () => { $('#fDoc').classList.toggle('zoom'); ajustarFolha(); });
  $('#fMeses').addEventListener('click', e => { const b = e.target.closest('[data-fym]'); if (b) { folhaYm = b.dataset.fym; renderFolhaView(); } });
  $('#fAviso').addEventListener('click', e => {
    const a = e.target.closest('[data-abrir]'); if (a) { abrirArquivo(a.dataset.abrir); return; }
    const f = e.target.closest('[data-folha]'); if (f && !previa) abrirAssinatura({ ym: f.dataset.folha });
  });

  /* ---------- espelho ---------- */
  $('#eMes').value = P.hojeSP().slice(0, 7);
  $('#eMes').addEventListener('change', renderEspelho);
  function renderEspelho() {
    const hoje = P.hojeSP(); const ym = $('#eMes').value || hoje.slice(0, 7);
    renderFolha(ym, hoje);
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
