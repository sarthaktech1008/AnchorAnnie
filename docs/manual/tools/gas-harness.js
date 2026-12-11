// Minimal in-memory Apps Script fakes for testing api/*.gs in Node.
const fs = require('fs'), vm = require('vm'), crypto = require('crypto');
function makeSheet(name, headers, registry) {
  let grid = [headers.slice()]; let maxRows = 1000, maxCols = Math.max(26, headers.length);
  const lastRow = () => { for (let r = grid.length - 1; r >= 0; r--) if (grid[r].some(v => v !== '' && v !== null && v !== undefined)) return r + 1; return 0; };
  const lastCol = () => { let m = 0; grid.forEach(row => row.forEach((v, c) => { if (v !== '' && v !== undefined) m = Math.max(m, c + 1); })); return m; };
  const cell = (r, c) => (grid[r] && grid[r][c] !== undefined ? grid[r][c] : '');
  const sheet = {
    getName: () => name,
    setName(n) { if (registry) { delete registry[name]; registry[n] = sheet; } name = n; return sheet; },
    getLastRow: lastRow, getLastColumn: lastCol, getMaxRows: () => maxRows, getMaxColumns: () => maxCols,
    insertRowsAfter: (_, n) => { maxRows += n; }, insertColumnsAfter: (_, n) => { maxCols += n; },
    setFrozenRows() {}, _grid: () => grid,
    deleteColumn(c) { grid.forEach(row => row.splice(c - 1, 1)); },
    getRange(r, c, nr = 1, nc = 1) {
      if (r + nr - 1 > maxRows) throw new Error(`range beyond max rows ${r + nr - 1} > ${maxRows}`);
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell(r - 1 + i, c - 1 + j))),
        setValues(vals) {
          if (vals.length !== nr || vals.some(v => v.length !== nc)) throw new Error('setValues dims mismatch');
          vals.forEach((row, i) => row.forEach((v, j) => { while (grid.length <= r - 1 + i) grid.push([]); grid[r - 1 + i][c - 1 + j] = v; }));
        },
        clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (grid[r - 1 + i]) grid[r - 1 + i][c - 1 + j] = ''; },
        setNumberFormat() { return this; }, setDataValidation() { return this; }, setFontWeight() { return this; },
      };
    },
  };
  return sheet;
}
function load(apiDir, schema) {
  const props = {};
  const sheets = {};
  for (const [name, headers] of Object.entries(schema)) sheets[name] = makeSheet(name, headers, sheets);
  const ss = { getSheetByName: n => sheets[n] || null, getId: () => 'SHEET', getUrl: () => 'url', getName: () => 'DB',
    insertSheet: (n) => { const sh = makeSheet(n, [], sheets); sheets[n] = sh; return sh; },
    setSpreadsheetTimeZone() {} };
  // Fake web: url -> { code, location?, body? }
  const web = {};
  const ctx = {
    console: { log() {}, warn() {}, error: (...a) => console.error('[gas error]', ...a) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    SpreadsheetApp: { openById: () => ss, newDataValidation: () => { const b = { requireValueInList: () => b, setAllowInvalid: () => b, requireCheckbox: () => b, build: () => ({}) }; return b; } },
    UrlFetchApp: { fetch: (u) => { const r = web[u]; if (!r) throw new Error('offline ' + u); return { getResponseCode: () => r.code, getAllHeaders: () => (r.location ? { Location: r.location } : {}), getContentText: () => r.body || '' }; } },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType() { return this; }, getContent: () => s }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate(d, tz, fmt) {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
        return fmt.replace("yyyy-MM-dd'T'HH:mm:ssXXX", `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}+05:30`).replace('yyyy-MM-dd', `${p.year}-${p.month}-${p.day}`).replace('HH:mm', `${p.hour}:${p.minute}`);
      },
    },
  };
  vm.createContext(ctx);
  for (const f of fs.readdirSync(apiDir).filter(f => f.endsWith('.gs'))) vm.runInContext(fs.readFileSync(`${apiDir}/${f}`, 'utf8'), ctx, { filename: f });
  props.SHEET_ID = 'SHEET'; props.OWNER_PASSCODE = 'own'; props.USER_PASSCODE = 'usr'; props.APP_TIMEZONE = 'Asia/Kolkata';
  const post = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  return { ctx, post, sheets, props, web, ss };
}
module.exports = { load };
