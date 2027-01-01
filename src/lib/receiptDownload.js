// Export saved receipt evidence locally. No OCR, AI, public URLs, or database writes.
import { isProtectedCapture } from './receiptCapture.js';
import { toInputDate } from './format.js';

export function receiptPhotoIds(receipt) {
  if (isProtectedCapture(receipt) && Array.isArray(receipt.imageIds)) return receipt.imageIds.slice(0, 6);
  return receipt.hasImage ? [receipt.id] : [];
}

export function verifiedReceiptPhoto(receipt, data, index) {
  return typeof data?.dataUrl === 'string' && /^data:image\/(jpeg|png|webp);base64,/i.test(data.dataUrl)
    && (!isProtectedCapture(receipt) || (data.receiptId === receipt.id && data.sectionNumber === index + 1));
}

export async function loadReceiptPhotos(receipt, getImage) {
  const ids = receiptPhotoIds(receipt);
  if (!ids.length) throw Error('No photo was saved for this receipt.');
  const photos = await Promise.all(ids.map(async (id, index) => {
    const data = await getImage(id);
    if (!verifiedReceiptPhoto(receipt, data, index)) throw Error('A saved photo is unavailable. No incomplete PDF was downloaded.');
    return data.dataUrl;
  }));
  return photos;
}

export function receiptPdfName(receipt) {
  const store = String(receipt.store || 'receipt').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 55) || 'receipt';
  return (receipt.kind === 'refund' ? 'refund-' : '') + store + '-' + toInputDate(receipt.date || Date.now()) + '.pdf';
}

export async function buildReceiptPdf(photos) {
  if (!photos.length) throw Error('There are no receipt photos to download.');
  const { jsPDF } = await import('jspdf');
  let doc;
  for (const photo of photos) {
    const properties = (doc || new jsPDF()).getImageProperties(photo);
    const width = properties.width, height = properties.height;
    if (!(width > 0 && height > 0)) throw Error('A saved receipt photo could not be opened.');
    // Preserve the original image aspect ratio and resolution, one page per photo.
    const scale = Math.min(1, 1000 / Math.max(width, height));
    const w = width * scale, h = height * scale;
    const orientation = w > h ? 'landscape' : 'portrait';
    if (!doc) doc = new jsPDF({ unit: 'pt', format: [w, h], orientation });
    else doc.addPage([w, h], orientation);
    doc.addImage(photo, properties.fileType, 0, 0, w, h, undefined, 'NONE');
  }
  return doc.output('blob');
}

export function saveReceiptPdf(blob, name) {
  const href = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = href; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}
