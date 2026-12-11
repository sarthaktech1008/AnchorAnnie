// Prints docs/manual/manual.html to a PDF with page numbers.
// Needs: the REPO ROOT served on http://localhost:8767/ (python3 -m http.server 8767)
// and headless Chrome with --remote-debugging-port=9333.
// Usage: node build-pdf.mjs <output.pdf>
import fs from 'fs';
const out = process.argv[2];
const list = await (await fetch('http://127.0.0.1:9333/json/list')).json();
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } });
await send('Page.enable');
await send('Page.navigate', { url: 'http://localhost:8767/docs/manual/manual.html' });
await new Promise((r) => setTimeout(r, 2500));
const res = await send('Page.printToPDF', {
  printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate: '<div style="width:100%;font:8pt -apple-system,Arial;color:#999;padding:0 16mm;display:flex;justify-content:space-between"><span>AS Bookings · User manual</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
});
if (!res.result) { console.error(res); process.exit(1); }
fs.writeFileSync(out, Buffer.from(res.result.data, 'base64'));
console.log('wrote', out, Math.round(fs.statSync(out).size / 1024) + ' KB');
process.exit(0);
