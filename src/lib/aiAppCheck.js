// Keep the real Firebase attestation instance for AI calls. No debug token,
// alternate provider, or enforcement bypass is used by this recovery path.
const instances = new WeakMap();

export function registerAiAppCheck(app, appCheck) {
  instances.set(app, appCheck);
}

/** A cached token is reused by Firebase; only an explicit rejected token forces refresh. */
export async function verifyAiAppCheck(app, forceRefresh = false, readToken) {
  const instance = app && instances.get(app);
  if (!instance) {
    throw Object.assign(new Error('Firebase App Check is not configured for this app.'), { code: 'app-check/not-configured' });
  }
  const getToken = readToken || (await import('firebase/app-check')).getToken;
  const result = await getToken(instance, forceRefresh);
  if (!result?.token) {
    throw Object.assign(new Error('Firebase App Check did not return a verification token.'), { code: 'app-check/token-unavailable' });
  }
  // Never return, persist or log the token; the Firebase AI SDK attaches it itself.
}
