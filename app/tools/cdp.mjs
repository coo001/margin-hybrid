// tiny CDP helper: node tools/cdp.mjs '<js expression>' [--click '#sel']
const list = await (await fetch('http://127.0.0.1:9333/json')).json();
const t = list.find(x => x.url.includes('probe.html') || x.url.includes('127.0.0.1:5178'));
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const r = await send('Runtime.evaluate', { expression: process.argv[2], awaitPromise: true, returnByValue: true, userGesture: true, timeout: +(process.env.T || 100000) });
console.log(JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description ?? r));
ws.close();
