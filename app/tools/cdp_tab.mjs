// node tools/cdp_tab.mjs <url-substring> '<js expression>'  (opens the tab if missing when substring is a full URL)
const [match, expr] = process.argv.slice(2);
let list = await (await fetch('http://127.0.0.1:9333/json')).json();
let t = list.find(x => x.type === 'page' && x.url.includes(match));
if (!t && match.startsWith('http')) { t = await (await fetch('http://127.0.0.1:9333/json/new?' + encodeURIComponent(match), { method: 'PUT' })).json(); await new Promise(r => setTimeout(r, 3000)); }
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map(); const logs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
console.log(JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description ?? r));
ws.close();
