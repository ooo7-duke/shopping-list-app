import { useState } from 'react';
import { APP_URL, OLD_HOST } from '../lib/config.js';

// Shown only on the old netlify.app address once the app has moved. Lists live in the cloud and
// come along; anything kept only on this phone (saved family numbers, filters) does not.
const KEY = 'sla-moved-later';
const host = new URL(APP_URL).hostname;

export default function MovedBanner() {
  const onOld = typeof location !== 'undefined' && (location.hostname === OLD_HOST || new URLSearchParams(location.search).has('moved'));
  const [hidden, setHidden] = useState(() => { try { return Number(localStorage.getItem(KEY) || 0) > Date.now(); } catch { return false; } });
  if (!onOld || hidden) return null;
  const later = () => { try { localStorage.setItem(KEY, String(Date.now() + 7 * 864e5)); } catch { /* storage blocked */ } setHidden(true); };
  return (
    <section className="card moved-banner" role="status" aria-label="The app has a new address">
      <strong>The app has a new address</strong>
      <p className="small" style={{ margin: '4px 0 0' }}>Open {host}, sign in, and add it to your home screen. Your lists come with you. Family numbers saved on this phone need to be added again there.</p>
      <div className="drop-actions" style={{ justifyContent: 'flex-start', marginTop: 10 }}>
        <a className="btn primary" href={APP_URL} style={{ textDecoration: 'none' }}>Open the new address</a>
        <button type="button" className="btn ghost" onClick={later}>Not now</button>
      </div>
    </section>
  );
}
