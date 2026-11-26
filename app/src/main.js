import './style.css';
import { initApp, loadSettings, initModels, settings, configured, deviceAvailability, warmDevice, readAnswer, readPage, analyzeWrong, draftNote, cloudUsed, CapError } from './ai.js';
import { grade } from './grade.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const say = (t) => { $('status').textContent = t; };
const nice = (s) => String(s || '').replaceAll('_', ' ');

const state = { set: null, items: [], ledger: [], queue: [], students: new Map(), busy: false };
window.__margin = state; // handle for end-to-end checks

// ---------- header: network + device model ----------
function paintNet() { const on = navigator.onLine; $('net').textContent = on ? 'Online' : 'Offline'; $('net').className = 'pill ' + (on ? 'on' : 'off'); }
addEventListener('online', () => { paintNet(); drainQueue(); }); addEventListener('offline', paintNet); paintNet();
async function paintDevice() {
  const a = await deviceAvailability();
  const none = settings.cloud_read_fallback ? 'No on-device model — reads fall back to cloud' : 'No on-device model — cloud reading is switched off';
  const text = { available: 'On-device model: ready', downloadable: 'On-device model: downloads on first use', downloading: 'On-device model: downloading', unavailable: none, unsupported: none }[a] || a;
  $('dev').textContent = text; $('dev').className = 'pill ' + (a === 'available' ? 'on' : a === 'unsupported' || a === 'unavailable' ? 'off' : '');
  return a;
}

// ---------- boot: Firebase app, then Remote Config (never blocks for long), then the models ----------
function paintSettings() {
  $('settings').textContent = `Settings from ${settings.source}: cloud model ${settings.cloud_model} · cloud calls today ${cloudUsed()} of ${settings.cloud_daily_cap} · cloud reading fallback ${settings.cloud_read_fallback ? 'on' : 'off'}`;
}
const ready = configured
  ? (async () => { initApp(); await loadSettings(); initModels(); paintSettings(); await paintDevice(); })()
  : Promise.reject(new Error('Firebase config missing. Copy .env.example to .env.local.'));
ready.catch((e) => { $('heroHint').textContent = e.message; paintDevice(); });

// ---------- ledger ----------
function log(step, where, sent, ms) {
  state.ledger.push({ at: new Date(), step, where, sent, ms });
  const tb = $('ledger'); tb.querySelector('.empty')?.remove();
  tb.prepend(el('tr', '', `<td>${new Date().toLocaleTimeString('en-GB')}</td><td>${esc(step)}</td><td class="${where}">${where === 'device' ? 'On device' : 'Cloud (' + esc(settings.cloud_model) + ')'}</td><td>${esc(sent)}</td><td>${ms}</td>`));
  $('nDev').textContent = state.ledger.filter((l) => l.where === 'device').length;
  $('nCloud').textContent = state.ledger.filter((l) => l.where === 'cloud').length;
  paintSettings();
}
const SENT = { crop: 'One cropped problem image, no name', page: 'One page photo with the name strip blacked out' };

// ---------- images ----------
// Sample pages: each problem is cropped, so the name box at the top is never in the image.
// Your own photos: the whole page is used, with the top strip (where the name is) painted black first.
const toJpeg = (c) => c.toDataURL('image/jpeg', 0.9).split(',')[1];
async function cropJpeg(p, [x0, y0, x1, y1]) {
  const bmp = await createImageBitmap(await p.blob);
  const c = document.createElement('canvas'); c.width = x1 - x0; c.height = y1 - y0;
  c.getContext('2d').drawImage(bmp, -x0, -y0);
  return toJpeg(c);
}
function pageJpeg(p) {
  p.jpegP ??= (async () => {
    const bmp = await createImageBitmap(await p.blob);
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, c.width, c.height);
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, Math.round(c.height * p.strip / 100));
    return toJpeg(c);
  })();
  return p.jpegP;
}
const imageFor = (it) => (it.page.mode === 'crop' ? cropJpeg(it.page, it.q.region) : pageJpeg(it.page));

// ---------- open a set: the bundled sample, or your own photos + answer key ----------
$('open').onclick = async () => {
  const man = await (await fetch('samples/manifest.json')).json();
  const limit = +new URLSearchParams(location.search).get('pages') || man.pages.length;
  // Photos are held in memory once the set is open, so grading keeps working with the network off.
  openSet({ title: 'Linear equations & fractions — week 12', pages: man.pages.slice(0, limit).map((p) => ({ ...p, mode: 'crop', thumb: 'samples/' + p.file, blob: fetch('samples/' + p.file).then((r) => r.blob()) })) });
};

const own = { files: [] };
const keyLines = () => $('key').value.split('\n').map((s) => s.trim()).filter(Boolean);
function paintOwn() {
  const n = own.files.length, k = keyLines().length;
  $('dropText').textContent = n ? `${n} photo${n > 1 ? 's' : ''} ready. Drop more, or click to add.` : 'Drop homework photos here, or click to choose (JPEG or PNG).';
  $('openOwn').disabled = !(n && k);
  $('ownHint').textContent = n && k ? `${n} photo${n > 1 ? 's' : ''} × ${k} answers each` : 'Add at least one photo and one answer.';
}
function addFiles(list) { for (const f of list) if (/^image\/(jpeg|png)$/.test(f.type)) own.files.push(f); paintOwn(); }
state.addFiles = addFiles; state.draftNote = draftNote;
const drop = $('drop');
drop.onclick = () => $('file').click(); drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } };
$('file').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); };
$('key').oninput = paintOwn; paintOwn();
$('openOwn').onclick = () => {
  const keys = keyLines(), strip = Math.min(40, Math.max(0, +$('strip').value || 0));
  $('banner').textContent = 'Photos are read in this tab and are not stored. If you ask about a wrong answer, that page goes to cloud Gemini with the top strip blacked out. Handwriting can still identify a student.';
  $('banner').className = 'synthetic own';
  openSet({ title: $('title').value.trim() || 'My homework set', pages: own.files.map((f, i) => ({
    file: f.name, student: 'S' + String(i + 1).padStart(2, '0'), mode: 'page', strip, thumb: URL.createObjectURL(f), blob: Promise.resolve(f),
    problems: keys.map((k, j) => ({ q: j + 1, answer_key: k })),
  })) });
};

function openSet(set) {
  state.set = set; $('hero').hidden = true; $('set').hidden = false; $('setTitle').textContent = set.title;
  const n = set.pages.reduce((a, p) => a + p.problems.length, 0);
  $('setSub').textContent = `${set.pages.length} photos · ${n} answers · answer key loaded · students shown by code only`;
  // The reader can misread without flagging it, and a misread changes the grade. Say so next to the grades.
  $('trust').textContent = set.pages[0]?.mode === 'page'
    ? 'Check before you trust a grade. Whole-page reading is the less reliable mode (27 of 30 on our synthetic pages, real handwriting untested). Compare each read with the photo (click a thumbnail to open it) and type over any box that is wrong.'
    : 'Check before you trust a grade. A model reads each answer and a misread changes the grade. Compare each read with the photo (click a thumbnail to open it) and type over any box that is wrong. Tested on these 30 synthetic answers only.';
  for (const p of set.pages) {
    const card = el('article', 'page'); const body = el('div');
    const th = el('div', 'thumb'); th.style.backgroundImage = `url("${p.thumb}")`; th.title = 'Open ' + p.file + ' to compare with the reads'; th.onclick = () => window.open(p.thumb, '_blank', 'noopener');
    if (p.mode === 'page') { th.classList.add('masked'); th.style.setProperty('--strip', p.strip + '%'); }
    body.append(el('h3', '', `Student ${esc(p.student)} <small>· ${esc(p.file)}</small>`));
    for (const q of p.problems) {
      const row = el('div', 'row');
      row.innerHTML = `<span class="q">Q${q.q}</span><input aria-label="Read answer for Q${q.q}" disabled placeholder="not read yet"><span class="chip">Waiting</span><span class="meta">Key: ${esc(q.answer_key)}</span>`;
      const it = { page: p, q, row, input: row.querySelector('input'), chip: row.querySelector('.chip'), meta: row.querySelector('.meta'), status: 'waiting', read: null, edited: false };
      it.input.oninput = () => { it.edited = true; it.read = { final_answer: it.input.value, legible: true }; setStatus(it, grade(it.read, q.answer_key)); };
      state.items.push(it); body.append(row);
    }
    card.append(th, body); $('pages').append(card);
  }
  paintTally();
}

function setStatus(it, s) {
  it.status = s;
  const label = { waiting: 'Waiting', reading: 'Reading', correct: 'Correct', wrong: 'Wrong', check: 'Needs your eyes' }[s];
  it.chip.className = 'chip ' + s; it.chip.textContent = label;
  it.meta.innerHTML = `Key: ${esc(it.q.answer_key)}${it.edited ? ' · corrected by you' : it.read?.where ? ' · read ' + (it.read.where === 'device' ? 'on device' : 'in cloud') : ''}`;
  if (s === 'wrong' && !it.analysis && !it.queued) {
    const b = el('button', 'small ask', 'Where did it go wrong?'); b.onclick = () => askWhy(it); it.meta.append(' ', b);
  }
  if (s !== 'wrong') { it.whyEl?.remove(); it.whyEl = null; it.analysis = null; it.queued = false; }
  paintTally();
}
function paintTally() {
  const c = (s) => state.items.filter((i) => i.status === s).length;
  $('tally').innerHTML = `<span class="ok">${c('correct')} correct</span><span class="bad">${c('wrong')} wrong</span><span class="warn">${c('check')} need your eyes</span><span>${c('waiting') + c('reading')} to read</span>`;
  $('analyzeAll').disabled = !state.items.some((i) => i.status === 'wrong' && !i.analysis && !i.queued);
  paintStudents();
}

// ---------- grade: read on device, decide right/wrong in code ----------
function failRead(it, e) {
  it.read = { final_answer: '', legible: false }; it.input.disabled = false; it.input.placeholder = 'type the answer';
  setStatus(it, 'check'); it.meta.append(' · ' + (e instanceof CapError ? e.message : 'could not read: ' + String(e?.message || e).slice(0, 80)));
}
function takeRead(it, r) {
  it.read = r; it.input.value = r.final_answer ?? ''; it.input.disabled = false; it.input.placeholder = 'type the answer';
  setStatus(it, grade(r, it.q.answer_key));
}
$('grade').onclick = async () => {
  if (state.busy) return; state.busy = true; $('grade').disabled = true;
  try {
    await ready;
    const a = await paintDevice(); const noDevice = a === 'unsupported' || a === 'unavailable';
    if (noDevice && !settings.cloud_read_fallback) throw new Error('this browser has no on-device model, and cloud reading is switched off in the settings.');
    if (!noDevice) {
      say(a === 'available' ? 'Waking the on-device model' : 'Downloading the on-device model (one time)');
      await warmDevice((p) => say(`Downloading the on-device model ${Math.round(p * 100)}%`)); await paintDevice();
    }
    const total = state.items.filter((x) => x.status === 'waiting').length; let i = 0;
    for (const p of state.set.pages) {
      const its = state.items.filter((x) => x.page === p && x.status === 'waiting'); if (!its.length) continue;
      if (p.mode === 'crop') {
        for (const it of its) {
          say(`Reading answer ${++i} of ${total}`); setStatus(it, 'reading'); it.input.placeholder = 'reading';
          try {
            const r = await readAnswer(await imageFor(it), !noDevice);
            log(`Read answer · ${p.student} Q${it.q.q}`, r.where, r.where === 'device' ? 'Nothing left this laptop' : SENT.crop, r.ms); takeRead(it, r);
          } catch (e) { failRead(it, e); }
        }
      } else {
        say(`Reading answers ${i + 1}–${i + its.length} of ${total}`); i += its.length;
        for (const it of its) { setStatus(it, 'reading'); it.input.placeholder = 'reading'; }
        try {
          const r = await readPage(await pageJpeg(p), p.problems.length, !noDevice);
          log(`Read page · ${p.student} (${its.length} answers)`, r.where, r.where === 'device' ? 'Nothing left this laptop' : SENT.page, r.ms);
          for (const it of its) { const a1 = r.answers.find((x) => +x.q === it.q.q); takeRead(it, { final_answer: a1?.final_answer ?? '', legible: !!a1?.legible, where: r.where }); }
        } catch (e) { for (const it of its) failRead(it, e); }
      }
    }
    say('Reading finished. Fix anything marked "Needs your eyes", then ask about the wrong ones.');
  } catch (e) { say('Could not start: ' + (e.message || e)); $('grade').disabled = false; }
  state.busy = false;
};

// ---------- wrong answers only -> cloud ----------
// navigator.onLine can report "offline" on a working connection, so a queued item always has a "Send now" button that tries anyway.
function enqueue(it, text) {
  it.queued = true; if (!state.queue.includes(it)) state.queue.push(it);
  it.whyEl.textContent = text + ' ';
  const b = el('button', 'small', 'Send now'); b.onclick = () => askWhy(it, true); it.whyEl.append(b); paintTally();
}
async function askWhy(it, force = false) {
  it.row.querySelector('.ask')?.remove();
  it.whyEl ??= el('div', 'why'); it.row.after(it.whyEl);
  if (!navigator.onLine && !force) return enqueue(it, 'Queued. This will be sent when the browser is back online.');
  it.queued = false; state.queue = state.queue.filter((x) => x !== it); it.whyEl.innerHTML = 'Asking cloud Gemini about this one problem <span class="skel"></span>';
  try {
    await ready;
    const a = await analyzeWrong({ jpegBase64: await imageFor(it), readAnswer: it.read.final_answer, answerKey: it.q.answer_key, q: it.page.mode === 'page' ? it.q.q : 0 });
    it.analysis = a;
    log(`Explain wrong answer · ${it.page.student} Q${it.q.q}`, a.where, (it.page.mode === 'crop' ? 'One cropped problem image' : SENT.page) + ', the read answer, the key. No name', a.ms);
    it.whyEl.innerHTML = `<b>First wrong line:</b> ${esc(a.first_wrong_step)}<span class="tag">${esc(nice(a.misconception))}</span><br>${esc(a.explanation)}<br><b>Practice:</b><ul>${(a.practice || []).slice(0, 2).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`;
  } catch (e) {
    const m = String(e.message || e);
    if (force && !navigator.onLine && !(e instanceof CapError) && !/App Check|429|quota/i.test(m)) return enqueue(it, 'Could not reach the cloud just now. Still queued.');
    it.whyEl.textContent = e instanceof CapError ? m + ' It resets tomorrow. ' : /App Check/i.test(m) ? 'Cloud Gemini refused the call: this browser is not verified by App Check yet. ' : /429|quota/i.test(m) ? 'The free cloud quota is used up for now. ' : 'Cloud analysis failed: ' + m.slice(0, 140) + ' ';
    const b = el('button', 'small', 'Try again'); b.onclick = () => askWhy(it); it.whyEl.append(b);
  }
  paintTally();
}
async function drainQueue() { const q = state.queue.splice(0); for (const it of q) if (it.status === 'wrong') await askWhy(it); }
$('analyzeAll').onclick = async () => { for (const it of state.items.filter((i) => i.status === 'wrong' && !i.analysis && !i.queued)) await askWhy(it); };

// ---------- by student: score, mistakes, and a note drafted on the device (the only text that carries a name) ----------
function statsOf(code) {
  const its = state.items.filter((i) => i.page.student === code);
  const graded = its.filter((i) => i.status === 'correct' || i.status === 'wrong');
  return {
    its, graded, correct: its.filter((i) => i.status === 'correct').length, check: its.filter((i) => i.status === 'check').length,
    mistakes: its.filter((i) => i.status === 'wrong').map((i) => ({ q: i.q.q, file: i.page.file, got: i.read?.final_answer, key: i.q.answer_key, tag: i.analysis ? nice(i.analysis.misconception) : '' })),
  };
}
function paintStudents() {
  if (!state.items.some((i) => i.status !== 'waiting' && i.status !== 'reading')) return;
  $('byStudent').hidden = false;
  const counts = {}; for (const i of state.items) if (i.status === 'wrong' && i.analysis) counts[nice(i.analysis.misconception)] = (counts[nice(i.analysis.misconception)] || 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  $('patterns').textContent = top.length ? 'Across the set: ' + top.map(([k, v]) => `${k} ×${v}`).join(' · ') : 'Ask about the wrong answers to see which mistakes repeat across the set.';
  for (const code of [...new Set(state.set.pages.map((p) => p.student))]) {
    let s = state.students.get(code);
    if (!s) {
      const card = el('article', 'stu');
      card.innerHTML = `<div class="stu-head"><h3>Student ${esc(code)}</h3><span class="score"></span></div><ul class="miss"></ul>
        <div class="note-row"><input aria-label="Name for Student ${esc(code)}" placeholder="Name (stays on this laptop)" maxlength="40"><button class="small">Draft a note</button></div><div class="note" hidden></div>`;
      s = { card, score: card.querySelector('.score'), miss: card.querySelector('.miss'), name: card.querySelector('input'), btn: card.querySelector('button'), note: card.querySelector('.note') };
      s.btn.onclick = () => writeNote(code); state.students.set(code, s); $('students').append(card);
    }
    const st = statsOf(code);
    s.score.textContent = `${st.correct} of ${st.its.length} correct` + (st.check ? ` · ${st.check} need your eyes` : '');
    s.miss.innerHTML = st.mistakes.length ? st.mistakes.map((m) => `<li>Q${m.q}: wrote <b>${esc(m.got)}</b>, key ${esc(m.key)}${m.tag ? `<span class="tag">${esc(m.tag)}</span>` : ''}</li>`).join('') : `<li class="none">${st.graded.length ? 'No wrong answers so far.' : 'Not graded yet.'}</li>`;
    s.btn.disabled = !st.graded.length;
  }
}
function templateNote(name, st) {
  const m = st.mistakes[0];
  return `${name}, you got ${st.correct} of ${st.its.length} right this week. ` + (m ? `Look again at problem ${m.q}: you wrote ${m.got} and the answer is ${m.key}${m.tag ? ` (${m.tag})` : ''}. We will practice that together next time.` : 'Every answer I checked was correct. Keep going like this.');
}
async function writeNote(code) {
  const s = state.students.get(code), st = statsOf(code), name = s.name.value.trim() || 'there';
  s.note.hidden = false; s.note.innerHTML = 'Writing on this laptop <span class="skel"></span>'; s.btn.disabled = true;
  try {
    await ready;
    if ((await deviceAvailability()) !== 'available') throw new Error('no device model');
    const r = await draftNote({ name, correct: st.correct, total: st.its.length, mistakes: st.mistakes });
    log(`Draft note · ${code}${r.tries > 1 ? ` (${r.tries} tries)` : ''}`, r.where, 'Nothing left this laptop (the name is only in this on-device prompt)', r.ms);
    s.note.innerHTML = r.text
      ? `${esc(r.text)}<small>Drafted on this laptop from the score and the mistakes listed above. Edit before you send it.</small>`
      : `${esc(templateNote(name, st))}<small>The on-device draft mentioned things that are not in the grades (${esc(r.issues.join(', '))}), so this is a fixed template.</small>`;
  } catch {
    s.note.innerHTML = `${esc(templateNote(name, st))}<small>No on-device model here, so this is a fixed template. Names are never sent to the cloud.</small>`;
  }
  s.btn.disabled = false;
}
