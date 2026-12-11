/**
 * Shared helpers. All .gs files share one global namespace, so every
 * function here is prefixed util_.
 */

/** Serialises x as a JSON response. Never return a bare string or HtmlOutput. */
function util_json(x) {
  return ContentService
    .createTextOutput(JSON.stringify(x))
    .setMimeType(ContentService.MimeType.JSON);
}

/** A failed response the app can show as-is. */
function util_error(code, message) {
  return util_json({ ok: false, error: code, message: message });
}

/** Throws an error doPost turns into { ok:false, error: code, message }. */
function util_fail(code, message) {
  const err = new Error(message);
  err.code = code;
  throw err;
}

function util_tz() {
  return PropertiesService.getScriptProperties().getProperty('APP_TIMEZONE') || 'Asia/Kolkata';
}

const UTIL_ID8 = /^[0-9a-f]{8}$/;
const UTIL_EVENT_ID = /^\d{4}\/\d{3,}$/;
const UTIL_TMP_ID = /^tmp-[0-9a-f]{8}$/;
const UTIL_ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UTIL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Any incoming value as trimmed text, capped. Objects and arrays become ''. */
function util_text(v, max) {
  if (v === null || v === undefined || typeof v === 'object') return '';
  return String(v).trim().slice(0, max || 500);
}

/** '' for blank (blank is not zero), a non-negative number, or null if invalid. */
function util_money(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[₹,\s]/g, ''));
  if (!isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/** "2026-07-02" -> Date at midnight in the script time zone, or null. */
function util_dateFromIso(s) {
  const m = UTIL_ISO_DATE.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
  return d;
}

/** A date cell -> "yyyy-MM-dd" for the app. Hand-typed ISO text passes through. */
function util_isoDate(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  const s = String(v || '').trim();
  return UTIL_ISO_DATE.test(s) ? s : '';
}

/** A timestamp cell -> ISO 8601 with offset. */
function util_isoTimestamp(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, "yyyy-MM-dd'T'HH:mm:ssXXX");
  return String(v || '');
}

/** A time cell -> "19:00". A Date means someone retyped it by hand; best effort. */
function util_timeText(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'HH:mm');
  return String(v || '').trim();
}

/** A number cell -> number, or '' when blank. */
function util_numberCell(v) {
  if (typeof v === 'number') return v;
  const s = String(v || '').replace(/[₹,\s]/g, '');
  return s !== '' && isFinite(Number(s)) ? Number(s) : '';
}

/** An 8-char id (UUID slice) for day_id and contact_id. */
function util_shortId() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 8);
}

/**
 * Resolves a passcode to 'owner', 'user', or null.
 * An unset Script Property never matches, so a blank passcode can never
 * get in on a half-configured project.
 */
function util_requireAccess(passcode) {
  if (typeof passcode !== 'string' || passcode.trim() === '') return null;
  const given = passcode.trim();
  const props = PropertiesService.getScriptProperties();
  const owner = props.getProperty('OWNER_PASSCODE');
  const user = props.getProperty('USER_PASSCODE');
  if (owner && given === owner) return 'owner';
  if (user && given === user) return 'user';
  return null;
}
