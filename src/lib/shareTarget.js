// The Receipts page's side of Android's Share menu: takes the one file the service worker kept
// (see public/share-target-sw.js), removes it from the phone's cache, and returns it as a File.
export async function takeSharedFile() {
  if (typeof caches === 'undefined') return null;
  try {
    if (new URLSearchParams(location.search).has('shared')) history.replaceState(history.state, '', location.pathname + location.hash);
    if (!(await caches.has('shared-receipt'))) return null;
    const cache = await caches.open('shared-receipt');
    const res = await cache.match('/shared-receipt');
    await caches.delete('shared-receipt');
    if (!res) return null;
    const blob = await res.blob();
    let name = 'receipt';
    try { name = decodeURIComponent(res.headers.get('X-File-Name') || 'receipt'); } catch { /* keep the default */ }
    return new File([blob], name, { type: blob.type || res.headers.get('Content-Type') || '' });
  } catch (e) {
    console.error(e);
    return null;
  }
}
