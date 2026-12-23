import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../AppContext.jsx';
import Sheet from './Sheet.jsx';
import { compressImage, extractReceipt, isImageFile, toReadableImage } from '../lib/receipts.js';
import { decodeQr, parseQr, qrHost } from '../lib/qr.js';
import { bestMatch } from '../lib/match.js';
import { saveReceipt, deleteReceipt, deleteReceipts, isOnList, receiptCheckCandidates } from '../data/actions.js';
import { useHold, usePick, PickHeader, PickBar, PickBox, ConfirmDelete, plural } from './Pick.jsx';
import { fmtMoney, fmtDate, toInputDate, fromInputDate, fmtQty } from '../lib/format.js';
import { normalizeName } from '../lib/parse.js';
import { DEMO_MODE } from '../lib/config.js';
import { aiErrorMessage } from '../lib/errors.js';
import { CameraIcon } from './Icons.jsx';
import { extractReceiptText } from '../lib/receipts.js';
import { fetchInbox, fetchInboxItem, withAttachments, ackInbox, cachedRead, cacheRead, dropRead, keptIds, keepId, dropKept } from '../lib/emailReceipts.js';
import { planLines, alreadySaved, looksLikeReceipt, INBOX_ADDRESS } from '../lib/inbox.js';
import { HOUSEHOLD_CATEGORIES, householdCategories, isHouseholdList, foldCategory } from '../lib/categories.js';
import { emailTrip, notTravelIds, tripIsArchived } from '../lib/expenses.js';
import { ExpenseSheet } from './ExpenseView.jsx';
import FitText from './FitText.jsx';
import useStackPrice from './useStackPrice.js';
import AiNote from './AiNote.jsx';
import { isPdfFile } from '../lib/pdfPages.js';
import { takeSharedFile } from '../lib/shareTarget.js';
import { scanBothEmailSources, dismissGmail } from '../lib/gmailScan.js';
import { isReceiptCandidate } from '../lib/emailCandidates.js';

// Android phones with the app installed list it in their Share menu.
const CAN_SHARE_IN = typeof window !== 'undefined' && /Android/i.test(navigator.userAgent || '') && window.matchMedia?.('(display-mode: standalone)').matches;

export default function ReceiptsView() {
  const { ctx, account, items, receipts, purchases, backend, showToast } = useApp();
  // Press and hold a receipt to pick several, then delete them together, with Undo.
  const rPick = usePick(receipts.map((r) => r.id));
  const [delAsk, setDelAsk] = useState(false);
  async function deletePicked() {
    const list = receipts.filter((r) => rPick.has(r.id));
    setDelAsk(false);
    if (!list.length) return;
    try {
      const undo = await deleteReceipts(ctx, list, purchases);
      rPick.stop();
      showToast(`Deleted ${plural(list.length, 'receipt')} and ${list.length === 1 ? 'its' : 'their'} purchases`, undo, 12000);
    } catch (e) {
      showToast("Couldn't delete those receipts. Check your connection and try again.");
    }
  }
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState('');
  const [review, setReview] = useState(null);
  const [viewing, setViewing] = useState(null);
  const cameraRef = useRef();
  const pickRef = useRef();

  // Paste a screenshot of an emailed or online receipt straight onto the page.
  useEffect(() => {
    const onPaste = (e) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
      if (f) { e.preventDefault(); handle(f); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  // A receipt shared to the app from another app (Gmail, Files, a store's app) on Android
  // arrives here once, then is read like a chosen file.
  useEffect(() => {
    let live = true;
    takeSharedFile().then((f) => { if (live && f) handle(f); });
    return () => { live = false; };
  }, []);

  async function handle(file) {
    if (!file) return;
    if (isPdfFile(file)) return handlePdf(file);
    if (!isImageFile(file)) {
      showToast('Use a photo, a screenshot or a PDF of the receipt.');
      return;
    }
    try {
      setBusy('Opening the photo…');
      file = await toReadableImage(file);
    } catch (e) {
      console.error(e);
      showToast(e?.message || "Couldn't open that photo. Try a JPG or PNG.");
      setBusy('');
      clearInputs();
      return;
    }
    setBusy('Looking for a QR code…');
    const qr = parseQr(await decodeQr(file));
    try {
      setBusy('Shrinking the photo…');
      const image = await compressImage(file);
      setBusy('Reading the receipt…');
      let res = null;
      let readError = null;
      try {
        res = await extractReceipt(image, items.map((i) => i.name), backend.getApp());
      } catch (e) {
        if (!qr) throw e;
        readError = e; // the QR code still gives us something to save
      }
      const lines = (res?.items || []).map((ln) => {
        const m = bestMatch(ln, items);
        return { ...ln, itemId: m.item?.id || '', newName: ln.name, skip: false };
      });
      setReview({
        store: res?.store || qr?.store || '',
        date: res?.date || qr?.date || null,
        total: res?.total ?? qr?.total ?? null,
        tax: res?.tax ?? null,
        image, lines, qr,
      });
      if (readError) showToast(readError.code === 'ai-cap' ? `${aiErrorMessage(readError)} The QR code was read.` : "Couldn't read the printed lines, but the QR code was read.");
    } catch (e) {
      console.error(e);
      showToast(aiErrorMessage(e, 'Receipt reading'));
    } finally {
      setBusy('');
      clearInputs();
    }
  }

  // A PDF receipt (an emailed order, a store's e-receipt): the reader gets the PDF itself, and
  // its first page is kept as the receipt's picture.
  async function handlePdf(file) {
    let pdf;
    try {
      setBusy('Opening the PDF…');
      const { readPdf } = await import('../lib/pdfPages.js');
      pdf = await readPdf(file, { maxPages: 1, maxSide: 1600 });
    } catch (e) {
      console.error(e);
      showToast(e?.message || "Couldn't open that PDF.");
      setBusy(''); clearInputs(); return;
    }
    try {
      setBusy('Reading the receipt…');
      const names = items.map((i) => i.name);
      const cats = isHouseholdList(account) ? householdCategories(account?.categories) : account?.categories || HOUSEHOLD_CATEGORIES;
      const res = DEMO_MODE
        ? { ...(await extractReceipt(pdf.images[0], names, backend.getApp())), isReceipt: true }
        : await extractReceiptText({ subject: file.name || '', pdfs: [{ name: file.name, type: 'application/pdf', data: pdf.data }] }, names, backend.getApp(), cats);
      if (!res.isReceipt) showToast("That PDF doesn't look like a receipt. Check the lines before you save.", null, 7000);
      const lines = (res.items || []).map((ln) => {
        const m = bestMatch(ln, items);
        return { ...ln, itemId: m.item?.id || '', newName: ln.name, skip: false };
      });
      setReview({ store: res.store || '', date: res.date || null, total: res.total ?? null, tax: res.tax ?? null, image: pdf.images[0] || '', lines, qr: null, orderId: res.orderId || '' });
    } catch (e) {
      console.error(e);
      showToast(aiErrorMessage(e, 'Receipt reading'));
    } finally {
      setBusy('');
      clearInputs();
    }
  }

  function clearInputs() {
    if (cameraRef.current) cameraRef.current.value = '';
    if (pickRef.current) pickRef.current.value = '';
  }

  return (
    <>
      <div className="section-h" style={{ marginTop: 4 }}>
        <div>
          <h1>Receipts</h1>
          <p className="small muted">Prices from receipts show next to items on your list and feed the spending charts.</p>
        </div>
      </div>

      <div
        className={`drop${over ? ' over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); handle(e.dataTransfer.files?.[0]); }}
        aria-busy={!!busy}
      >
        <CameraIcon />
        <strong style={{ color: 'var(--bb)', fontSize: '1.1rem' }}>{busy || 'Add a receipt'}</strong>
        <span className="small muted">{busy ? 'This takes a few seconds.' : `Take a photo, or choose a photo or PDF you already have.${CAN_SHARE_IN ? ' In Gmail or Files, you can also tap Share and pick Shopping List.' : ''} A QR code on the receipt is read too.`}</span>
        <div className="drop-actions">
          {/* Two inputs: "capture" opens the camera straight away on phones but hides the photo library, so choosing a saved photo needs its own input without it. */}
          <label className={`btn primary${busy ? ' is-disabled' : ''}`}>
            Take photo
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => handle(e.target.files?.[0])} disabled={!!busy} />
          </label>
          <label className={`btn${busy ? ' is-disabled' : ''}`}>
            Choose photo/file
            <input ref={pickRef} type="file" accept="image/*,.heic,.heif,application/pdf,.pdf" className="sr-only" onChange={(e) => handle(e.target.files?.[0])} disabled={!!busy} />
          </label>
        </div>
        <AiNote what="photo or PDF" />
      </div>
      {DEMO_MODE && <p className="tiny muted" style={{ marginTop: 6 }}>Demo mode returns a sample Giant receipt so you can try the review step.</p>}

      <EmailedReceipts />

      <div className="section-h">
        <h2>Past receipts</h2>
        {rPick.on ? <PickHeader pick={rPick} /> : <span className="small muted">{receipts.length}{receipts.length > 1 ? ' · press and hold to select' : ''}</span>}
      </div>
      {receipts.length === 0 ? (
        <div className="card empty"><p>No receipts yet. Older receipts work too: the purchase date comes from the receipt.</p></div>
      ) : (
        <div className="list">
          {receipts.map((r) => (
            <ReceiptRow key={r.id} r={r} picking={rPick.on} picked={rPick.has(r.id)}
              onHold={() => rPick.start(r.id)} onOpen={() => (rPick.on ? rPick.toggle(r.id) : setViewing(r))} onToggle={() => rPick.toggle(r.id)} />
          ))}
        </div>
      )}
      <PickBar pick={rPick} label="Selected receipts" onDelete={() => setDelAsk(true)} />
      {delAsk && rPick.count > 0 && (
        <ConfirmDelete title={`Delete ${plural(rPick.count, 'receipt')}?`} count={rPick.count} onCancel={() => setDelAsk(false)} onConfirm={deletePicked}>
          <p>This deletes {rPick.count === 1 ? 'the receipt' : `these ${rPick.count} receipts`}, their photos, and purchases added from them for everyone who shares the list. Purchases you logged before scanning stay in history.</p>
          <p className="small muted">Items stay on or off your list as they are now. You can tap Undo for a few seconds after.</p>
        </ConfirmDelete>
      )}

      <Inventory purchases={purchases} />

      {review && <ReceiptReview data={review} onClose={() => setReview(null)} onSaved={(n) => { setReview(null); showToast(n ? `Saved receipt with ${plural(n, 'purchase')}.` : 'Receipt saved.'); }} />}
      {viewing && <ReceiptDetail receipt={viewing} onClose={() => setViewing(null)} onDelete={async () => { await deleteReceipt(ctx, viewing, purchases); setViewing(null); showToast('Receipt deleted.'); }} />}
    </>
  );
}

function ReceiptReview({ data, onClose, onSaved }) {
  const { ctx, items, purchases } = useApp();
  const [head, setHead] = useState({ store: data.store, date: data.date, total: data.total });
  const [lines, setLines] = useState(data.lines);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const receiptId = useRef(null);
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
  const set = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const kept = lines.filter((l) => !l.skip);
  const sum = kept.reduce((s, l) => s + (Number(l.lineTotal) || (Number(l.unitPrice) || 0) * (Number(l.quantity) || 1)), 0);
  const checks = receiptCheckCandidates(purchases, head.date);
  const reconciliation = lines.map((line) => {
    const candidates = !line.skip && line.itemId ? checks.filter((p) => p.itemId === line.itemId) : [];
    if (!candidates.length) return { candidates, choice: 'new' };
    if (line.purchaseChoice === 'new' || candidates.some((p) => p.id === line.purchaseChoice)) {
      return { candidates, choice: line.purchaseChoice };
    }
    const only = candidates.length === 1 ? candidates[0] : null;
    const sameStore = only && (!only.store || !head.store || normalizeName(only.store) === normalizeName(head.store));
    const uniqueLine = kept.filter((l) => l.itemId === line.itemId).length === 1;
    const choice = uniqueLine && sameStore && Number(only.qty) === (Number(line.quantity) || 1) ? only.id : '';
    return { candidates, choice };
  });
  const links = reconciliation.map(({ choice }) => choice).filter((choice) => choice && choice !== 'new');
  const repeatedLink = new Set(links).size !== links.length;
  const needsChoice = reconciliation.some(({ choice }) => !choice);
  const validDate = head.date && toInputDate(head.date) <= toInputDate();

  async function save() {
    if (savingRef.current || !validDate || needsChoice || repeatedLink) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      receiptId.current ||= ctx.backend.newId(ctx.accountId, 'receipts');
      const reviewedLines = lines.map((line, i) => ({ ...line, purchaseId: reconciliation[i].choice === 'new' ? null : reconciliation[i].choice }));
      await saveReceipt(ctx, { ...head, id: receiptId.current, tax: data.tax ?? null, image: data.image, qrText: data.qr?.raw || '', qrUrl: data.qr?.url || '', source: data.source, emailId: data.emailId, orderId: data.orderId }, reviewedLines, purchases);
      onSaved(kept.length);
    } catch (err) {
      setError(err?.message || 'Could not save the receipt. Try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Sheet title="Check the receipt" onClose={onClose} wide>
      <p className="small muted" style={{ marginBottom: 12 }}>{data.source === 'email'
        ? 'From an emailed receipt. Lines marked "Best guess" need your OK before they count as bought. Fix any wrong matches, skip lines you don\'t want tracked, then save.'
        : "Each line is matched to an item on your list. Fix any wrong matches, skip lines you don't want tracked, then save."}</p>
      <div className="grid2">
        <label className="field"><span>Store</span><input className="input" value={head.store} onChange={(e) => setHead({ ...head, store: e.target.value })} /></label>
        <label className="field"><span>Date on receipt</span><input type="date" className="input" value={head.date ? toInputDate(head.date) : ''} max={toInputDate()} onChange={(e) => setHead({ ...head, date: fromInputDate(e.target.value) })} /></label>
        <label className="field"><span>Receipt total</span><input className="input" inputMode="decimal" value={head.total ?? ''} onChange={(e) => setHead({ ...head, total: e.target.value === '' ? null : Number(e.target.value) })} /></label>
      </div>

      {data.qr && <QrNote qr={data.qr} />}

      <div className="rhead" aria-hidden="true"><span>Matches list item</span><span>Qty</span><span>Line total $</span></div>
      <div>
        {lines.map((ln, i) => (
          <div key={i} className={`rline${ln.skip ? ' skip' : ''}`}>
            <div className="grow">
              <div className="raw">{ln.rawText}</div>
              <div style={{ fontWeight: 600 }}>{ln.itemId ? items.find((x) => x.id === ln.itemId)?.name : ln.newName}</div>
              {ln.weak && <div className="guess-note">Best guess. Is this {items.find((x) => x.id === ln.itemId)?.name || 'the right item'}?</div>}
            </div>
            <label className="row small" style={{ gap: 6 }}>
              <input type="checkbox" checked={!ln.skip} onChange={(e) => set(i, { skip: !e.target.checked })} style={{ width: 22, height: 22 }} />
              Track
            </label>
            {!ln.skip && (
              <div className="controls">
                <select className="input" value={ln.itemId} onChange={(e) => set(i, { itemId: e.target.value, purchaseChoice: undefined })} aria-label={`Match for ${ln.rawText}`}>
                  <option value="">Add as a new item</option>
                  {sorted.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
                </select>
                <label className="ctl"><span className="ctl-label">Qty</span><input className="input" inputMode="decimal" aria-label="Quantity" value={ln.quantity} onChange={(e) => set(i, { quantity: e.target.value })} /></label>
                <label className="ctl"><span className="ctl-label">Line total $</span><input className="input" inputMode="decimal" aria-label="Line total" value={ln.lineTotal ?? ''} onChange={(e) => set(i, { lineTotal: e.target.value === '' ? null : Number(e.target.value), unitPrice: null })} /></label>
              </div>
            )}
            {!!reconciliation[i].candidates.length && (
              <label className="field receipt-purchase-choice"><span>Already marked bought?</span>
                <select className="input" value={reconciliation[i].choice} onChange={(e) => set(i, { purchaseChoice: e.target.value })} aria-label={`Purchase record for ${ln.rawText}`}>
                  <option value="" disabled>Choose how to record this purchase</option>
                  {reconciliation[i].candidates.map((p) => <option key={p.id} value={p.id}>
                    {`Attach to purchase · ${fmtQty(p.qty, p.unit) || '1'} · ${p.store || 'Store not recorded'}${p.total == null ? '' : ` · ${fmtMoney(p.total)}`} · ${new Date(p.purchasedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`}
                  </option>)}
                  <option value="new">Record as a separate purchase</option>
                </select>
              </label>
            )}
          </div>
        ))}
      </div>

      <div className="row" style={{ marginTop: 12, justifyContent: 'space-between' }}>
        <span className="small">Tracked lines: <strong>{fmtMoney(sum)}</strong>{head.total != null && Math.abs(sum - head.total) > 0.05 ? <span className="muted"> (receipt says {fmtMoney(head.total)}, tax and skipped lines account for the gap)</span> : null}</span>
      </div>
      {!validDate && <p className="small">Enter the date printed on the receipt.</p>}
      {needsChoice && <p className="small">Choose whether each flagged line belongs to an existing purchase.</p>}
      {repeatedLink && <p className="small" role="alert">Each existing purchase can be linked to one receipt line.</p>}
      {error && <p className="small" role="alert">{error}</p>}
      <button type="button" className="btn primary block" style={{ marginTop: 12 }} onClick={save} disabled={saving || !validDate || needsChoice || repeatedLink || (!kept.length && !data.qr && !(data.source === 'email' && head.total != null))}>{saving ? 'Saving…' : kept.length ? `Save ${kept.length} purchase${kept.length === 1 ? '' : 's'}` : 'Save receipt'}</button>
    </Sheet>
  );
}

function ReceiptDetail({ receipt, onClose, onDelete }) {
  const { backend, ctx, purchases, expenseTrips = [], expenses = [] } = useApp();
  const [img, setImg] = useState(null);
  const [zoom, setZoom] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [folderId, setFolderId] = useState('');
  const [adding, setAdding] = useState(null);
  const lines = purchases.filter((p) => p.receiptId === receipt.id);
  // A copy of this receipt can go into one of your expense folders (a trip, or any event such as
  // Christmas 2026). The receipt itself stays here, so the household's purchase history keeps it.
  const folders = expenseTrips.filter((t) => !tripIsArchived(t)).sort((a, b) => (b.startDate || 0) - (a.startDate || 0));
  const filed = expenses.filter((e) => e.receiptId === receipt.id).map((e) => expenseTrips.find((t) => t.id === e.tripId)?.name).filter(Boolean);
  const folder = folders.find((t) => t.id === folderId);
  function addToFolder() {
    if (!folder) return;
    const names = lines.map((p) => p.name).filter(Boolean);
    setAdding({ tripId: folder.id, paidWith: 'personal', source: 'receipt', category: 'other', merchant: receipt.store || '', date: receipt.date || Date.now(),
      amount: receipt.total ?? '', summary: names.slice(0, 6).join(', ').slice(0, 80), notes: names.join(', ').slice(0, 500), receiptId: receipt.id, newImages: img ? [img] : [] });
  }
  useEffect(() => {
    if (receipt.hasImage) backend.getDocData(ctx.accountId, 'receiptImages', receipt.id).then((d) => setImg(d?.dataUrl || null));
  }, [receipt.id]);
  // The lines come first and use the full width, so names and prices are never covered.
  // The photo sits below as a small picture that opens full screen.
  return (
    <Sheet title={`${receipt.store || 'Receipt'} · ${fmtDate(receipt.date, { withYear: true })}`} onClose={onClose} wide>
      <table className="data receipt-lines">
        <tbody>
          {lines.map((p) => <tr key={p.id}><td>{p.name}</td><td className="num">{p.qty}</td><td className="num">{fmtMoney(p.total)}</td></tr>)}
          <tr><td><strong>Total</strong></td><td /><td className="num"><strong>{fmtMoney(receipt.total)}</strong></td></tr>
        </tbody>
      </table>
      {receipt.qrUrl && <p className="small" style={{ marginTop: 10 }}>QR code on the receipt: <a href={receipt.qrUrl} target="_blank" rel="noopener noreferrer">open on {qrHost(receipt.qrUrl)} ↗</a></p>}
      {img && (
        <button type="button" className="receipt-thumb" onClick={() => setZoom(true)} aria-label={`See the full photo of the receipt from ${receipt.store || 'the store'}`}>
          <img src={img} alt="" />
          <span className="small">Tap to see the full receipt</span>
        </button>
      )}
      {zoom && img && createPortal(
        <div className="photo-view" role="dialog" aria-label={`Receipt from ${receipt.store || 'the store'}`} onClick={() => setZoom(false)}>
          <img src={img} alt={`Receipt from ${receipt.store || 'the store'}`} />
          <div className="photo-cap"><span className="small">Tap anywhere to close</span></div>
        </div>,
        document.body,
      )}
      <div className="stack" style={{ marginTop: 14 }}>
        <div className="small"><strong>Add to an expense folder</strong></div>
        {filed.length > 0 && <p className="small muted">Already in {filed.join(', ')}.</p>}
        {folders.length ? (
          <>
            <select className="input" value={folderId} onChange={(e) => setFolderId(e.target.value)} aria-label="Expense folder">
              <option value="">Choose a folder</option>
              {folders.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button type="button" className="btn block" disabled={!folder} onClick={addToFolder}>Add to folder</button>
            <p className="tiny muted">The receipt stays in Receipts too. Only you can see your expense folders.</p>
          </>
        ) : <p className="tiny muted">Make a folder in Expense Report first, such as Christmas 2026. Then come back here.</p>}
      </div>
      {adding && folder && <ExpenseSheet initial={adding} trip={folder} all={expenses.filter((e) => e.tripId === folder.id)} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); setFolderId(''); }} />}
      <button type="button" className="btn danger block" style={{ marginTop: 14 }} onClick={() => (confirm ? onDelete() : setConfirm(true))}>{confirm ? 'Tap again to delete the receipt' : 'Delete receipt'}</button>
    </Sheet>
  );
}

function QrNote({ qr }) {
  const found = [qr.store && 'store', qr.date && 'date', qr.total != null && 'total'].filter(Boolean);
  return (
    <div className="card" style={{ margin: '10px 0', padding: 10 }}>
      <div className="small"><strong>QR code found.</strong>{' '}
        {found.length ? `It gave the ${found.join(', ')} above.` : 'It holds no store, date or total, so those come from the printed receipt.'}
      </div>
      {qr.url ? (
        <div className="small" style={{ marginTop: 4 }}>It links to <a href={qr.url} target="_blank" rel="noopener noreferrer">{qrHost(qr.url)} ↗</a>. The link is saved with the receipt.</div>
      ) : (
        <div className="tiny muted ellipsis" style={{ marginTop: 4 }}>{qr.raw}</div>
      )}
    </div>
  );
}

// Receipts forwarded to the app's Gmail inbox. Strong matches are saved and checked off on
// their own; an email with a weaker guess waits here for a person to confirm it.
function EmailedReceipts() {
  const { ctx, items, receipts, backend, showToast, expenseTrips, expenses } = useApp();
  const latest = useRef({});
  latest.current = { ctx, items, receipts, expenseTrips, expenses };
  const [inbox, setInbox] = useState({ loading: false, items: [] });
  const [state, setState] = useState({});
  const [done, setDone] = useState(null);
  const [skipped, setSkipped] = useState([]);
  const [review, setReview] = useState(null);
  const [opened, setOpened] = useState(null);
  const scanning = useRef(false);
  const gmailReads = useRef(new Map());
  const [gmailBusy, setGmailBusy] = useState(false);
  const account = ctx?.account;
  const cats = isHouseholdList(account) ? householdCategories(account?.categories) : account?.categories || HOUSEHOLD_CATEGORIES;
  const setOne = (id, v) => setState((s) => ({ ...s, [id]: v }));

  async function run(manual = false) {
    if (scanning.current) return;
    scanning.current = true;
    if (manual) {
      setGmailBusy(true);
      setState({});
      setSkipped([]);
      setDone(null);
      gmailReads.current.clear();
    }
    else setInbox((old) => ({ ...old, loading: true, error: '' }));
    let data;
    try { data = manual ? await scanBothEmailSources() : await fetchInbox(); } catch (e) {
      setInbox((old) => ({ ...old, loading: false, error: e.message }));
      setGmailBusy(false);
      scanning.current = false;
      return;
    }
    if (manual) {
      const forwarded = data.forwarded;
      const errors = data.errors;
      data = { items: [...(forwarded?.items || []), ...data.gmail].filter(isReceiptCandidate), errors };
      setInbox((old) => ({ ...old, ...(forwarded || {}), loading: false, error: errors.join(' ') }));
    } else setInbox({ ...data, loading: true });
    try {
      setDone(null);
      const out = { found: 0, travel: 0 };
      const notTravel = notTravelIds();
      const kept = keptIds();
      const aside = [];
      for (const m of data.items || []) {
        if (m.gmail && (latest.current.receipts.some((r) => r.emailId === m.id) || latest.current.expenses.some((e) => e.emailId === m.id))) continue;
        const keep = kept.includes(m.id);
        // Mail that isn't a receipt waits in a skipped list, out of the way, where the person can
        // pull one back. Words alone rule most of it out without an AI read.
        if (!keep && !looksLikeReceipt(m)) { aside.push({ m, by: 'words' }); continue; }
        if (!keep && m.routing !== 'not-travel' && !notTravel.includes(m.id) && emailTrip(m, latest.current.expenseTrips, latest.current.expenses)) { out.travel++; continue; }
        const r = await readOne(m, keep);
        if (r === 'cap') break; // the rest wait in the inbox until more reads are available
        if (r === 'other') aside.push({ m, by: 'ai' });
        else if (r === 'found') out.found++;
      }
      setSkipped((old) => manual && data.errors?.length ? [...old.filter((x) => data.errors.some((e) => e.startsWith(x.m.gmail ? 'Gmail:' : 'Forwarded inbox:'))), ...aside] : manual ? aside : [...old.filter((x) => x.m.gmail), ...aside]);
      if (out.found || out.travel || aside.length) setDone(out);
      if (manual) showToast(data.errors?.length ? 'One email source could not be scanned. See the message below.' : out.found ? 'Email scan finished. Review the receipts below.' : out.travel ? 'Travel receipts found. Scan for travel receipts in Expense Report to review them.' : 'No new receipts found in either email source.', null, 7000);
    } finally {
      scanning.current = false;
      if (manual) setGmailBusy(false);
      else setInbox((old) => ({ ...old, loading: false }));
    }
  }

  // Reads one email and puts it in the list to include or exclude. A pulled-back email stays in
  // the list even when the AI reader says it isn't a receipt.
  async function readOne(m, keep) {
    setOne(m.id, { status: 'reading', m });
    try {
      let res = m.gmail ? gmailReads.current.get(m.id) : cachedRead(m.id);
      if (!res) {
        res = await extractReceiptText(await withAttachments(m), latest.current.items.map((i) => i.name), backend.getApp(), cats);
        if (m.gmail) gmailReads.current.set(m.id, res);
        else cacheRead(m.id, res);
      }
      if (!keep && !res.isReceipt) { setOne(m.id, { status: 'skipped', m }); return 'other'; }
      const plan = planLines(res, latest.current.items, cats);
      // Nothing from email is saved on its own. Every receipt waits here for the person to
      // include or exclude it, with a note when it looks already saved.
      const dup = res.isReceipt && alreadySaved(latest.current.receipts, { emailId: m.id, orderId: res.orderId, store: res.store });
      setOne(m.id, { status: 'review', why: dup ? 'dup' : '', pulled: keep, m, res, plan });
      return 'found';
    } catch (e) {
      console.error(e);
      setOne(m.id, { status: 'error', m, error: aiErrorMessage(e, 'Receipt reading') });
      return e?.code === 'ai-cap' ? 'cap' : 'error';
    }
  }

  async function pullBack(m) {
    keepId(m.id);
    setSkipped((list) => list.filter((x) => x.m.id !== m.id));
    await readOne(m, true);
  }
  async function clearSkipped() {
    const list = skipped;
    setSkipped([]);
    for (const { m } of list) { if (m.gmail) { gmailReads.current.delete(m.id); dismissGmail(m.id); } else { dropRead(m.id); await ackInbox(m.id).catch(() => {}); } }
  }
  function clearMatches() {
    setState({});
    setSkipped([]);
    setDone(null);
    setOpened(null);
    setReview(null);
    gmailReads.current.clear();
    showToast('Email matches cleared. Saved receipts are unchanged.');
  }

  function openReview(id) {
    const { m, res, plan } = state[id];
    setReview({ id, data: { ...receiptOf(res, m), image: null, qr: null, lines: plan.lines } });
  }
  async function finish(id, saved) {
    if (state[id]?.m?.gmail) { gmailReads.current.delete(id); if (!saved) dismissGmail(id); }
    else { await ackInbox(id); dropRead(id); }
    dropKept(id);
    setOne(id, { status: saved ? 'saved' : 'dismissed', m: state[id]?.m });
    setReview(null);
  }

  const waiting = Object.entries(state).filter(([, v]) => ['review', 'reading', 'error'].includes(v.status));
  const nothingYet = !inbox.loading && !waiting.length && !done?.found && !done?.travel;
  const sender = (from) => String(from || '').replace(/<[^>]*>/, '').replace(/"/g, '').trim() || String(from || '');

  return (
    <>
      <div className="section-h"><h2>Emailed receipts</h2><button type="button" className="btn" onClick={() => run(true)} disabled={DEMO_MODE || gmailBusy || inbox.loading} aria-busy={gmailBusy}>{gmailBusy ? 'Scanning…' : 'Scan Email'}</button></div>
      <div className="card email-card">
        <p className="tiny muted" style={{ marginBottom: 8 }}>{DEMO_MODE ? 'Email scanning is available after you sign in to the app.' : 'Scan Email checks forwarded receipts and up to 30 recent receipt-related Gmail messages. Google will ask for read-only access. Your unread emails stay unread.'}</p>
        {!DEMO_MODE && <AiNote what="likely receipt emails found by the scan" style={{ marginTop: 0, marginBottom: 8 }} />}
        {inbox.loading && <p className="small">Checking for emailed receipts…</p>}
        {inbox.error && <p role="alert" className="small">{inbox.error}</p>}
        {done && (done.found || done.travel) ? (
          <p className="small" style={{ marginBottom: waiting.length ? 10 : 0 }}>
            {[
              done.found ? `Found ${plural(done.found, 'email')}. Include the ones you want on the record and exclude the rest.` : '',
              done.travel ? `${done.travel} look${done.travel === 1 ? 's' : ''} like travel. Use Scan for travel receipts in Expense Report to review them.` : '',
            ].filter(Boolean).join(' ')}
          </p>
        ) : null}
        {waiting.map(([id, v]) => (
          <div key={id} className="email-row">
            <button type="button" className="grow email-open" style={{ minWidth: 0 }} onClick={() => setOpened({ id, m: v.m, kind: 'waiting' })}
              aria-label={`See the email and what was read from it: ${v.res?.store || storeFromSubject(v.m?.subject) || v.m?.subject || 'emailed receipt'}`}>
              <FitText className="name" lines={2}>{v.res?.store || storeFromSubject(v.m?.subject) || v.m?.subject || 'Emailed receipt'}</FitText>
              <div className="meta">
                {v.status === 'reading' ? 'Reading…'
                  : v.status === 'error' ? `Couldn't read it. ${v.error}`
                  : v.why === 'dup' ? 'Looks already saved'
                  : v.pulled && !v.res?.isReceipt ? `Pulled back${v.plan.lines.length ? ` · ${plural(v.plan.lines.length, 'item')}` : ' · no items found'}`
                  : `${plural(v.plan.lines.length, 'item')}${v.plan.weak ? ` · ${v.plan.weak} best guess${v.plan.weak === 1 ? '' : 'es'} to check` : ''}`}
                {v.m?.date ? ` · emailed\u00a0${fmtDate(v.m.date).replace(/ /g, '\u00a0')}` : ''}
              </div>
              <div className="email-see">See the email <ChevronSmall /></div>
            </button>
            {['review', 'error'].includes(v.status) && (
              <div className="email-acts">
                {v.status === 'review' && <button type="button" className={`btn${v.why ? '' : ' primary'}`} onClick={() => openReview(id)}>Include</button>}
                <button type="button" className="btn" onClick={() => finish(id, false)}>Exclude</button>
              </div>
            )}
          </div>
        ))}
        {nothingYet && <p className="small">No emailed receipts waiting.</p>}
        {skipped.length > 0 && (
          <details className="email-how email-skipped">
            <summary>Skipped {plural(skipped.length, 'email')} that {skipped.length === 1 ? "isn't a receipt" : "aren't receipts"}</summary>
            <p className="tiny muted">Tap Pull back on any that is a receipt.</p>
            {skipped.map(({ m, by }) => (
              <div key={m.id} className="email-row">
                <button type="button" className="grow email-open" style={{ minWidth: 0 }} onClick={() => setOpened({ id: m.id, m, kind: 'skipped', by })}
                  aria-label={`See the email: ${m.subject || 'no subject'}`}>
                  <FitText className="name" lines={2}>{m.subject || 'No subject'}</FitText>
                  <div className="meta">{sender(m.from)}{m.date ? ` · emailed\u00a0${fmtDate(m.date).replace(/ /g, '\u00a0')}` : ''}{m.tooBig?.length ? ' · photo too large to send, add it with Add a receipt' : by === 'ai' ? ' · read, no receipt found' : ''}</div>
                  <div className="email-see">See the email <ChevronSmall /></div>
                </button>
                <div className="email-acts">
                  <button type="button" className="btn" onClick={() => pullBack(m)}>Pull back</button>
                </div>
              </div>
            ))}
            <button type="button" className="btn block" style={{ marginTop: 8 }} onClick={clearSkipped}>Clear skipped emails</button>
          </details>
        )}
        {(waiting.length > 0 || skipped.length > 0 || done?.travel > 0) && !gmailBusy && <button type="button" className="btn block" onClick={clearMatches}>Clear email matches</button>}
        {inbox.eligible && <details className="email-how">
          <summary>How to send receipts here</summary>
          <ol className="small">
            <li>Forward a receipt or order email to:
              {/* Each address sits on its own line at the largest size that fits, never split or cut. */}
              <FitText className="inbox-addr" lines={1} min={0.6}>{INBOX_ADDRESS}</FitText>
              {inbox.email ? <>Send it from the address you sign in with:<FitText as="span" className="inbox-addr" lines={1} min={0.6}>{inbox.email}</FitText></> : 'Send it from the address you sign in with.'}</li>
            <li>To skip forwarding by hand, set up a Gmail filter that forwards order emails there.</li>
            <li>A photo of a paper receipt can be attached to the email too.</li>
            <li>Forwarded receipts can take up to 5 minutes to arrive here. Tap Include to review and save one, or Exclude to drop it. Nothing is added without you.</li>
          </ol>
          {!inbox.loading && inbox.configured === false && <p className="tiny muted">The inbox isn't switched on yet.</p>}
        </details>}
      </div>
      {opened && (
        <EmailDetail
          m={opened.m}
          read={opened.kind === 'waiting' ? state[opened.id] : { status: 'skipped', by: opened.by, res: cachedRead(opened.id) }}
          onClose={() => setOpened(null)}
          onInclude={state[opened.id]?.status === 'review' ? () => { setOpened(null); openReview(opened.id); } : null}
          onExclude={opened.kind === 'waiting' && ['review', 'error'].includes(state[opened.id]?.status) ? () => { setOpened(null); finish(opened.id, false); } : null}
          onPullBack={opened.kind === 'skipped' ? () => { setOpened(null); pullBack(opened.m); } : null}
        />
      )}
      {review && (
        <ReceiptReview
          data={review.data}
          onClose={() => setReview(null)}
          onSaved={(n) => { finish(review.id, true); showToast(n ? `Saved email receipt with ${plural(n, 'purchase')}.` : 'Email receipt saved.'); }}
        />
      )}
    </>
  );
}

function ChevronSmall() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>;
}

// One emailed receipt opened up: the email as it arrived beside what the app read from it, so a
// person can check that the match and the read are right before including it.
function EmailDetail({ m, read, onClose, onInclude, onExclude, onPullBack }) {
  const [files, setFiles] = useState({ loading: !!(m.files || []).length, pics: [], pdfs: 0, error: '' });
  useEffect(() => {
    let live = true;
    if (!(m.files || []).length && !(m.pdfs || []).length) return undefined;
    (async () => {
      try {
        const full = (m.pdfs || []).length ? m : { ...m, ...((await fetchInboxItem(m.id)) || {}) };
        const pics = [];
        let pdfs = 0;
        for (const p of full.pdfs || []) {
          const type = p.type || 'application/pdf';
          if (type.startsWith('image/')) { pics.push({ src: `data:${type};base64,${p.data}`, name: p.name || 'Photo' }); continue; }
          pdfs++;
          try {
            const { readPdf } = await import('../lib/pdfPages.js');
            const bytes = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
            const out = await readPdf(new File([bytes], p.name || 'receipt.pdf', { type: 'application/pdf' }), { maxPages: 2, maxSide: 1200 });
            out.images.forEach((src, i) => pics.push({ src, name: `${p.name || 'PDF'}, page ${i + 1}` }));
          } catch (e) { console.error(e); pics.push({ name: p.name || 'PDF', src: '' }); }
        }
        if (live) setFiles({ loading: false, pics, pdfs, error: '' });
      } catch (e) {
        console.error(e);
        if (live) setFiles({ loading: false, pics: [], pdfs: 0, error: "Couldn't load the attachments." });
      }
    })();
    return () => { live = false; };
  }, [m]);
  const [zoom, setZoom] = useState(null);
  const res = read?.res;
  const lines = read?.plan?.lines || (res?.items || []).map((x) => ({ ...x, newName: x.name }));
  const { items } = useApp();
  const nameOf = (ln) => (ln.itemId ? items.find((x) => x.id === ln.itemId)?.name : '') || ln.newName || ln.name || '';
  const fromName = String(m.from || '').replace(/<[^>]*>/, '').replace(/"/g, '').trim();
  const fromAddr = (String(m.from || '').match(/<([^>]+)>/) || [])[1] || '';
  const status = read?.status === 'reading' ? 'Still reading this email.'
    : read?.status === 'error' ? `Couldn't read it. ${read.error || ''}`
    : read?.status === 'skipped' && read.by === 'words' && !res ? 'Not sent to the reader. Its words look like everyday mail, not a receipt.'
    : res && !res.isReceipt ? 'Read as not a receipt.'
    : '';

  return (
    <Sheet title="Check the email" onClose={onClose} wide>
      <h3 className="email-h">The email</h3>
      <dl className="email-facts">
        <div><dt>From</dt><dd>{fromName || m.from || 'Unknown'}{fromAddr && fromAddr !== fromName ? <span className="muted addr"> {fromAddr}</span> : null}</dd></div>
        {m.forwarder && <div><dt>Forwarded by</dt><dd className="addr">{m.forwarder}</dd></div>}
        <div><dt>Subject</dt><dd>{m.subject || 'No subject'}</dd></div>
        {m.date ? <div><dt>Emailed</dt><dd>{fmtDate(m.date)}</dd></div> : null}
      </dl>
      {m.text ? <div className="email-body">{m.text}</div> : <p className="small muted">This email has no text, only its subject{(m.files || []).length || (m.pdfs || []).length ? ' and attachments' : ''}.</p>}
      {(files.loading || files.pics.length > 0 || files.error || (m.tooBig || []).length > 0) && (
        <>
          <h3 className="email-h">Attachments</h3>
          {files.loading && <p className="small">Loading the attachments…</p>}
          {files.error && <p className="small">{files.error}</p>}
          {files.pics.length > 0 && (
            <div className="email-pics">
              {files.pics.map((p, i) => (p.src
                ? <button key={i} type="button" className="receipt-thumb" onClick={() => setZoom(p)} aria-label={`See ${p.name} full size`}><img src={p.src} alt={p.name} /></button>
                : <p key={i} className="small muted">{p.name} couldn't be shown.</p>))}
            </div>
          )}
          {(m.tooBig || []).length > 0 && <p className="small muted">{plural(m.tooBig.length, 'photo')} {m.tooBig.length === 1 ? 'was' : 'were'} too large to send. Add {m.tooBig.length === 1 ? 'it' : 'them'} with Add a receipt.</p>}
        </>
      )}

      <h3 className="email-h">What the app read</h3>
      {status && <p className="small">{status}</p>}
      {res && res.isReceipt !== false && (
        <>
          <dl className="email-facts">
            <div><dt>Store</dt><dd>{res.store || 'Not found'}</dd></div>
            <div><dt>Date</dt><dd>{res.date ? fmtDate(res.date) : 'Not found'}</dd></div>
            <div><dt>Total</dt><dd>{res.total != null ? fmtMoney(res.total) : 'Not found'}</dd></div>
            {res.tax != null && <div><dt>Tax</dt><dd>{fmtMoney(res.tax)}</dd></div>}
            {res.orderId && <div><dt>Order number</dt><dd>{res.orderId}</dd></div>}
          </dl>
          {read?.why === 'dup' && <p className="small guess-note">This looks already saved on the Receipts page.</p>}
        </>
      )}
      {lines.length > 0 && (
        <>
          <p className="small muted" style={{ margin: '10px 0 0' }}>{plural(lines.length, 'line')} read, each shown as it was printed and the list item it matched.</p>
          <div>
            {lines.map((ln, i) => (
              <div key={i} className="email-line">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="raw">{ln.rawText || ln.name}</div>
                  <div style={{ fontWeight: 600 }}>{nameOf(ln)}{!ln.itemId ? <span className="muted" style={{ fontWeight: 400 }}> (new item)</span> : null}</div>
                  {ln.weak && <div className="guess-note">Best guess</div>}
                </div>
                <div className="email-line-amt">{Number(ln.quantity) > 1 ? `${ln.quantity} × ` : ''}{ln.lineTotal != null ? fmtMoney(ln.lineTotal) : ln.unitPrice != null ? fmtMoney(ln.unitPrice) : ''}</div>
              </div>
            ))}
          </div>
        </>
      )}

      {(onInclude || onExclude || onPullBack) && (
        <div className="email-detail-acts">
          {onInclude && <button type="button" className="btn primary" onClick={onInclude}>Include</button>}
          {onExclude && <button type="button" className="btn" onClick={onExclude}>Exclude</button>}
          {onPullBack && <button type="button" className="btn" onClick={onPullBack}>Pull back</button>}
        </div>
      )}
      {zoom && createPortal(
        <div className="photo-view" role="dialog" aria-label={zoom.name} onClick={() => setZoom(null)}>
          <img src={zoom.src} alt={zoom.name} />
          <div className="photo-cap"><span className="small">Tap anywhere to close</span></div>
        </div>, document.body)}
    </Sheet>
  );
}

function receiptOf(res, m) {
  return { store: res.store || storeFromSubject(m.subject), date: res.date || null, total: res.total ?? null, tax: res.tax ?? null, source: 'email', emailId: m.id, orderId: res.orderId || '' };
}
function storeFromSubject(subject) {
  const m = String(subject || '').match(/\b(amazon|target|walmart|costco|giant|instacart|kroger|safeway|aldi|best buy|home depot|lowe'?s|cvs|walgreens)\b/i);
  return m ? m[1].replace(/\b\w/g, (c) => c.toUpperCase()) : '';
}
function listNames(names) {
  const u = [...new Set(names)];
  return u.length <= 2 ? u.join(' and ') : `${u.slice(0, -1).join(', ')} and ${u[u.length - 1]}`;
}

// What the household has bought in the last 90 days, by category, newest first in each.
function Inventory({ purchases }) {
  const since = Date.now() - 90 * 864e5;
  const latest = new Map();
  for (const p of purchases) {
    if ((p.purchasedAt || 0) < since) continue;
    const key = p.itemId || p.name;
    const prev = latest.get(key);
    if (!prev || p.purchasedAt > prev.purchasedAt) latest.set(key, p);
  }
  const groups = {};
  for (const p of latest.values()) (groups[foldCategory(p.category || 'Other')] ||= []).push(p);
  const order = [...HOUSEHOLD_CATEGORIES, ...Object.keys(groups).filter((c) => !HOUSEHOLD_CATEGORIES.includes(c))].filter((c) => groups[c]);
  if (!order.length) return null;
  return (
    <>
      <div className="section-h"><h2>What you've bought</h2><span className="small muted">last 90 days</span></div>
      <div className="list">
        {order.map((c) => (
          <details key={c} className="inv-group">
            <summary><span className="name">{c}</span><span className="small muted">{groups[c].length} item{groups[c].length === 1 ? '' : 's'}</span></summary>
            <ul>
              {groups[c].sort((a, b) => b.purchasedAt - a.purchasedAt).map((p) => (
                <li key={p.id}><span>{p.name}</span><span className="small muted">{fmtDate(p.purchasedAt)}{p.store ? ` · ${p.store}` : ''}</span></li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </>
  );
}

function ReceiptRow({ r, picking, picked, onHold, onOpen, onToggle }) {
  const hold = useHold(onHold);
  const rowRef = useStackPrice();
  return (
    <div ref={rowRef} className={`item holdable${picked ? ' selected' : ''}`} onClick={onOpen} {...hold} tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); else if (e.key === ' ' && picking) { e.preventDefault(); onToggle(); } }}
      aria-label={`${r.store || 'Receipt'}${picked ? ', selected' : ''}`}>
      {picking && <PickBox on={picked} name={r.store || 'this receipt'} onToggle={onToggle} />}
      <div className="grow" style={{ minWidth: 0 }}>
        <FitText className="name" lines={2}>{r.store || 'Receipt'}</FitText>
        <FitText className="meta-line">{fmtDate(r.date, { withYear: true })} · {plural(r.lineCount, 'item')} · {r.matched} matched to your list · {r.source === 'email' ? 'emailed' : r.uploadedByName}</FitText>
      </div>
      <div className="price">{fmtMoney(r.total)}</div>
    </div>
  );
}
