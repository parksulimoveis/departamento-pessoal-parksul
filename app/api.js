/* DP Park Sul · acesso ao Supabase e ao Drive (Apps Script) */
(function () {
  'use strict';
  const C = window.DP_CONFIG || {};
  const HASH_INICIAL = location.hash; // guardado antes do Supabase ler o link do convite
  const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = s => document.querySelector(s);
  const br = ds => ds ? ds.slice(8, 10) + '/' + ds.slice(5, 7) + '/' + ds.slice(0, 4) : '—';
  const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const ORD = ['Entrada', 'Saída p/ almoço', 'Volta do almoço', 'Saída'];
  const ORDL = ['entrada', 'saída para o almoço', 'volta do almoço', 'saída'];
  const erroMsg = e => (e && (e.message || e.error_description)) || String(e);

  function ok(r) { if (r.error) throw new Error(erroMsg(r.error)); return r.data; }

  /** Carrega tudo que a tela precisa. Para o colaborador, as regras do banco já filtram só o que é dele. */
  async function carregar(desde) {
    const [config, jornadas, feriados, colaboradores, marcacoes, ajustes, abonos, folgas] = await Promise.all([
      sb.from('config').select('*').eq('id', 1).single(),
      sb.from('jornadas').select('*'),
      sb.from('feriados').select('*').order('data'),
      sb.from('colaboradores').select('*').order('nome'),
      sb.from('marcacoes').select('*').gte('data', desde).order('registrado_em').limit(20000),
      sb.from('ajustes').select('*').gte('data', desde).order('pedido_em').limit(10000),
      sb.from('abonos').select('*').gte('data', desde).order('data').limit(10000),
      sb.from('autorizacoes_folga').select('*').gte('data', desde).limit(10000)
    ]).then(rs => rs.map(ok));
    // Documentos, folhas assinadas, férias e exames (se as tabelas ainda não existirem, segue sem eles)
    const extra = q => q.then(r => r.error ? [] : r.data || []).catch(() => []);
    const [documentos, vistos, folhasAss, ferias, exames] = await Promise.all([
      extra(sb.from('documentos').select('*').order('ano', { ascending: false }).order('mes', { ascending: false })),
      extra(sb.from('vistos').select('documento_id,colaborador_id,de_acordo,obs,aparelho,em')),
      extra(sb.from('folhas').select('colaborador_id,ym,resumo,drive_id,em')),
      extra(sb.from('ferias').select('*').order('inicio')),
      extra(sb.from('exames').select('*').order('data'))
    ]);
    return { config, jornadas, feriados, colaboradores, marcacoes, ajustes, abonos, folgas, documentos, vistos, folhasAss, ferias, exames };
  }

  async function token() { const { data } = await sb.auth.getSession(); if (!data.session) throw new Error('Sessão expirada. Entre de novo.'); return data.session.access_token; }

  async function chamarDrive(corpo) {
    if (!C.DRIVE_URL || !/^https:\/\/script\.google\.com\//.test(C.DRIVE_URL)) throw new Error('O envio de arquivos ainda não foi configurado.');
    const r = await fetch(C.DRIVE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...corpo, token: await token() }) });
    const j = await r.json().catch(() => ({ ok: false, erro: 'Resposta inválida do Drive.' }));
    if (!j.ok) throw new Error(j.erro || 'Falha no envio.');
    return j;
  }

  const TIPOS = { 'application/pdf': 1, 'image/png': 1, 'image/jpeg': 1 };
  /** Envia um arquivo (PDF, PNG ou JPG, até 10 MB) para a pasta do colaborador no Drive. Devolve {id, nome}. */
  async function enviarArquivo(file, colaboradorId, extra) {
    if (!TIPOS[file.type]) throw new Error('Envie PDF ou foto (PNG ou JPG).');
    if (file.size > 10 * 1024 * 1024) throw new Error('Arquivo acima de 10 MB.');
    const base64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(file); });
    return chamarDrive({ acao: 'enviar', colaborador_id: colaboradorId, nome: file.name, mime: file.type, base64, ...(extra || {}) });
  }

  /** Abre um anexo guardado no Drive (só para o dono ou o RH). */
  async function abrirArquivo(driveId) {
    const w = window.open('', '_blank');
    try {
      const j = await chamarDrive({ acao: 'ver', drive_id: driveId });
      const bin = atob(j.base64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([u8], { type: j.mime }));
      if (w) w.location = url; else location.href = url;
    } catch (e) { if (w) w.close(); alert(erroMsg(e)); }
  }

  function tema() {
    let t = 'light'; try { t = localStorage.getItem('dp-tema2') || 'light'; } catch (e) {}
    const set = v => { document.documentElement.dataset.theme = v; try { localStorage.setItem('dp-tema2', v); } catch (e) {} };
    set(t);
    const b = document.getElementById('tema'); if (b) b.addEventListener('click', () => set(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  }

  function comprovanteHTML(m, colab) {
    return `<b>PARK|SUL IMÓVEIS · DEPARTAMENTO PESSOAL</b><br>Comprovante de registro de ponto<hr>`
      + `Colaborador: ${esc(colab.nome)}<br>Matrícula: ${esc(colab.matricula || '—')}<hr>`
      + `Data: ${br(m.data)}<br>Hora: <b>${esc(m.hora.slice(0, 5))}</b><br>`
      + `Local: ${m.dentro_local === true ? 'na imobiliária' : m.dentro_local === false ? 'fora da imobiliária' : 'não conferido'}${m.distancia_m != null ? ` (a ${esc(m.distancia_m)} m)` : ''}<br>`
      + `Origem: ${m.origem === 'rh' ? 'lançado pelo RH' : 'app do colaborador'}<hr>`
      + `Nº do comprovante (NSR): <b>${String(m.nsr).padStart(9, '0')}</b><br>Registrado em: ${esc(new Date(m.registrado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}`
      + (m.avaliacao === 'desconsiderada' ? '<hr><b>Marcação desconsiderada pelo RH.</b>' : '');
  }


  /* Atualização disponível: quando sai uma versão nova, aparece um aviso para atualizar com um toque */
  function avisoAtualizacao() {
    if (!('serviceWorker' in navigator)) return;
    let recarregando = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!recarregando) { recarregando = true; location.reload(); } });
    const mostrar = w => {
      if (document.getElementById('upd')) return;
      const d = document.createElement('div'); d.id = 'upd'; d.setAttribute('role', 'status');
      d.innerHTML = '<span class="upd-i"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/></svg></span><span class="upd-t"><b>Atualização disponível</b><small>Uma versão nova do DP Park Sul está pronta.</small></span><button type="button">Atualizar</button>';
      d.querySelector('button').addEventListener('click', () => { d.querySelector('button').textContent = 'Atualizando…'; w.postMessage('atualizar'); setTimeout(() => location.reload(), 2500); });
      document.body.appendChild(d); requestAnimationFrame(() => d.classList.add('on'));
    };
    navigator.serviceWorker.register('sw.js').then(reg => {
      if (reg.waiting && navigator.serviceWorker.controller) mostrar(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; if (!w) return;
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) mostrar(w); }); });
      const checar = () => reg.update().catch(() => {});
      setInterval(checar, 15 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) checar(); });
    }).catch(() => {});
  }
  avisoAtualizacao();

  /** Gera o PDF de uma página no Drive (folha de ponto assinada, documentos assinados). */
  function gerarPdf(corpo) { return chamarDrive({ acao: 'pdf', ...corpo }); }
  function resumoDia() { return chamarDrive({ acao: 'resumo' }); }
  /** Troca o acesso do Sistema Park Sul (gerência) por uma entrada no DP. Quem confere é o servidor. */
  async function ssoSistema(tkSistema) {
    const r = await fetch(C.DRIVE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ acao: 'sso', tk_sistema: tkSistema }) });
    const j = await r.json().catch(() => ({ ok: false }));
    if (!j.ok || !j.token_hash) throw new Error(j.erro || 'Entre com a sua senha.');
    return j;
  }
  const driveLigado = () => !!(C.DRIVE_URL && /^https:\/\/script\.google\.com\//.test(C.DRIVE_URL));

  window.DP = { HASH_INICIAL, sb, esc, $, br, DOW, ORD, ORDL, erroMsg, ok, carregar, enviarArquivo, abrirArquivo, gerarPdf, resumoDia, ssoSistema, driveLigado, tema, comprovanteHTML };
})();

// Mostrar/ocultar senha (olho), igual ao Sistema Park Sul
document.addEventListener('click', e => {
  const b = e.target.closest('.pweye'); if (!b) return;
  const i = b.parentElement.querySelector('input'); const ver = i.type === 'password';
  i.type = ver ? 'text' : 'password'; b.setAttribute('aria-pressed', ver); b.setAttribute('aria-label', ver ? 'Ocultar senha' : 'Mostrar senha');
});

// Entrar com o rosto: usa a senha salva no aparelho (Face ID / digital)
document.addEventListener('click', async e => {
  if (!e.target.closest('#lRosto')) return;
  const msg = document.querySelector('#lMsg'), em = document.querySelector('#lEmail'), se = document.querySelector('#lSenha');
  msg.textContent = '';
  if (window.PasswordCredential && navigator.credentials) {
    try {
      const c = await navigator.credentials.get({ password: true, mediation: 'optional' });
      if (c && c.password) { em.value = c.id; se.value = c.password; document.querySelector('#fLogin').requestSubmit(); return; }
    } catch (err) {}
  }
  em.focus();
});
