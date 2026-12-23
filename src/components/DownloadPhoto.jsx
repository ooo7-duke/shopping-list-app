// "Download photo" for any saved receipt picture. The picture is turned into a real file before it
// is handed to the phone, because Android does not reliably save a long data: link.
const extOf = (src) => ((/^data:image\/([\w+.-]+)/.exec(src || '') || [])[1] || 'jpeg').replace('jpeg', 'jpg').replace('svg+xml', 'svg');

export function photoFileName(base, src) {
  const clean = String(base || 'receipt').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'receipt';
  return `${clean}.${extOf(src)}`;
}

export function savePhoto(src, base) {
  const name = photoFileName(base, src);
  let href = src;
  let blobUrl = null;
  try {
    const [head, data] = src.split(',');
    const mime = (/data:([^;,]+)/.exec(head) || [])[1] || 'image/jpeg';
    const bytes = /;base64/.test(head) ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(data));
    blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
    href = blobUrl;
  } catch { /* fall back to the data link itself */ }
  const a = document.createElement('a');
  a.href = href; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  if (blobUrl) setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  return name;
}

export default function DownloadPhoto({ src, name, label = 'Download photo', className = 'btn block', style, onSaved }) {
  if (!src) return null;
  return (
    <button type="button" className={className} style={{ marginTop: 10, ...style }}
      onClick={() => { const n = savePhoto(src, name); onSaved?.(n); }}>{label}</button>
  );
}
