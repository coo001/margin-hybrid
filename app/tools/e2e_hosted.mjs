// Smoke test against a deployed build (App Check through reCAPTCHA Enterprise, no debug token).
// Prereq: headless Chrome with --remote-debugging-port=9333.  Usage: node tools/e2e_hosted.mjs <base-url> <shot-dir>
//   pass 1: on-device reads of 2 sample pages, then one cloud analysis of a wrong answer
//   pass 2: LanguageModel removed, so the same PREFER_ON_DEVICE reads fall back to cloud (1 sample page)
import fs from 'node:fs';
const [base = 'https://margin-hybrid-17a85.web.app/', dir = '.', port = '9333'] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function pass(name, pages, removeDevice) {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map(); const net = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Network.responseReceived') { const u = m.params.response.url; const k = /exchange\w+/.exec(u)?.[0] || (/firebasevertexai|generativelanguage/.test(u) ? 'ai-logic ' + (/models\/[^:?]+:\w+/.exec(u)?.[0] || '') : /remoteconfig/.test(u) ? 'remote-config fetch' : ''); if (k) net.push(m.params.response.status + ' ' + k); } };
  await new Promise(r => ws.onopen = r);
  const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); return r.result?.exceptionDetails ? 'EXC ' + r.result.exceptionDetails.exception?.description : r.result?.result?.value; };
  const shot = async n => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${dir}/${n}.png`, Buffer.from(r.result.data, 'base64')); };
  await send('Page.enable'); await send('Network.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  if (removeDevice) await send('Page.addScriptToEvaluateOnNewDocument', { source: 'try{delete self.LanguageModel}catch(e){}' });
  await send('Page.navigate', { url: base + '?pages=' + pages }); await sleep(8000);
  console.log(`[${name}] LanguageModel present:`, await ev(`'LanguageModel' in self`), '|', await ev(`document.getElementById('dev').textContent`));
  console.log(`[${name}]`, await ev(`document.getElementById('settings').textContent`));
  await ev(`document.getElementById('open').click()`); await sleep(2500);
  await ev(`document.getElementById('grade').click()`);
  const t0 = Date.now();
  for (;;) { await sleep(3000); const left = await ev(`__margin.items.filter(i=>i.status==='waiting'||i.status==='reading').length`); if (left === 0 || Date.now() - t0 > 420000) break; }
  console.log(`[${name}] seconds:`, Math.round((Date.now() - t0) / 1000), '| status:', await ev(`document.getElementById('status').textContent`));
  console.log(`[${name}]`, await ev(`JSON.stringify({tally:document.getElementById('tally').textContent, device:__margin.ledger.filter(l=>l.where==='device').length, cloud:__margin.ledger.filter(l=>l.where==='cloud').length, rows:__margin.items.map(i=>i.page.student+'Q'+i.q.q+':'+i.input.value+'>'+i.status).join(' | ')})`));
  await shot(name + '_1_graded');
  if (!removeDevice) {
    await ev(`__margin.items.forEach(i=>i.acts.querySelector('.confirm')?.click())`); // grades are provisional until confirmed
    const has = await ev(`(()=>{const b=[...document.querySelectorAll('.ask')][0]; if(!b) return false; b.click(); return true;})()`);
    if (has) { await sleep(25000); console.log(`[${name}] why:`, await ev(`__margin.items.find(i=>i.whyEl&&i.whyEl.textContent)?.whyEl.textContent.slice(0,400)`)); await shot(name + '_2_why'); }
    else console.log(`[${name}] no wrong answer to analyse`);
  }
  console.log(`[${name}] ledger:`, await ev(`JSON.stringify(__margin.ledger.map(l=>[l.step,l.where,l.ms]))`));
  console.log(`[${name}] network:`, [...new Set(net)].join(' ; '));
  await send('Page.close'); ws.close();
}
await pass('device', 2, false);
await pass('fallback', 1, true);
