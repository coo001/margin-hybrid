// Extra end-to-end checks. Prereq: vite dev on 5179 and a headless Chrome with remote debugging.
//   node tools/e2e_more.mjs own <shot-dir> [port]        own photos + answer key, boxes taken from the sample manifest (the pointer-drawn path is e2e_v3.mjs), one cloud analysis, one on-device note
//   node tools/e2e_more.mjs fallback <shot-dir> [port]   no on-device model: reads fall back to cloud (2 sample pages + 1 own page), template note
import fs from 'node:fs';
const [mode, dir = '.', port = '9333'] = process.argv.slice(2);
const url = 'http://127.0.0.1:5179/' + (mode === 'fallback' ? '?pages=2' : '');
const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); return r.result?.exceptionDetails ? 'EXC ' + r.result.exceptionDetails.exception?.description : r.result?.result?.value; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync(`${dir}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const waitRead = async () => { const t0 = Date.now(); for (;;) { await sleep(3000); const left = await ev(`__margin.items.filter(i=>i.status==='waiting'||i.status==='reading').length`); const st = await ev(`document.getElementById('status').textContent`); if (left === 0 || /Could not start/.test(st) || Date.now() - t0 > 600000) { console.log('status:', st, '| seconds:', Math.round((Date.now() - t0) / 1000)); return; } } };
const rows = `JSON.stringify({tally:document.getElementById('tally').textContent, device:__margin.ledger.filter(l=>l.where==='device').length, cloud:__margin.ledger.filter(l=>l.where==='cloud').length, rows:__margin.items.map(i=>i.page.student+'Q'+i.q.q+':'+i.input.value+'>'+i.status+' '+i.meta.textContent.replace(/Key: \\S+ · /,'').slice(0,60)).join(' | '), sent:[...new Set(__margin.ledger.map(l=>l.sent))], settings:document.getElementById('settings').textContent, dev:document.getElementById('dev').textContent})`;
const openOwn = (files, key) => ev(`(async()=>{const fs=[];for(const n of ${JSON.stringify(files)}){const b=await (await fetch('samples/'+n)).blob();fs.push(new File([b],n,{type:'image/jpeg'}));}__margin.addFiles(fs);const man=await (await fetch('samples/manifest.json')).json();const pg=man.pages.find(p=>p.file===${JSON.stringify(files)}[0]);__margin.own.boxes.push(...pg.problems.map(q=>[q.region[0]/1200,q.region[1]/1500,q.region[2]/1200,q.region[3]/1500]));const k=document.getElementById('key');k.value=${JSON.stringify(key)};k.dispatchEvent(new Event('input'));document.getElementById('openOwn').click();return document.getElementById('setSub').textContent;})()`);
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
if (mode === 'fallback') await send('Page.addScriptToEvaluateOnNewDocument', { source: 'try{delete self.LanguageModel}catch(e){}' });
await send('Page.navigate', { url }); await sleep(6000);
console.log('LanguageModel present:', await ev(`'LanguageModel' in self`));
if (mode === 'own') {
  await shot('own_0_hero');
  console.log('opened:', await openOwn(['hw08.jpg', 'hw08.jpg'], '7\n-3\n1/2'));
  await ev(`document.getElementById('grade').click()`); await waitRead();
  console.log(await ev(rows)); await shot('own_1_graded');
  await ev(`__margin.items.forEach(i=>i.acts.querySelector('.confirm')?.click())`); await ev(`__margin.items[1].acts.querySelector('.ask')?.click()`); await sleep(20000);
  console.log('why:', await ev(`__margin.items[1].whyEl?.textContent`));
  await ev(`(()=>{const s=__margin.students.get('S01');s.name.value='Sample Student B';s.btn.click();})()`); await sleep(45000);
  console.log('note:', await ev(`__margin.students.get('S01').note.textContent`));
  console.log('ledger tail:', await ev(`JSON.stringify(__margin.ledger.slice(-2).map(l=>[l.step,l.where,l.sent,l.ms]))`));
  await ev(`document.getElementById('byStudent').scrollIntoView()`); await shot('own_2_students');
} else {
  await ev(`document.getElementById('open').click()`); await sleep(2500);
  await ev(`document.getElementById('grade').click()`); await waitRead();
  console.log(await ev(rows)); await shot('fb_1_sample_cloud');
  await ev(`(()=>{const s=__margin.students.get('S01');s.name.value='Sample Student A';s.btn.click();})()`); await sleep(3000);
  console.log('note:', await ev(`__margin.students.get('S01').note.textContent`));
  await send('Page.navigate', { url: 'http://127.0.0.1:5179/' }); await sleep(6000);
  console.log('opened:', await openOwn(['hw05.jpg'], '-4\n2/3\n-16'));
  await ev(`document.getElementById('grade').click()`); await waitRead();
  console.log(await ev(rows)); await shot('fb_2_own_cloud');
}
await send('Page.close'); ws.close();
