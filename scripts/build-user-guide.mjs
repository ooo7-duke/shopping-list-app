// Generate a public, data-free guide on every build. Edit this source when features change.
import { jsPDF } from 'jspdf';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
doc.setProperties({ title: 'Shopping List | User and Installation Guide', author: 'Loye 10 Ventures' });
const W = 612, H = 792;
const ink = '#202B2B', teal = '#08766D', muted = '#4F605E', line = '#D6E6E2', pale = '#EDF7F4';
const url = 'https://loye10-shopping-list.netlify.app';
function txt(x, y, str, size = 12, bold = false, color = ink) {
  doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(color); doc.text(str, x, y);
}
function para(x, y, str, width = 510, size = 11.5, leading = 16, color = ink) {
  doc.setFont('helvetica', 'normal'); doc.setFontSize(size);
  for (const row of doc.splitTextToSize(str, width)) { txt(x, y, row, size, false, color); y += leading; }
  return y;
}
function header(n, title, sub) {
  if (n > 1) doc.addPage();
  doc.setFillColor(teal); doc.rect(0, 0, W, 9, 'F');
  txt(46, 40, 'SHOPPING LIST  /  QUICK START', 10, true, teal);
  txt(46, 82, title, 28, true);
  para(46, 108, sub, 520, 12, 17, muted);
  doc.setDrawColor(line); doc.line(46, 142, 566, 142); doc.line(46, 741, 566, 741);
  txt(46, 759, 'Loye 10 Ventures  |  User and installation guide', 9, false, muted);
  doc.setFontSize(9); doc.setTextColor(muted); doc.text(n + ' / 3', 566, 759, { align: 'right' });
}
function step(y, n, title, body) {
  doc.setFillColor(teal); doc.circle(60, y + 2, 12, 'F');
  doc.setTextColor('#FFFFFF'); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(String(n), 60, y + 6, { align: 'center' });
  txt(82, y, title, 13, true); return para(82, y + 20, body, 480, 11.5, 15.5) + 14;
}
function box(y, title, body) {
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11.5);
  const rows = doc.splitTextToSize(body, 488);
  const height = 42 + rows.length * 16;
  doc.setFillColor(pale); doc.roundedRect(46, y, 520, height, 8, 8, 'F');
  txt(61, y + 22, title, 12, true, teal);
  para(61, y + 41, body, 488);
  if (y + height > 725) throw new Error('User guide box overflows page');
  return y + height + 14;
}
function section(y, title, body) {
  txt(46, y, title, 15, true, teal); return para(46, y + 22, body, 520) + 17;
}
function link(x, y, title, href, size = 10) {
  doc.setFont('helvetica', 'normal'); doc.setFontSize(size); doc.setTextColor(teal);
  doc.textWithLink(title, x, y, { url: href });
}
header(1, 'Install the app on your phone', 'No app store is needed. Install Shopping List from your phone browser.');
txt(46, 164, 'Open the app', 14, true, teal); link(46, 187, url, url, 12);
txt(46, 221, 'ANDROID  /  Google Chrome', 15, true, teal);
let y = step(249, 1, 'Open the link in Chrome', 'If the link opens inside WhatsApp or email, open it in Chrome instead.');
y = step(y, 2, 'Open the three-dot menu', 'Tap the menu at the upper right. Choose Add to Home screen or Install, then Install app if offered.');
y = step(y, 3, 'Confirm and open', 'Tap Install or Add. Find the Shopping List icon on your home screen or app launcher.');
txt(46, y + 1, 'IPHONE  /  Safari', 15, true, teal); y += 30;
y = step(y, 1, 'Open the link in Safari', 'If it opens inside another app, copy the link and paste it into Safari.');
y = step(y, 2, 'Open the Share menu', 'Tap Share (the square with an upward arrow); it may be in the Page Menu. Scroll to Add to Home Screen.');
y = step(y, 3, 'Add the app', 'Enable Open as Web App if shown, then tap Add. Open Shopping List from your home screen.');
box(y, 'If the install option is missing', 'Use the full browser rather than an in-app browser. On iPhone, check Edit Actions in the Share menu. Browser wording may vary.');

header(2, 'Get started and shop', 'Create a private list, add items, and coordinate shopping with the people you invite.');
y = step(170, 1, 'Sign in', 'Tap Continue with Google. Use your own Google account. Create a household or organization list, or accept an invitation sent to that account.');
y = step(y, 2, 'Add what you need', 'On List, type an item and tap Add (+), or use the microphone or camera. Separate several items with commas. Tap an item to change quantity, store, type or notes.');
y = step(y, 3, 'Set an optional priority', 'Choose Urgent to move the item to the top of the list. Low Priority or no priority means get it whenever. You can change the setting on the list or in item details.');
y = step(y, 4, 'Check items off', 'Tap the circle or swipe right when you buy an item. Swipe left to choose a snooze period; swipe farther left to remove it from the list without recording a purchase. Use Undo when needed.');
y = step(y, 5, 'Plan store runs', 'Open Trips to see suggested shopping runs and manage online orders. The app can combine items for fewer trips and suggest items that may be due soon.');
y = step(y, 6, 'Share with the right people', 'Open Accounts and people from the top account menu. Invite someone to your list by Google email, or choose Share the app to recommend it without sharing your list. Use Send on List to share a shopping message.');
box(y, 'Your list stays separate', 'Sharing the app link does not grant access to your shopping list or personal expense reports. Only invite people you want to collaborate with.');

header(3, 'Receipts, insights and travel', 'Keep track of purchases, analyze spending and organize business travel expenses.');
y = section(171, 'Receipts', 'Open Receipts to add a receipt photo or PDF and review the extracted information before saving. Check the merchant, date, amount and items. You can also review receipts forwarded to the app when available.');
y = section(y, 'Insights', 'Open Insights to explore shopping spending and history. Choose a date range and filters to see the records that matter to you.');
y = section(y, 'Expense Report', 'Create a trip folder, enter the trip dates and destination, then add receipts using photos, PDFs or manual entry. Review potential duplicates before including a forwarded email receipt. Use the report options to prepare your expense report.');
y = section(y, 'Active trips and Past trips', 'Archive a completed trip to move it into Past trips. Your saved expenses and pictures remain intact. Reopen a trip if needed. Use the trip search to find names or destinations.');
y = section(y, 'Expense analysis', 'Combine filters such as location, category, merchant, dates and trip status. Tap chart bars to filter the analysis. Review actual spending, claims, per diem and receipt coverage separately.');
y = box(y, 'Install on another device', 'Repeat the installation steps on each device and sign in with the same Google account. Your shared list and private expense reports are associated with your sign-in, not just the icon on your phone.');
txt(46, y + 1, 'Official installation help', 11, true, teal);
link(46, y + 18, 'Apple: Safari Home Screen and web apps', 'https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios');
link(46, y + 34, 'Google: Chrome web apps on Android', 'https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid');
if (y + 34 > 725) throw new Error('User guide links overflow page');
const output = fileURLToPath(new URL('../public/shopping-list-guide.pdf', import.meta.url));
mkdirSync(fileURLToPath(new URL('../public/', import.meta.url)), { recursive: true });
writeFileSync(output, Buffer.from(doc.output('arraybuffer')));
console.log('Generated shopping-list-guide.pdf');
