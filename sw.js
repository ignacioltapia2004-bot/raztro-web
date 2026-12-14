const assets = ['index.html','styles.css','features.css','app.js','body-progress.js','geo.js','location.js','map.js','pwa.js','profile.js','training.js','run-tools.js','routes.js','community-routes.js','gpx.js','cloud.js','manifest.json','icons/raztro.svg','icons/raztro-192.png','icons/raztro-512.png','icons/apple-touch-icon.png'];
const base = new URL(self.registration.scope);
const cachePrefix = 'raztro:' + base.pathname + ':';
const cacheName = cachePrefix + '13';
const urls = new Set(assets.map(path => new URL(path,base).href));
const home = new URL('index.html',base).href;
self.addEventListener('install',event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll([...urls].map(url => new Request(url,{cache:'reload'})))));
});
self.addEventListener('activate',event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message',event => {
  if (event.data === 'activate-update') event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'routine-confirmed') {
    event.waitUntil(self.registration.showNotification('Rutina de Raztro guardada',{
      body:'Importa el calendario para recibir los avisos a tu hora de trote.',
      tag:'raztro-routine',icon:new URL('icons/raztro-192.png',base).href,
    }).catch(() => {}));
  }
});
self.addEventListener('fetch',event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname.endsWith('.supabase.co') && /^\/(auth|rest|rpc)(\/|$)/.test(url.pathname)) return;
  const target = request.mode === 'navigate' && [base.pathname,new URL(home).pathname].includes(url.pathname)
    && !url.search ? home : urls.has(url.href) ? url.href : null;
  if (target) event.respondWith(caches.open(cacheName).then(async cache =>
    await cache.match(target) ?? fetch(request)));
});
