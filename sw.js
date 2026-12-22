// Работа без интернета: все файлы приложения сохраняются на телефоне.
// После любого изменения файлов увеличь номер версии, иначе телефон покажет старые.
const VERSION = 'v1';
const CACHE = `car-journal-${VERSION}`;
const FILES = [
  './', 'index.html', 'styles.css', 'app.js', 'db.js', 'service.js', 'expenses.js', 'backup.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // чужие хранилища на том же адресе github.io не трогаем
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('car-journal-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.open(CACHE)
      .then((cache) => cache.match(event.request, { ignoreSearch: true }))
      .then((saved) => saved ?? fetch(event.request)),
  );
});
