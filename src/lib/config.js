const env = import.meta.env || {};

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

export const RECAPTCHA_SITE_KEY = env.VITE_RECAPTCHA_SITE_KEY || '';
export const GEMINI_MODEL = env.VITE_GEMINI_MODEL || 'gemini-3.8-flash';
// Tried when the main model stays busy or is retired.
export const GEMINI_FALLBACK_MODEL = env.VITE_GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite';
export const APP_NAME = env.VITE_APP_NAME || 'Shopping List';

// The app's public address. Links the app sends to people (Share the app, invitations, the
// list sent by text) use it, so they keep working whichever address the sender opened.
export const APP_URL = 'https://shopping.loye10ventures.com';
export const OLD_HOST = 'loye10-shopping-list.netlify.app';
// The preview and local copies share their own address so test links stay on the test copy.
export const shareLink = () => {
  if (typeof location === 'undefined') return APP_URL;
  const h = location.hostname;
  return h === OLD_HOST || h === new URL(APP_URL).hostname ? APP_URL : location.origin;
};

// With no Firebase keys (or ?demo in the URL) the app runs on this device only,
// with sample data. That lets the preview branch be reviewed before Firebase exists.
export const DEMO_MODE =
  !firebaseConfig.apiKey ||
  (typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo'));

// Everyone with access is trusted: there is no approval step. Owners also manage people.
// 'requester' is kept only so members invited under the old role keep full access.
export const ROLES = {
  owner: { label: 'Owner', can: ['edit', 'spend', 'members'] },
  editor: { label: 'Editor', can: ['edit', 'spend'] },
  requester: { label: 'Editor', can: ['edit', 'spend'], legacy: true },
};

export const can = (role, action) => !!ROLES[role]?.can.includes(action);
