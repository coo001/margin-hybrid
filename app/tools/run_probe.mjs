// Day-1 read-accuracy probe. Prereq: http server on 5178 serving app/public, Chrome started with
// --remote-debugging-port=9333 on probe.html, on-device model ready (click "init" first).
// Usage: node tools/run_probe.mjs  -> writes ../PROBE_RESULT.md
import fs from 'node:fs';
const man = JSON.parse(fs.readFileSync(new URL('../public/samples/manifest.json', import.meta.url)));
const list = await (await fetch('http://127.0.0.1:9333/json')).json();
const t = list.find(x => x.url.includes('probe.html'));
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const ev = expr => new Promise(r => { pend.set(++id, m => r(m.result?.result?.value)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true } })); });
const norm = s => String(s ?? '').toLowerCase().replace(/\s+/g, '').replace(/^x=/, '').replace(/[−–]/g, '-');
const rows = []; const tally = {};
const MODES = (process.env.MODES || 'crop,page').split(',');
for (const mode of MODES) for (const p of man.pages) {
  const calls = mode === 'page' ? [[null, p.problems]] : p.problems.map(q => [q.region, [q]]);
  for (const [region, qs] of calls) {
    const r = await ev(`Promise.race([readPage(${JSON.stringify(p.file)}, ${JSON.stringify(region)}), new Promise(r => setTimeout(() => r({ ms: 240000, err: 'timeout 240s' }), 240000))])`);
    console.error(mode, p.file, JSON.stringify(r).slice(0, 160));
    for (const q of qs) {
      const got = mode === 'page' ? r?.out?.answers?.find(a => a.q === q.q) : r?.out?.answers?.[0];
      const ok = !!got && norm(got.final_answer) === norm(q.student_answer);
      const flagged = !got || got.legible === false;
      const k = `${mode}|tier${p.tier}`; tally[k] ??= { n: 0, ok: 0, flagged: 0, silentWrong: 0, ms: 0 };
      tally[k].n++; tally[k].ok += ok; tally[k].flagged += flagged; tally[k].silentWrong += (!ok && !flagged); tally[k].ms += r?.ms ?? 0;
      rows.push(`| ${mode} | ${p.file} | ${p.tier} | Q${q.q} | ${q.student_answer} | ${got?.final_answer ?? r?.err ?? '(none)'} | ${ok ? 'O' : 'X'} | ${flagged ? 'yes' : ''} |`);
    }
  }
}
let md = `# Probe result (${new Date().toISOString()})\nSynthetic sample data - no real student work. 10 pages / 30 answers; not a general accuracy claim.\n\n| mode | tier | n | read correct | flagged for review | silently wrong | avg ms/answer |\n|---|---|---|---|---|---|---|\n`;
for (const [k, v] of Object.entries(tally)) md += `| ${k.split('|')[0]} | ${k.split('|')[1]} | ${v.n} | ${v.ok} (${Math.round(100 * v.ok / v.n)}%) | ${v.flagged} | ${v.silentWrong} | ${Math.round(v.ms / v.n)} |\n`;
md += `\n| mode | file | tier | q | written | read | ok | flagged |\n|---|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`;
fs.writeFileSync(new URL(process.env.OUT || '../../PROBE_RESULT.md', import.meta.url), md); console.log(md.split('\n').slice(0, 12).join('\n')); ws.close();
