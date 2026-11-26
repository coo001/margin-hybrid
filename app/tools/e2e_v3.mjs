// End-to-end check of the own-photo path: draw problem boxes with real pointer events, read crops on device,
// confirm gate, cloud analysis of one confirmed wrong answer, and crop recovery (a bad box, then "Redraw crop").
// Usage: node tools/e2e_v3.mjs <url> <shots dir>   (headless Chrome with the on-device model on port 9333)
import fs from 'node:fs';
const [url = 'http://127.0.0.1:5179/', dir = 'shots'] = process.argv.slice(2); fs.mkdirSync(dir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); return r.result?.exceptionDetails ? 'EXC ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) : r.result?.result?.value; };
const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(`${dir}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const waitFor = async (expr, ms = 240000) => { const t0 = Date.now(); for (;;) { if (await ev(expr) === true) return Math.round((Date.now() - t0) / 1000); if (Date.now() - t0 > ms) return -1; await sleep(1500); } };
// drag a box given as page fractions on the picker image matched by selector
const drag = async (sel, [x0, y0, x1, y1]) => {
  await ev(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'start'})`); await sleep(300);
  const r = JSON.parse(await ev(`JSON.stringify(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect())`));
  const P = (fx, fy) => ({ x: r.x + fx * r.width, y: r.y + fy * r.height, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...P(x0, y0) });
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...P((x0 + x1) / 2, (y0 + y1) / 2) });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...P(x1, y1) }); await sleep(200);
};
const rows = `__margin.items.map(i=>i.page.student+'Q'+i.q.q+':'+JSON.stringify(i.input.value)+'>'+i.status+(i.confirmed?'/confirmed':'')+' ['+i.meta.textContent+'] acts='+[...i.acts.children].map(b=>b.textContent).join(',')).join('\\n')`;
const gate = `JSON.stringify({ask:document.querySelectorAll('.ask').length,explainAllDisabled:document.getElementById('analyzeAll').disabled,noteDisabled:[...__margin.students.values()].map(s=>s.btn.disabled),tally:document.getElementById('tally').innerText.replace(/\\n/g,' · '),scores:[...__margin.students.values()].map(s=>s.score.textContent)})`;
await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url }); await sleep(6000);
console.log('device:', await ev(`document.getElementById('dev').textContent`));
// two "students" on the same worksheet (the bundled synthetic page hw08, 1200x1500)
await ev(`(async()=>{const b=await (await fetch('samples/hw08.jpg')).blob();__margin.addFiles([new File([b],'page-a.jpg',{type:'image/jpeg'}),new File([b],'page-b.jpg',{type:'image/jpeg'})]);const k=document.getElementById('key');k.value='7\\n-3\\n1/2';k.dispatchEvent(new Event('input'));})()`);
await sleep(800); console.log('before boxes:', await ev(`document.getElementById('ownHint').textContent+' | open disabled '+document.getElementById('openOwn').disabled`));
const F = ([x0, y0, x1, y1]) => [x0 / 1200, y0 / 1500, x1 / 1200, y1 / 1500];
await drag('#markHost img', F([60, 209, 1140, 351])); await drag('#markHost img', F([60, 395, 1140, 599])); await drag('#markHost img', F([60, 643, 1140, 847]));
console.log('after boxes:', await ev(`document.getElementById('markText').textContent+' | '+document.getElementById('ownHint').textContent+' | open disabled '+document.getElementById('openOwn').disabled`));
await ev(`document.getElementById('mark').scrollIntoView({block:'start'})`); await shot('v3_1_boxes');
await ev(`document.getElementById('openOwn').click()`); await sleep(800);
await ev(`document.getElementById('grade').click()`);
console.log('read seconds:', await waitFor(`__margin.items.every(i=>i.status!=='waiting'&&i.status!=='reading')&&/finished|Could not/.test(document.getElementById('status').textContent)`));
console.log(await ev(`document.getElementById('status').textContent`)); console.log(await ev(rows)); console.log('gate before confirm:', await ev(gate));
await ev(`window.scrollTo(0,0)`); await shot('v3_2_provisional');
// confirm the rows of page a one by one (script clicks; nobody compares), then ask about the wrong one
await ev(`__margin.items.filter(i=>i.page===__margin.set.pages[0]).forEach(i=>i.acts.querySelector('.confirm')?.click())`); console.log('gate after confirming page a:', await ev(gate));
await ev(`document.querySelector('.ask').click()`);
console.log('analysis seconds:', await waitFor(`!!__margin.items[1].analysis||/Try again/.test(__margin.items[1].whyEl?.textContent||'')`, 90000));
console.log('why:', await ev(`__margin.items[1].whyEl.innerText`)); await shot('v3_3_confirmed_explained');
// recovery: on page b, redraw Q2 with a box that misses the answer line, then with the right box
await ev(`__margin.items[4].acts.querySelector('.redraw').click()`); await sleep(500);
await drag('.repick img', F([60, 395, 1140, 470]));
console.log('bad crop seconds:', await waitFor(`__margin.items[4].status!=='reading'&&!__margin.busy`)); console.log('bad crop:', await ev(`(i=>JSON.stringify(i.input.value)+'>'+i.status+(i.confirmed?'/confirmed':''))(__margin.items[4])`));
await ev(`__margin.items[4].row.scrollIntoView({block:'center'})`); await shot('v3_4_bad_crop');
await ev(`__margin.items[4].acts.querySelector('.redraw').click()`); await sleep(500); await ev(`document.querySelector('.repick').scrollIntoView({block:'start'})`); await shot('v3_5_redraw_picker');
await drag('.repick img', F([60, 395, 1140, 599]));
console.log('good crop seconds:', await waitFor(`__margin.items[4].status!=='reading'&&!__margin.busy`)); console.log('good crop:', await ev(`(i=>JSON.stringify(i.input.value)+'>'+i.status+(i.confirmed?'/confirmed':''))(__margin.items[4])`));
await ev(`__margin.items[4].row.scrollIntoView({block:'center'})`); await shot('v3_6_recovered');
console.log('ledger:', await ev(`JSON.stringify(__margin.ledger.map(l=>[l.step,l.where,l.sent,l.ms]))`));
console.log('final gate:', await ev(gate));
await send('Page.close'); ws.close(); process.exit(0);
