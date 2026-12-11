// Screenshots for the user manual, with made-up sample data only.
// Needs: the app served on http://localhost:8766/ (python3 -m http.server 8766 in app/)
// and headless Chrome with --remote-debugging-port=9333 and a FRESH --user-data-dir.
// Usage: node screenshots.mjs <repo>/api <outDir>   (writes NN-name.png)
import fs from 'fs'; import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const vm = require('vm'); const { load } = require('./gas-harness.js');
const [,, apiDir, outDir] = process.argv;
const schema = JSON.parse(vm.runInContext('JSON.stringify(SHEETS_SCHEMA)', load(apiDir, {}).ctx));
const server = load(apiDir, schema);
let n = 0; const hex = () => (++n).toString(16).padStart(8, '0');
const day = (k) => { const d = new Date(); d.setDate(d.getDate() + k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const L = (k) => 'https://maps.app.goo.gl/sample' + k;
server.post({ op: 'push', passcode: 'own', venues: [
  { venue: 'Mayfair Lagoon, Bhubaneswar', map_link: L(1), notes: 'Use the lawn gate' },
  { venue: 'Swosti Premium, Bhubaneswar', map_link: L(2), notes: '' },
  { venue: 'Lyfe Hotel, Bhubaneswar', map_link: L(3), notes: '' },
  { venue: 'Pal Heights, Bhubaneswar', map_link: '', notes: '' },
  { venue: 'Pramod Convention, Cuttack', map_link: L(5), notes: '' }] });
const cP = hex(), cR = hex(), cA = hex(), cS = hex();
server.post({ op: 'push', passcode: 'own', contacts: [
  { contact_id: cP, name: 'Priya Mohanty', phone: '+91 90000 11111' },
  { contact_id: cR, name: 'Rahul Das', phone: '+91 90000 22222' },
  { contact_id: cA, name: 'Ananya Sahu', phone: '+91 90000 33333' },
  { contact_id: cS, name: 'Star Events', phone: '+91 90000 44444', company: 'Star Events' }] });
const book = (e, days) => { const t = 'tmp-' + hex(); server.post({ op: 'push', passcode: 'own', events: [{ event_id: t, payment_status: 'Pending', ...e }], days: days.map(d => ({ day_id: hex(), event_id: t, ...d })) }); };
book({ client_name: 'Ananya Sahu', client_phone: '+91 90000 33333', client_contact_id: cA, total_amount: 15000, advance_paid: 5000 }, [{ date: day(0), start_time: '18:30', end_time: '21:30', day_name: 'Birthday party', location: 'Lyfe Hotel, Bhubaneswar', map_link: L(3) }]);
book({ client_name: 'Priya Mohanty', client_phone: '+91 90000 11111', client_contact_id: cP, organizer: 'Star Events', organizer_phone: '+91 90000 44444', organizer_contact_id: cS, total_amount: 30000, advance_paid: 10000, travel_charges: 1000, notes: 'Bride\'s side. Bring the Odia script for the Sangeet.' },
  [{ date: day(2), start_time: '11:00', end_time: '13:00', day_name: 'Haldi 1', location: 'Mayfair Lagoon, Bhubaneswar', map_link: L(1) },
   { date: day(2), start_time: '19:00', end_time: '23:00', day_name: 'Sangeet 1', location: 'Mayfair Lagoon, Bhubaneswar', map_link: L(1) }]);
book({ client_name: 'Rahul Das', client_phone: '+91 90000 22222', client_contact_id: cR, total_amount: 20000, advance_paid: 20000, payment_status: 'Received' }, [{ date: day(5), start_time: '19:30', day_name: 'Reception', location: 'Swosti Premium, Bhubaneswar', map_link: L(2) }]);
const names = ['Sneha Patnaik', 'Arjun Mishra', 'Kavya Nayak', 'Rohit Behera', 'Pooja Rath', 'Vikram Jena', 'Neha Panda', 'Amit Swain', 'Riya Sahoo', 'Sourav Dash', 'Isha Mohapatra', 'Karan Pradhan', 'Divya Barik', 'Manas Tripathy'];
const kinds = ['Sangeet', 'Haldi', 'Reception', 'Engagement', 'Birthday party', 'Corporate night'];
const places = ['Pal Heights, Bhubaneswar', 'Pramod Convention, Cuttack', 'Swosti Premium, Bhubaneswar', 'Mayfair Lagoon, Bhubaneswar'];
names.forEach((nm, i) => book({ client_name: nm, total_amount: 12000 + i * 1000 }, [{ date: day(9 + i * 4), start_time: '19:00', day_name: kinds[i % kinds.length], location: places[i % places.length] }]));
names.concat(names.slice(0, 10)).forEach((nm, i) => book({ client_name: nm.split(' ')[0] + ' ' + ['Roy', 'Kar', 'Sen', 'Bose'][i % 4], total_amount: 10000 + i * 500, payment_status: 'Received' }, [{ date: day(-3 - i * 5), start_time: '19:00', day_name: kinds[(i + 2) % kinds.length], location: places[(i + 1) % places.length] }]));
const list = await (await fetch(`http://127.0.0.1:9333/json/list`)).json();
const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.addEventListener('message', m => { const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
  if (d.method === 'Fetch.requestPaused') { const p = d.params; const body = JSON.stringify(server.post(JSON.parse(p.request.postData)));
    send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(body).toString('base64') }); } });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); return r.result?.exceptionDetails ? 'EXC ' + r.result.exceptionDetails.exception?.description : r.result?.result?.value; };
const shot = async (name) => fs.writeFileSync(`${outDir}/${name}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
const res = []; const ok = (t, c, x) => res.push(`${c ? 'PASS' : 'FAIL'}  ${t}${c ? '' : '  -> ' + JSON.stringify(x)}`);
await send('Page.enable'); await send('Network.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true });
await send('Fetch.enable', { patterns: [{ urlPattern: '*script.google.com*' }] });
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
const go = async (u) => { await send('Page.navigate', { url: 'about:blank' }); await sleep(150); await send('Page.navigate', { url: u }); await sleep(1500); };

await send('Page.addScriptToEvaluateOnNewDocument', { source: `
Object.defineProperty(navigator, 'contacts', { value: { select: async () => [] } });
window.__hl = (items) => {
  document.querySelectorAll('.__hl').forEach((x) => x.remove());
  items.forEach(([sel, num]) => {
    const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!el) { console.log('no ' + sel); return; }
    const r = el.getBoundingClientRect();
    const box = document.createElement('div'); box.className = '__hl';
    Object.assign(box.style, { position: 'fixed', left: (r.left - 4) + 'px', top: (r.top - 4) + 'px', width: (r.width + 8) + 'px', height: (r.height + 8) + 'px', border: '3px solid #ff4d5a', borderRadius: '12px', zIndex: 9998, pointerEvents: 'none', boxShadow: '0 0 0 3px rgba(255,77,90,0.25)' });
    const b = document.createElement('div'); b.className = '__hl'; b.textContent = num;
    Object.assign(b.style, { position: 'fixed', left: Math.max(4, r.left - 12) + 'px', top: Math.max(4, r.top - 14) + 'px', width: '28px', height: '28px', borderRadius: '50%', background: '#ff4d5a', color: '#fff', font: '800 16px system-ui', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, boxShadow: '0 2px 6px rgba(0,0,0,0.5)' });
    document.body.append(box, b);
  });
  return true;
};` });
const base = 'http://localhost:8766/';
const set = (x) => ev(x);
const snap = async (name, items = []) => { await ev(`window.__hl(${JSON.stringify(items)})`); await sleep(150); await shot(name); await ev(`window.__hl([])`); };
const top = () => ev('window.scrollTo(0,0); true');
const into = (sel, off = 70) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); window.scrollTo(0, el.getBoundingClientRect().top + scrollY - ${off}); return true; })()`);
const type = (sel, v) => ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

// 1. passcode
await go(base); await ev(`localStorage.clear(); true`); await go(base); await sleep(500);
await snap('01-passcode', [['#passcode', 1]]);
// sign in + home
await ev(`localStorage.setItem('anchor.passcode','own'); localStorage.setItem('anchor.role','owner'); localStorage.setItem('anchor.home','Home'); localStorage.setItem('anchor.homeLink','https://maps.google.com/?q=20.2961,85.8245'); true`);
await go(base + '#/events'); await sleep(2000);
await snap('02-home', [['.calendar', 1], ['#sync-status', 2], ['#menu-btn', 3], ['#nav .add', 4]]);
await into('.day-agenda, .agenda, .add-on-day', 120);
await snap('03-day', [['.day-agenda .agenda', 1], ['.add-on-day', 2]]);
await into('.list-panel', 80);
await snap('04-lists', [['[data-tab=upcoming]', 1], ['[data-tab=past]', 2], ['.list-scroll', 3]]);
await ev(`document.querySelector('[data-tab=past]').click(); true`); await sleep(300);
await ev(`const b = document.querySelector('.list-scroll'); b.scrollTop = b.scrollHeight; true`); await sleep(200);
await into('.list-panel', 80);
await snap('05-past', [['.show-more', 1]]);
await ev(`document.querySelector('[data-tab=upcoming]').click(); true`); await sleep(300);
// menu
await top(); await ev(`document.getElementById('menu-btn').click(); true`); await sleep(500);
await snap('06-menu');
await ev(`document.getElementById('drawer-backdrop').click(); true`); await sleep(300);
// add form
await ev(`location.hash = '#/add'; true`); await sleep(700);
await type('[name=day_name]', 'Haldi 1');
await ev(`(() => { const d = document.querySelector('[name=date]'); d.value = '${day(7)}'; d.dispatchEvent(new Event('input', { bubbles: true })); d.dispatchEvent(new Event('change', { bubbles: true })); const s = document.querySelector('[name=start_time]'); s.value = '11:00'; s.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
await top();
await snap('07-form-event', [['[name=day_name]', 1], ['[name=date]', 2], ['[name=start_time]', 3]]);
await type('[name=day_location]', 'may'); await sleep(300);
await into('[name=day_location]', 200);
await snap('08-form-venue', [['.venue-box .suggestions', 1]]);
await ev(`(() => { const v = document.querySelector('[name=day_location]'); v.value = 'Mayfair Lagoon, Bhubaneswar'; const l = document.querySelector('[name=day_map_link]'); l.value = '${L(1)}'; v.blur(); document.querySelectorAll('.suggestions').forEach((x) => { x.hidden = true; }); return true; })()`); await sleep(300);
await into('[name=day_location]', 160);
await snap('09-form-link', [['[name=day_location]', 1], ['[name=day_map_link]', 2], ['.add-day', 3], ['.pick-dates', 4]]);
await type('[name=client_name]', 'Priya Mohanty'); await type('[name=client_phone]', '+91 90000 11111');
await ev(`document.activeElement.blur(); true`);
await type('[name=organizer]', 'Star'); await sleep(300);
await into('[data-person=client]', 140);
await snap('10-form-people', [['[name=client_name]', 1], ['[name=client_phone]', 2], ['.from-phone[data-for=client]', 3], ['[data-person=company] .suggestions', 4]]);
await ev(`document.activeElement.blur(); true`);
await type('[name=organizer]', 'Star Events'); await ev(`document.activeElement.blur(); true`);
await type('[name=total_amount]', '30000'); await type('[name=advance_paid]', '10000'); await type('[name=travel_charges]', '1000');
await ev(`document.activeElement.blur(); true`);
await into('[name=total_amount]', 120);
await snap('11-form-money', [['[name=total_amount]', 1], ['[name=advance_paid]', 2], ['.balance', 3], ['[name=payment_status]', 4], ['.form-bar .save', 5]]);
// event detail
const ids = server.post({ op: 'pull', passcode: 'own' }).events; const pe = ids.find(e => e.client_name === 'Priya Mohanty').event_id;
await ev(`location.hash = '#/event/${encodeURIComponent(pe)}'; true`); await sleep(800);
await top();
await snap('12-event', [['.calls', 1], ['.parts .route', 2], ['.parts .venue', 3]]);
await ev(`window.scrollTo(0, document.body.scrollHeight); true`); await sleep(200);
await snap('13-event-bottom', [['.button.edit', 1]]);
await ev(`location.hash = '#/edit/${encodeURIComponent(pe)}'; true`); await sleep(800); await top();
await snap('14-edit-delete', [['.delete', 1]]);
// all events
await ev(`location.hash = '#/all'; true`); await sleep(500);
await type('.search', 'mayfair'); await sleep(300); await ev(`document.activeElement.blur(); true`);
await snap('15-all', [['.search', 1]]);
// contacts
await ev(`location.hash = '#/contacts'; true`); await sleep(500);
await snap('16-contacts', [['.import-contacts', 1], ['.contact-item .call-sm', 2]]);
// venues
await ev(`location.hash = '#/venues'; true`); await sleep(500);
await snap('17-venues', [['.page-head a.button', 1], ['.venues .call-sm', 2]]);
await ev(`location.hash = '#/venue/' + encodeURIComponent('Mayfair Lagoon, Bhubaneswar'); true`); await sleep(500);
await snap('18-venue', [['.calls .button', 1], ['.calls .route', 2], ['.edit-venue', 3]]);
await ev(`document.querySelector('.edit-venue').click(); true`); await sleep(300);
await snap('19-venue-edit', [['[name=map_link]', 1], ['.find-on-maps', 2]]);
// settings
await ev(`location.hash = '#/settings'; true`); await sleep(500);
await snap('20-home', [['[name=home_link]', 1]]);
// sync states
await top(); await ev(`location.hash = '#/events'; true`); await sleep(400);
console.log(res.join('\n')); process.exit(0);
