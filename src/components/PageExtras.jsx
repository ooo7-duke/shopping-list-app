import { useEffect, useRef, useState } from 'react';
import { currentQuota, onQuota, hasPriceProvider } from '../lib/prices.js';
import { DEMO_MODE } from '../lib/config.js';
import { useApp } from '../AppContext.jsx';
import { LOOKS } from '../lib/looks.js';
import { GUIDE_PATH } from '../lib/appShare.js';
import { fmtRenewalDate } from '../lib/format.js';

const HOUSEHOLD_LIMIT = 150;

// The household's price lookups this month, small and faint at the very bottom of the page.
export function LookupMeter() {
  const [quota, setQuota] = useState(currentQuota());
  useEffect(() => onQuota(setQuota), []);
  if (DEMO_MODE) return <p className="lookup-meter">0 of {HOUSEHOLD_LIMIT} lookups this month</p>;
  if (!hasPriceProvider() || !quota || quota.used == null) return null;
  return (
    <p className="lookup-meter">
      {quota.used} of {quota.total} lookups this month{quota.paused ? ' · paused for everyone' : ''}{fmtRenewalDate(quota.renews) ? ` · Resets ${fmtRenewalDate(quota.renews)}` : ''}
    </p>
  );
}

// The copyright line at the very bottom of every page and of the sign-in screen.
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>© {new Date().getFullYear()} Loye 10 Ventures</p>
      <p><a href={GUIDE_PATH} target="_blank" rel="noopener noreferrer">User and installation guide (PDF)</a></p>
      <p>All rights reserved.</p>
    </footer>
  );
}

function toTop() {
  const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
}

// A see-through caret at the bottom center that floats in once a page has been scrolled, and returns to the top.
// It steps out of the way whenever a button, link or field scrolls underneath it, so it never covers one.
const CONTROL = 'button, a[href], input, select, textarea, label, summary, [role="button"], [role="radio"], [role="checkbox"], [role="switch"]';
export function BackToTop() {
  const ref = useRef(null);
  const [show, setShow] = useState(false);
  const [clear, setClear] = useState(true);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setShow(window.scrollY > Math.max(300, window.innerHeight * 0.5));
      const el = ref.current;
      if (!el || !document.elementsFromPoint) return;
      const r = el.getBoundingClientRect();
      const pts = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85], [0.5, 0.05], [0.5, 0.95]];
      const covers = pts.some(([fx, fy]) => document.elementsFromPoint(r.left + r.width * fx, r.top + r.height * fy)
        .some((n) => !el.contains(n) && n.closest?.(CONTROL) && !n.closest('.to-top')));
      setClear(!covers);
    };
    const on = () => { if (!frame) frame = requestAnimationFrame(check); };
    on();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(on) : null;
    ro?.observe(document.body);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', on); window.removeEventListener('resize', on); ro?.disconnect(); };
  }, []);
  const hidden = !show || !clear;
  return (
    <button ref={ref} type="button" className={`to-top${hidden ? ' is-hidden' : ''}`} aria-label="Back to top" onClick={toTop}
      tabIndex={hidden ? -1 : 0} aria-hidden={hidden ? 'true' : undefined}>
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 15l7-7 7 7" /></svg>
    </button>
  );
}

// Five color looks at the very bottom of every page, well below the page's own content. The pick is saved for this person only.
export function LookPicker() {
  const { look, setLook, showToast } = useApp();
  return (
    <section className="look-picker" aria-labelledby="look-h">
      <h2 id="look-h">Customize your Shopping List App look</h2>
      <div className="looks" role="radiogroup" aria-labelledby="look-h">
        {LOOKS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={look === l.id} className="look" onClick={() => { setLook(l.id); showToast(`Look changed to ${l.name}`); }}
            style={{ background: l.vars.cream, borderColor: look === l.id ? l.vars.bb : l.vars.line, color: l.vars['bb-ink'] }}>
            <span className="look-dots" aria-hidden="true">
              <i style={{ background: l.vars.bb }} /><i style={{ background: l.vars.gold }} /><i style={{ background: l.vars.card, borderColor: l.vars.line }} />
            </span>
            <span className="look-name">{l.name}</span>
            {look === l.id && <span className="look-on" style={{ color: l.vars.bb }}>In use</span>}
          </button>
        ))}
      </div>
    </section>
  );
}
