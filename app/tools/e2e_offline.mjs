// End-to-end check of one set with the network emulated off, then back on.
// Prereq: vite dev on 5179, Chrome with --remote-debugging-port=9333. Usage: node tools/e2e_offline.mjs <shot-dir>
import fs from 'node:fs';
const dir = process.argv[2] || '.';
const t = await (await fetch('http://127.0.0.1:9333/json/new?' + encodeURIComponent('http://127.0.0.1:5179/'), { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true })).result?.result?.value;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
await send('Network.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(2500);
await ev(`document.getElementById('open').click()`); await sleep(2500);
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
console.log('offline, navigator.onLine =', await ev('navigator.onLine'));
const t0 = Date.now();
await ev(`document.getElementById('grade').click()`);
for (;;) { await sleep(5000); const left = await ev(`__margin.items.filter(i=>i.status==='waiting'||i.status==='reading').length`); const st = await ev(`document.getElementById('status').textContent`); if (left === 0 || /Could not start/.test(st) || Date.now() - t0 > 900000) { console.log('status:', st); break; } }
console.log('grading seconds:', Math.round((Date.now() - t0) / 1000));
const sum = `JSON.stringify({tally:document.getElementById('tally').textContent, device:__margin.ledger.filter(l=>l.where==='device').length, cloud:__margin.ledger.filter(l=>l.where==='cloud').length, rows:__margin.items.map(i=>i.page.file.slice(2,4)+'Q'+i.q.q+':'+i.input.value+'>'+i.status+(i.status!==(i.q.student_answer===i.q.answer_key?'correct':'wrong')?'!!':'')).join(' '), avgMs:Math.round(__margin.ledger.reduce((a,l)=>a+l.ms,0)/Math.max(1,__margin.ledger.length))})`;
console.log(await ev(sum)); await shot('e2e_1_offline_graded');
// teacher correction: retype one read answer, then ask about every wrong one while still offline -> queued
await ev(`(()=>{const it=__margin.items.find(i=>i.status==='correct');it.input.value=it.q.answer_key+'0';it.input.dispatchEvent(new Event('input'));window.__edited=it;})()`);
console.log('after edit:', await ev(`__edited.status+' / '+__edited.meta.textContent`));
await ev(`(()=>{__edited.input.value=__edited.q.answer_key;__edited.input.dispatchEvent(new Event('input'));})()`);
await ev(`__margin.items.forEach(i=>i.acts.querySelector('.confirm')?.click())`); // grades are provisional until confirmed
await ev(`document.getElementById('analyzeAll').click()`); await sleep(1500);
console.log('queued offline:', await ev(`__margin.queue.length+' | '+(__margin.queue[0]?.whyEl.textContent||'')`)); await shot('e2e_2_offline_queued');
await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await ev(`window.dispatchEvent(new Event('online'))`); await sleep(25000);
console.log('back online:', await ev(`JSON.stringify({onLine:navigator.onLine, cloud:__margin.ledger.filter(l=>l.where==='cloud').length, why:__margin.items.filter(i=>i.whyEl).map(i=>i.whyEl.textContent)})`));
await ev(`document.querySelector('.why')?.scrollIntoView({block:'center'})`); await shot('e2e_3_online');
await ev(`document.querySelector('.ledger-h').scrollIntoView()`); await shot('e2e_4_ledger');
ws.close();
