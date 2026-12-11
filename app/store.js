// Local storage and the endpoint call.
// Phase 1: the cached passcode and a single POST helper. The event store and
// sync queue arrive in later phases.

// The Apps Script /exec URL of the ONE long-lived deployment. Never create a
// second deployment: a new one mints a new URL and the app would silently
// sync nothing. Update the existing deployment instead:
//   clasp update-deployment AKfycbyRkoSKt1Px6Ka7XwQ4cuJvjgUjh_M9KcvpyqxmbZBrA083B6COwJ0icPJcakWEcZZf -V <n> -d "..."
export const API_URL = 'https://script.google.com/macros/s/AKfycbyRkoSKt1Px6Ka7XwQ4cuJvjgUjh_M9KcvpyqxmbZBrA083B6COwJ0icPJcakWEcZZf/exec';

const PASSCODE_KEY = 'anchor.passcode';

// localStorage can throw (private browsing, storage pressure). Every call is wrapped.
export function getPasscode() {
  try {
    return localStorage.getItem(PASSCODE_KEY) || '';
  } catch (err) {
    console.error('localStorage read failed', err);
    return '';
  }
}

export function setPasscode(passcode) {
  try {
    localStorage.setItem(PASSCODE_KEY, passcode);
    return true;
  } catch (err) {
    console.error('localStorage write failed', err);
    return false;
  }
}

export function clearPasscode() {
  try {
    localStorage.removeItem(PASSCODE_KEY);
  } catch (err) {
    console.error('localStorage remove failed', err);
  }
}

// POST to the endpoint. Content-Type MUST be text/plain and there must be NO
// other headers: anything else triggers a CORS preflight that Apps Script
// cannot answer. Resolves to the parsed JSON; rejects on network or parse failure.
export async function callApi(op, payload = {}) {
  const body = JSON.stringify({ ...payload, op, passcode: payload.passcode ?? getPasscode() });
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
    redirect: 'follow',
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    // Usually means the deployment is not "Anyone" access, or not authorised yet,
    // and Google returned an HTML page instead of our JSON.
    throw new Error(`The server did not return JSON (HTTP ${res.status}).`);
  }
}
