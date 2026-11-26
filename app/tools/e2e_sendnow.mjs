// Checks the "Send now" button on a queued analysis when navigator.onLine wrongly reports offline.
// The tab has no on-device model (removed by script), so reads use the cloud fallback and the run is quick.
// Usage: node app/tools/e2e_sendnow.mjs <url> <shots dir>   (headless Chrome on port 9333)
import fs from 'node:fs';
const [url = 'http://127.0.0.1:5179/', dir = 'shots'] = process.argv.slice(2); fs.mkdirSync(dir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); return r.result?.exceptionDetails ? 'EXC ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) : r.result?.result?.value; };
const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const waitFor = async (expr, ms) => { const t0 = Date.now(); for (;;) { if (await ev(expr) === true) return true; if (Date.now() - t0 > ms) return false; await sleep(1000); } };
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `try{delete self.LanguageModel}catch(e){};Object.defineProperty(Navigator.prototype,'onLine',{get:()=>false,configurable:true})` });
await send('Page.navigate', { url: url + '?pages=3' }); await sleep(7000);
const out = { pills: await ev(`document.getElementById('net').textContent+' | '+document.getElementById('dev').textContent`) };
await ev(`document.getElementById('open').click()`); await sleep(1500); await ev(`document.getElementById('grade').click()`);
out.read = await waitFor(`__margin.items.every(i=>i.status!=='waiting'&&i.status!=='reading')`, 180000);
out.tally = await ev(`document.getElementById('tally').innerText.replace(/\\n/g,' · ')`); out.trust = await ev(`document.getElementById('trust').textContent`);
await ev(`scrollTo(0,0)`); await sleep(500); await shot('1_graded_notice');
await ev(`__margin.items.forEach(i=>i.acts.querySelector('.confirm')?.click())`); await ev(`document.querySelector('.ask').click()`); await sleep(1200);
out.queued = await ev(`document.querySelector('.why').textContent`);
await ev(`document.querySelector('.why').scrollIntoView({block:'center'})`); await sleep(400); await shot('2_queued_send_now');
await ev(`document.querySelector('.why button').click()`);
out.answered = await waitFor(`/First wrong line/.test(document.querySelector('.why')?.textContent||'')`, 60000);
out.why = await ev(`document.querySelector('.why').innerText`); await sleep(400); await shot('3_sent_now');
out.ledger = await ev(`__margin.ledger.map(l=>l.step+' | '+l.where+' | '+l.sent).join('\\n')`);
await ev(`document.querySelector('.ledger').scrollIntoView({block:'center'})`); await sleep(400); await shot('4_ledger');
console.log(JSON.stringify(out, null, 1)); await send('Page.close'); process.exit(0);
