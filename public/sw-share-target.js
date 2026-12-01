// Service Worker handler for Web Share Target (POST /share-target)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const mediaFiles = formData.getAll('media');
          const title = formData.get('title') || '';
          const file = mediaFiles.find((f) => f && typeof f === 'object' && 'arrayBuffer' in f);

          if (file) {
            const db = await new Promise((resolve, reject) => {
              const req = indexedDB.open('ngu-dieu-share-db', 1);
              req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains('shared')) {
                  req.result.createObjectStore('shared');
                }
              };
              req.onsuccess = () => resolve(req.result);
              req.onerror = () => reject(req.error);
            });

            await new Promise((resolve, reject) => {
              const tx = db.transaction('shared', 'readwrite');
              tx.objectStore('shared').put(
                {
                  file,
                  title: String(title || ''),
                  receivedAt: Date.now(),
                },
                'pending'
              );
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
            });
            db.close();
            return Response.redirect('/?shared=1', 303);
          }
        } catch (err) {
          console.error('Share target error:', err);
        }
        return Response.redirect('/', 303);
      })()
    );
  }
});
