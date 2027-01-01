import { describe, expect, it, vi, beforeEach } from 'vitest';
import { registerAiAppCheck, verifyAiAppCheck } from './aiAppCheck.js';
import { withRetry, isAppCheckRejection } from './ai.js';
import { takeAiRead } from './aiCap.js';
import { aiErrorMessage } from './errors.js';

vi.mock('./config.js', () => ({ DEMO_MODE: false, GEMINI_MODEL: 'main', GEMINI_FALLBACK_MODEL: 'backup' }));
const mocks = vi.hoisted(() => ({ getToken: vi.fn(), getAuth: vi.fn(), runTransaction: vi.fn() }));
vi.mock('firebase/app-check', () => ({ getToken: mocks.getToken }));
vi.mock('firebase/auth', () => ({ getAuth: mocks.getAuth }));
vi.mock('firebase/firestore', () => ({ getFirestore: vi.fn(), doc: vi.fn(), runTransaction: mocks.runTransaction, serverTimestamp: vi.fn() }));
const denied = Object.assign(new Error('AI: [401 ] Firebase App Check token is invalid.'), { customErrorData: { status: 401 } });
const authDenied = Object.assign(new Error('AI: [401 ] Sign-in required.'), { customErrorData: { status: 401 } });
const options = { models: ['main', 'backup'], sleep: async () => {} };

describe('genuine App Check readiness', () => {
  beforeEach(() => vi.clearAllMocks());
  it('requires the same registered security instance and never returns the token', async () => {
    const app = {}, instance = {}, token = vi.fn().mockResolvedValue({ token: 'never returned' });
    registerAiAppCheck(app, instance);
    expect(await verifyAiAppCheck(app, false, token)).toBeUndefined();
    expect(token).toHaveBeenCalledWith(instance, false);
    await verifyAiAppCheck(app, true, token);
    expect(token).toHaveBeenLastCalledWith(instance, true);
  });
  it('fails closed when not initialized or no token is issued', async () => {
    const app = {}, token = vi.fn().mockResolvedValue({});
    await expect(verifyAiAppCheck(app, false, token)).rejects.toMatchObject({code:'app-check/not-configured'});
    expect(token).not.toHaveBeenCalled();
    registerAiAppCheck(app, {});
    await expect(verifyAiAppCheck(app, false, token)).rejects.toMatchObject({code:'app-check/token-unavailable'});
  });
  it('does not debit the AI allowance when App Check preflight fails', async () => {
    const app = {};
    registerAiAppCheck(app, {});
    mocks.getToken.mockRejectedValueOnce(denied);
    await expect(takeAiRead(app)).rejects.toBe(denied);
    expect(mocks.getAuth).not.toHaveBeenCalled();
    expect(mocks.runTransaction).not.toHaveBeenCalled();
  });
  it('allows exactly one quota reservation after successful preflight', async () => {
    const app = {};
    registerAiAppCheck(app, {});
    mocks.getToken.mockResolvedValueOnce({ token:'verified' });
    mocks.getAuth.mockReturnValueOnce({currentUser:{uid:'mock-user'}});
    mocks.runTransaction.mockResolvedValueOnce(undefined);
    await takeAiRead(app);
    expect(mocks.runTransaction).toHaveBeenCalledTimes(1);
  });
});

describe('recover an explicit rejected App Check token', () => {
  it('refreshes once and retries on the same model', async () => {
    const call = vi.fn().mockRejectedValueOnce(denied).mockResolvedValueOnce('receipt'), refresh = vi.fn().mockResolvedValue(undefined);
    await expect(withRetry(call,{...options,refreshAppCheck:refresh})).resolves.toBe('receipt');
    expect(call.mock.calls).toEqual([['main'],['main']]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('fails after one further rejection, without switching models or looping', async () => {
    const call = vi.fn().mockRejectedValue(denied), refresh = vi.fn().mockResolvedValue(undefined);
    await expect(withRetry(call,{...options,refreshAppCheck:refresh})).rejects.toBe(denied);
    expect(call.mock.calls).toEqual([['main'],['main']]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('does not replay when verification cannot be refreshed', async () => {
    const call = vi.fn().mockRejectedValue(denied), failure = new Error('attestation rejected'), refresh = vi.fn().mockRejectedValue(failure);
    await expect(withRetry(call,{...options,refreshAppCheck:refresh})).rejects.toBe(failure);
    expect(call).toHaveBeenCalledTimes(1);
  });
  it('distinguishes ordinary authorization from explicit App Check rejection', async () => {
    const call = vi.fn().mockRejectedValue(authDenied), refresh = vi.fn();
    expect(isAppCheckRejection(authDenied)).toBe(false);
    expect(aiErrorMessage(authDenied)).not.toContain('App Check');
    expect(aiErrorMessage(denied)).toContain('Your receipt photos are still here.');
    expect(aiErrorMessage(denied, 'Photo reading')).not.toContain('receipt photos');
    await expect(withRetry(call,{...options,refreshAppCheck:refresh})).rejects.toBe(authDenied);
    expect(call).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });
});
