// Opens a PDF receipt (a hotel folio, a registration invoice) in the browser.
// Each page becomes a JPEG so it shows in the trip's report like a receipt photo,
// and the PDF itself goes to the reader as base64. The PDF library only loads when a PDF is picked.
import { compressImage } from './receipts.js';

export const MAX_PDF_BYTES = 15 * 1024 * 1024;

export function isPdfFile(file) {
  if (!file) return false;
  return /application\/pdf/i.test(file.type || '') || /\.pdf$/i.test(file.name || '');
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function readPdf(file, { maxPages = 4, maxSide = 1800 } = {}) {
  if (file.size > MAX_PDF_BYTES) throw new Error('That PDF is over 15 MB. Save just the receipt pages, or take a screenshot of them.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const data = toBase64(bytes);
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  let doc;
  // The library takes ownership of the buffer it's given, so it gets a copy.
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    doc = await task.promise;
  } catch (e) {
    console.error(e);
    if (e?.name === 'PasswordException') throw new Error('That PDF is password protected. Open it, save a copy without the password, and try again.');
    throw new Error("Couldn't open that PDF. Try saving it again, or take a screenshot of it.");
  }
  const total = doc.numPages;
  const pages = Math.min(total, maxPages);
  const images = [];
  try {
    for (let n = 1; n <= pages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, maxSide / Math.max(base.width, base.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: g, viewport }).promise;
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
      images.push(await compressImage(new File([blob], `page-${n}.jpg`, { type: 'image/jpeg' })));
      page.cleanup();
    }
  } catch (e) {
    console.error(e);
    throw new Error("Couldn't turn that PDF into pictures. Try a screenshot of it instead.");
  } finally {
    try { await task.destroy(); } catch (e) { console.error(e); }
  }
  return { data, images, pageCount: total, skipped: total - pages };
}
