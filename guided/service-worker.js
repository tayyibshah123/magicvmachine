// Retire the old Guided installation at its original worker URL.
// Keep this worker small so an installed client can retire on its next update.
const scope = new URL(self.registration.scope);
const game = new URL('../', scope);
const cachePrefix = scope.pathname + '|mvm-guided-shell-v';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => key.startsWith(cachePrefix)).map(key => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    if (event.request.mode === 'navigate' && url.origin === scope.origin && url.pathname.startsWith(scope.pathname)) {
        event.respondWith(Response.redirect(game.href, 302));
    }
});
