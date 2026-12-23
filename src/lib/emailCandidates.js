// Keep search results limited to actual purchases and expense bookings. Search terms alone
// are not proof: a security or appointment confirmation is not an expense.
const TRANSACTION = /\b(receipts?|invoices?|folio|payment (?:received|confirmation|information)|paid|charged|purchase(?:d)?|order (?:confirmation|number|#)|booking|booked|reservation|reserved|itinerar(?:y|ies)|e-?tickets?|ticket (?:number|#)|boarding pass|trip (?:receipt|summary)|fare receipt|rental agreement)\b/i;
// Hotels, airlines, car rentals, rides, meals, conferences and the brands that sell them.
const CATEGORY = /\b(hotels?|motel|lodging|accommodations?|resort|horseshoe|caesars|marriott|hilton|hyatt|wynn|mgm|airbnb|vrbo|expedia|booking\.com|hotels\.com|priceline|airfare|airlines?|flights?|airways|airport|southwest airlines|delta air lines|united airlines|american airlines|jetblue|alaska airlines|spirit airlines|frontier airlines|taxi|cab|rideshare|ride ?share|uber|lyft|lyftmail|waymo|rideempower|ride receipt|ride (?:booked )?through empower|shuttle|car service|car rental|rental car|hertz|avis|enterprise rent|national car|budget car|alamo|sixt|turo|train|amtrak|parking|toll|restaurant|dining|dinner|lunch|breakfast|meal|catering|office supplies|staples|office depot|office max|printing|printer|print shop|fedex office|conference|convention|expo|exhibitor|summit|registration (?:fee|confirmation|receipt)|badge pickup|fuel|gas station)\b/i;
// Subjects travel companies use for a booked trip that don't say "receipt", such as
// Southwest's "You're going to Las Vegas on 01/04 (ABC123)!".
const TRIP_SUBJECT = /\b(you(?:'|\u2019)?re (?:going|headed|off) to|get ready for your trip|your (?:upcoming )?(?:trip|flight|stay|reservation|rental|ride|booking)\b|trip (?:to|confirmation|details)|travel (?:confirmation|itinerary)|itinerar(?:y|ies)|check-?out (?:summary|receipt))/i;
const PROMO = /\b(newsletter|sale|deals?|discount|coupon|promo(?:tion)?|offers?|advertis|save (?:up to|\d+%)|last chance|book now)\b/i;
const NON_PURCHASE = /\b(verify|verification|password|sign[ -]?in|security code|one[ -]?time code|confirm your (?:email|account|subscription|identity)|appointment|meeting invitation|webinar reminder)\b/i;
const MONEY = /(?:\$|USD|EUR|GBP|€|£)\s?\d[\d,.]*|\b\d[\d,]*\.\d{2}\s?(?:USD|EUR|GBP)\b/i;
const RECEIPT = /\b(receipts?|invoices?|folio)\b/i;
const ORDER = /\b(order (?:confirmation|number|#|total)|purchase(?:d)?|payment (?:received|confirmation)|amount paid|total paid|charged)\b/i;
const BOOKING = /\b(booking|booked|reservation|reserved|confirmation|itinerar(?:y|ies)|e-?tickets?|boarding pass|trip receipt|record locator)\b/i;
// HTML mail turns into text with hundreds of empty lines; drop them so the checks below see
// the payment section and not only the page header.
export const squish = (s) => String(s || '').replace(/[ \t\u00a0]+$/gm, '').replace(/^[ \t\u00a0]+/gm, '').replace(/\n{2,}/g, '\n');
const bodyOf = (m) => squish(m?.text).slice(0, 20000);

export function isReceiptCandidate(m) {
  const subject = String(m?.subject || '');
  const body = bodyOf(m);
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
  // A ride or meal whose subject names the company but not the word receipt ("Your Tuesday evening trip with Uber").
  if (CATEGORY.test(subject) && MONEY.test(body) && /\b(total|amount|fare|paid|charged)\b/i.test(body)) return true;
  // A booked trip: a travel subject, a travel word and an itinerary, booking or receipt in the body.
  if (TRIP_SUBJECT.test(subject) && (CATEGORY.test(subject) || CATEGORY.test(body)) && (TRANSACTION.test(body) || BOOKING.test(body))) return true;
  if (ORDER.test(subject) && (MONEY.test(body) || /\b(order (?:number|#)|items? ordered|thank you for your (?:order|purchase))\b/i.test(body))) return true;
  return transaction && MONEY.test(body) && /\b(order|purchase|payment|total|amount paid)\b/i.test(body);
}

export function isExpenseCandidate(m) {
  const subject = String(m?.subject || '');
  const body = bodyOf(m);
  if (!isReceiptCandidate(m)) return false;
  if (TRIP_SUBJECT.test(subject) && CATEGORY.test(`${subject} ${body}`)) return true;
  // A receipt for any merchant can still be added on the Receipts page. The expense
  // report only suggests mail with an identifiable expense category.
  return CATEGORY.test(subject) || (CATEGORY.test(body) && (BOOKING.test(subject) || RECEIPT.test(subject) || MONEY.test(body)));
}
