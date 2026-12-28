import { useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import Sheet from './Sheet.jsx';
import { ROLES, can, DEMO_MODE, APP_NAME, APP_URL, shareLink } from '../lib/config.js';
import { initials } from '../lib/format.js';
import { HOUSEHOLD_CATEGORIES, ORG_CATEGORIES } from '../lib/categories.js';
import { FeedbackSheet, InboxSheet } from './FeedbackSheet.jsx';
import { inboxStatus } from '../lib/feedback.js';
import { HomeIcon, BuildingIcon } from './Icons.jsx';
import { clearInbox } from '../lib/emailReceipts.js';
import { GUIDE_PATH, shareMessage, withGuide, loadGuideFile, shareWithGuide } from '../lib/appShare.js';
export { shareMessage } from '../lib/appShare.js';

export default function AccountSheet({ onClose }) {
  const { backend, user, accounts, account, role, switchAccount, showToast } = useApp();
  const [invites, setInvites] = useState([]);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('editor');
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [inviting, setInviting] = useState(false);
  const [guideFile, setGuideFile] = useState(null);
  const [manualShare, setManualShare] = useState('');
  useEffect(() => {
    let mounted = true;
    loadGuideFile().then((file) => { if (mounted) setGuideFile(file); }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  const owner = can(role, 'members');

  useEffect(() => (account && owner ? backend.subscribeAccountInvites(account.id, setInvites) : undefined), [account?.id, owner]);

  async function invite(e) {
    e.preventDefault();
    const em = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { showToast('Enter a full email address.'); return; }
    try {
      await backend.createInvite(account, em, inviteRole, user);
    } catch (err) {
      showToast(err?.message || "Couldn't send the invite. Try again.");
      return;
    }
    setEmail('');
    setInviting(false);
    const link = shareLink();
    const msg = withGuide(`I added you to "${account.name}" on our shopping list. Open ${link} and sign in with Google as ${em}.`, link);
    await sendGuideMessage(msg, true);
  }

  async function sendGuideMessage(msg, invitation = false) {
    const result = await shareWithGuide(navigator, APP_NAME, msg, guideFile);
    if (result === 'copied') showToast(invitation ? 'Invitation saved. App and PDF guide links copied.' : 'App and PDF guide links copied. Paste into a message or email.');
    if (result === 'manual') setManualShare(msg);
    if (result === 'cancelled' && invitation) showToast('Invitation saved. They can join with that Google account.');
  }

  // Recommending the app does not grant access to any private list.
  function shareApp() { return sendGuideMessage(shareMessage(shareLink())); }

  const members = Object.entries(account?.members || {});
  const lookahead = account?.settings?.lookaheadDays ?? 10;
  async function setFeatureVersion(key, value) {
    const current = account?.settings?.[key] ?? (key === 'shoppingLayoutVersion' ? 2 : 1);
    if (current === value) return;
    const history = [...(account.settings?.versionHistory || []), { feature: key, from: current, to: value, at: Date.now(), by: user.uid }].slice(-30);
    try {
      await backend.updateAccount(account.id, { [`settings.${key}`]: value, 'settings.versionHistory': history });
      showToast(value === 1 && key === 'shoppingLayoutVersion' ? 'Classic shopping layout restored.' : 'Page version updated for this list.');
    } catch (e) { showToast('Could not change the page version. Try again.'); }
  }

  return (
    <Sheet title="Accounts and people" onClose={onClose}>
      <div className="stack">
        <div className="row">
          <div className="avatar" style={{ width: 44, height: 44 }}>{user.photo ? <img src={user.photo} alt="" referrerPolicy="no-referrer" /> : initials(user.name)}</div>
          <div className="grow"><strong>{user.name}</strong><div className="small muted ellipsis">{user.email}</div></div>
          <button type="button" className="row-meta action" onClick={() => { backend.signOut(); onClose(); }}>Sign out</button>
        </div>

        {accounts.length > 1 && (
          <label className="field"><span>Switch list</span>
            <select className="input" value={account.id} onChange={(e) => { switchAccount(e.target.value); onClose(); }}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type === 'household' ? 'household' : 'organization'})</option>)}
            </select>
          </label>
        )}

        <div className="card people-card" style={{ background: '#fff' }}>
          <h3 style={{ marginBottom: 4 }}>People</h3>
          {members.map(([uid, m]) => (
            <div key={uid} className={`row member-row${removing === uid ? ' confirming' : ''}`} style={{ minHeight: 48 }}>
              <div className="avatar">{initials(m.name)}</div>
              <div className="grow"><div className="ellipsis">{m.name}{uid === user.uid ? ' (you)' : ''}</div><div className="small muted ellipsis">{m.email}</div></div>
              {owner && uid !== user.uid ? (
                <select className="role-select" value={m.role} onChange={(e) => {
                  if (e.target.value === '__remove') { setRemoving(uid); return; }
                  backend.updateAccount(account.id, { [`members.${uid}`]: { ...m, role: e.target.value } });
                }} aria-label={`Role for ${m.name}`}>
                  {Object.entries(ROLES).filter(([k, r]) => !r.legacy || k === m.role).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
                  <option value="__remove">Remove</option>
                </select>
              ) : <span className="row-meta">{ROLES[m.role]?.label}</span>}
              {removing === uid && (
                <div className="member-confirm" role="group" aria-label={`Remove ${m.name}`}>
                  <div className="small muted">They will lose access to this list.</div>
                  <button type="button" className="row-meta action" onClick={() => setRemoving(null)}>Keep</button>
                  <button type="button" className="row-meta action danger" onClick={async () => { setRemoving(null); await backend.removeMember(account, uid); }}>Remove</button>
                </div>
              )}
            </div>
          ))}
          {invites.map((iv) => (
            <div key={iv.id} className="row member-row" style={{ minHeight: 48 }}>
              <div className="avatar avatar-pending" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg></div>
              <div className="grow"><div className="ellipsis">{iv.email}</div><div className="small muted ellipsis">Invited as {ROLES[iv.role]?.label}</div></div>
              <button type="button" className="row-meta action" onClick={() => backend.cancelInvite(iv.id)} aria-label={`Cancel the invitation to ${iv.email}`}>Cancel</button>
            </div>
          ))}
          {owner && !inviting && (
            <button type="button" className="add-row" onClick={() => setInviting(true)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              Invite someone
            </button>
          )}
          {owner && inviting && (
            <form onSubmit={invite} className="stack invite-form">
              <label className="field"><span>Invite by Google email</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></label>
              <label className="field"><span>Role</span>
                <select className="input" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} aria-describedby="invite-role-help">
                  <option value="editor">Editor</option>
                  <option value="owner">Owner</option>
                </select>
              </label>
              <p id="invite-role-help" className="small muted" style={{ margin: '-4px 0 0' }}>{inviteRole === 'owner' ? 'Edits the list, sees spending and manages people.' : 'Edits the list and sees spending.'}</p>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                <button type="button" className="text-btn" onClick={() => { setInviting(false); setEmail(''); }}>Cancel</button>
                <button type="submit" className="btn primary">Send invite</button>
              </div>
            </form>
          )}
        </div>

        {can(role, 'edit') && (
          <label className="field"><span>Suggest items due within</span>
            <select className="input" value={lookahead} onChange={(e) => backend.updateAccount(account.id, { 'settings.lookaheadDays': Number(e.target.value) })}>
              {[3, 5, 7, 10, 14, 21, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
          </label>
        )}
        {owner && <div className="card" style={{ background: 'var(--card)' }}>
          <h3>Page versions for this list</h3>
          <p className="small muted">Changes here affect this list only. You can switch back without losing shopping items.</p>
          <label className="field"><span>Shopping layout</span>
            <select className="input" value={account.settings?.shoppingLayoutVersion === 1 ? 1 : 2} onChange={(e) => setFeatureVersion('shoppingLayoutVersion', Number(e.target.value))}>
              <option value={2}>Current: stores inside List</option><option value={1}>Classic: separate Trips page</option>
            </select>
          </label>
          {account.type === 'household' && <label className="field"><span>Meal planning</span>
            <select className="input" value={account.settings?.mealPlannerVersion === 0 ? 0 : 1} onChange={(e) => setFeatureVersion('mealPlannerVersion', Number(e.target.value))}>
              <option value={1}>Current: weekly meal planning</option><option value={0}>Classic: hide meal planning</option>
            </select>
          </label>}
          <p className="tiny muted">{(account.settings?.versionHistory || []).length} recorded version change{(account.settings?.versionHistory || []).length === 1 ? '' : 's'} for this list.</p>
        </div>}

        {creating ? <CreateAccount onDone={(id) => { switchAccount(id); setCreating(false); onClose(); }} /> : (
          <div className="settings-list">
            <button type="button" className="settings-row" onClick={() => setCreating(true)}>
              <span><span className="settings-label">New list</span><span className="settings-note">Household or organization</span></span><Chevron />
            </button>
            <button type="button" className="settings-row" onClick={shareApp}>
              <span><span className="settings-label">Share the app</span><span className="settings-note">Includes the PDF guide. They start a separate list.</span></span><Chevron />
            </button>
            <a className="settings-row" href={GUIDE_PATH} target="_blank" rel="noopener noreferrer">
              <span><span className="settings-label">User and installation guide (PDF)</span><span className="settings-note">Android and iPhone</span></span><Chevron />
            </a>
            {DEMO_MODE && backend.resetDemo && (
              <button type="button" className="settings-row" onClick={() => { backend.resetDemo(); onClose(); }}><span className="settings-label">Reset demo data</span><Chevron /></button>
            )}
          </div>
        )}

        {manualShare && <div className="card stack">
          <strong>Share the app and PDF guide</strong>
          <p className="small muted">Copy the message below into your preferred app. You can also download the guide to attach it manually.</p>
          <textarea className="input" rows={6} aria-label="Message to copy" readOnly value={manualShare} onFocus={(e) => e.target.select()} />
          <a className="btn" href={GUIDE_PATH} download="Shopping_List_User_Guide.pdf">Download PDF guide</a>
          <button type="button" className="btn ghost" onClick={() => setManualShare('')}>Close</button>
        </div>}
        <DeleteAccount onClose={onClose} />
      </div>
    </Sheet>
  );
}

// Which kind of list a share link asks for: ?start=organization picks Organization.
const startType = () => {
  try { return new URLSearchParams(location.search).get('start') === 'organization' ? 'organization' : 'household'; } catch { return 'household'; }
};

const TYPES = {
  household: { Icon: HomeIcon, label: 'My home', note: 'Family and household shopping' },
  organization: { Icon: BuildingIcon, label: 'An organization', note: 'An office, school, church or group' },
};

export function CreateAccount({ onDone, first = false }) {
  const { backend, user } = useApp();
  const homeName = `${user.name.split(' ').slice(-1)[0]} household`;
  const [type, setType] = useState(startType);
  const [name, setName] = useState(() => (startType() === 'household' ? homeName : ''));
  const [touched, setTouched] = useState(false);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef(null);

  function pick(t) {
    setType(t);
    setMissing(false);
    if (!touched) setName(t === 'household' ? homeName : '');
  }

  async function create(e) {
    e.preventDefault();
    const n = name.trim() || (type === 'household' ? homeName : '');
    if (!n) { setMissing(true); nameRef.current?.focus(); return; }
    setBusy(true);
    try {
      const id = await backend.createAccount({ name: n, type, categories: type === 'household' ? HOUSEHOLD_CATEGORIES : ORG_CATEGORIES }, user);
      onDone?.(id);
    } finally { setBusy(false); }
  }

  return (
    <form className="card stack start-list" style={{ background: '#fff' }} onSubmit={create}>
      <h2>{first ? 'Who is this list for?' : 'New list'}</h2>
      <div className="choice-tiles" role="radiogroup" aria-label="Who is this list for?">
        {Object.entries(TYPES).map(([k, t]) => (
          <button key={k} type="button" role="radio" aria-checked={type === k} className="choice-tile" onClick={() => pick(k)}>
            <t.Icon width="28" height="28" aria-hidden="true" />
            <span className="choice-text"><span className="choice-label">{t.label}</span><span className="choice-note">{t.note}</span></span>
          </button>
        ))}
      </div>
      <label className="field"><span>{type === 'household' ? 'Name your list' : 'Organization name'}</span>
        <input ref={nameRef} className="input" value={name} aria-invalid={missing || undefined} aria-describedby="start-list-help"
          onChange={(e) => { setName(e.target.value); setTouched(true); setMissing(false); }} />
      </label>
      <p id="start-list-help" className="small" style={missing ? { color: 'var(--danger)' } : { color: 'var(--muted)' }}>
        {missing ? "Type the organization's name." : 'Only people you invite can see this list.'}
      </p>
      <button type="submit" className="btn primary block start-btn" disabled={busy}>{busy ? 'Starting…' : 'Start my list'}</button>
    </form>
  );
}

// Store rules (Google Play and Apple) require a way to delete your account from inside the app.
function DeleteAccount({ onClose }) {
  const { backend, user, accounts, showToast } = useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sheet, setSheet] = useState(null); // 'feedback' | 'inbox'
  const [inbox, setInbox] = useState(null);
  useEffect(() => { let live = true; inboxStatus().then((s) => { if (live) setInbox(s); }); return () => { live = false; }; }, [sheet]);

  const plan = (accounts || []).map((a) => {
    const others = a.memberUids.filter((u) => u !== user.uid);
    if (!others.length) return { id: a.id, text: `${a.name}: deleted, with all its items, purchases, receipts and photos.` };
    const next = a.members?.[others[0]]?.name || 'another member';
    const passOn = a.members?.[user.uid]?.role === 'owner' && !others.some((u) => a.members?.[u]?.role === 'owner');
    return { id: a.id, text: `${a.name}: you leave it and the others keep it${passOn ? `. ${next} becomes its owner` : ''}.` };
  });

  async function confirm() {
    setBusy(true); setErr('');
    try {
      // First, while the sign-in still works: emailed receipts waiting on the server for this person.
      await clearInbox();
      await backend.deleteMyAccount(user, accounts || []);
      onClose();
      showToast('Your account and data are deleted.');
    } catch (e) {
      setErr(`Couldn't finish: ${e?.message || e}. Nothing more was deleted. Try again, or use the request form at ${APP_URL.replace('https://', '')}/delete-account/.`);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="settings-list">
        <a className="settings-row" href="/privacy/" target="_blank" rel="noopener"><span className="settings-label">Privacy policy</span><Chevron /></a>
        <button type="button" className="settings-row" onClick={() => setSheet('feedback')}><span className="settings-label">Send feedback</span><Chevron /></button>
        {inbox?.admin && (
          <button type="button" className="settings-row" onClick={() => setSheet('inbox')}>
            <span className="settings-label">Feedback inbox</span>
            <span className="settings-end">{inbox.open ? <span className="settings-count">{inbox.open} new</span> : null}<Chevron /></span>
          </button>
        )}
        {!open && <button type="button" className="settings-row danger" onClick={() => setOpen(true)}><span className="settings-label">Delete my account</span></button>}
      </div>
      {sheet === 'feedback' && <FeedbackSheet onClose={() => setSheet(null)} />}
      {sheet === 'inbox' && <InboxSheet onClose={() => setSheet(null)} />}
      {open && (
        <div className="card stack" style={{ background: '#fff' }}>
          <h3>Delete my account</h3>
          <p className="small">This can't be undone. Here is what happens:</p>
          <ul className="small delete-plan">
            {plan.map((p) => <li key={p.id}>{p.text}</li>)}
            <li>Your expense reports, and any emailed receipts waiting for you, are deleted.</li>
            <li>Invites you sent or received are deleted.</li>
            <li>Your sign-in is removed. Google may ask you to confirm it's you.</li>
          </ul>
          {err && <p className="small" style={{ color: 'var(--danger)' }}>{err}</p>}
          <div className="grid2">
            <button type="button" className="btn" onClick={() => setOpen(false)} disabled={busy}>Keep my account</button>
            <button type="button" className="btn danger" onClick={confirm} disabled={busy}>{busy ? 'Deleting…' : 'Delete my account'}</button>
          </div>
        </div>
      )}
    </>
  );
}

function Chevron() {
  return <svg className="settings-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>;
}
