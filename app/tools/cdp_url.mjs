// open/reuse a tab at URL and evaluate expression
const [url, expr] = process.argv.slice(2);
const t = await (await fetch('http://127.0.0.1:9333/json/new?' + encodeURIComponent(url), { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
await new Promise(r => setTimeout(r, 2500));
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
console.log(r.result?.result?.value ?? JSON.stringify(r).slice(0, 500));
ws.close(); await fetch('http://127.0.0.1:9333/json/close/' + t.id);
