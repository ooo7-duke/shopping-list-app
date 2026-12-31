// Receipt capture photos are stored privately as separate existing receiptImages documents.
// Hash the decoded JPEG bytes; the receipt ID is independent of image ordering.
export const MAX_RECEIPT_SECTIONS = 6;
export const MAX_RECEIPT_IMAGE_CHARS = 880_000;
export const MAX_RECEIPT_CAPTURE_CHARS = MAX_RECEIPT_SECTIONS * MAX_RECEIPT_IMAGE_CHARS;
export const MAX_RECEIPT_TRANSACTION_BYTES = 8 * 1024 * 1024;
const PREFIX = 'data:image/jpeg;base64,';
const encoder = new TextEncoder();

function jpegBytes(dataUrl) {
  if (typeof dataUrl !== 'string' || dataUrl.length > MAX_RECEIPT_IMAGE_CHARS || !dataUrl.startsWith(PREFIX)) {
    throw new Error('Each receipt section must be a JPEG photo under 880,000 encoded characters. Retake a smaller section.');
  }
  const encoded = dataUrl.slice(PREFIX.length);
  if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('A receipt section is not a valid JPEG photo.');
  let decoded;
  try { decoded = atob(encoded); } catch { throw new Error('A receipt section is not a valid JPEG photo.'); }
  if (decoded.length < 4 || decoded.charCodeAt(0) !== 0xff || decoded.charCodeAt(1) !== 0xd8 || decoded.charCodeAt(decoded.length - 2) !== 0xff || decoded.charCodeAt(decoded.length - 1) !== 0xd9) throw new Error('A receipt section is not a valid JPEG photo.');
  return Uint8Array.from(decoded, c => c.charCodeAt(0));
}
async function digest(bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('Secure receipt fingerprinting is unavailable on this device.');
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map(n => n.toString(16).padStart(2, '0')).join('');
}
const normalized = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

export async function receiptCaptureIdentity(images, { store, day, orderId, orderIdVerified } = {}) {
  if (!Array.isArray(images) || images.length < 1 || images.length > MAX_RECEIPT_SECTIONS) throw new Error('Add 1 to 6 receipt sections to this receipt.');
  if (images.some(x => typeof x !== 'string') || images.reduce((n, x) => n + x.length, 0) > MAX_RECEIPT_CAPTURE_CHARS) throw new Error('Receipt sections are too large. Retake smaller sections.');
  const sectionHashes = await Promise.all(images.map(image => digest(jpegBytes(image))));
  if (new Set(sectionHashes).size !== sectionHashes.length) throw new Error('The same photo is included more than once. Remove its duplicate from the unsaved draft.');
  const captureHash = await digest(encoder.encode(JSON.stringify([...sectionHashes].sort())));
  const id = 'capture-' + captureHash;
  const imageIds = images.map((_, i) => i ? id + '-p' + (i + 1) : id);
  let orderGuardId = null;
  if (orderIdVerified === true && normalized(orderId)) {
    if (!normalized(store) || !/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new Error('Verify the store and date printed on the receipt.');
    // This marker lives inside the same account-restricted collection, with no photo or public URL.
    orderGuardId = 'capture-order-' + await digest(encoder.encode(JSON.stringify([normalized(store), day, normalized(orderId)])));
  }
  return { id, captureHash, imageIds, orderGuardId };
}

export function isProtectedCapture(receipt) {
  return !!receipt?.captureHash || (Array.isArray(receipt?.imageIds) && receipt.imageIds.length > 0) || String(receipt?.id || '').startsWith('capture-');
}

export function assertCaptureTransactionSize(ops) {
  if (ops.length > 450) throw new Error('This receipt has too many lines to save together. Review the receipt and try again.');
  if (encoder.encode(JSON.stringify(ops)).byteLength >= MAX_RECEIPT_TRANSACTION_BYTES) throw new Error('This receipt is too large to save together. Retake smaller sections or review the receipt lines.');
}

// Capture-only validation. The legacy receipt path retains its existing semantics.
export function captureAmounts(receipt, lines) {
  const amount = (value, label) => {
    if (value === '' || value == null) return null;
    if (!Number.isFinite(Number(value))) throw new Error('Check the ' + label + ' before saving this receipt.');
    return Number(value);
  };
  const fields = Object.fromEntries([['total','receipt total'],['tax','tax'],['subtotal','subtotal'],['discount','discount']].map(([key,label]) => [key, amount(receipt[key], label)]));
  for (const line of lines) {
    if (line.skip) continue;
    if (!Number.isFinite(Number(line.quantity)) || Number(line.quantity) === 0) throw new Error('Check the quantity for each tracked receipt line.');
    amount(line.unitPrice, 'unit price');
    amount(line.lineTotal, 'line total');
    if (!line.itemId && !String(line.newName || line.name || line.rawText || '').trim()) throw new Error('Name each tracked receipt line before saving.');
  }
  return fields;
}
