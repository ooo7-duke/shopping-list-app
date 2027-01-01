// Receipt reading with Gemini through Firebase AI Logic (no server, no API key in the app).
import { DEMO_MODE } from './config.js';
import { generateJSON } from './ai.js';
import { takeAiRead } from './aiCap.js';
import { HOUSEHOLD_CATEGORIES } from './categories.js';
import { validateReceiptSections, mergeReceiptSections, demoReceiptSections } from './receiptSections.js';
export { validateReceiptSections } from './receiptSections.js';

const HEIC = /\.(heic|heif)$/i;
const isHeic = (file) => /image\/hei[cf]/i.test(file?.type || '') || HEIC.test(file?.name || '');

// Some phones and computers hand over a photo with no type (often HEIC from an iPhone), so the name counts too.
export function isImageFile(file) {
  if (!file) return false;
  if ((file.type || '').startsWith('image/')) return true;
  return /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i.test(file.name || '');
}

function canDecode(file) {
  const url = URL.createObjectURL(file);
  return new Promise((res) => {
    const i = new Image();
    i.onload = () => { URL.revokeObjectURL(url); res(true); };
    i.onerror = () => { URL.revokeObjectURL(url); res(false); };
    i.src = url;
  });
}

// Returns a file the browser can draw. iPhone HEIC photos open in Safari but not in Chrome,
// Edge or Firefox, so those get converted to JPEG first (the converter only loads when needed).
export async function toReadableImage(file) {
  if (await canDecode(file)) return file;
  if (isHeic(file)) {
    let blob;
    try {
      const { default: heic2any } = await import('heic2any');
      const out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 });
      blob = Array.isArray(out) ? out[0] : out;
    } catch (e) {
      console.error(e);
      throw new Error("Couldn't convert that iPhone (HEIC) photo. Take a new photo, or save it as JPG first.");
    }
    return new File([blob], (file.name || 'receipt').replace(HEIC, '') + '.jpg', { type: 'image/jpeg' });
  }
  throw new Error("Couldn't open that photo. Try a JPG or PNG, or take a new photo.");
}

export async function compressImage(file, { maxSide = 2000, maxChars = 880_000 } = {}) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    let scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    let quality = 0.72;
    for (let attempt = 0; attempt < 8; attempt++) {
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= maxChars) return dataUrl;
      if (quality > 0.5) quality -= 0.1;
      else scale *= 0.8;
    }
    throw new Error('That image is too large. Try a closer photo of the receipt.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const NAME_RULES = `Naming rules for printed receipt lines:
- Lead the name with what the product is (deodorant, toothpaste, candy, hat). Never name a product by its flavor, scent, color or size alone.
- On department store and pharmacy receipts the text before a colon is usually the product and the text after it is the scent, flavor, color or variant, often squeezed together. Example: "2.6OZ DEO SOLID:SEASLTCEDR3:Q" -> "Deodorant stick, sea salt cedar"; "5.9OZ SEA SALT PCH BAG:CARAME" -> "Sea salt caramel candy, pouch bag"; "4OZ DEO SPRAY:SPICED LATAO" -> "Deodorant spray, spiced latao".
- Expand short forms: DEO deodorant, ED or EDP eau de parfum, EDT eau de toilette, PK pack, CT count, OZ ounce, COND conditioner, TPH or TPHB toothbrush holder, LOOF loofah, PF puffer, CZY cozy, PLFTM platform, ANKLSTP ankle strap, BTTM bottom, CZHD chest zip hood.
- Leave out trailing codes like ":Q", ":QTY", "ONES" or a run of I characters; they are not part of the name.
- A product often prints on two rows (an item code with the description, then a tag number with quantity and price); that is one product. Two identical products bought separately are two lines.`;

const PROMPT = (known) => `You read store receipts for a shopping list app.
Return every purchased product line. Skip subtotal, tax, total, payment, change, coupons summary and loyalty lines; fold a coupon or discount into the line it applies to.
For each line give:
- rawText: the line as printed
- name: a plain-English product name a shopper would write on a list (expand abbreviations: "GV 2% MLK GAL" -> "2% milk"), following the naming rules below
- quantity: units bought (default 1; for weighed items use 1)
- unitPrice: price per unit after discounts
- lineTotal: amount charged for the line
- category: best fit from this list, or "Other": Produce, Dairy & eggs, Meat & seafood, Bakery, Pantry, Frozen, Beverages, Snacks, Household, Cleaning, Paper goods, Personal care, Health, Baby, Pets, Office & stationery, Printing, Kitchen & breakroom, Tech & electronics, Other
- matchName: if the product is clearly the same thing as one of the KNOWN ITEMS below, copy that known name exactly; otherwise an empty string
Also return store (store name), date (YYYY-MM-DD), tax and total.
${NAME_RULES}
KNOWN ITEMS: ${known.slice(0, 250).join(' | ') || '(none yet)'}`;

export async function extractReceipt(dataUrl, knownNames, app) {
  await takeAiRead(app);
  if (DEMO_MODE) return demoExtract(knownNames);
  const { Schema } = await import('firebase/ai');
  const schema = Schema.object({
    properties: {
      store: Schema.string(),
      date: Schema.string(),
      tax: Schema.number(),
      total: Schema.number(),
      items: Schema.array({
        items: Schema.object({
          properties: {
            rawText: Schema.string(), name: Schema.string(), quantity: Schema.number(),
            unitPrice: Schema.number(), lineTotal: Schema.number(), category: Schema.string(), matchName: Schema.string(),
          },
          optionalProperties: ['unitPrice', 'matchName', 'category'],
        }),
      }),
    },
    optionalProperties: ['store', 'date', 'tax', 'total'],
  });
  const base64 = dataUrl.split(',')[1];
  const parsed = await generateJSON(app, { schema, temperature: 0.1 }, [PROMPT(knownNames), { inlineData: { mimeType: 'image/jpeg', data: base64 } }]);
  return normalize(parsed);
}

// Emailed receipts: an order confirmation or e-receipt as plain text, with any PDF receipt or
// a photo of a paper receipt attached to the email.
const EMAIL_PROMPT = (known, cats) => `You read receipt emails for a household shopping list app.
First decide whether this email is a receipt or order confirmation listing products that were bought (isReceipt true). A photo or PDF of a store receipt attached to the email counts: read the products from it.
Shipping, delivery, return, refund, survey, account and marketing emails are not receipts (isReceipt false, no items).
For a receipt, return every purchased product. Skip subtotal, tax, shipping fee, total, payment and loyalty lines; fold a discount into the line it applies to.
For each product give:
- rawText: the product as written in the email
- name: a plain-English product name a shopper would write on a list ("Bounty Select-A-Size Paper Towels, 12 Double Rolls" -> "Paper towels")
- quantity: units bought (default 1)
- unitPrice: price per unit after discounts
- lineTotal: amount charged for the line
- category: exactly one of: ${cats.join(', ')}
- matchName: if the product is clearly the same thing as one of the KNOWN ITEMS below, copy that known name exactly; otherwise an empty string
Also return store (the store or website the order was placed with, not the person who forwarded it), orderId (the order or receipt number, or empty), date of purchase (YYYY-MM-DD), tax and total.
For a photo or PDF of a paper receipt: ${NAME_RULES}
KNOWN ITEMS: ${known.slice(0, 250).join(' | ') || '(none yet)'}`;

export async function extractReceiptText({ subject = '', text = '', pdfs = [], id = '' }, knownNames, app, cats = HOUSEHOLD_CATEGORIES) {
  await takeAiRead(app);
  if (DEMO_MODE) return { store: '', date: null, tax: null, total: null, orderId: '', isReceipt: false, items: [] };
  const { Schema } = await import('firebase/ai');
  const schema = Schema.object({
    properties: {
      isReceipt: Schema.boolean(), store: Schema.string(), orderId: Schema.string(), date: Schema.string(), tax: Schema.number(), total: Schema.number(),
      items: Schema.array({
        items: Schema.object({
          properties: {
            rawText: Schema.string(), name: Schema.string(), quantity: Schema.number(),
            unitPrice: Schema.number(), lineTotal: Schema.number(), category: Schema.string(), matchName: Schema.string(),
          },
          optionalProperties: ['unitPrice', 'matchName', 'category'],
        }),
      }),
    },
    optionalProperties: ['store', 'orderId', 'date', 'tax', 'total', 'items'],
  });
  const parts = [EMAIL_PROMPT(knownNames, cats), `EMAIL SUBJECT: ${subject}\n\nEMAIL TEXT:\n${String(text).slice(0, 40000)}`];
  for (const p of pdfs.slice(0, 2)) parts.push({ inlineData: { mimeType: p.type || 'application/pdf', data: p.data } });
  const parsed = await generateJSON(app, { schema, temperature: 0.1 }, parts);
  return { ...normalize(parsed), isReceipt: parsed.isReceipt !== false && (parsed.items || []).length > 0, orderId: parsed.orderId || '' };
}

function normalize(r) {
  let date = null;
  if (r.date && /^\d{4}-\d{2}-\d{2}/.test(r.date)) {
    const [y, m, d] = r.date.slice(0, 10).split('-').map(Number);
    date = new Date(y, m - 1, d, 12).getTime();
    if (date > Date.now() + 2 * 864e5 || y < 2000) date = null;
  }
  return {
    store: r.store || '',
    date,
    tax: r.tax ?? null,
    total: r.total ?? null,
    items: (r.items || []).map((x) => ({ ...x, quantity: x.quantity || 1 })),
  };
}

function demoExtract(knownNames) {
  const pick = (n) => (knownNames.includes(n) ? n : '');
  return new Promise((res) =>
    setTimeout(() => res({
      store: 'Giant', date: Date.now() - 864e5, tax: 0.42, total: 21.79,
      items: [
        { rawText: 'GNT 2% MLK GAL', name: '2% milk', quantity: 1, unitPrice: 3.59, lineTotal: 3.59, category: 'Dairy & eggs', matchName: pick('Milk') },
        { rawText: 'WHT BRD 20OZ', name: 'White bread', quantity: 1, unitPrice: 3.29, lineTotal: 3.29, category: 'Bakery', matchName: pick('Bread') },
        { rawText: 'TROP OJ 52OZ', name: 'Orange juice', quantity: 2, unitPrice: 4.25, lineTotal: 8.5, category: 'Beverages', matchName: '' },
        { rawText: 'BNNA', name: 'Bananas', quantity: 1, unitPrice: 1.89, lineTotal: 1.89, category: 'Produce', matchName: pick('Bananas') },
        { rawText: 'BDAY CARD', name: 'Birthday card', quantity: 1, unitPrice: 4.1, lineTotal: 4.1, category: 'Other', matchName: '' },
      ],
    }), 900),
  );
}


// Keep legacy normalization intact for previous receipt flows; verify dates in the new flow.
function normalizeMultipartReceipt(merged) {
  const normalized = normalize(merged);
  let { date } = normalized;
  const issues = [...merged.issues];
  if (merged.date && (!date || !/^\d{4}-\d{2}-\d{2}$/.test(merged.date) ||
    (() => {
      const d = new Date(date);
      const printed = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
      return printed !== merged.date;
    })())) {
    date = null;
    issues.push('The receipt date is ambiguous or invalid. Enter the date printed on the receipt.');
  }
  return { ...merged, date, issues };
}

/**
 * Read one logical receipt across ordered photos. This uses the existing AI read quota
 * and normal retry policy once for the entire batch, never one request per photo.
 */
export async function extractReceiptSections(dataUrls, knownNames, app, cats = HOUSEHOLD_CATEGORIES, mode = "purchase") {
  validateReceiptSections(dataUrls);
  await takeAiRead(app);
  if (DEMO_MODE) {
    if(mode==='refund') return {items:[{name:knownNames[0]||'Returned item',rawText:knownNames[0]||'Returned item',quantity:1,lineTotal:2,unitPrice:2}],date:Date.now(),store:'Demo store',tax:0,total:2,orderId:'',issues:[]};
    const merged = mergeReceiptSections(demoReceiptSections(dataUrls.length, knownNames), dataUrls.length);
    return normalizeMultipartReceipt(merged);
  }
  const { Schema } = await import('firebase/ai');
  const rowSchema = Schema.object({
    properties: {
      rawText: Schema.string(), name: Schema.string(), quantity: Schema.number(),
      unitPrice: Schema.number(), lineTotal: Schema.number(), category: Schema.string(), matchName: Schema.string(),
    },
    optionalProperties: ['quantity', 'unitPrice', 'lineTotal', 'matchName', 'category'],
  });
  const sectionSchema = Schema.object({
    properties: {
      sectionNumber: Schema.number(), transactionType: Schema.string(),
      store: Schema.string(), date: Schema.string(), tax: Schema.number(),
      total: Schema.number(), subtotal: Schema.number(), discount: Schema.number(), orderId: Schema.string(),
      complete: Schema.boolean(),
      continuityConfirmed: Schema.boolean(),
      issues: Schema.array({ items: Schema.string() }),
      overlapWithPrevious: Schema.object({
        properties: { count: Schema.number(), visuallyVerified: Schema.boolean(), evidence: Schema.string() },
      }),
      items: Schema.array({ items: rowSchema }),
    },
    optionalProperties: ['transactionType','store','date','tax','total','subtotal','discount','orderId','continuityConfirmed','issues','overlapWithPrevious'],
  });
  const schema = Schema.object({ properties: { sections: Schema.array({ items: sectionSchema }) } });
  const prompt = mode==='refund' ? `You are reading ${dataUrls.length} ordered photos of ONE STORE REFUND or RETURN transaction, NOT the original purchase. Report each sectionNumber and transactionType as refund, purchase, or unknown. Only transcribe returned product lines (not newly purchased products in an exchange); record actual returned quantity and merchandise refund amount as POSITIVE magnitudes, excluding refunded sales tax; report printed refund tax, subtotal and total as positive magnitudes, actual refund transaction date YYYY-MM-DD and actual return transaction number (not original purchase number). If exchange includes a new purchase, or amount, tax, date, or reference is unclear, report it in issues and omit unknown values. Never invent an amount or infer a refund from the original price. Report actual name, raw printed text, quantity, lineTotal, unitPrice, category and matchName from the original receipt item list where known. Do not include payment/change or original order lines as a refund. Do not sum repeated header totals or deduplicate rows. For overlapping photos, only return verified overlapWithPrevious count when the same physical printed sequence is visible; otherwise preserve repeated items and describe the uncertainty in issues. Mark complete and continuityConfirmed only when supported. ORIGINAL PURCHASE ITEM NAMES: ${knownNames.slice(0,250).join(" | ")}` : `You are reading ${dataUrls.length} numbered, ordered photos of ONE store PURCHASE receipt, top to bottom.
Return an entry for each section, sectionNumber matching the label on the supplied image. Set transactionType to purchase, refund (a return/refund receipt, not a continuation of the purchase), or unknown; never merge a separate refund into a purchase.
Transcribe every visible purchased product from each photo, including all lines visible in adjacent photos. Do not deduplicate them yourself. Preserve print order and repeated identical products bought separately. Use exactly the actual text printed in rawText (including item codes / price when visible), not a rewritten description. A product that prints on two rows is one product. Skip subtotal, tax, total, payment, change, loyalty lines.
For each product return rawText, name, quantity, unitPrice, lineTotal, category (one of ${cats.join(', ')}), and matchName (exact known item name or empty). Do not invent prices or quantities from unreadable text; omit unknown numeric fields. Return only header and totals actually printed in that photo, including subtotal, tax, total, receipt number as orderId; discount is a positive receipt-wide reduction not already included in product line totals, if printed and distinguishable. Discounts applied to a product should already be in its lineTotal. Never add totals from multiple photos. If photos look like different purchases, report that in issues.
The app will resolve overlaps conservatively. For each adjacent pair, if the SAME physical printed rows are visible at the end of the previous photo and start of the current one, return overlapWithPrevious.count as the number of complete product lines in that suffix/prefix; visuallyVerified true only when the same printed sequence and surrounding physical visual context corroborate the overlap, not merely same product or price. Give concise evidence. When the match is uncertain, don't mark visuallyVerified. Preserve all duplicate-looking lines. Mark continuityConfirmed true only if there is direct visual evidence no ordered product lines were missed between adjacent photos. Mark complete true only when all visible product lines are legible; list cut-off rows, missing sections, unreadable portions, uncertain boundaries or possible different receipts in issues.
${NAME_RULES}
KNOWN ITEMS: ${knownNames.slice(0,250).join(' | ') || '(none yet)'}`;
  const parts = [prompt];
  dataUrls.forEach((url, i) => {
    parts.push('Receipt section ' + (i + 1) + ' of ' + dataUrls.length);
    parts.push({ inlineData: { mimeType: 'image/jpeg', data: url.split(',')[1] } });
  });
  const parsed = await generateJSON(app, { schema, temperature: 0 }, parts);
  const sections=Array.isArray(parsed?.sections)?parsed.sections:[];
  if(mode!=='refund'&&sections.some(s=>s.transactionType==='refund'))throw Object.assign(new Error('A refund receipt was detected in the purchase photo set. Remove the separate refund sections, save the original purchase, then select Record refund from Past receipts.'),{code:'receipt-refund-mixed'});
  if(mode==='refund'&&sections.some(s=>s.transactionType==='purchase'))throw Object.assign(new Error('A purchase receipt was detected in the refund photo set. Separate the original purchase from the return receipt.'),{code:'receipt-refund-mixed'});
  const merged = mergeReceiptSections(parsed, dataUrls.length);
  return normalizeMultipartReceipt(merged);
}

export const extractRefundSections=(photos,knownNames,app)=>extractReceiptSections(photos,knownNames,app,HOUSEHOLD_CATEGORIES,'refund');
