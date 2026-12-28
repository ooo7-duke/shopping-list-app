import { useMemo, useState } from 'react';
import Sheet from './Sheet.jsx';
import { fmtQty, fmtAdded } from '../lib/format.js';
import {
  headsUpText, whatsAppUrl, smsUrl, phoneDigits, fmtPhone,
  loadSendPrefs, saveSendPrefs, MAX_PEOPLE,
} from '../lib/headsUp.js';
import { APP_NAME, shareLink } from '../lib/config.js';
import { priorityRank } from '../lib/priority.js';

const ONCE = 'once';

// Writes a short message that lists what's on the list and opens WhatsApp or the text app with it.
// Every open item starts picked; untick any to leave out. The person can save family numbers on
// this phone so the app opens that chat directly, and the app they used last comes first next
// time. Nothing is sent automatically: the person taps Send in WhatsApp or Messages.
export default function HeadsUpSheet({ items, onClose, showToast }) {
  const sorted = useMemo(() => [...items].sort((a, b) => priorityRank(a) - priorityRank(b) || (b.addedAt || 0) - (a.addedAt || 0)), [items]);
  const [picked, setPicked] = useState(() => new Set(items.map((i) => i.id)));
  const [prefs, setPrefs] = useState(loadSendPrefs);
  const [to, setTo] = useState(() => prefs.last);
  const [once, setOnce] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', remember: true });
  const [formErr, setFormErr] = useState('');

  const chosen = sorted.filter((i) => picked.has(i.id));
  const text = chosen.length ? headsUpText(chosen, shareLink()) : '';
  const allOn = picked.size === items.length;
  const person = to === ONCE ? once : prefs.people.find((p) => p.id === to) || null;
  const phone = person?.phone || '';

  const update = (next) => { setPrefs(next); saveSendPrefs(next); };
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  function sent(app) {
    update({ ...prefs, app, last: to === ONCE ? prefs.last : to });
    setTimeout(onClose, 300);
  }
  async function other() {
    try {
      if (navigator.share) { await navigator.share({ title: APP_NAME, text }); setTimeout(onClose, 300); return; }
      await navigator.clipboard.writeText(text);
      showToast?.('Message copied. Paste it into any app.');
      setTimeout(onClose, 300);
    } catch (e) {
      if (e?.name !== 'AbortError') showToast?.("Couldn't open other apps. Use WhatsApp or Text message.");
    }
  }

  function addPerson(e) {
    e.preventDefault();
    const name = form.name.trim().slice(0, 30);
    const digits = phoneDigits(form.phone);
    if (!name) { setFormErr('Add a name.'); return; }
    if (!digits) { setFormErr('Check the number. For a number outside the US, add + and the country code, like +234 802 555 0123.'); return; }
    if (form.remember) {
      const p = { id: `p${Date.now().toString(36)}`, name, phone: digits };
      update({ ...prefs, people: [...prefs.people, p], last: p.id });
      setTo(p.id);
    } else {
      setOnce({ name, phone: digits });
      setTo(ONCE);
    }
    setForm({ name: '', phone: '', remember: true });
    setFormErr('');
    setAdding(false);
  }

  function removePerson(p) {
    const before = prefs;
    update({ ...prefs, people: prefs.people.filter((x) => x.id !== p.id), last: prefs.last === p.id ? '' : prefs.last });
    setTo('');
    showToast?.(`Removed ${p.name}`, () => { update(before); setTo(p.id); });
  }

  const buttons = {
    wa: (cls) => (
      <a key="wa" className={`btn block${cls}${text ? '' : ' disabled'}`} href={text ? whatsAppUrl(text, phone) : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!text} onClick={(e) => { if (!text) e.preventDefault(); else sent('wa'); }}>WhatsApp</a>
    ),
    sms: (cls) => (
      <a key="sms" className={`btn block${cls}${text ? '' : ' disabled'}`} href={text ? smsUrl(text, phone) : undefined} aria-disabled={!text} onClick={(e) => { if (!text) e.preventDefault(); else sent('sms'); }}>Text message</a>
    ),
  };
  const order = prefs.app === 'sms' ? ['sms', 'wa'] : ['wa', 'sms'];
  const canAdd = prefs.people.length < MAX_PEOPLE;

  return (
    <Sheet title="Send the list" onClose={onClose}>
      <div className="sendto">
        <span className="small muted">Send to</span>
        <div className="sendto-chips" role="group" aria-label="Send to">
          <button type="button" className="chip" aria-pressed={!person} onClick={() => setTo('')}>Choose in app</button>
          {prefs.people.map((p) => (
            <button key={p.id} type="button" className="chip" aria-pressed={to === p.id} title={p.name} onClick={() => setTo(p.id)}>{p.name}</button>
          ))}
          {once && <button type="button" className="chip" aria-pressed={to === ONCE} title={once.name} onClick={() => setTo(ONCE)}>{once.name}</button>}
          {canAdd && !adding && <button type="button" className="chip" onClick={() => setAdding(true)}>+ Add</button>}
        </div>
        {person && (
          <div className="row sendto-who">
            <span className="small muted grow"><span className="sendto-num">{fmtPhone(person.phone)}</span>{to === ONCE ? ' · this time only' : ''}</span>
            {to !== ONCE && <button type="button" className="link-btn" onClick={() => removePerson(person)}>Remove</button>}
          </div>
        )}
        {adding && (
          <form className="sendto-form" onSubmit={addPerson}>
            <label className="field"><span>Name</span>
              <input className="input" type="text" value={form.name} maxLength={30} autoComplete="off" onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="field"><span>Mobile number</span>
              <input className="input" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} placeholder="301 555 0123 or +234…" onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </label>
            <label className="type-opt">
              <input type="checkbox" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} />
              <span className="small">Remember on this phone</span>
            </label>
            {formErr && <p className="small" role="alert" style={{ color: 'var(--danger)', margin: 0 }}>{formErr}</p>}
            <div className="row" style={{ gap: 8 }}>
              <button type="submit" className="btn primary grow">Save</button>
              <button type="button" className="btn ghost grow" onClick={() => { setAdding(false); setFormErr(''); }}>Cancel</button>
            </div>
          </form>
        )}
      </div>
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
              <span className="grow headsup-text">
                <span className="headsup-name" title={it.name}>{it.name}{q ? ` · ${q}` : ''}</span>
                {it.addedAt && <span className="small muted headsup-age">{fmtAdded(it.addedAt)}</span>}
              </span>
            </label>
          );
        })}
      </div>
      <div className="headsup-actions">
        {buttons[order[0]](' primary')}
        {buttons[order[1]]('')}
        <button type="button" className="btn ghost block" disabled={!text} onClick={other}>{typeof navigator !== 'undefined' && navigator.share ? 'Other apps' : 'Copy the message'}</button>
      </div>
    </Sheet>
  );
}
