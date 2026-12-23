import DownloadPhoto from './DownloadPhoto.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../AppContext.jsx';
import Sheet from './Sheet.jsx';
import { CameraIcon, PlusIcon, DownloadIcon, ChevronDown } from './Icons.jsx';
import { compressImage, isImageFile, toReadableImage } from '../lib/receipts.js';
import { isPdfFile, readPdf } from '../lib/pdfPages.js';
import {
  EXPENSE_CATEGORIES, categoryLabel, isMeal, tripDays, perDiemDays, businessAmount, expenseFlags, tripTotals,
  sortExpenses, tripIsArchived, groupExpenseTrips, searchExpenseTrips, ANALYSIS_DIMENSIONS,
  reportPaymentStatus,
  expenseAnalysisRows, filterExpenseAnalysis, expenseAnalysisOptions, expenseAnalysisTotals, groupExpenseAnalysis, dayKey, fromDayKey, extractExpense, extractExpenseText, matchTrip, bookingOwner, notTravelIds, markNotTravel, unmarkNotTravel, possibleExpenseDuplicates, possibleEmailDuplicates,
  GSA_MIE, hasReceipt, tripPhotos, autoCaption, expenseWorkbook, expensesCSV,
  PAID_WITH, paidWithId, paidWithLabel, claimantLabel,
} from '../lib/expenses.js';
import { xlsxBytes } from '../lib/xlsx.js';
import { buildReportPdf } from '../lib/reportPdf.js';
import { fetchInbox, withAttachments, ackInbox, reviewInbox } from '../lib/emailReceipts.js';
import {
  saveExpenseTrip, updateExpenseTrip, archiveExpenseTrips, setExpenseTripPaid, saveExpense, getExpenseImage, setPhotoCaption,
} from '../data/actions.js';
import { fmtMoney, fmtDate, toInputDate, fromInputDate } from '../lib/format.js';
import { aiErrorMessage, saveErrorMessage } from '../lib/errors.js';
import { DEMO_MODE } from '../lib/config.js';
import FitText, { FitTable } from './FitText.jsx';
import AiNote from './AiNote.jsx';
import ExpenseCharts from './ExpenseCharts.jsx';
import { scanPersonalGmail, dismissGmail, restoreGmail, getPersonalGmailMessage } from '../lib/gmailScan.js';
import { isExpenseCandidate } from '../lib/emailCandidates.js';

const OPEN_KEY = 'sla-open-trip';
// The longest trip name you can type. At this length a name still fits in two lines of its folder
// on a 360px phone with large text, without splitting a word. Older, longer names are kept as
// they are and shortened with "…" on screen; the limit applies when a name is edited.
export const TRIP_NAME_MAX = 40;
export const MERCHANT_MAX = 40;
const dayName = (ms) => new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export function fmtRange(a, b) {
  if (!a || !b) return '';
  const A = new Date(a); const B = new Date(b);
  const mo = (d) => d.toLocaleDateString('en-US', { month: 'short' });
  if (A.getFullYear() === B.getFullYear() && A.getMonth() === B.getMonth()) {
    return A.getDate() === B.getDate() ? fmtDate(a, { withYear: true }) : `${mo(A)} ${A.getDate()} to ${B.getDate()}, ${B.getFullYear()}`;
  }
  if (A.getFullYear() === B.getFullYear()) return `${mo(A)} ${A.getDate()} to ${mo(B)} ${B.getDate()}, ${B.getFullYear()}`;
  return `${fmtDate(a, { withYear: true })} to ${fmtDate(b, { withYear: true })}`;
}

export default function ExpenseView() {
  const { ctx, expenseTrips, expenses, expenseError, showToast } = useApp();
  const [openId, setOpenId] = useState(() => { try { return sessionStorage.getItem(OPEN_KEY); } catch { return null; } });
  const [tripForm, setTripForm] = useState(null);
  const [paymentTripId, setPaymentTripId] = useState(null);
  const [section, setSection] = useState('trips');
  const [analysisFilters, setAnalysisFilters] = useState({});
  const [analysisGroup, setAnalysisGroup] = useState('category');
  const [drill, setDrill] = useState(null);
  const drillGroup = (key, value, label, sourceRows) => {
    const rows = (sourceRows || filterExpenseAnalysis(expenseAnalysisRows(expenseTrips, expenses), analysisFilters))
      .filter((r) => String(r[key] ?? '').toLowerCase() === String(value).toLowerCase());
    setDrill({ label, rows });
  };
  const open = expenseTrips.find((t) => t.id === openId);
  const paymentTrip = expenseTrips.find((t) => t.id === paymentTripId);
  const go = (id) => {
    setOpenId(id);
    try { if (id) sessionStorage.setItem(OPEN_KEY, id); else sessionStorage.removeItem(OPEN_KEY); } catch { /* storage blocked */ }
    window.scrollTo(0, 0);
  };

  const { active, past } = useMemo(() => groupExpenseTrips(expenseTrips), [expenseTrips]);
  const [archiving, setArchiving] = useState(false);
  async function toggleArchive(trip) {
    if (archiving) return;
    const archived = !tripIsArchived(trip);
    setArchiving(true);
    try {
      const undo = await archiveExpenseTrips(ctx, [trip], archived);
      showToast(archived ? 'Trip moved to Past trips' : 'Trip moved to Active trips', async () => {
        try { await undo(); showToast('Trip status restored'); }
        catch (e) { showToast(saveErrorMessage(e, 'restore the trip status')); }
      }, 12000);
    } catch (e) { showToast(saveErrorMessage(e, 'update the trip status')); }
    finally { setArchiving(false); }
  }

  return (
    <>
      {expenseError && (
        <div className="card" role="alert" style={{ marginBottom: 12, borderColor: 'var(--danger)' }}>
          <p className="small"><strong>{saveErrorMessage(expenseError, 'load your expense reports')}</strong></p>
          <p className="tiny muted" style={{ marginTop: 4 }}>Expense reports are saved privately under your own sign-in, which needs the newest Firestore rules.</p>
        </div>
      )}
      {open ? (
        <TripDetail trip={open} expenses={expenses.filter((e) => e.tripId === open.id)} onBack={() => go(null)} onEdit={() => setTripForm(open)}
          onOpenCategory={(category) => drillGroup('category', category, category, expenseAnalysisRows([open], expenses.filter((e) => e.tripId === open.id)))} />
      ) : (
        <>
          <div className="section-h" style={{ marginTop: 4 }}>
            <div>
              <h1>Expense Report</h1>
              <p className="small muted">One folder per trip. Only you can see these, even on a shared list.</p>
            </div>
          </div>
          <div className="seg seg-fill" role="group" aria-label="Expense report view">
            <button type="button" aria-pressed={section === 'trips'} onClick={() => setSection('trips')}>Trip folders</button>
            <button type="button" aria-pressed={section === 'analysis'} onClick={() => setSection('analysis')}>Analysis</button>
          </div>
          {section === 'trips' ? (
            <>
              {(active.length > 0 || past.length > 0) && <TripSearch active={active} past={past} onOpen={go} />}
              <button type="button" className="btn primary block" style={{ marginTop: 12 }} onClick={() => setTripForm({})}><PlusIcon width="20" height="20" /> New trip folder</button>
              <TripSection title="Active trips" trips={active} expenses={expenses} onOpen={go} onArchive={toggleArchive} onPayment={setPaymentTripId} busy={archiving} empty="No active trips. Create a trip or reopen a past trip." />
              <TravelInbox />
              <TripSection title="Past trips" trips={past} expenses={expenses} onOpen={go} onArchive={toggleArchive} onPayment={setPaymentTripId} busy={archiving} empty="Archived trips appear here with their expenses and receipt photos intact." />
            </>
          ) : (
            <>
              <ExpenseAnalysis trips={expenseTrips} expenses={expenses} filters={analysisFilters} setFilters={setAnalysisFilters}
                groupBy={analysisGroup} setGroupBy={setAnalysisGroup}
                onDrilldown={(g, rows) => drillGroup(analysisGroup, g.value, g.label, rows)}
                onOpenRecord={(r) => setDrill({ label: r.category, rows: [r], selectedId: r.id })} />
              <ExpenseCharts trips={expenseTrips} expenses={expenses} filters={analysisFilters} setFilters={setAnalysisFilters} onDrilldown={drillGroup} />
            </>
          )}
        </>
      )}
      {tripForm && <TripForm trip={tripForm} onClose={() => setTripForm(null)} onSaved={(id) => { setTripForm(null); go(id); }} />}
      {paymentTrip && <Sheet title="Trip payment" onClose={() => setPaymentTripId(null)}>
        <p className="small">{paymentTrip.name}</p>
        <ReportPayment trip={paymentTrip} totals={tripTotals(paymentTrip, expenses.filter((e) => e.tripId === paymentTrip.id))} onSaved={() => setPaymentTripId(null)} />
      </Sheet>}
      {drill && <ExpenseDrilldown key={drill.label + ':' + drill.rows.map((r) => r.id).join(',')} drill={drill} trips={expenseTrips} expenses={expenses} onClose={() => setDrill(null)} />}
    </>
  );
}

// Landing-page analysis is independent of the folder list and never changes saved data.
function ExpenseAnalysis({ trips, expenses, filters, setFilters, groupBy, setGroupBy, onDrilldown, onOpenRecord }) {
  const [showFilters, setShowFilters] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showRows, setShowRows] = useState(false);
  const [limit, setLimit] = useState(30);
  const rows = useMemo(() => expenseAnalysisRows(trips, expenses), [trips, expenses]);
  const matched = useMemo(() => filterExpenseAnalysis(rows, filters), [rows, filters]);
  const totals = useMemo(() => expenseAnalysisTotals(matched), [matched]);
  const groups = useMemo(() => groupExpenseAnalysis(matched, groupBy), [matched, groupBy]);
  const options = useMemo(() => Object.fromEntries(ANALYSIS_DIMENSIONS.map(([id]) => [id, expenseAnalysisOptions(rows, id)])), [rows]);
  const activeFilters = Object.entries(filters).filter(([, v]) => !!v);
  const badDates = filters.from && filters.to && filters.from > filters.to;
  const change = (key, value) => { setFilters((old) => ({ ...old, [key]: value })); setLimit(30); };
  const reset = () => { setFilters({}); setLimit(30); };
  const label = (key, value) => options[key]?.find((o) => o.value === value)?.label || value;
  const renderFilter = ([key, title]) => (
    <label key={key} className="field"><span>{title}</span>
      <select className="input" value={filters[key] || ''} onChange={(ev) => change(key, ev.target.value)}>
        <option value="">All</option>
        {(options[key] || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        {filters[key] && !options[key]?.some((o) => o.value === filters[key]) && <option value={filters[key]}>{filters[key]}</option>}
      </select>
    </label>
  );
  return (
    <section id="expense-analysis" aria-label="Expense analysis">
      <div className="section-h"><h2>Expense analysis</h2><span className="small muted">All trips</span></div>
      <div className="card expense-analysis">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <button type="button" className="btn" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
            Filters{activeFilters.length ? ' (' + activeFilters.length + ')' : ''} <ChevronDown width="16" height="16" />
          </button>
          {activeFilters.length > 0 && <button type="button" className="btn ghost" onClick={reset}>Clear all</button>}
        </div>
        {activeFilters.length > 0 && <div className="analysis-chips" aria-label="Applied filters">
          {activeFilters.map(([k, v]) => <button key={k} type="button" className="chip" onClick={() => change(k, '')} aria-label={'Remove ' + k + ' filter'}>
            {k === 'from' ? 'From' : k === 'to' ? 'To' : ANALYSIS_DIMENSIONS.find(([id]) => id === k)?.[1] || k}: {label(k, v)} ×
          </button>)}
        </div>}
        {showFilters && <div className="analysis-filters">
          <div className="grid2">
            {ANALYSIS_DIMENSIONS.slice(0, 5).map(renderFilter)}
            <label className="field"><span>From expense date</span><input type="date" className="input" value={filters.from || ''} onChange={(ev) => change('from', ev.target.value)} /></label>
            <label className="field"><span>To expense date</span><input type="date" className="input" value={filters.to || ''} onChange={(ev) => change('to', ev.target.value)} /></label>
          </div>
          <button className="btn ghost" type="button" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>{showMore ? 'Fewer filters' : 'More filters'} <ChevronDown width="16" height="16" /></button>
          {showMore && <div className="grid2">{ANALYSIS_DIMENSIONS.slice(5).map(renderFilter)}</div>}
        </div>}
        {badDates && <p role="alert" className="small" style={{ color: 'var(--danger)' }}>The end date must be on or after the start date.</p>}
        <div className="analysis-kpis" aria-live="polite">
          <div><span className="small muted">Actual spending</span><strong>{fmtMoney(totals.spent)}</strong></div>
          <div><span className="small muted">Total claim</span><strong>{fmtMoney(totals.totalClaim)}</strong></div>
          <div><span className="small muted">Per diem included in claim</span><strong>{fmtMoney(totals.perDiem)}</strong></div>
          <div><span className="small muted">Expenses not claimed individually</span><strong>{fmtMoney(totals.nonClaimed)}</strong></div>
        </div>
        <p className="tiny muted">{totals.count} expense{totals.count === 1 ? '' : 's'} · {totals.tripCount} trip{totals.tripCount === 1 ? '' : 's'} · USD. Total claim is not a confirmed outstanding reimbursement. Per diem is shown separately from actual spending.</p>
        <label className="field" style={{ marginTop: 12 }}><span>Break down by</span>
          <select className="input" value={groupBy} onChange={(ev) => setGroupBy(ev.target.value)}>
            {ANALYSIS_DIMENSIONS.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
          </select>
        </label>
        {groups.length > 0 ? <div className="analysis-breakdown">
          <div className="analysis-breakdown-head"><span>{ANALYSIS_DIMENSIONS.find(([id]) => id === groupBy)?.[1]}</span><span>Spent</span><span>Claim</span></div>
          {groups.map((g) => <button key={g.value} type="button" className="analysis-breakdown-row"
            aria-label={'Show expenses for ' + g.label + ', spent ' + fmtMoney(g.spent) + ', claim ' + fmtMoney(g.totalClaim)}
            onClick={() => onDrilldown(g, matched)}>
            <span><strong>{g.label}</strong><small>{g.count} expense{g.count === 1 ? '' : 's'}</small></span>
            <span>{fmtMoney(g.spent)}</span><span>{fmtMoney(g.totalClaim)}</span>
          </button>)}
        </div> : <p className="small muted" style={{ marginTop: 10 }}>{rows.length ? 'No expenses match these filters.' : 'No expenses recorded yet.'}</p>}
        {groups.length > 0 && <p className="tiny muted" style={{ marginTop: 6 }}>Select a group to see every expense behind its total.</p>}
        <button className="btn block" type="button" aria-expanded={showRows} onClick={() => setShowRows((v) => !v)} style={{ marginTop: 12 }}>
          {showRows ? 'Hide matching records' : 'View matching records'} ({matched.length})
        </button>
        {showRows && <div className="analysis-records">
          {matched.length === 0 && <p className="small muted">No matching records.</p>}
          {matched.slice(0, limit).map((r) => {
            const trip = trips.find((t) => t.id === r.tripId);
            return <button key={r.id} type="button" className="analysis-record" disabled={!trip}
              onClick={() => onOpenRecord(r)}>
              <span className="grow"><strong>{r.kind === 'perDiem' ? 'Meals per diem' : r.merchant}</strong>
                <small>{r.date ? fmtDate(fromDayKey(r.date), { withYear: true }) : 'No date'} · {r.tripName} · {r.category}</small>
                <small>{r.location} · {r.status}{r.kind === 'expense' ? ' · Receipt: ' + r.receipt : ''}</small>
              </span>
              <span className="analysis-record-value">{fmtMoney(r.kind === 'perDiem' ? r.perDiem : r.spent)}<small>{r.kind === 'perDiem' ? 'Allowance' : 'Spent'}</small></span>
            </button>;
          })}
          {matched.length > limit && <button className="btn block" type="button" onClick={() => setLimit((n) => n + 30)}>Show more ({matched.length - limit} remaining)</button>}
        </div>}
      </div>
    </section>
  );
}

// One total leads to its contributing records, then to the receipt or email retained with
// each expense. The row snapshot keeps the displayed total and its records in agreement.
function ExpenseDrilldown({ drill, trips, expenses, onClose }) {
  const [selectedId, setSelectedId] = useState(drill.selectedId || '');
  const [email, setEmail] = useState(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState('');
  const row = drill.rows.find((r) => r.id === selectedId);
  const expense = row?.expenseId && expenses.find((e) => e.id === row.expenseId);
  const trip = row && trips.find((t) => t.id === row.tripId);
  const total = expenseAnalysisTotals(drill.rows);
  async function loadOldEmail() {
    setEmailBusy(true);
    setEmailError('');
    try { setEmail(await getPersonalGmailMessage(expense.emailId)); }
    catch (e) { setEmailError(e.message || 'Could not open the original email.'); }
    finally { setEmailBusy(false); }
  }
  const evidence = expense?.emailEvidence || email;
  return (
    <Sheet title={row ? (expense?.merchant || row.category) : drill.label} onClose={onClose} wide>
      {row ? <>
        {drill.rows.length > 1 && <button type="button" className="btn ghost" onClick={() => { setSelectedId(''); setEmail(null); setEmailError(''); }}>‹ All {drill.label} records</button>}
        <div className="card" style={{ marginTop: 8 }}>
          <strong>{row.kind === 'perDiem' ? 'Meals per diem' : expense?.merchant || row.merchant}</strong>
          <p className="small">{row.date ? fmtDate(fromDayKey(row.date), { withYear: true }) : 'No date'} · {trip?.name || row.tripName} · {row.category}</p>
          <p className="small">Spent {fmtMoney(row.spent)} · Claim {fmtMoney(row.claimed + row.perDiem)}</p>
          {expense?.receiptNumber && <p className="small">Receipt number: {expense.receiptNumber}</p>}
          {expense?.notes && <p className="small">{expense.notes}</p>}
        </div>
        {row.kind === 'perDiem' ? (
          <p className="small" style={{ marginTop: 12 }}>This is a daily allowance from the trip's per diem settings. There is no individual receipt.</p>
        ) : <>
          {(expense?.imageIds || []).length > 0 && <section className="expense-evidence"><h3>Receipt photo</h3>
            {expense.imageIds.map((id, i) => <EvidencePhoto key={id} id={id} label={`Receipt page ${i + 1}`} name={`${expense.merchant || 'receipt'}-${expense.date ? toInputDate(expense.date) : ''}${expense.imageIds.length > 1 ? `-page-${i + 1}` : ''}`} />)}
          </section>}
          {expense?.emailId && <section className="expense-evidence"><h3>Source email</h3>
            {evidence ? <>
              <p className="small"><strong>From:</strong> {evidence.from || 'Unknown sender'}</p>
              <p className="small"><strong>Subject:</strong> {evidence.subject || 'No subject'}</p>
              {evidence.date && <p className="small"><strong>Sent:</strong> {fmtDate(evidence.date, { withYear: true })}</p>}
              <div className="email-body">{evidence.text || 'No email body was available.'}</div>
            </> : expense.emailId.startsWith('gmail:') ? <>
              <p className="small">This older expense has no saved email text. You can load the original from Gmail with read-only access.</p>
              <button type="button" className="btn" disabled={emailBusy} onClick={loadOldEmail}>{emailBusy ? 'Opening…' : 'Open original email'}</button>
              {emailError && <p className="small" role="alert">{emailError}</p>}
            </> : <p className="small">This older expense has no saved email text. The forwarded copy was removed from the app inbox after it was saved; check your original mailbox.</p>}
          </section>}
          {!expense?.emailId && !(expense?.imageIds || []).length && <p className="small" style={{ marginTop: 12 }}>No photo or email is attached to this expense.</p>}
        </>}
      </> : <>
        <p className="small muted">{drill.rows.length} record{drill.rows.length === 1 ? '' : 's'} · Spent {fmtMoney(total.spent)} · Claim {fmtMoney(total.totalClaim)}</p>
        <div className="analysis-records">
          {drill.rows.map((r) => <button key={r.id} type="button" className="analysis-record" onClick={() => setSelectedId(r.id)}>
            <span className="grow"><strong>{r.kind === 'perDiem' ? 'Meals per diem' : r.merchant}</strong>
              <small>{r.date ? fmtDate(fromDayKey(r.date), { withYear: true }) : 'No date'} · {r.tripName}</small>
              <small>{r.kind === 'perDiem' ? 'Daily allowance' : `Source: ${r.receipt}`}</small>
            </span>
            <span className="analysis-record-value">{fmtMoney(r.kind === 'perDiem' ? r.perDiem : r.spent)}<small>Open ›</small></span>
          </button>)}
        </div>
      </>}
    </Sheet>
  );
}

function EvidencePhoto({ id, label, name }) {
  const { showToast } = useApp();
  const src = usePhoto(id);
  return src ? <>
    <img className="expense-evidence-photo" src={src} alt={label} />
    <DownloadPhoto src={src} name={name} onSaved={() => showToast('Downloading the photo. Look in your Downloads.')} />
  </> : <p className="small muted">Loading {label.toLowerCase()}…</p>;
}

function TripSearch({ active, past, onOpen }) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [index, setIndex] = useState(-1);
  const input = useRef(null);
  const matches = searchExpenseTrips([...active, ...past], query);
  function choose(trip) {
    if (!trip) return;
    setExpanded(false); setQuery(''); setIndex(-1); onOpen(trip.id);
  }
  function keys(ev) {
    if (ev.key === 'Escape') { setExpanded(false); setIndex(-1); return; }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault(); setExpanded(true);
      if (matches.length) setIndex((i) => ev.key === 'ArrowDown' ? Math.min(i + 1, matches.length - 1) : Math.max(i - 1, 0));
    } else if (ev.key === 'Enter' && expanded && matches.length) {
      ev.preventDefault(); choose(matches[Math.max(0, Math.min(index, matches.length - 1))]);
    }
  }
  useEffect(() => {
    if (expanded && index >= 0) document.getElementById('expense-trip-option-' + index)?.scrollIntoView({ block: 'nearest' });
  }, [index, expanded]);
  return (
    <div className="trip-search" onBlur={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) { setExpanded(false); setIndex(-1); } }}>
      <label className="sr-only" htmlFor="expense-trip-search">Search trips</label>
      <div className="row trip-search-field">
        <input ref={input} id="expense-trip-search" className="input grow" role="combobox" autoComplete="off"
          aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? 'expense-trip-options' : undefined}
          aria-activedescendant={expanded && matches[index] ? 'expense-trip-option-' + index : undefined}
          placeholder="Search or select a trip" value={query}
          onFocus={() => setExpanded(true)} onClick={() => setExpanded(true)}
          onChange={(ev) => { setQuery(ev.target.value); setExpanded(true); setIndex(-1); }} onKeyDown={keys} />
        {query && <button type="button" className="icon-btn" aria-label="Clear trip search" onMouseDown={(ev) => ev.preventDefault()} onClick={() => { setQuery(''); setIndex(-1); setExpanded(true); input.current?.focus(); }}>×</button>}
        <button type="button" className="icon-btn" aria-label={expanded ? 'Close trip list' : 'Show all trips'} aria-expanded={expanded}
          onMouseDown={(ev) => ev.preventDefault()} onClick={() => { if (expanded) { setExpanded(false); setIndex(-1); } else { setQuery(''); setIndex(-1); input.current?.focus(); setExpanded(true); } }}><ChevronDown /></button>
      </div>
      {expanded && <div className="trip-search-options" id="expense-trip-options" role="listbox" aria-label="Matching trips">
        {matches.length ? matches.map((t, i) => (
          <button key={t.id} id={'expense-trip-option-' + i} role="option" aria-selected={i === index} type="button" tabIndex={-1}
            className="trip-search-option" onMouseDown={(ev) => ev.preventDefault()} onClick={() => choose(t)}>
            <strong>{t.name}</strong>
            <span className="tiny muted">{tripIsArchived(t) ? 'Past trip' : 'Active trip'} · {t.reportFor ? `${t.reportFor} · ` : ''}{t.location} · {fmtRange(t.startDate, t.endDate)}</span>
          </button>
        )) : <p className="small muted" role="status">No matching trips</p>}
      </div>}
    </div>
  );
}

function TripSection({ title, trips, expenses, onOpen, onArchive, onPayment, busy, empty }) {
  return (
    <section aria-label={title}>
      <div className="section-h"><h2>{title}</h2><span className="small muted">{trips.length}</span></div>
      {trips.length ? <div className="xfolders">
        {trips.map((t) => <TripCard key={t.id} trip={t} expenses={expenses.filter((e) => e.tripId === t.id)}
          onOpen={() => onOpen(t.id)} onArchive={() => onArchive(t)} onPayment={() => onPayment(t.id)} busy={busy} />)}
      </div> : <div className="card empty"><p>{empty}</p></div>}
    </section>
  );
}

function TripCard({ trip, expenses, onOpen, onArchive, onPayment, busy }) {
  const t = tripTotals(trip, expenses);
  const payment = reportPaymentStatus(trip, t);
  const warn = expenses.reduce((n, e) => n + expenseFlags(e, expenses, trip).filter((f) => f.level === 'warn').length, 0);
  const archived = tripIsArchived(trip);
  return (
    <div className="card xfolder" role="group" tabIndex={0} onClick={onOpen}
      onKeyDown={(ev) => { if (ev.target === ev.currentTarget && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); onOpen(); } }} aria-label={trip.name}>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="row-top"><FitText className="xfolder-name" lines={2} fitLines min={0.7} spill={3} title={trip.name}>{trip.name}</FitText></div>
        <FitText className="small muted">{trip.location} · {fmtRange(trip.startDate, trip.endDate)}</FitText>
        {trip.reportFor && <FitText className="small muted">{claimantLabel(trip)}: {trip.reportFor}</FitText>}
        <div className="xfolder-owed"><span className="price">{fmtMoney(t.owedToYou)}</span><FitText as="span" className="small muted">{payment === 'paid' ? 'claim paid' : payment === 'review' ? 'current claim' : trip.reportFor ? `owed to ${trip.reportFor}` : 'owed to you'}</FitText></div>
        <div className="xchips">
          <span className="chip blue">{expenses.length} expense{expenses.length === 1 ? '' : 's'}</span>
          {warn > 0 && <span className="chip warn">{warn} to check</span>}
          {payment !== 'unpaid' && <span className={`chip ${payment === 'review' ? 'warn' : 'blue'}`}>{payment === 'paid' ? `Paid ${fmtDate(trip.paidAt, { withYear: true })}` : 'Review payment'}</span>}
          {archived && <span className="chip">Archived</span>}
        </div>
        <div className="row wrap" style={{ marginTop: 8 }}>
          <button type="button" className="btn" onClick={(ev) => { ev.stopPropagation(); onPayment(); }}>{payment === 'unpaid' ? 'Mark paid' : 'Payment details'}</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={(ev) => { ev.stopPropagation(); onArchive(); }}>{archived ? 'Reopen trip' : 'Archive trip'}</button>
        </div>
      </div>
    </div>
  );
}

function TripForm({ trip, onClose, onSaved }) {
  const { ctx, showToast } = useApp();
  const [f, setF] = useState(() => ({ mealsMode: 'actual', reportForType: 'person', ...trip }));
  const [saving, setSaving] = useState(false);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const nameLen = (f.name || '').trim().length;
  const nameTooLong = nameLen > TRIP_NAME_MAX && (f.name || '') !== (trip.name || '');
  const ok = f.name?.trim() && !nameTooLong && f.location?.trim() && f.startDate && f.endDate && f.endDate >= f.startDate && (f.reportForType !== 'organization' || f.reportFor?.trim());

  async function save() {
    setSaving(true);
    try {
      const id = await saveExpenseTrip(ctx, { ...f, name: f.name.trim(), location: f.location.trim(), reportFor: (f.reportFor || '').trim() });
      showToast(trip.id ? 'Trip details saved' : `Folder made for ${f.name.trim()}`);
      onSaved(id);
    } catch (e) {
      console.error(e);
      showToast(saveErrorMessage(e, 'save the trip'));
    } finally { setSaving(false); }
  }

  return (
    <Sheet title={trip.id ? 'Trip details' : 'New trip folder'} onClose={onClose} wide>
      <div className="stack">
        <label className="field">
          <span>Event or trip name</span>
          <input className="input" value={f.name || ''} onChange={(e) => set({ name: e.target.value })} autoFocus
            maxLength={Math.max(TRIP_NAME_MAX, (trip.name || '').length)} aria-describedby="trip-name-count" />
          <span id="trip-name-count" className={`count-note${nameTooLong ? ' over' : ''}`} aria-live="polite">
            {nameTooLong ? `${nameLen} of ${TRIP_NAME_MAX} letters. Shorten the name to save.` : `${nameLen} of ${TRIP_NAME_MAX} letters`}
          </span>
        </label>
        <label className="field"><span>Location</span><input className="input" value={f.location || ''} onChange={(e) => set({ location: e.target.value })} /></label>
        <div>
          <div className="small muted" style={{ marginBottom: 4 }}>Who is claiming these expenses?</div>
          <div className="seg" role="group" aria-label="Claimant type">
            <button type="button" aria-pressed={f.reportForType !== 'organization'} onClick={() => set({ reportForType: 'person' })}>Person</button>
            <button type="button" aria-pressed={f.reportForType === 'organization'} onClick={() => set({ reportForType: 'organization' })}>Organization</button>
          </div>
        </div>
        <label className="field"><span>{f.reportForType === 'organization' ? 'Organization name' : 'Person’s name (optional)'}</span>
          <input className="input" value={f.reportFor || ''} onChange={(e) => set({ reportFor: e.target.value })} maxLength={100}
            placeholder={f.reportForType === 'organization' ? 'Name of the organization claiming expenses' : 'Leave blank if this is your report'} />
        </label>
        <p className="tiny muted">The claimant appears on the report. Your sign-in name appears as the preparer when you file for someone else or an organization. The folder stays in your account.</p>
        <div className="grid2">
          <label className="field"><span>First day of travel</span><input type="date" className="input" value={f.startDate ? toInputDate(f.startDate) : ''} onChange={(e) => { const s = fromInputDate(e.target.value); set({ startDate: s, endDate: f.endDate && f.endDate >= s ? f.endDate : s }); }} /></label>
          <label className="field"><span>Last day of travel</span><input type="date" className="input" value={f.endDate ? toInputDate(f.endDate) : ''} min={f.startDate ? toInputDate(f.startDate) : undefined} onChange={(e) => set({ endDate: fromInputDate(e.target.value) })} /></label>
        </div>
        <label className="field"><span>Business purpose</span><textarea className="input" rows={2} value={f.purpose || ''} onChange={(e) => set({ purpose: e.target.value })} /></label>
        <div className="grid2">
          <label className="field"><span>Employer or client (optional)</span><input className="input" value={f.employer || ''} onChange={(e) => set({ employer: e.target.value })} /></label>
          <label className="field"><span>Project (optional)</span><input className="input" value={f.project || ''} onChange={(e) => set({ project: e.target.value })} /></label>
          <label className="field"><span>Charge or cost code (optional)</span><input className="input" value={f.chargeCode || ''} onChange={(e) => set({ chargeCode: e.target.value })} /></label>
        </div>
        <div>
          <div className="small muted" style={{ marginBottom: 4 }}>Meals</div>
          <div className="seg" role="group" aria-label="How meals are claimed">
            <button type="button" aria-pressed={f.mealsMode !== 'perDiem'} onClick={() => set({ mealsMode: 'actual' })}>Actual cost, with receipts</button>
            <button type="button" aria-pressed={f.mealsMode === 'perDiem'} onClick={() => set({ mealsMode: 'perDiem' })}>Per diem</button>
          </div>
          {f.mealsMode === 'perDiem' && (
            <div className="grid2" style={{ marginTop: 10 }}>
              <label className="field"><span>Daily meals and incidentals rate ($)</span><input className="input" inputMode="decimal" value={f.mieRate ?? ''} onChange={(e) => set({ mieRate: e.target.value })} /></label>
              <p className="tiny muted" style={{ alignSelf: 'end' }}>Look up the rate for the city on <a href="https://www.gsa.gov/travel/plan-book/per-diem-rates" target="_blank" rel="noopener noreferrer">GSA's per diem page ↗</a>, or use your employer's. The first and last day get 75%.</p>
            </div>
          )}
        </div>
        <button type="button" className="btn primary block" onClick={save} disabled={!ok || saving}>{saving ? 'Saving…' : trip.id ? 'Save trip details' : 'Make the folder'}</button>
        {!ok && <p className="tiny muted">A trip name, location and both dates are needed. Organization reports also need an organization name.</p>}
      </div>
    </Sheet>
  );
}

function TripDetail({ trip, expenses, onBack, onEdit, onOpenCategory }) {
  const { ctx, backend, showToast } = useApp();
  const [busy, setBusy] = useState('');
  const [over, setOver] = useState(false);
  const [editing, setEditing] = useState(null);
  const cameraRef = useRef(); const pickRef = useRef();
  const list = sortExpenses(expenses);
  const totals = tripTotals(trip, expenses);
  const allFlags = list.flatMap((e) => expenseFlags(e, expenses, trip).filter((f) => f.level === 'warn'));
  useEffect(() => {
    const onPaste = (e) => {
      const file = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
      if (file) { e.preventDefault(); handle(file); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  async function handle(file) {
    if (!file) return;
    if (isPdfFile(file)) return handlePdf(file);
    if (!isImageFile(file)) { showToast('Use a photo, a screenshot or a PDF of the receipt.'); return; }
    let image;
    try {
      setBusy('Opening the photo…');
      image = await compressImage(await toReadableImage(file));
    } catch (e) {
      console.error(e);
      showToast(e?.message || "Couldn't open that photo. Try a JPG or PNG.");
      setBusy(''); clear(); return;
    }
    let read = {};
    try {
      setBusy('Reading the receipt…');
      read = await extractExpense(image, backend.getApp());
      if (!read.isReceipt) showToast("That doesn't look like a receipt. Fill in what you can, or close and try another photo.");
    } catch (e) {
      console.error(e);
      showToast(`${aiErrorMessage(e, 'Receipt reading')} The photo is kept, so you can fill in the rest.`, null, 9000);
    } finally { setBusy(''); clear(); }
    setEditing({ ...read, tripId: trip.id, paidWith: 'personal', source: 'photo', newImages: [image], date: read.date || Date.now() });
  }
  // A PDF (a hotel folio, an invoice): the reader gets the PDF itself, and its pages are kept as pictures for the report.
  async function handlePdf(file) {
    let pdf;
    try {
      setBusy('Opening the PDF…');
      pdf = await readPdf(file);
    } catch (e) {
      console.error(e);
      showToast(e?.message || "Couldn't open that PDF.");
      setBusy(''); clear(); return;
    }
    let read = {};
    try {
      setBusy('Reading the receipt…');
      read = await extractExpenseText({ subject: file.name || '', pdfs: [{ name: file.name, type: 'application/pdf', data: pdf.data }], id: 'photo' }, backend.getApp());
      if (!read.isReceipt) showToast("That doesn't look like a receipt. Fill in what you can, or close and try another file.");
    } catch (e) {
      console.error(e);
      showToast(`${aiErrorMessage(e, 'Receipt reading')} The PDF pages are kept, so you can fill in the rest.`, null, 9000);
    } finally { setBusy(''); clear(); }
    if (pdf.skipped) showToast(`Kept the first ${pdf.images.length} of ${pdf.pageCount} pages as pictures. The reader saw the whole PDF.`, null, 7000);
    setEditing({ ...read, tripId: trip.id, paidWith: 'personal', source: 'pdf', newImages: pdf.images, date: read.date || Date.now() });
  }
  function clear() { if (cameraRef.current) cameraRef.current.value = ''; if (pickRef.current) pickRef.current.value = ''; }

  const byDay = [];
  for (const e of list) {
    const k = e.date ? dayKey(e.date) : 'none';
    const g = byDay[byDay.length - 1];
    if (g && g.k === k) g.items.push(e); else byDay.push({ k, items: [e] });
  }

  return (
    <>
      <button type="button" className="btn ghost" onClick={onBack} style={{ marginLeft: -10 }}>‹ All trips</button>
      <div className="card" style={{ marginTop: 4 }}>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="grow" style={{ minWidth: 0 }}>
            <FitText as="h1" lines={4}>{trip.name}</FitText>
            <p className="small muted">{trip.location} · {fmtRange(trip.startDate, trip.endDate)} · {tripDays(trip).length} days</p>
            {trip.reportFor && <p className="small muted">{claimantLabel(trip)}: {trip.reportFor}</p>}
            {trip.purpose && <p className="small" style={{ marginTop: 4 }}>{trip.purpose}</p>}
            {(trip.employer || trip.project || trip.chargeCode) && <p className="tiny muted" style={{ marginTop: 4 }}>{[trip.employer, trip.project, trip.chargeCode && `Code ${trip.chargeCode}`].filter(Boolean).join(' · ')}</p>}
          </div>
          <button type="button" className="btn" onClick={onEdit}>Edit</button>
        </div>
      </div>

      <div className="kpis" style={{ marginTop: 12 }}>
        <div className="kpi"><div className="v">{fmtMoney(totals.owedToYou)}</div><div className="l">{trip.paidAt ? 'Current reimbursement claim' : trip.reportFor ? `Owed to ${trip.reportFor}` : 'Owed to you'}</div></div>
        <div className="kpi"><div className="v">{fmtMoney(totals.personal)}</div><div className="l">Personal, not claimed</div></div>
      </div>
      <ReportPayment trip={trip} totals={totals} />

      <div
        className={`drop${over ? ' over' : ''}`} style={{ marginTop: 12 }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); handle(e.dataTransfer.files?.[0]); }} aria-busy={!!busy}
      >
        <CameraIcon />
        <strong style={{ color: 'var(--bb)', fontSize: '1.1rem' }}>{busy || 'Add an expense'}</strong>
        <span className="small muted">{busy ? 'This takes a few seconds.' : "Snap the receipt or choose a photo or PDF, like a hotel folio, and I'll fill in the details for you to check. Nothing is saved until you tap Save."}</span>
        <div className="drop-actions">
          <label className={`btn primary${busy ? ' is-disabled' : ''}`}>Take photo<input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => handle(e.target.files?.[0])} disabled={!!busy} /></label>
          <label className={`btn${busy ? ' is-disabled' : ''}`}>Choose photo/file<input ref={pickRef} type="file" accept="image/*,.heic,.heif,application/pdf,.pdf" className="sr-only" onChange={(e) => handle(e.target.files?.[0])} disabled={!!busy} /></label>
          <button type="button" className="btn" disabled={!!busy} onClick={() => setEditing({ tripId: trip.id, paidWith: 'personal', source: 'manual', category: 'other', date: Math.min(Date.now(), trip.endDate) })}>Manual Entry</button>
        </div>
        <AiNote what="photo or PDF" />
      </div>
      {DEMO_MODE && <p className="tiny muted" style={{ marginTop: 6 }}>Demo mode fills in a sample dinner receipt so you can try the check step.</p>}

      <TravelInbox tripId={trip.id} onReview={(x) => setEditing(x)} />

      {allFlags.length > 0 && (
        <p className="small" style={{ marginTop: 14, color: 'var(--gold-ink)', fontWeight: 600 }}>{allFlags.length} thing{allFlags.length === 1 ? '' : 's'} to check before you submit. They're marked below.</p>
      )}

      <div className="section-h">
        <h2>Expenses</h2>
        <span className="small muted">{list.length} · {fmtMoney(totals.spent)} spent</span>
      </div>
      {list.length === 0 ? (
        <div className="card empty"><p>No expenses yet. Airfare, registration and supplies bought before the trip belong here too.</p></div>
      ) : byDay.map((g) => (
        <div key={g.k} className="xday">
          <div className="xday-h"><span>{g.k === 'none' ? 'No date' : dayName(fromDayKey(g.k))}</span><span>{fmtMoney(g.items.reduce((s, e) => s + (Number(e.amount) || 0), 0))}</span></div>
          <div className="list">
            {g.items.map((e) => (
              <ExpenseRow key={e.id} e={e} all={expenses} trip={trip} onOpen={() => setEditing(e)} />
            ))}
          </div>
        </div>
      ))}
      {trip.mealsMode === 'perDiem' && <PerDiem trip={trip} days={totals.perDiemDays} />}

      {totals.byCategory.length > 0 && (
        <>
          <div className="section-h"><h2>By category</h2></div>
          <FitTable>
            <table className="data xtable">
              <thead><tr><th>Category</th><th className="num">Spent</th><th className="num">Claimed</th></tr></thead>
              <tbody>
                {totals.byCategory.map((c) => <tr key={c.id}><td><button type="button" className="expense-chart-link" onClick={() => onOpenCategory(c.label)}>{c.label}</button></td><td className="num">{fmtMoney(c.spent)}</td><td className="num">{fmtMoney(c.business)}</td></tr>)}
                {totals.perDiem > 0 && <tr><td>Meals per diem</td><td className="num" /><td className="num">{fmtMoney(totals.perDiem)}</td></tr>}
                <tr><td><strong>Total</strong></td><td className="num"><strong>{fmtMoney(totals.spent)}</strong></td><td className="num"><strong>{fmtMoney(totals.business + totals.perDiem)}</strong></td></tr>
              </tbody>
            </table>
          </FitTable>
        </>
      )}

      <ReceiptGallery expenses={list} onOpenExpense={(e) => setEditing(e)} />

      <SendReport trip={trip} expenses={list} totals={totals} />

      {editing && <ExpenseSheet initial={editing} trip={trip} all={expenses} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />}
    </>
  );
}

function ReportPayment({ trip, totals, onSaved }) {
  const { ctx, showToast } = useApp();
  const [date, setDate] = useState(() => toInputDate(Date.now()));
  const [saving, setSaving] = useState(false);
  const payment = reportPaymentStatus(trip, totals);
  async function change(paid) {
    if (saving) return;
    setSaving(true);
    try {
      await setExpenseTripPaid(ctx, trip, paid ? fromInputDate(date) : null, totals.owedToYou);
      showToast(paid ? 'Report marked paid' : 'Paid mark removed');
      onSaved?.();
    } catch (e) { showToast(saveErrorMessage(e, 'update the payment')); }
    finally { setSaving(false); }
  }
  return <section className="card stack" aria-label="Report payment" style={{ marginTop: 12 }}>
    <div className="section-h"><h2>Payment status</h2><span className={`chip ${payment === 'review' ? 'warn' : payment === 'paid' ? 'blue' : ''}`}>
      {payment === 'paid' ? 'Paid' : payment === 'review' ? 'Review payment' : 'Not marked paid'}
    </span></div>
    {payment === 'unpaid' ? <>
      <p className="small muted">Once the full claim is paid, record the payment here. Archiving the trip does not mark it paid.</p>
      <label className="field"><span>Date paid</span><input className="input" type="date" value={date} max={toInputDate(Date.now())} onChange={(ev) => setDate(ev.target.value)} /></label>
      <button type="button" className="btn primary" disabled={saving || !date || !totals.owedToYou} onClick={() => change(true)}>{saving ? 'Saving…' : `Mark report paid (${fmtMoney(totals.owedToYou)})`}</button>
    </> : <>
      <p className="small">Paid {fmtDate(trip.paidAt, { withYear: true })} · {fmtMoney(trip.paidAmount)} recorded.</p>
      <p className="small muted">You can still generate and share this report from the trip’s Submission section.</p>
      {payment === 'review' && <p className="small" role="alert">The claim is now {fmtMoney(totals.owedToYou)}. It changed after payment was recorded. Check the amount, then remove the paid mark if this report is no longer fully paid.</p>}
      <button type="button" className="btn" disabled={saving} onClick={() => change(false)}>{saving ? 'Saving…' : 'Remove paid mark'}</button>
    </>}
  </section>;
}

function ExpenseRow({ e, all, trip, onOpen }) {
  const flags = expenseFlags(e, all, trip);
  const biz = trip.mealsMode === 'perDiem' && isMeal(e.category) ? 0 : businessAmount(e);
  const partial = Math.abs(biz - (Number(e.amount) || 0)) > 0.004;
  const name = e.merchant || categoryLabel(e.category);
  const meta = [
    categoryLabel(e.category),
    e.time && fmtTime(e.time),
    paidWithId(e.paidWith) !== 'personal' && paidWithLabel(e.paidWith),
    hasReceipt(e) && (e.emailId ? 'Emailed receipt' : `${e.imageIds.length} photo${e.imageIds.length === 1 ? '' : 's'}`),
  ].filter(Boolean).join(' · ');
  return (
    <div className="item xrow" role="group" tabIndex={0} onClick={onOpen}
      aria-label={`${name}, ${fmtMoney(e.amount)}`}
      onKeyDown={(ev) => { if (ev.target === ev.currentTarget && ev.key === 'Enter') onOpen(); }}>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="row-top">
          <FitText className="name" lines={2} title={name}>{name}</FitText>
        </div>
        <div className="row-sub">
          <FitText className="meta-line">{meta}</FitText>
          <div className="price">
            {fmtMoney(e.amount)}
            {partial && <small>{fmtMoney(biz)} claimed</small>}
          </div>
        </div>
        {flags.length > 0 && <div className="meta">{flags.map((f) => <span key={f.code} className={`chip ${f.level === 'warn' ? 'warn' : ''}`}>{f.label}</span>)}</div>}
        {e.notes && <FitText className="tiny muted" lines={2} style={{ marginTop: 2 }}>{e.notes}</FitText>}
      </div>
    </div>
  );
}

const fmtTime = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  if (Number.isNaN(h)) return '';
  return new Date(2000, 0, 1, h, m || 0).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

function PerDiem({ trip, days }) {
  const { ctx } = useApp();
  const parts = GSA_MIE[Number(trip.mieRate)];
  const toggle = (day, meal) => {
    const cur = trip.mealsProvided?.[day] || [];
    const next = cur.includes(meal) ? cur.filter((m) => m !== meal) : [...cur, meal];
    updateExpenseTrip(ctx, trip.id, { mealsProvided: { ...(trip.mealsProvided || {}), [day]: next } });
  };
  if (!Number(trip.mieRate)) return <div className="card small" style={{ marginTop: 14 }}>Add the daily meals rate under Edit to work out the per diem.</div>;
  return (
    <>
      <div className="section-h"><h2>Meals per diem</h2><span className="small muted">${Number(trip.mieRate)} a day</span></div>
      <FitTable>
        <table className="data xtable">
          <thead><tr><th>Day</th>{parts && <th>Meal provided</th>}<th className="num">Amount</th></tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day}>
                <td>{dayName(fromDayKey(d.day))}{d.edge && <div className="tiny muted">Travel day, 75%</div>}</td>
                {parts && (
                  <td><div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                    {['breakfast', 'lunch', 'dinner'].map((m) => (
                      <button key={m} type="button" className={`chip${d.provided.includes(m) ? ' gold' : ''}`} aria-pressed={d.provided.includes(m)} onClick={() => toggle(d.day, m)}>{m[0].toUpperCase() + m.slice(1)}</button>
                    ))}
                  </div></td>
                )}
                <td className="num">{fmtMoney(d.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </FitTable>
      <p className="tiny muted" style={{ marginTop: 6 }}>{parts ? 'Tap a meal the event or hotel provided, and its GSA share comes off that day.' : 'Meals provided by the event come off only for the standard GSA rates ($68 to $92).'}</p>
    </>
  );
}

// The check-and-save form. Everything the AI read is only a suggestion until Save.
function ExpenseSheet({ initial, trip, all, onClose, onSaved }) {
  const { ctx, showToast, expenses: allExpenses, expenseTrips } = useApp();
  const [f, setF] = useState(() => ({ currency: 'USD', paidWith: 'personal', nights: [], ...initial, newImages: undefined, _trip: undefined, isReceipt: undefined }));
  const [newImages, setNewImages] = useState(initial.newImages || []);
  const [thumbs, setThumbs] = useState({});
  const [saving, setSaving] = useState(false);
  const [claim, setClaim] = useState(() => (initial.nights?.length ? 'nights' : initial.business == null || initial.business === '' || Number(initial.business) === Number(initial.amount) ? 'all' : Number(initial.business) === 0 ? 'none' : 'part'));
  const addRef = useRef();
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const perDiemMeal = trip.mealsMode === 'perDiem' && isMeal(f.category);

  useEffect(() => {
    for (const id of initial.imageIds || []) getExpenseImage(ctx, id).then((d) => d && setThumbs((t) => ({ ...t, [id]: d.dataUrl })));
  }, []);

  const business = claim === 'all' ? null : claim === 'none' ? 0 : claim === 'part' ? f.business : null;
  const draft = { ...f, business: claim === 'nights' ? null : business, nights: claim === 'nights' ? f.nights : [], imageIds: (f.imageIds || []), ...(newImages.length ? { imageIds: ['new'] } : {}) };
  const flags = expenseFlags({ ...draft, amount: f.amount === '' ? null : f.amount }, all, trip).filter((x) => x.code !== 'amount');
  const duplicateMatches = possibleExpenseDuplicates(draft, allExpenses);
  const claimed = businessAmount({ ...draft, amount: Number(f.amount) || 0 });
  const ok = f.amount !== '' && f.amount != null && !Number.isNaN(Number(f.amount)) && f.date && f.category;

  function splitNights() {
    const n = Math.max(1, tripDays(trip).length - 1);
    const each = Math.round(((Number(f.amount) || 0) / n) * 100) / 100;
    const start = fromDayKey(dayKey(trip.startDate));
    set({ nights: Array.from({ length: n }, (_, i) => ({ date: fromDayKey(dayKey(start + i * 864e5 + 3600e3)), amount: i === n - 1 ? Math.round(((Number(f.amount) || 0) - each * (n - 1)) * 100) / 100 : each, personal: false })) });
    setClaim('nights');
  }
  const setNight = (i, patch) => set({ nights: f.nights.map((n, j) => (j === i ? { ...n, ...patch } : n)) });

  async function addPhoto(file) {
    if (!file || !isImageFile(file)) return;
    try { const img = await compressImage(await toReadableImage(file)); setNewImages((x) => [...x, img]); } catch (e) { showToast(e?.message || "Couldn't open that photo."); }
    if (addRef.current) addRef.current.value = '';
  }

  async function save() {
    setSaving(true);
    try {
      await saveExpense(ctx, { ...f, business: claim === 'nights' ? null : business, nights: claim === 'nights' ? f.nights : [] }, { newImages });
      // An emailed receipt now saved in a trip is done with, so the app's inbox can let it go.
      if (initial.emailId && !initial.id) ackInbox(initial.emailId).catch(() => {});
      showToast(initial.id ? 'Expense updated' : `Saved ${f.merchant || categoryLabel(f.category)}, ${fmtMoney(f.amount)}`);
      onSaved();
    } catch (e) {
      console.error(e);
      showToast(saveErrorMessage(e, 'save the expense'));
    } finally { setSaving(false); }
  }

  const images = [...(f.imageIds || []).map((id) => ({ id, src: thumbs[id] })), ...newImages.map((src, i) => ({ id: `new-${i}`, src, fresh: i }))];

  return (
    <Sheet title={initial.id ? 'Expense' : 'Check the expense'} onClose={onClose} wide>
      {!initial.id && initial.source !== 'manual' && <p className="small muted" style={{ marginBottom: 10 }}>I filled this in from the {initial.source === 'email' ? 'email' : 'receipt'}. Fix anything that's wrong, then save.</p>}
      {duplicateMatches.length > 0 && <div className="card" role="status" style={{ marginBottom: 10 }}>
        <strong>Possible duplicate</strong>
        {duplicateMatches.map((e) => <p key={e.id} className="small">{e.merchant} · {e.date && fmtDate(e.date, { withYear: true })} · {fmtMoney(e.amount)} · {expenseTrips.find((t) => t.id === e.tripId)?.name || 'Existing expense'}</p>)}
        <p className="tiny muted">Compare the existing expense before saving. Separate transactions may have the same amount.</p>
      </div>}
      <div className="stack">
        <div className="grid2">
          <label className="field"><span>Category</span>
            <select className="input" value={f.category || 'other'} onChange={(e) => set({ category: e.target.value })}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label className="field"><span>Merchant</span><input className="input" value={f.merchant || ''} onChange={(e) => set({ merchant: e.target.value })} maxLength={Math.max(MERCHANT_MAX, (initial.merchant || '').length)} /></label>
          <label className="field"><span>Receipt number (optional)</span><input className="input" value={f.receiptNumber || ''} onChange={(e) => set({ receiptNumber: e.target.value })} maxLength={120} /></label>
          <label className="field"><span>Date</span><input type="date" className="input" value={f.date ? toInputDate(f.date) : ''} onChange={(e) => set({ date: fromInputDate(e.target.value) })} /></label>
          <label className="field"><span>Time (optional)</span><input type="time" className="input" value={f.time || ''} onChange={(e) => set({ time: e.target.value })} /></label>
          <label className="field"><span>Amount in US dollars</span><input className="input" inputMode="decimal" value={f.amount ?? ''} onChange={(e) => set({ amount: e.target.value })} placeholder="0.00" /></label>
        </div>
        {f.originalCurrency && f.originalCurrency !== 'USD' && (
          <p className="small" style={{ color: 'var(--gold-ink)' }}>The receipt is in {f.originalCurrency} ({f.originalAmount}). Enter the dollar amount from your card statement, so the report matches what you paid.</p>
        )}

        <div>
          <div className="small muted" style={{ marginBottom: 4 }}>Paid with</div>
          <div className="seg" role="group" aria-label="Paid with">
            {PAID_WITH.map((p) => (
              <button key={p.id} type="button" aria-pressed={paidWithId(f.paidWith) === p.id} onClick={() => set({ paidWith: p.id })}>{p.label}</button>
            ))}
          </div>
        </div>

        {perDiemMeal ? (
          <p className="small muted">This trip claims meals by per diem, so this receipt is kept for your records and isn't claimed.</p>
        ) : (
          <div>
            <div className="small muted" style={{ marginBottom: 4 }}>How much is for the business?</div>
            <div className="seg" role="group" aria-label="Business part" style={{ flexWrap: 'wrap' }}>
              <button type="button" aria-pressed={claim === 'all'} onClick={() => setClaim('all')}>All of it</button>
              <button type="button" aria-pressed={claim === 'part'} onClick={() => setClaim('part')}>Part</button>
              {f.category === 'lodging' && <button type="button" aria-pressed={claim === 'nights'} onClick={() => (f.nights?.length ? setClaim('nights') : splitNights())}>By night</button>}
              <button type="button" aria-pressed={claim === 'none'} onClick={() => setClaim('none')}>None, it's personal</button>
            </div>
            {claim === 'part' && (
              <label className="field" style={{ marginTop: 8 }}><span>Business amount ($)</span><input className="input" inputMode="decimal" value={f.business ?? ''} onChange={(e) => set({ business: e.target.value })} /></label>
            )}
            {claim === 'nights' && (
              <div className="card" style={{ marginTop: 8, padding: 10 }}>
                {f.nights.map((n, i) => (
                  <div key={i} className="row xnight">
                    <span className="grow small">{n.date ? dayName(n.date) : `Night ${i + 1}`}</span>
                    <input className="input" inputMode="decimal" aria-label={`Amount for night ${i + 1}`} value={n.amount ?? ''} onChange={(e) => setNight(i, { amount: e.target.value })} style={{ width: 100 }} />
                    <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={!!n.personal} onChange={(e) => setNight(i, { personal: e.target.checked })} style={{ width: 22, height: 22 }} />Personal</label>
                  </div>
                ))}
                <div className="row" style={{ marginTop: 6, gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="chip" onClick={() => set({ nights: [...f.nights, { date: null, amount: 0, personal: false }] })}>Add a night</button>
                  <button type="button" className="chip" onClick={splitNights}>Split evenly over the trip</button>
                  {(() => { const s = f.nights.reduce((a, n) => a + (Number(n.amount) || 0), 0); return Math.abs(s - (Number(f.amount) || 0)) > 0.05 ? <span className="tiny" style={{ color: 'var(--gold-ink)' }}>Nights add up to {fmtMoney(s)}, not {fmtMoney(f.amount)}</span> : null; })()}
                </div>
              </div>
            )}
            {claim !== 'all' && <p className="small" style={{ marginTop: 6 }}>Claimed: <strong>{fmtMoney(claimed)}</strong> · personal: {fmtMoney((Number(f.amount) || 0) - claimed)}</p>}
          </div>
        )}

        <label className="field"><span>Notes for the report</span>
          <textarea className="input" rows={3} value={f.notes || ''} onChange={(e) => set({ notes: e.target.value })} />
        </label>

        <div>
          <div className="small muted" style={{ marginBottom: 6 }}>Receipt</div>
          {f.emailId && <p className="small" style={{ marginBottom: 6 }}>From a forwarded email. The PDF report lists it; attach the email itself if your employer asks.</p>}
          <div className="xthumbs">
            {images.map((im) => (
              <div key={im.id} className="xthumb">
                {im.src ? <img src={im.src} alt="Receipt" /> : <span className="tiny muted">Loading…</span>}
                {im.fresh != null && <button type="button" className="icon-btn" aria-label="Remove unsaved photo" onClick={() => setNewImages((x) => x.filter((_, j) => j !== im.fresh))}>×</button>}
              </div>
            ))}
            <label className="xthumb add"><PlusIcon width="22" height="22" /><span className="tiny">Add photo</span><input ref={addRef} type="file" accept="image/*,.heic,.heif" className="sr-only" onChange={(e) => addPhoto(e.target.files?.[0])} /></label>
          </div>
          {(() => {
            const saved = images.filter((im) => im.fresh == null && im.src);
            return saved.map((im, i) => <DownloadPhoto key={im.id} src={im.src} label={saved.length > 1 ? `Download photo ${i + 1}` : 'Download photo'}
              name={`${f.merchant || 'receipt'}-${f.date ? toInputDate(f.date) : ''}${saved.length > 1 ? `-page-${i + 1}` : ''}`} onSaved={() => showToast('Downloading the photo. Look in your Downloads.')} />);
          })()}
        </div>

        {flags.length > 0 && <div className="xchips">{flags.map((x) => <span key={x.code} className={`chip ${x.level === 'warn' ? 'warn' : ''}`}>{x.label}</span>)}</div>}

        <button type="button" className="btn primary block" onClick={save} disabled={!ok || saving}>{saving ? 'Saving…' : initial.id ? 'Save changes' : 'Save expense'}</button>
        {!ok && <p className="tiny muted">A date and an amount are needed.</p>}
      </div>
    </Sheet>
  );
}

// Receipts forwarded to the app's inbox that look like a trip's (a hotel, airline or rideshare
// in the trip's window, a restaurant on a trip day, or a merchant already in the trip). Each
// waits here to be checked; nothing goes into a trip without a tap on Save.
// Pictures of an email's attachments for the report: PDF pages (a folio) and photos, at most 4.
async function attachmentPictures(files = []) {
  const out = [];
  for (const p of files) {
    if (out.length >= 4) break;
    try {
      if ((p.type || '').startsWith('image/')) { out.push(`data:${p.type};base64,${p.data}`); continue; }
      const bytes = Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0));
      const { images } = await readPdf(new File([bytes], p.name || 'receipt.pdf', { type: 'application/pdf' }), { maxPages: 4 - out.length });
      out.push(...images);
    } catch (e) { console.error(e); }
  }
  return out;
}

function TravelInbox({ tripId, onReview }) {
  const { ctx, expenseTrips, expenses, backend, showToast } = useApp();
  const [inbox, setInbox] = useState({ loading: false, items: [] });
  const scanning = useRef(false);
  const [reading, setReading] = useState('');
  const [sheet, setSheet] = useState(null);
  const hidden = notTravelIds();
  const [dismissOpen, setDismissOpen] = useState('');
  const [dismissing, setDismissing] = useState('');
  const [chosenTrips, setChosenTrips] = useState({});
  const [confirmed, setConfirmed] = useState({});
  const [savedNames, setSavedNames] = useState([]);
  const [namesText, setNamesText] = useState('');
  useEffect(() => {
    try {
      const names = JSON.parse(localStorage.getItem(`sla-travelers-${ctx?.user?.uid}`) || '[]');
      setSavedNames(Array.isArray(names) ? names : []);
      setNamesText(Array.isArray(names) ? names.join('\n') : '');
    } catch { setSavedNames([]); setNamesText(''); }
  }, [ctx?.user?.uid]);
  const allowedNames = [ctx?.user?.name, ...savedNames].filter(Boolean);
  function saveNames() {
    const names = [...new Set(namesText.split(/\n|,/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 2))].slice(0, 25);
    try { localStorage.setItem(`sla-travelers-${ctx?.user?.uid}`, JSON.stringify(names)); }
    catch { showToast('Could not save traveler names on this device.'); return; }
    setSavedNames(names);
    setNamesText(names.join('\n'));
    showToast('Traveler names saved on this device.');
  }

  // Forwarded receipts load when this section opens, so they show even if Google's permission
  // window reloads the app or never comes back.
  useEffect(() => { scan(false); }, [ctx?.user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  async function scan(manual = false) {
    // A tap on Scan still runs while the opening load is under way, so Google's window can open.
    const kind = manual ? 'manual' : 'auto';
    if (scanning.current === 'manual' || (scanning.current && !manual)) return;
    scanning.current = kind;
    setInbox((old) => ({ ...old, loading: true, error: '' }));
    try {
      if (!manual) {
        const data = await fetchInbox();
        setInbox((old) => ({ ...old, ...data, loading: scanning.current === 'manual', items: [...(data.items || []), ...old.items.filter((m) => m.gmail)] }));
        return;
      }
      // Gmail starts first, while the tap can still open Google's window. Forwarded receipts
      // show as soon as they arrive instead of waiting for Google to answer.
      const gmailRun = scanPersonalGmail(true).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));
      let forwarded = null;
      let fwdError = '';
      try {
        forwarded = await fetchInbox();
        setInbox((old) => ({ ...old, ...forwarded, loading: true, items: [...(forwarded.items || []), ...old.items.filter((m) => m.gmail)].filter(isExpenseCandidate) }));
      } catch (e) { fwdError = `Forwarded inbox: ${e.message || 'Scan failed.'}`; }
      const g = await gmailRun;
      const gmail = g.ok ? g.v : [];
      const errors = [fwdError, g.ok ? '' : `Gmail: ${g.e?.message || 'Scan failed.'}`].filter(Boolean);
      setInbox((old) => ({ ...old, ...(forwarded || {}), loading: false, error: errors.join(' '),
        items: [...(forwarded?.items || old.items.filter((m) => !m.gmail)), ...gmail].filter(isExpenseCandidate) }));
      showToast(errors.length ? 'One email source could not be scanned. See the message below.' : gmail.length || forwarded?.items?.length ? 'Email scan finished. Review travel receipts below.' : 'No new receipts found in either email source.', null, 6000);
    } catch (e) {
      if (manual || scanning.current !== 'manual') setInbox((old) => ({ ...old, loading: false, error: e.message }));
    } finally { if (scanning.current === kind) scanning.current = false; }
  }
  const mail = inbox.items || [];

  const matches = (mail || [])
    .filter((m) => m.routing !== 'not-travel' && !hidden.includes(m.id) && isExpenseCandidate(m))
    .map((m) => ({ m, owner: bookingOwner(m, allowedNames), ...matchTrip(m, expenseTrips, expenses), duplicates: possibleEmailDuplicates(m, expenses) }))
    .map((x) => ({ ...x, trip: x.trip || expenseTrips.find((t) => t.id === chosenTrips[x.m.id]) || (tripId ? expenseTrips.find((t) => t.id === tripId) : null) }))
    .filter((x) => (x.trip || x.m.gmail) && (!tripId || x.trip?.id === tripId) && !expenses.some((e) => e.emailId === x.m.id));
  const ownMatches = matches.filter((x) => x.owner.status !== 'other');
  const otherBookings = matches.filter((x) => x.owner.status === 'other');
  async function dismiss(m, reason) {
    setDismissing(m.id);
    try {
      if (m.gmail) { if (reason === 'not-travel') markNotTravel(m.id); else dismissGmail(m.id); }
      else await reviewInbox(m.id, 'dismiss', reason);
      setInbox((old) => ({ ...old, items: old.items.filter((x) => x.id !== m.id) }));
      setDismissOpen('');
      showToast(reason === 'not-travel' ? 'Moved back to Receipts' : reason === 'duplicate' ? 'Duplicate receipt dismissed' : 'Receipt dismissed', async () => {
        try {
          if (m.gmail) { if (reason === 'not-travel') unmarkNotTravel(m.id); else restoreGmail(m.id); }
          else await reviewInbox(m.id, 'restore');
          setInbox((old) => ({ ...old, items: [...old.items.filter((x) => x.id !== m.id), m] }));
          showToast('Receipt restored');
        } catch (e) { showToast(e.message || 'Could not restore the receipt.'); }
      }, 12000);
    } catch (e) { showToast(e.message || 'Could not dismiss the receipt.'); }
    finally { setDismissing(''); }
  }

  async function review({ m, trip }) {
    setReading(m.id);
    try {
      const full = await withAttachments(m);
      const read = await extractExpenseText(full, backend.getApp());
      const newImages = await attachmentPictures(full.pdfs);
      const draft = { ...read, tripId: trip.id, paidWith: 'personal', source: 'email', emailId: m.id,
        emailEvidence: { from: String(m.from || '').slice(0, 200), subject: String(m.subject || '').slice(0, 300),
          date: m.date || null, text: String(full.text || m.text || '').slice(0, 20000) },
        date: read.date || m.date || Date.now(), _trip: trip, ...(newImages.length ? { newImages } : {}) };
      if (onReview && trip.id === tripId) onReview({ ...draft, _trip: undefined }); else setSheet(draft);
    } catch (e) {
      console.error(e);
      showToast(aiErrorMessage(e, 'Email reading'));
    } finally { setReading(''); }
  }

  return (
    <>
      <div className="section-h"><h2>Emailed receipts for {tripId ? 'this trip' : 'your trips'}</h2><button type="button" className="btn" onClick={() => scan(true)} disabled={inbox.loading} aria-busy={inbox.loading}>{inbox.loading ? 'Scanning…' : 'Scan for travel receipts'}</button></div>
      <p className="tiny muted">{DEMO_MODE ? 'In this demo, the scan reads sample emails saved on this device.' : 'The travel scan checks forwarded receipts and up to 100 Gmail messages from the last year: flights, hotels, car rentals, rides, meals and registrations, including itineraries that never say receipt. Google will ask for read-only access. Your unread emails stay unread.'}</p>
      {!DEMO_MODE && <details className="email-how"><summary>Traveler names for booking matches</summary>
        <p className="tiny muted">Your sign-in name is included. Add full names of family travelers, including any name you use on bookings. Names stay on this device.</p>
        <textarea className="input" rows={3} value={namesText} onChange={(ev) => setNamesText(ev.target.value)} placeholder="One full name per line" aria-label="Other traveler names" />
        <button type="button" className="btn" onClick={saveNames}>Save traveler names</button>
      </details>}
      {inbox.error && <p role="alert" className="small">{inbox.error}</p>}
      {mail.length > 0 && !inbox.loading && <button type="button" className="btn" onClick={() => { setInbox({ loading: false, items: [] }); setChosenTrips({}); setConfirmed({}); showToast('Email matches cleared. Saved expenses are unchanged.'); }}>Clear email matches</button>}
      {!ownMatches.length && <p className="small muted">No travel receipts for you or your family waiting.</p>}
      <div className="list">
        {ownMatches.map(({ m, trip, why, duplicates, owner }) => (
          <div key={m.id} className="item email-item">
            <div className="grow" style={{ minWidth: 0 }}>
              <FitText className="name" lines={2}>{m.subject || '(no subject)'}</FitText>
              <div className="meta"><span>{String(m.from || '').replace(/<.*>/, '').trim()}</span>{m.date && <span>{fmtDate(m.date, { withYear: true })}</span>}{!tripId && trip && <span className="chip blue trip-chip" title={trip.name}>{trip.name}</span>}</div>
              {why && <div className="meta">{why}</div>}
              {owner.guests.length > 0 && <div className="small">Guest or traveler: {owner.guests.join(', ')}</div>}
              {owner.status === 'unknown' && <label className="small" style={{ display: 'block', marginTop: 6 }}><input type="checkbox" checked={!!confirmed[m.id]} onChange={(ev) => setConfirmed((old) => ({ ...old, [m.id]: ev.target.checked }))} /> I checked this booking and it is for me or my family</label>}
              {owner.status === 'unknown' && <details className="email-how"><summary>See email details</summary><p className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{String(m.text || '').slice(0, 6000)}</p></details>}
              {!trip && !tripId && <label className="field small" style={{ marginTop: 6 }}><span>Trip for this receipt</span>
                <select className="input" value={chosenTrips[m.id] || ''} onChange={(ev) => setChosenTrips((old) => ({ ...old, [m.id]: ev.target.value }))}>
                  <option value="">Choose a trip</option>
                  {expenseTrips.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>}
              {duplicates.length > 0 && <div className="small" style={{ marginTop: 4 }}>
                <span className="chip warn">Possible duplicate</span>
                {duplicates.map((e) => <div key={e.id} className="tiny muted">{e.merchant} · {e.date && fmtDate(e.date, { withYear: true })} · {fmtMoney(e.amount)} · {expenseTrips.find((t) => t.id === e.tripId)?.name || 'Existing expense'}</div>)}
              </div>}
            </div>
            <div className="row" style={{ gap: 6, flex: 'none' }}>
              <button type="button" className="btn primary" disabled={!trip || (owner.status === 'unknown' && !confirmed[m.id]) || !!reading || !!dismissing} onClick={() => review({ m, trip })}>{reading === m.id ? 'Reading…' : 'Include'}</button>
              <button type="button" className="btn ghost" disabled={!!reading || !!dismissing} aria-expanded={dismissOpen === m.id} onClick={() => setDismissOpen((id) => id === m.id ? '' : m.id)}>Dismiss ▾</button>
            </div>
            {dismissOpen === m.id && <div className="stack" role="group" aria-label="Dismissal reason" style={{ flex: '1 1 100%', gap: 6 }}>
              <button type="button" className="btn block" disabled={!!dismissing || !!reading} onClick={() => dismiss(m, 'duplicate')}>Duplicate receipt</button>
              <button type="button" className="btn block" disabled={!!dismissing || !!reading} onClick={() => dismiss(m, 'not-travel')}>Not a travel expense</button>
              <button type="button" className="btn block" disabled={!!dismissing || !!reading} onClick={() => dismiss(m, 'other')}>Other reason</button>
              <p className="tiny muted">Dismissed emails stop appearing in this app. Your original email and saved expenses stay unchanged.</p>
            </div>}
          </div>
        ))}
      </div>
      {otherBookings.length > 0 && <details className="email-how">
        <summary>{otherBookings.length} booking{otherBookings.length === 1 ? '' : 's'} for other guests</summary>
        <p className="tiny muted">These do not match your traveler names and cannot be added to your expense report.</p>
        {otherBookings.map(({ m, owner }) => <div key={m.id} className="item email-item">
          <div className="grow"><div className="name">{m.subject || 'Booking confirmation'}</div><div className="small">Guest or traveler: {owner.guests.join(', ')}</div>
            <details className="email-how"><summary>See email details</summary><p className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{String(m.text || '').slice(0, 6000)}</p></details>
          </div>
          <button type="button" className="btn ghost" disabled={!!dismissing} onClick={() => dismiss(m, 'other')}>Dismiss</button>
        </div>)}
      </details>}
      <p className="tiny muted" style={{ marginTop: 6 }}>Include to review and save. Dismiss a duplicate or other unwanted receipt, or choose Not a travel expense to send it to Receipts.</p>
      {sheet && <ExpenseSheet initial={sheet} trip={sheet._trip} all={expenses.filter((e) => e.tripId === sheet._trip.id)} onClose={() => setSheet(null)} onSaved={() => { setInbox((old) => ({ ...old, items: old.items.filter((m) => m.id !== sheet.emailId) })); setSheet(null); }} />}
    </>
  );
}

// Receipt photos load one by one and are kept for the session, so going back and forth
// between trips doesn't download them again.
const photoCache = new Map();
function usePhoto(id) {
  const { ctx } = useApp();
  const [src, setSrc] = useState(() => photoCache.get(id) || null);
  useEffect(() => {
    if (photoCache.has(id)) { setSrc(photoCache.get(id)); return undefined; }
    let live = true;
    getExpenseImage(ctx, id).then((d) => { if (d?.dataUrl) { photoCache.set(id, d.dataUrl); if (live) setSrc(d.dataUrl); } }).catch(() => {});
    return () => { live = false; };
  }, [id]);
  return src;
}

function ReceiptGallery({ expenses, onOpenExpense }) {
  const photos = tripPhotos(expenses);
  const emailed = expenses.filter((e) => e.emailId && !(e.imageIds || []).length).length;
  const [open, setOpen] = useState(null);
  if (!photos.length && !emailed) return null;
  const current = open && photos.find((p) => p.id === open);
  return (
    <>
      <div className="section-h"><h2>Receipt photos</h2><span className="small muted">{photos.length}</span></div>
      {photos.length > 0 && (
        <div className="xgallery">
          {photos.map((p) => <GalleryTile key={p.id} p={p} onOpen={() => setOpen(p.id)} />)}
        </div>
      )}
      {emailed > 0 && <p className="tiny muted" style={{ marginTop: 6 }}>{emailed} emailed receipt{emailed === 1 ? ' is' : 's are'} listed in the report without a photo.</p>}
      {current && <PhotoViewer p={current} onClose={() => setOpen(null)} onOpenExpense={() => { setOpen(null); onOpenExpense(current.e); }} />}
    </>
  );
}

function GalleryTile({ p, onOpen }) {
  const src = usePhoto(p.id);
  return (
    <button type="button" className="xtile" onClick={onOpen} aria-label={`Open receipt: ${p.caption}`}>
      <span className="xtile-img">{src ? <img src={src} alt="" loading="lazy" /> : <span className="tiny muted">Loading…</span>}</span>
      <span className="xtile-cap">{p.caption}</span>
      <span className="tiny muted">{p.e.date ? fmtDate(p.e.date) : ''}</span>
    </button>
  );
}

function PhotoViewer({ p, onClose, onOpenExpense }) {
  const { ctx, showToast } = useApp();
  const src = usePhoto(p.id);
  const typed = p.e.captions?.[p.id] || '';
  const auto = autoCaption(p.e, (p.e.imageIds || []).indexOf(p.id), (p.e.imageIds || []).length);
  const [text, setText] = useState(typed || auto);
  const [saving, setSaving] = useState(false);
  async function save(value) {
    setSaving(true);
    try {
      await setPhotoCaption(ctx, p.e, p.id, value === auto ? '' : value);
      showToast('Caption saved');
    } catch (e) { console.error(e); showToast(saveErrorMessage(e)); }
    setSaving(false);
  }
  return (
    <Sheet title="Receipt" onClose={onClose} wide>
      <div className="xviewer">{src ? <img src={src} alt={text} /> : <p className="muted">Loading the photo…</p>}</div>
      <DownloadPhoto src={src} name={`${p.e.merchant || 'receipt'}-${p.e.date ? toInputDate(p.e.date) : ''}`} onSaved={() => showToast('Downloading the photo. Look in your Downloads.')} />
      <label className="field" style={{ marginTop: 12 }}>
        <span>Caption</span>
        <input className="input" value={text} maxLength={140} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save(text)} />
      </label>
      <p className="tiny muted" style={{ marginTop: 4 }}>{typed ? 'You wrote this caption.' : 'Written from what the receipt says. It changes if you edit the expense, until you type your own.'}</p>
      <div className="drop-actions" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
        <button type="button" className="btn primary" disabled={saving || text.trim() === (typed || auto)} onClick={() => save(text)}>Save caption</button>
        {typed && <button type="button" className="btn ghost" disabled={saving} onClick={() => { setText(auto); save(''); }}>Use the automatic caption</button>}
        <button type="button" className="btn" onClick={onOpenExpense}>Open the expense</button>
      </div>
    </Sheet>
  );
}

const safeName = (n) => (String(n || '').replace(/[^\w ,.-]+/g, '').trim() || 'Trip');
const saveFile = (file) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};

// Makes the PDF and Excel files, then hands them to the phone's share sheet (Mail, Gmail,
// Outlook, Messages, WhatsApp, Drive, AirDrop and the rest), or downloads them. The files are
// made first and shared on a second tap, because browsers only open the share sheet straight
// after a tap and a report with many receipts takes a few seconds to build.
function SendReport({ trip, expenses, totals }) {
  const { ctx, user, showToast } = useApp();
  const [files, setFiles] = useState(null);
  const [busy, setBusy] = useState('');
  const [mailed, setMailed] = useState(false);
  const stamp = `${trip.updatedAt || 0}:${expenses.map((e) => `${e.id}.${e.updatedAt || 0}`).join(',')}`;
  const ready = files && files.stamp === stamp;
  const canShareFiles = (list) => { try { return !!navigator.canShare?.({ files: list }); } catch { return false; } };

  async function prepare() {
    setBusy('Making the PDF…'); setMailed(false);
    try {
      const base = `${safeName(trip.name)} expense report`;
      const pdfBlob = await buildReportPdf({
        trip, expenses, userName: user?.name || '', onProgress: setBusy,
        loadPhoto: async (id) => (await getExpenseImage(ctx, id))?.dataUrl,
      });
      const pdf = new File([pdfBlob], `${base}.pdf`, { type: 'application/pdf' });
      const xlsx = new File([xlsxBytes(expenseWorkbook(trip, expenses, user?.name || ''))], `${base}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      setFiles({ pdf, xlsx, stamp });
    } catch (e) {
      console.error(e);
      showToast("Couldn't make the report. Try again, and if it keeps failing, use the Excel file.", null, 8000);
    }
    setBusy('');
  }

  const subject = `Expense report: ${trip.name} (${fmtRange(trip.startDate, trip.endDate)})`;
  const body = `${trip.reportFor ? `Attached is the expense report for ${trip.reportFor}, covering ${trip.name}` : `Attached is my expense report for ${trip.name}`}, ${trip.location}, ${fmtRange(trip.startDate, trip.endDate)}.\n\nTotal claimed: ${fmtMoney(totals.business + totals.perDiem)}\n${trip.paidAt ? 'Reimbursement claim' : trip.reportFor ? `Owed to ${trip.reportFor}` : 'Owed to me'}: ${fmtMoney(totals.owedToYou)}${trip.paidAt ? `\nPayment recorded: ${fmtMoney(trip.paidAmount)} on ${fmtDate(trip.paidAt, { withYear: true })}${reportPaymentStatus(trip, totals) === 'review' ? ' (review needed: the claim has changed)' : ''}` : ''}\n\nThe PDF has every expense and receipt; the Excel file has the same lines.`;

  async function share() {
    const both = [files.pdf, files.xlsx];
    const list = canShareFiles(both) ? both : [files.pdf];
    try {
      await navigator.share({ files: list, title: subject, text: body });
    } catch (e) {
      if (e?.name === 'AbortError') return;
      console.error(e);
      showToast("Your phone didn't open the share menu. Use Download or Email instead.", null, 8000);
    }
  }

  function email() {
    saveFile(files.pdf);
    setTimeout(() => saveFile(files.xlsx), 400);
    setMailed(true);
    setTimeout(() => { window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`; }, 900);
  }

  const shareable = ready && canShareFiles([files.pdf]);
  return (
    <>
      <div className="section-h"><h2>Submission</h2></div>
      <div className="card stack">
        <p className="small">The PDF has the summary, every expense with your notes, and each receipt photo with its caption. The Excel file has the same lines with totals that add up as you edit.</p>
        {!ready ? (
          <button type="button" className="btn primary block" onClick={prepare} disabled={!expenses.length || !!busy}>
            {busy || 'Generate report'}
          </button>
        ) : (
          <>
            <p className="small" style={{ fontWeight: 600 }}>Ready: {files.pdf.name.replace(/\.pdf$/, '')}, PDF ({Math.max(1, Math.round(files.pdf.size / 1024))} KB) and Excel.</p>
            <div className="drop-actions" style={{ justifyContent: 'flex-start' }}>
              {shareable && <button type="button" className="btn primary" onClick={share}>Share or email</button>}
              {!shareable && <button type="button" className="btn primary" onClick={email}>Email</button>}
              <button type="button" className="btn" onClick={() => saveFile(files.pdf)}><DownloadIcon width="20" height="20" /> PDF</button>
              <button type="button" className="btn" onClick={() => saveFile(files.xlsx)}><DownloadIcon width="20" height="20" /> Excel</button>
              <button type="button" className="btn ghost" onClick={() => saveFile(new File([expensesCSV(trip, expenses, user?.name || '')], files.pdf.name.replace(/\.pdf$/, '.csv'), { type: 'text/csv' }))}>CSV</button>
              {shareable && <button type="button" className="btn ghost" onClick={email}>Email draft</button>}
            </div>
            <p className="tiny muted">
              {shareable
                ? 'Share or email opens your phone’s share menu with both files attached: Mail, Gmail, Outlook, Messages, WhatsApp, Drive and the rest.'
                : 'This browser can’t attach files for you. Email saves both files and opens a draft in your mail app; attach the two files from your Downloads.'}
            </p>
            {mailed && <p className="small" style={{ color: 'var(--gold-ink)', fontWeight: 600 }}>Both files are in your Downloads. Attach them to the email draft before you send it.</p>}
          </>
        )}
        <label className="row small" style={{ gap: 8 }}>
          <input type="checkbox" checked={trip.status === 'submitted'} style={{ width: 22, height: 22 }}
            onChange={async (ev) => {
              const archived = ev.target.checked;
              try {
                const undo = await archiveExpenseTrips(ctx, [trip], archived);
                showToast(archived ? 'Trip moved to Past trips' : 'Trip moved to Active trips', async () => {
                  try { await undo(); showToast('Trip status restored'); }
                  catch (e) { showToast(saveErrorMessage(e, 'restore the trip status')); }
                }, 12000);
              } catch (e) { showToast(saveErrorMessage(e, 'update the trip status')); }
            }} />
          Archive the trip
        </label>
      </div>
    </>
  );
}
