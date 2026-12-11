// The phone's copy of the register, and syncing it with the Sheet.
//
// Everything lives in ONE localStorage key as one JSON blob, read, changed and
// written back whole, so a save can never half-happen. Every localStorage call
// is wrapped: it can throw (private browsing, storage pressure), and a throw
// must never lose what she just typed.
//
// Saves are local and instant. sync() talks to the endpoint in the background.

import { isTmpId, placeFromLink, isCoords } from './format.js';

// The Apps Script /exec URL of the ONE long-lived deployment. Never create a
// second deployment: a new one mints a new URL and the app would silently
// sync nothing. Update the existing deployment instead:
//   clasp update-deployment AKfycbyRkoSKt1Px6Ka7XwQ4cuJvjgUjh_M9KcvpyqxmbZBrA083B6COwJ0icPJcakWEcZZf -V <n> -d "..."
export const API_URL = 'https://script.google.com/macros/s/AKfycbyRkoSKt1Px6Ka7XwQ4cuJvjgUjh_M9KcvpyqxmbZBrA083B6COwJ0icPJcakWEcZZf/exec';

const PASSCODE_KEY = 'anchor.passcode';
const ROLE_KEY = 'anchor.role';
const STORE_KEY = 'anchor.store.v1';
const HOME_KEY = 'anchor.home';
const HOME_LINK_KEY = 'anchor.homeLink';
// { mapLink: "lat,lng" | "" } learned from the endpoint. v2: v1 could hold a
// wrong spot read from a Maps page body; renaming the key drops all of it.
const GEO_KEY = 'anchor.geo3'; // v3: links without coordinates now give their address text
const OLD_GEO_KEYS = ['anchor.geo', 'anchor.geo2'];

// ---------- session ----------

function readKey(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch (err) {
    console.error('localStorage read failed', err);
    return '';
  }
}

function writeKey(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    console.error('localStorage write failed', err);
    return false;
  }
}

export const getPasscode = () => readKey(PASSCODE_KEY);
export const getRole = () => readKey(ROLE_KEY);

export function setSession(passcode, role) {
  return writeKey(PASSCODE_KEY, passcode) && writeKey(ROLE_KEY, role);
}

/** Signs this device out. Unsynced changes are kept: the next passcode pushes them. */
// Home for "Route from home": an address and an optional Google Maps link
// (the link wins: it is the exact spot). Kept on this phone only, not in the
// sheet, and kept on sign-out: it belongs to whoever holds the phone.
export const getHome = () => readKey(HOME_KEY);
export const getHomeLink = () => readKey(HOME_LINK_KEY);
export function setHome(address, link = '') {
  const pairs = [[HOME_KEY, String(address || '').trim()], [HOME_LINK_KEY, String(link || '').trim()]];
  try {
    for (const [k, v] of pairs) {
      if (v) localStorage.setItem(k, v);
      else localStorage.removeItem(k);
    }
    return true;
  } catch (err) {
    console.error('Could not save home address', err);
    return false;
  }
}

// ---------- map links -> exact places ----------

function geoCache() {
  try {
    for (const k of OLD_GEO_KEYS) localStorage.removeItem(k);
    return JSON.parse(readKey(GEO_KEY) || '{}');
  } catch (err) {
    return {};
  }
}

/**
 * The routable place behind a map link: coordinates read from the link itself,
 * or what the endpoint found by following a share link. '' if not known yet.
 */
export function placeForLink(link) {
  if (!link) return '';
  return placeFromLink(link) || geoCache()[link] || '';
}

/** 'pin' (exact spot known), 'pending' (not checked yet) or 'none' (link has no exact spot). */
export function linkStatus(link) {
  if (!link) return 'none';
  if (placeForLink(link)) return 'pin';
  return link in geoCache() ? 'none' : 'pending';
}

/** Map links whose exact spot is not known yet (share links, mostly). */
function unresolvedLinks() {
  const cache = geoCache();
  const links = [getHomeLink(), ...Object.values(state.days).map((d) => d.map_link), ...(state.venues || []).map((v) => v.map_link)]
    .filter((l) => l && /^https?:\/\//i.test(l) && !(l in cache) && !placeFromLink(l));
  return [...new Set(links)].slice(0, 30);
}

/** Best effort, after a sync: asks the endpoint to read share links. */
async function resolveLinks() {
  const urls = unresolvedLinks();
  if (!urls.length) return;
  try {
    const res = await callApi('resolve', { urls });
    if (!res.ok || !res.places) return;
    const cache = { ...geoCache(), ...res.places };
    const keys = Object.keys(cache);
    const trimmed = Object.fromEntries(keys.slice(Math.max(0, keys.length - 300)).map((k) => [k, cache[k]]));
    writeKey(GEO_KEY, JSON.stringify(trimmed));
    emit({});
  } catch (err) {
    console.warn('Could not read map links', err);
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(PASSCODE_KEY);
    localStorage.removeItem(ROLE_KEY);
  } catch (err) {
    console.error('localStorage remove failed', err);
  }
}

// ---------- the store ----------

function emptyState() {
  return { events: {}, days: {}, contacts: {}, venues: [], venueEdits: [], deleted: [], aliases: {}, syncedAt: null };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? Object.assign(emptyState(), JSON.parse(raw)) : emptyState();
  } catch (err) {
    console.error('Could not read the local register', err);
    return emptyState();
  }
}

let state = loadState();

/** Writes the whole next state. Only adopts it if the write succeeded. */
function commit(next) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch (err) {
    console.error('Could not save the local register', err);
    return false;
  }
  state = next;
  return true;
}

const clone = (x) => JSON.parse(JSON.stringify(x));

function randomHex8() {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
export const newShortId = randomHex8;

/** Resolves a tmp- id that has since been numbered. */
function resolveId(id) {
  return state.aliases[id] || id;
}

// ---------- reads ----------

export function listEvents() {
  return Object.values(state.events);
}

export function getEvent(id) {
  return state.events[resolveId(id)] || null;
}

export function daysFor(eventId) {
  const id = resolveId(eventId);
  return Object.values(state.days)
    .filter((d) => d.event_id === id)
    .sort((a, b) => (a.date + (a.start_time || '')).localeCompare(b.date + (b.start_time || '')));
}

/**
 * What to call a booking, which has no name of its own: its parts' names
 * ("Haldi 1 + Sangeet 1"), else the client, else the company.
 */
export function titleFor(e) {
  if (!e) return 'Event';
  const names = [...new Set(daysFor(e.event_id).map((d) => String(d.day_name || '').trim()).filter(Boolean))];
  if (names.length) return names.length > 3 ? `${names.slice(0, 3).join(' + ')} +${names.length - 3}` : names.join(' + ');
  return e.client_name || e.organizer || e.event_name || 'Event';
}

export function listContacts() {
  return Object.values(state.contacts).sort((a, b) => a.name.localeCompare(b.name));
}

export function getContact(id) {
  return state.contacts[id] || null;
}

/** Last 10 digits: "+91 98765 43210" and "098765 43210" are the same phone. */
export const phoneKey = (p) => String(p || '').replace(/\D/g, '').slice(-10);

export function findContactByPhone(phone) {
  const k = phoneKey(phone);
  if (k.length < 6) return null;
  return listContacts().find((c) => phoneKey(c.phone) === k) || null;
}

/**
 * Venues for the form's search: [{ name, link }], A to Z. The sheet's Venues
 * tab plus any venue typed into an event. A link from the Venues tab (checked
 * by hand) wins over one typed into an event.
 */
export function listVenues() {
  const seen = new Map();
  const add = (raw, link, wins) => {
    const name = String(raw || '').trim();
    if (!name) return;
    const prev = seen.get(name.toLowerCase());
    if (!prev) seen.set(name.toLowerCase(), { name, link: link || '' });
    else if (link && (wins || !prev.link)) prev.link = link;
  };
  for (const d of Object.values(state.days)) add(d.location, d.map_link, false);
  for (const v of state.venues || []) add(v.venue, v.map_link, true);
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** Event companies used before, newest first: [{ name, phone }]. */
export function listCompanies() {
  const seen = new Map();
  const events = listEvents().slice().sort((a, b) => String(b.first_date).localeCompare(String(a.first_date)));
  for (const e of events) {
    const name = String(e.organizer || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const contact = e.organizer_contact_id ? getContact(e.organizer_contact_id) : null;
    const phone = e.organizer_phone || (contact && contact.phone) || '';
    const prev = seen.get(key);
    if (!prev) seen.set(key, { name, phone });
    else if (!prev.phone && phone) prev.phone = phone;
  }
  for (const c of listContacts()) {
    const name = String(c.company || '').trim();
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), { name, phone: c.phone || '' });
  }
  return [...seen.values()];
}

export function eventIdExists(id) {
  return Boolean(state.events[id]);
}

export function pendingCount() {
  const dirty = (o) => Object.values(o).filter((x) => x._dirty).length;
  return dirty(state.events) + dirty(state.contacts) + state.deleted.length + (state.venueEdits || []).length;
}

// ---------- venues (the sheet's Venues tab) ----------

const venueKey = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Applies one Venues-page edit to a venues array (same rule as the server). */
function applyVenueEdit(list, edit) {
  const out = list.slice();
  let i = edit.was ? out.findIndex((v) => venueKey(v.venue) === venueKey(edit.was)) : -1;
  if (i < 0) i = out.findIndex((v) => venueKey(v.venue) === venueKey(edit.venue));
  const row = { venue: edit.venue, map_link: edit.map_link || '', notes: edit.notes || '' };
  if (i < 0) out.push(row); else out[i] = row;
  return out;
}

/** The sheet's venues, A to Z: [{ venue, map_link, notes }]. */
export function listSheetVenues() {
  return (state.venues || []).slice().sort((a, b) => a.venue.localeCompare(b.venue, undefined, { sensitivity: 'base' }));
}

export function getVenue(name) {
  return (state.venues || []).find((v) => venueKey(v.venue) === venueKey(name)) || null;
}

/** Parts held at a venue (by name), newest first. */
export function daysAtVenue(name) {
  return Object.values(state.days).filter((d) => venueKey(d.location) === venueKey(name))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/** Saves a venue (new, edited or renamed: pass was = its old name). Syncs later. */
export function saveVenue({ was = '', venue, map_link = '', notes = '' }) {
  const edit = { was: String(was).trim(), venue: String(venue).trim(), map_link: String(map_link).trim(), notes: String(notes).trim() };
  if (!edit.venue) return { ok: false, error: 'A venue needs a name.' };
  if (edit.map_link && !/^https?:\/\//i.test(edit.map_link)) return { ok: false, error: 'The map link must start with https://' };
  const clash = getVenue(edit.venue);
  if (clash && venueKey(edit.venue) !== venueKey(edit.was) && edit.was) {
    return { ok: false, error: `There is already a venue called "${clash.venue}".` };
  }
  const next = clone(state);
  next.venueEdits = [...(next.venueEdits || []), edit];
  next.venues = applyVenueEdit(next.venues || [], edit);
  if (!commit(next)) return { ok: false, error: 'Could not save on this phone.' };
  return { ok: true, venue: edit.venue };
}

// ---------- writes (local, instant) ----------

/**
 * Saves an event, its full set of days, and any contacts created inline.
 * Returns { ok, id } or { ok: false, error }. Never touches the network.
 */
export function saveEvent({ event, days, newContacts = [] }) {
  const next = clone(state);
  const isNew = !event.event_id;
  const id = isNew ? `tmp-${randomHex8()}` : resolveId(event.event_id);
  const prev = next.events[id] || {};

  const sorted = [...days].sort((a, b) => (a.date + (a.start_time || '')).localeCompare(b.date + (b.start_time || '')));
  const total = event.total_amount;
  const advance = event.advance_paid;

  next.events[id] = {
    ...prev,
    ...event,
    event_id: id,
    first_date: sorted[0].date,
    last_date: sorted[sorted.length - 1].date,
    day_count: sorted.length,
    balance_due: total === '' ? '' : Number(total) - (advance === '' ? 0 : Number(advance)),
    _dirty: true,
    _rev: (prev._rev || 0) + 1,
    _error: '',
  };

  for (const d of Object.values(next.days)) {
    if (d.event_id === id) delete next.days[d.day_id];
  }
  sorted.forEach((d, i) => {
    next.days[d.day_id] = { ...d, event_id: id, day_number: i + 1 };
  });

  for (const c of newContacts) {
    next.contacts[c.contact_id] = { ...c, _dirty: true, _rev: 1 };
  }

  if (!commit(next)) return { ok: false, error: 'Could not save on this phone. Storage may be full or blocked.' };
  return { ok: true, id };
}

export function saveContact(contact) {
  const next = clone(state);
  const prev = next.contacts[contact.contact_id] || {};
  next.contacts[contact.contact_id] = { ...prev, ...contact, _dirty: true, _rev: (prev._rev || 0) + 1 };
  if (!commit(next)) return { ok: false, error: 'Could not save on this phone.' };
  return { ok: true };
}

/** Owner only (the endpoint enforces it too). */
export function deleteEvent(eventId) {
  const next = clone(state);
  const id = resolveId(eventId);
  delete next.events[id];
  for (const d of Object.values(next.days)) {
    if (d.event_id === id) delete next.days[d.day_id];
  }
  if (!isTmpId(id) && !next.deleted.includes(id)) next.deleted.push(id);
  if (!commit(next)) return { ok: false, error: 'Could not delete on this phone.' };
  return { ok: true };
}

// ---------- network ----------

/**
 * POST to the endpoint. Content-Type MUST be text/plain and there must be NO
 * other headers: anything else triggers a CORS preflight Apps Script cannot answer.
 */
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
    throw new Error(`The server did not return JSON (HTTP ${res.status}).`);
  }
}

// ---------- sync ----------

const listeners = new Set();
let status = { phase: 'idle', message: '', notices: [] };
let inFlight = null;
let again = false;

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getStatus() {
  return { ...status, pending: pendingCount() };
}

function emit(patch) {
  status = { ...status, ...patch };
  const s = getStatus();
  listeners.forEach((fn) => fn(s));
}

export function dismissNotices() {
  emit({ notices: [] });
}

/** Pushes pending changes (or pulls if there are none). Safe to call any time. */
export function sync() {
  if (!getPasscode()) return Promise.resolve();
  if (inFlight) {
    again = true;
    return inFlight;
  }
  inFlight = runSync().finally(() => {
    inFlight = null;
    if (again) {
      again = false;
      sync();
    }
  });
  return inFlight;
}

// Errors that retrying cannot fix: wait for a person instead.
const FATAL = new Set(['bad_passcode', 'forbidden', 'bad_request']);

async function runSync() {
  // No signal: don't even try. Saved work stays pending and goes on 'online'.
  if (navigator.onLine === false) {
    emit({ phase: 'offline', message: 'No connection. Everything is saved on this phone.' });
    scheduleRetry();
    return;
  }
  emit({ phase: 'syncing', message: '' });

  const events = Object.values(state.events).filter((e) => e._dirty);
  const contacts = Object.values(state.contacts).filter((c) => c._dirty);
  const deleted = [...state.deleted];
  const venueEdits = [...(state.venueEdits || [])];
  const sentRevs = {};
  events.forEach((e) => { sentRevs[`e:${e.event_id}`] = e._rev; });
  contacts.forEach((c) => { sentRevs[`c:${c.contact_id}`] = c._rev; });

  let res;
  try {
    if (!events.length && !contacts.length && !deleted.length && !venueEdits.length) {
      res = await callApi('pull');
    } else {
      const strip = ({ _dirty, _rev, _error, ...rest }) => rest;
      res = await callApi('push', {
        events: events.map(strip),
        days: events.flatMap((e) => daysFor(e.event_id)),
        contacts: contacts.map(strip),
        venues: venueEdits,
        deleted: { events: deleted },
      });
    }
  } catch (err) {
    // Network trouble (bad signal mid-request). Keep everything and try again later.
    emit(navigator.onLine === false
      ? { phase: 'offline', message: 'No connection. Everything is saved on this phone.' }
      : { phase: 'error', message: `Could not reach the sheet (${err.message}).${pendingCount() ? ' Your changes are saved on this phone and will retry.' : ''}` });
    scheduleRetry();
    return;
  }

  if (!res.ok) {
    emit({ phase: 'error', message: res.message || 'The server refused the sync.' });
    if (!FATAL.has(res.error)) scheduleRetry();
    return;
  }

  resetRetry();
  const notices = applyServer(res, sentRevs, deleted, venueEdits.length);
  emit({ phase: 'idle', message: '', notices: [...status.notices, ...notices] });
  resolveLinks(); // in the background; never blocks or fails a sync
}

// ---------- automatic sync: open, online, back to foreground, backoff ----------

const RETRY_STEPS = [5, 15, 30, 60, 120, 300]; // seconds, then stays at 5 minutes
let retryTimer = null;
let retryIndex = 0;

function scheduleRetry() {
  if (retryTimer || !pendingCount()) return;
  const delay = RETRY_STEPS[Math.min(retryIndex, RETRY_STEPS.length - 1)] * 1000;
  retryIndex += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    sync();
  }, delay);
}

function resetRetry() {
  retryIndex = 0;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

let autoStarted = false;

/** Call once after sign-in. Wires the sync triggers and asks for persistent storage. */
export function startAutoSync() {
  if (autoStarted) return;
  autoStarted = true;

  window.addEventListener('online', () => {
    resetRetry();
    sync();
  });
  window.addEventListener('offline', () => emit({ phase: 'offline', message: 'No connection. Everything is saved on this phone.' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync();
  });

  // Android can evict localStorage under storage pressure; here that is real
  // data loss, so ask once for persistent storage and log the answer.
  try {
    if (navigator.storage && navigator.storage.persist && !localStorage.getItem('anchor.persistAsked')) {
      localStorage.setItem('anchor.persistAsked', '1');
      navigator.storage.persist().then((granted) => console.log('Persistent storage granted:', granted));
    }
  } catch (err) {
    console.error('Could not request persistent storage', err);
  }
}

/**
 * Takes the server's full state as the truth, then lays back on top anything
 * local that the server hasn't got yet: edits made while the request was in
 * flight, and new events still waiting for a number.
 */
function applyServer(res, sentRevs, sentDeleted, sentVenueEdits = 0) {
  const next = clone(state);
  const notices = [];
  const mapping = res.mapping || {};

  // Swap each tmp- id for its real number.
  for (const [tmp, real] of Object.entries(mapping)) {
    const ev = next.events[tmp];
    if (ev) {
      delete next.events[tmp];
      next.events[real] = { ...ev, event_id: real };
      if (`e:${tmp}` in sentRevs) sentRevs[`e:${real}`] = sentRevs[`e:${tmp}`];
    }
    for (const d of Object.values(next.days)) {
      if (d.event_id === tmp) d.event_id = real;
    }
    next.aliases[tmp] = real;
  }

  // Rejections: keep an unnumbered event locally with its error so it can be
  // fixed; for anything else the server copy wins and we say why.
  for (const r of res.rejected || []) {
    if (r.type === 'event' && isTmpId(r.id) && next.events[r.id]) {
      next.events[r.id]._error = r.message;
      next.events[r.id]._dirty = false;
    } else if (r.type === 'contact' && next.contacts[r.id]) {
      next.contacts[r.id]._dirty = false;
    }
    notices.push(r.message);
  }

  const events = {};
  const days = {};
  const contacts = {};
  (res.events || []).forEach((e) => { events[e.event_id] = e; });
  (res.days || []).forEach((d) => { days[d.day_id] = d; });
  (res.contacts || []).forEach((c) => { contacts[c.contact_id] = c; });

  // Local work the server doesn't have yet stays.
  for (const e of Object.values(next.events)) {
    const changedSince = e._dirty && sentRevs[`e:${e.event_id}`] !== e._rev;
    if (isTmpId(e.event_id) || changedSince) {
      events[e.event_id] = e;
      for (const d of Object.values(days)) if (d.event_id === e.event_id) delete days[d.day_id];
      for (const d of Object.values(next.days)) if (d.event_id === e.event_id) days[d.day_id] = d;
    }
  }
  for (const c of Object.values(next.contacts)) {
    const changedSince = c._dirty && sentRevs[`c:${c.contact_id}`] !== c._rev;
    if (changedSince) contacts[c.contact_id] = c;
  }

  // Deletions made while in flight still apply.
  const stillDeleted = next.deleted.filter((id) => !sentDeleted.includes(id));
  for (const id of stillDeleted) {
    delete events[id];
    for (const d of Object.values(days)) if (d.event_id === id) delete days[d.day_id];
  }

  next.events = events;
  next.days = days;
  next.contacts = contacts;
  // Venue edits sent are now in the sheet; ones made while in flight still apply.
  next.venueEdits = (next.venueEdits || []).slice(sentVenueEdits);
  if (Array.isArray(res.venues)) next.venues = next.venueEdits.reduce(applyVenueEdit, res.venues);
  next.deleted = stillDeleted;
  next.syncedAt = new Date().toISOString();

  if (!commit(next)) notices.push('Synced, but this phone could not store the result.');
  return notices;
}
