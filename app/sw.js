/* Guarda só as telas do app para abrir rápido. Dados do ponto sempre vêm do servidor. */
const VERSAO = '2026.12.14-22'; // mude a cada atualização: o app avisa "Atualização disponível"
const CACHE = 'dp-' + VERSAO;
const ARQ = ['./', 'index.html', 'styles.css', 'config.js', 'calc.js', 'api.js', 'app.js', 'rh.html', 'rh.js', 'docs.js', 'menu.js', 'logo-branco.png', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'vendor/supabase-2.49.4.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQ))); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Supabase e Drive: nunca do cache
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
self.addEventListener('message', e => { if (e.data === 'atualizar') self.skipWaiting(); });
