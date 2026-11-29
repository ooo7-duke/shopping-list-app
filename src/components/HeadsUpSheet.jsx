import { useMemo, useState } from 'react';
import Sheet from './Sheet.jsx';
import { fmtQty, fmtAdded } from '../lib/format.js';
import { headsUpText, whatsAppUrl, smsUrl, lastHeadsUp, rememberHeadsUp, newSince } from '../lib/headsUp.js';
import { APP_NAME } from '../lib/config.js';

// Writes a short message that lists what's needed and opens WhatsApp or the text app with it.
// The person picks who gets it and taps Send there. No phone numbers are stored.
export default function HeadsUpSheet({ items, user, accountId, onClose, showToast }) {
  const since = lastHeadsUp(accountId, user?.uid);
  const fresh = useMemo(() => new Set(newSince(items, user?.uid, since).map((i) => i.id)), [items, user?.uid, since]);
  const sorted = useMemo(() => [...items].sort((a, b) => (fresh.has(b.id) - fresh.has(a.id)) || ((b.addedAt || 0) - (a.addedAt || 0))), [items, fresh]);
  const [picked, setPicked] = useState(() => new Set(fresh.size ? fresh : items.map((i) => i.id)));
  const chosen = sorted.filter((i) => picked.has(i.id));
  const text = chosen.length ? headsUpText(chosen, location.origin) : '';
  const allOn = picked.size === items.length;

  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const sent = () => { rememberHeadsUp(accountId, user?.uid); setTimeout(onClose, 300); };
  async function other() {
    try {
      if (navigator.share) { await navigator.share({ title: APP_NAME, text }); sent(); return; }
      await navigator.clipboard.writeText(text);
      showToast?.('Message copied. Paste it into any app.');
      sent();
    } catch (e) {
      if (e?.name !== 'AbortError') showToast?.("Couldn't open other apps. Use WhatsApp or Text message.");
    }
  }

  return (
    <Sheet title="Send a heads-up" onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>Pick the items, then choose who gets the message in WhatsApp or your text app. Nothing is sent until you tap Send there.</p>
      <div className="row headsup-bar">
        <span className="small muted grow">{chosen.length} of {items.length} picked</span>
        <button type="button" className="btn ghost small-btn" onClick={() => setPicked(new Set(allOn ? [] : items.map((i) => i.id)))}>{allOn ? 'Clear all' : 'Pick all'}</button>
      </div>
      <div className="headsup-list" role="group" aria-label="Items to include">
        {sorted.map((it) => {
          const q = fmtQty(it.qty, it.unit);
          return (
            <label key={it.id} className="type-opt headsup-opt">
              <input type="checkbox" checked={picked.has(it.id)} onChange={() => toggle(it.id)} />
              <span className="grow headsup-name">{it.name}{q ? ` · ${q}` : ''}</span>
              {it.addedAt && <span className="small muted headsup-age">{fmtAdded(it.addedAt).replace(/^Added /, '')}</span>}
            </label>
          );
        })}
      </div>
      {text && <pre className="headsup-preview" aria-label="Message preview">{text}</pre>}
      <div className="row headsup-actions">
        <a className={`btn primary grow${text ? '' : ' disabled'}`} href={text ? whatsAppUrl(text) : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!text} onClick={(e) => { if (!text) e.preventDefault(); else sent(); }}>WhatsApp</a>
        <a className={`btn primary grow${text ? '' : ' disabled'}`} href={text ? smsUrl(text) : undefined} aria-disabled={!text} onClick={(e) => { if (!text) e.preventDefault(); else sent(); }}>Text message</a>
      </div>
      <button type="button" className="btn ghost block" style={{ marginTop: 8 }} disabled={!text} onClick={other}>{typeof navigator !== 'undefined' && navigator.share ? 'Other apps' : 'Copy the message'}</button>
    </Sheet>
  );
}
