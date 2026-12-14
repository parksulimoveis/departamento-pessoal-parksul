/* DP Park Sul · menu lateral (três pontinhos) e tela de Atualizações */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = {
    menu: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
    upd: '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/></svg>',
    tema: '<svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    sair: '<svg viewBox="0 0 24 24"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/></svg>',
    eng: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>'
  };
  let usuario = { nome: '', email: '', papel: '' };
  let versao = '';
  fetch('sw.js', { cache: 'no-store' }).then(r => r.text()).then(t => { const m = t.match(/VERSAO\s*=\s*'([^']+)'/); if (m) versao = m[1]; }).catch(() => {});

  // Botão de três pontinhos no topo
  const topo = document.querySelector('.top .in');
  if (!topo) return;
  const btn = document.createElement('button');
  btn.className = 'ib'; btn.id = 'menuBtn'; btn.type = 'button'; btn.hidden = true; btn.setAttribute('aria-label', 'Abrir menu'); btn.innerHTML = ic.menu;
  topo.insertBefore(btn, topo.firstChild);

  const fundo = document.createElement('div'); fundo.id = 'gaveta-fundo';
  const g = document.createElement('aside'); g.id = 'gaveta'; g.setAttribute('aria-label', 'Menu');
  document.body.append(fundo, g);

  // Itens: copia os botões de navegação que a página já tem
  function itens() {
    const fonte = [...document.querySelectorAll('#tabs button, #rhnav button')];
    return fonte.map(b => ({ b, txt: b.textContent.trim(), svg: b.querySelector('svg') ? b.querySelector('svg').outerHTML : '', on: b.getAttribute('aria-current') === 'page' }));
  }
  function montar(tela) {
    const iniciais = (usuario.nome || '?').split(' ').filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();
    g.innerHTML = tela === 'upd'
      ? `<div class="gv-h"><button type="button" class="gv-v" data-g="voltar" aria-label="Voltar">‹</button><b>Atualizações</b></div>
         <div class="gv-upd">
           <p class="eyebrow">Versão em uso</p><p class="gv-ver">${esc(versao || '—')}</p>
           <p class="note">Toda vez que sai uma versão nova, aparece o aviso "Atualização disponível". Se quiser, toque abaixo para buscar agora.</p>
           <button type="button" class="btn" data-g="recarregar" style="width:100%">Recarregar</button>
           <p class="msg" id="gvMsg"></p>
         </div>`
      : `<div class="gv-h"><span class="gv-marca"><b>Park Sul Imóveis</b><small>Departamento Pessoal</small></span><button type="button" class="gv-x" data-g="fechar" aria-label="Fechar">×</button></div>
         <nav class="gv-nav">${itens().map((it, i) => `<button type="button" data-i="${i}"${it.on ? ' class="on"' : ''}>${it.svg}<span>${esc(it.txt)}</span></button>`).join('')}
           <hr><button type="button" data-g="upd">${ic.upd}<span>Atualizações</span></button>
           <button type="button" data-g="tema">${ic.tema}<span>Tema claro ou azul</span></button>
         </nav>
         <div class="gv-user"><span class="gv-av">${esc(iniciais)}</span><span class="gv-n"><b>${esc(usuario.nome)}</b><small>${esc(usuario.papel || usuario.email)}</small></span>
           <button type="button" class="gv-eng" data-g="sair" aria-label="Sair" title="Sair">${ic.sair}</button></div>`;
  }
  const abrir = () => { montar(); document.body.classList.add('gaveta-on'); };
  const fechar = () => document.body.classList.remove('gaveta-on');
  btn.addEventListener('click', abrir);
  fundo.addEventListener('click', fechar);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fechar(); });
  g.addEventListener('click', async e => {
    const i = e.target.closest('[data-i]');
    if (i) { const it = itens()[+i.dataset.i]; fechar(); if (it) it.b.click(); return; }
    const a = e.target.closest('[data-g]'); if (!a) return;
    const k = a.dataset.g;
    if (k === 'fechar') fechar();
    if (k === 'voltar') montar();
    if (k === 'upd') montar('upd');
    if (k === 'tema') { const t = document.getElementById('tema'); if (t) t.click(); }
    if (k === 'sair') { fechar(); const s = document.getElementById('sair'); if (s) s.click(); }
    if (k === 'recarregar') {
      const m = document.getElementById('gvMsg'); a.disabled = true; a.textContent = 'Buscando…';
      try {
        const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
        if (reg) { await reg.update(); if (reg.waiting) { reg.waiting.postMessage('atualizar'); setTimeout(() => location.reload(), 2500); return; } }
        m.textContent = 'Você já está na versão mais nova. Recarregando…'; setTimeout(() => location.reload(), 900);
      } catch (err) { location.reload(); }
    }
  });

  window.DPMenu = {
    /** Mostra o botão do menu depois do login, com o nome de quem entrou. */
    usuario(nome, email, papel) { usuario = { nome: nome || '', email: email || '', papel: papel || '' }; btn.hidden = false; },
    esconder() { btn.hidden = true; fechar(); }
  };
})();
