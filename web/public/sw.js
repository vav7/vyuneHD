// Retire earlier offline shells so every navigation gets the current build.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => /^vy-(shell|assets)-/.test(key)).map(key => caches.delete(key)));
  await self.clients.claim();
  await self.registration.unregister();
})()));
