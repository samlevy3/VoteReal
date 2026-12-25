// Notifications only. This deliberately caches nothing, so the site is always the latest version.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let n = {};
  try {
    n = event.data.json().notification || {};
  } catch {
    // Browsers require something to be shown for every push.
  }
  event.waitUntil(
    self.registration.showNotification(n.title || 'Open Seat', {
      body: n.body || 'There is news about bills in your city.',
      icon: '/icon-192.png',
      badge: '/badge.png',
      lang: n.lang,
      data: { url: n.navigate || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  if (url.origin !== self.location.origin) url = new URL('/', self.location.origin);
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of open) {
        try {
          await client.focus();
          await client.navigate(url.href);
          return;
        } catch {
          // That window can't be moved; try the next, then a new one.
        }
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
