/* Ora Planning — service worker pentru notificări. Nu memorează date și nu face cache. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'Ora', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Ora';
  const url = data.url || '/';
  // Suplimente: acțiuni rapide acolo unde browserul le afișează (Android, desktop). Pe iPhone,
  // atingerea deschide Daily Dose cu grupul pregătit pentru confirmare.
  const dose = url.indexOf('/wellness?tab=dose') === 0;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      tag: data.tag || undefined,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url },
      actions: dose ? [{ action: 'taken', title: 'Mark as taken' }, { action: 'later', title: 'Remind me later' }] : [],
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let url = (event.notification.data && event.notification.data.url) || '/';
  if (event.action === 'taken') url += '&confirm=1';
  if (event.action === 'later') url += '&snooze=1';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          c.navigate(url).catch(() => undefined);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
