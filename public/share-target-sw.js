// Receives a receipt shared to the installed app from Android's Share menu (Gmail, Files, a
// store's app). The file is kept on this phone only, in a cache the app empties as soon as the
// Receipts page picks it up. Nothing is uploaded here.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share-receipt') return;
  event.respondWith((async () => {
    try {
      const form = await event.request.formData();
      const file = form.getAll('receipt').find((f) => f && typeof f === 'object' && f.size > 0);
      const cache = await caches.open('shared-receipt');
      await cache.delete('/shared-receipt');
      if (file && file.size <= 15 * 1024 * 1024) {
        await cache.put('/shared-receipt', new Response(file, {
          headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name || 'receipt') },
        }));
      }
    } catch (e) {
      // A share that can't be read just opens the Receipts page.
    }
    return Response.redirect(new URL('/?shared=1#/receipts', self.location.origin).href, 303);
  })());
});
