// Ordered receipt sections are separate source images, never a stitched/compressed composite.
export const MAX_RECEIPT_SECTIONS = 6;
export const MAX_RECEIPT_SECTION_CHARS = 880_000;
export const MAX_RECEIPT_TOTAL_CHARS = MAX_RECEIPT_SECTIONS * MAX_RECEIPT_SECTION_CHARS;

// Charge/submit only after validating the entire input.
export function validateReceiptSections(dataUrls) {
  if (!Array.isArray(dataUrls) || dataUrls.length < 1 || dataUrls.length > MAX_RECEIPT_SECTIONS) {
    throw new Error('Choose 1 to 6 ordered sections of the same receipt.');
  }
  let total = 0;
  const seen = new Set();
  for (const url of dataUrls) {
    if (typeof url !== 'string' || url.length > MAX_RECEIPT_SECTION_CHARS || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(url) || (url.length - 'data:image/jpeg;base64,'.length) % 4 !== 0) {
      throw new Error('Each receipt section must be a JPEG of at most 880,000 characters.');
    }
    if (seen.has(url)) throw new Error('The same photo was selected twice. Remove the duplicate before reading.');
    seen.add(url);
    total += url.length;
  }
  if (total > MAX_RECEIPT_TOTAL_CHARS) throw new Error('Receipt photos are too large to read together.');
  return true;
}

const rawKey = (value) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toUpperCase() : '';
const finite = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const cents = (value) => finite(value) === null ? null : Math.round(value * 100);

// Printed text + quantity + actual amount, not AI-generated product names.
// Unit price is corroboration when available; missing line total or quantity is not a match.
function signature(line) {
  const raw = rawKey(line?.rawText), qty = finite(line?.quantity), amount = cents(line?.lineTotal);
  if (!raw || qty === null || amount === null) return null;
  return JSON.stringify([raw, qty, amount, cents(line.unitPrice)]);
}
function sameSequence(a, b) {
  return a.length === b.length && a.every((v, i) => v !== null && v === b[i]);
}
function occurrences(values, pattern) {
  let count = 0;
  for (let i = 0; i <= values.length - pattern.length; i++) {
    if (sameSequence(values.slice(i, i + pattern.length), pattern)) count++;
  }
  return count;
}

function corroboratedOverlap(previous, current) {
  const claim = current.overlapWithPrevious;
  const a = previous.items.map(signature), b = current.items.map(signature);
  const candidates = [];
  for (let n = 1; n <= Math.min(a.length, b.length); n++) {
    if (sameSequence(a.slice(-n), b.slice(0, n))) candidates.push(n);
  }
  const count = claim?.count;
  const pattern = Number.isInteger(count) && count > 0 ? b.slice(0, count) : [];
  const verified = claim?.visuallyVerified === true &&
    typeof claim.evidence === 'string' && claim.evidence.trim().length > 0;
  // Require a unique sequence of at least TWO distinct printed product rows, the same
  // ordered suffix/prefix and explicit visual confirmation. A lone identical product,
  // repeated sequence, or a conflicting claim is ambiguous and is kept, not collapsed.
  const safe = previous.complete === true && current.complete === true && verified && Number.isInteger(count) && count >= 2 &&
    candidates.includes(count) && candidates.filter(n => n >= 2).length === 1 &&
    new Set(pattern).size >= 2 && occurrences(a, pattern) === 1 && occurrences(b, pattern) === 1;
  return {
    count: safe ? count : 0,
    uncertain: !safe && (candidates.length > 0 || verified || (Number.isInteger(count) && count > 0)),
    suspectedCount: Math.max(verified ? 1 : 0, ...candidates, Number.isInteger(count) && count > 0 ? Math.min(count, a.length, b.length) : 0),
  };
}

function metadata(sections, key, issues) {
  const numbers = ['total', 'tax', 'subtotal', 'discount'];
  const values = sections.map(s => s[key]).filter(value =>
    numbers.includes(key) ? finite(value) !== null : typeof value === 'string' && value.trim() !== '');
  if (!values.length) return numbers.includes(key) ? null : '';
  const normalized = values.map(value => numbers.includes(key) ? cents(value) : rawKey(value));
  if (new Set(normalized).size > 1) {
    issues.push('Conflicting ' + key + ' values across photos. Check the printed receipt.');
    return numbers.includes(key) ? null : '';
  }
  return numbers.includes(key) ? normalized[0] / 100 : values[0].trim();
}

// Reconstruct a single transaction, preserving source page provenance. A page with
// uncertain overlap is never silently trimmed. Failed/missing pages require review.
export function mergeReceiptSections(parsed, expectedCount) {
  if (!Number.isInteger(expectedCount) || expectedCount < 1 || expectedCount > MAX_RECEIPT_SECTIONS) {
    throw new Error('Invalid receipt section count.');
  }
  const issues = [], items = [], sections = [], pages = new Map();
  let overlapRemoved = 0;
  for (const section of Array.isArray(parsed?.sections) ? parsed.sections : []) {
    if (!Number.isInteger(section?.sectionNumber) || section.sectionNumber < 1 || section.sectionNumber > expectedCount) {
      issues.push('A returned section could not be identified. Check all printed lines.');
      continue;
    }
    if (pages.has(section.sectionNumber)) {
      issues.push('Section ' + section.sectionNumber + ' was returned more than once. Check all its lines.');
      continue;
    }
    const valid = Array.isArray(section.items);
    pages.set(section.sectionNumber, { ...section, items: valid ? section.items : [] });
    if (!valid) issues.push('Section ' + section.sectionNumber + ' did not return readable product lines.');
  }
  let previous = null, previousIndexes = [];
  for (let number = 1; number <= expectedCount; number++) {
    const current = pages.get(number);
    if (!current) {
      issues.push('Section ' + number + ' could not be read. Check for missing products.');
      previous = null; previousIndexes = [];
      continue;
    }
    sections.push(current);
    for (const warning of Array.isArray(current.issues) ? current.issues : []) {
      if (typeof warning === 'string' && warning.trim()) issues.push('Section ' + number + ': ' + warning.trim());
    }
    if (current.complete !== true) issues.push('Section ' + number + ' may contain unreadable or cut-off lines. Verify against the photo.');
    const overlap = previous ? corroboratedOverlap(previous, current) : { count: 0, uncertain: false };
    if (previous && !overlap.count && !overlap.uncertain && current.continuityConfirmed !== true) issues.push('Continuity between sections ' + (number - 1) + ' and ' + number + ' could not be confirmed. Check for missed lines.');
    if (overlap.uncertain) {
      issues.push('Possible overlap between sections ' + (number - 1) + ' and ' + number + '. All uncertain lines were kept; compare the photos.');
      for (const index of previousIndexes.slice(-overlap.suspectedCount)) {
        if (index !== undefined) items[index].overlapUncertain = true;
      }
    }
    const indexes = [];
    for (let i = 0; i < current.items.length; i++) {
      const row = current.items[i];
      if (i < overlap.count) {
        const index = previousIndexes[previous.items.length - overlap.count + i];
        if (index !== undefined) {
          items[index].sectionNumbers = [...new Set([...items[index].sectionNumbers, number])];
          indexes.push(index);
          overlapRemoved++;
          continue;
        }
      }
      if (!row || typeof row !== 'object' || (!rawKey(row.rawText) && !rawKey(row.name))) {
        issues.push('Section ' + number + ' contains an unreadable line. Check for missing products.');
        indexes.push(undefined);
        continue;
      }
      if (finite(row.quantity) === null || (finite(row.lineTotal) === null && finite(row.unitPrice) === null)) {
        issues.push('Section ' + number + ': verify quantity and price for ' + (row.rawText || row.name) + '.');
      }
      indexes.push(items.length);
      items.push({
        rawText: typeof row.rawText === 'string' ? row.rawText : '',
        name: typeof row.name === 'string' && row.name.trim() ? row.name : String(row.rawText || ''),
        quantity: finite(row.quantity) ?? 1, unitPrice: finite(row.unitPrice), lineTotal: finite(row.lineTotal),
        category: typeof row.category === 'string' ? row.category : 'Other',
        matchName: typeof row.matchName === 'string' ? row.matchName : '',
        sectionNumbers: [number], ...(overlap.uncertain && i < overlap.suspectedCount ? {overlapUncertain:true} : {}),
      });
    }
    previous = current; previousIndexes = indexes;
  }
  if (!items.length) issues.push('No product lines were read. Check the photos and add the missing lines.');
  const result = {};
  for (const key of ['store','date','total','tax','subtotal','discount','orderId']) result[key] = metadata(sections, key, issues);
  // No guessed values: explicitly highlight missing reconciliation evidence.
  if (!result.store) issues.push('The store was not confirmed. Enter or verify it before saving.');
  if (!result.date) issues.push('The printed receipt date was not confirmed. Enter or verify it before saving.');
  if (result.total === null) issues.push('The printed receipt total was not confirmed. Enter or verify it before saving.');
  return { ...result, items, issues: [...new Set(issues)], overlapRemoved };
}

// Deterministic demo for overlap and legitimate duplicate testing; never used in live AI.
export function demoReceiptSections(count, knownNames = []) {
  const product = (rawText, name, lineTotal, category = 'Pantry') => ({
    rawText, name, quantity: 1, unitPrice: lineTotal, lineTotal, category,
    matchName: knownNames.find(n => rawKey(n) === rawKey(name)) || '',
  });
  const milk = product('2% MLK GAL 3.59','2% milk',3.59,'Dairy & eggs');
  const bread = product('WHT BRD 20OZ 3.29','White bread',3.29,'Bakery');
  const eggs = product('EGGS DZ 4.49','Eggs',4.49,'Dairy & eggs');
  const bananas = product('BNNA 1.89','Bananas',1.89,'Produce');
  const cereal = product('CEREAL 4.25','Cereal',4.25);
  const oranges = product('ORANGES 3.50','Oranges',3.50,'Produce');
  const coffee = product('COFFEE 7.99','Coffee',7.99);
  const rows = [[milk,bread,bread,eggs,bananas],[eggs,bananas,cereal,oranges],[cereal,oranges,coffee]];
  const actual = count === 1 ? [[milk,bread,bread,eggs,bananas,cereal,oranges,coffee]] :
    count === 2 ? [rows[0], [eggs,bananas,cereal,oranges,coffee]] : rows;
  const sections = actual.map((items,i) => ({
    sectionNumber:i+1, complete:true, items,
    ...(i === 0 ? {store:'Giant (demo receipt)',date:new Date(Date.now()-864e5).toISOString().slice(0,10),orderId:'DEMO-LONG-RECEIPT'} : {}),
    ...(i === actual.length-1 ? {subtotal:32.29,tax:0.42,discount:0,total:32.71} : {}),
    ...(i > 0 ? {overlapWithPrevious:{count:2,visuallyVerified:true,evidence:'Synthetic two distinct adjacent printed lines visible in both images'}} : {}),
  }));
  for (let i=sections.length; i<count; i++) sections.push({sectionNumber:i+1,complete:false,items:[],issues:['Demo fixture has three populated sections.']});
  return {sections};
}
