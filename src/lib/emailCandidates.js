// Keep search results limited to actual purchases and expense bookings. Search terms alone
// are not proof: a security or appointment confirmation is not an expense.
const TRANSACTION = /\b(receipts?|invoices?|folio|payment (?:received|confirmation)|paid|charged|purchase(?:d)?|order (?:confirmation|number|#)|booking|booked|reservation|reserved|itinerar(?:y|ies)|e-?tickets?|boarding pass|trip (?:receipt|summary)|fare receipt)\b/i;
const CATEGORY = /\b(hotel|motel|lodging|accommodations?|resort|horseshoe|caesars|marriott|hilton|hyatt|airfare|airline|flight|airways|airport|taxi|cab|rideshare|uber|lyft|car rental|rental car|train|amtrak|parking|toll|restaurant|dining|dinner|lunch|breakfast|meal|catering|office supplies|staples|office depot|office max|printing|printer|print shop|fedex office|conference|registration fee|fuel|gas station)\b/i;
const PROMO = /\b(newsletter|sale|deals?|discount|coupon|promo(?:tion)?|offers?|advertis|save (?:up to|\d+%)|last chance|book now)\b/i;
const NON_PURCHASE = /\b(verify|verification|password|sign[ -]?in|security code|one[ -]?time code|confirm your (?:email|account|subscription|identity)|appointment|meeting invitation|webinar reminder)\b/i;
const MONEY = /(?:\$|USD|EUR|GBP|€|£)\s?\d[\d,.]*|\b\d[\d,]*\.\d{2}\s?(?:USD|EUR|GBP)\b/i;
const RECEIPT = /\b(receipts?|invoices?|folio)\b/i;
const ORDER = /\b(order (?:confirmation|number|#|total)|purchase(?:d)?|payment (?:received|confirmation)|amount paid|total paid|charged)\b/i;
const BOOKING = /\b(booking|booked|reservation|reserved|confirmation|itinerar(?:y|ies)|e-?tickets?|boarding pass|trip receipt)\b/i;

export function isReceiptCandidate(m) {
  const subject = String(m?.subject || '');
  const body = String(m?.text || '').slice(0, 5000);
  const files = [...(m?.pdfs || []), ...(m?.files || [])];
  const receiptFile = files.some((f) => /\b(receipt|invoice|folio)\b/i.test(f.name || ''));
  const transaction = TRANSACTION.test(subject) || (TRANSACTION.test(body) && MONEY.test(body));
  if (NON_PURCHASE.test(subject) && !RECEIPT.test(subject)) return false;
  if (PROMO.test(subject) && !RECEIPT.test(subject) && !receiptFile) return false;
  if (receiptFile && !NON_PURCHASE.test(subject)) return true;
  // A household member can forward a photo of a paper receipt without a subject.
  if (!m?.gmail && files.length > 0 && /^(?:fwd:\s*)?(?:scan|img[_\s-]?\d+|receipt photo)?$/i.test(subject.trim())) return true;
  if (RECEIPT.test(subject)) return true;
  if (CATEGORY.test(subject) && (BOOKING.test(subject) || transaction)) return true;
  if (CATEGORY.test(body) && BOOKING.test(subject) && transaction) return true;
  if (ORDER.test(subject) && (MONEY.test(body) || /\b(order (?:number|#)|items? ordered|thank you for your (?:order|purchase))\b/i.test(body))) return true;
  return transaction && MONEY.test(body) && /\b(order|purchase|payment|total|amount paid)\b/i.test(body);
}

export function isExpenseCandidate(m) {
  const subject = String(m?.subject || '');
  const body = String(m?.text || '').slice(0, 5000);
  if (!isReceiptCandidate(m)) return false;
  // A receipt for any merchant can still be added on the Receipts page. The expense
  // report only suggests mail with an identifiable expense category.
  return CATEGORY.test(subject) || (CATEGORY.test(body) && (BOOKING.test(subject) || RECEIPT.test(subject) || MONEY.test(body)));
}
