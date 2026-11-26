import './style.css';
import { initApp, loadSettings, initModels, settings, configured, deviceAvailability, warmDevice, readAnswer, analyzeWrong, draftNote, cloudUsed, CapError } from './ai.js';
import { grade } from './grade.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const say = (t) => { $('status').textContent = t; };
const nice = (s) => String(s || '').replaceAll('_', ' ');
const isGraded = (i) => i.status === 'correct' || i.status === 'wrong';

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
const hasDevice = (a) => !(a === 'unsupported' || a === 'unavailable');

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
// What a cloud call carries. Sample crops are cut below the name box. For your own photos it is exactly the box you drew.
const sentOf = (it) => (it.page.own ? 'The one box you drew for this problem' : 'One cropped problem image, no name');

// ---------- images: every model call gets one problem crop, never a whole page ----------
// Sample pages carry pixel regions. Your own photos carry boxes you drew, stored as fractions of the page.
const toJpeg = (c) => c.toDataURL('image/jpeg', 0.9).split(',')[1];
async function cropJpeg(p, q) {
  const bmp = await createImageBitmap(await p.blob);
  const [x0, y0, x1, y1] = q.norm ? [q.norm[0] * bmp.width, q.norm[1] * bmp.height, q.norm[2] * bmp.width, q.norm[3] * bmp.height].map(Math.round) : q.region;
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), s = Math.min(1, 1280 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(bmp, x0, y0, w, h, 0, 0, c.width, c.height);
  return toJpeg(c);
}
// The same JPEG goes to the model and onto the screen next to the read, so the tutor checks exactly what the model saw.
function imageFor(it) {
  it.jpegP ??= cropJpeg(it.page, it.q).then((j) => { it.crop.src = 'data:image/jpeg;base64,' + j; it.crop.hidden = false; return j; });
  return it.jpegP;
}

// ---------- box picker: drag rectangles on a page photo (fractions of the page) ----------
function picker(host, url, max, boxes, onChange) {
  host.innerHTML = '';
  const wrap = el('div', 'picker'); const img = el('img'); img.src = url; img.alt = 'Homework page to draw problem boxes on'; img.draggable = false; wrap.append(img); host.append(wrap);
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const pos = (e) => { const r = img.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)]; };
  const rect = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const paint = (live) => {
    wrap.querySelectorAll('.box').forEach((b) => b.remove());
    [...boxes, ...(live ? [live] : [])].forEach((b, i) => { const d = el('div', 'box', max() > 1 ? `<b>${i + 1}</b>` : ''); d.style.cssText = `left:${b[0] * 100}%;top:${b[1] * 100}%;width:${(b[2] - b[0]) * 100}%;height:${(b[3] - b[1]) * 100}%`; wrap.append(d); });
  };
  let start = null;
  wrap.onpointerdown = (e) => { if (boxes.length >= max()) return; start = pos(e); try { wrap.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } e.preventDefault(); };
  wrap.onpointermove = (e) => { if (start) paint(rect(start, pos(e))); };
  wrap.onpointerup = (e) => { if (!start) return; const b = rect(start, pos(e)); start = null; if (b[2] - b[0] > 0.03 && b[3] - b[1] > 0.02) boxes.push(b); paint(); onChange(); };
  paint();
  return paint;
}

// ---------- open a set: the bundled sample, or your own photos + answer key + problem boxes ----------
$('open').onclick = async () => {
  const man = await (await fetch('samples/manifest.json')).json();
  const limit = +new URLSearchParams(location.search).get('pages') || man.pages.length;
  // Photos are held in memory once the set is open, so grading keeps working with the network off.
  openSet({ title: 'Linear equations & fractions — week 12', pages: man.pages.slice(0, limit).map((p) => ({ ...p, thumb: 'samples/' + p.file, blob: fetch('samples/' + p.file).then((r) => r.blob()) })) });
};

const own = { files: [], boxes: [], url: '', paint: null };
const keyLines = () => $('key').value.split('\n').map((s) => s.trim()).filter(Boolean);
function paintOwn() {
  const n = own.files.length, k = keyLines().length;
  $('dropText').textContent = n ? `${n} photo${n > 1 ? 's' : ''} ready. Drop more, or click to add.` : 'Drop homework photos here, or click to choose (JPEG or PNG).';
  if (own.boxes.length > k) own.boxes.length = k;
  $('mark').hidden = !(n && k);
  if (n && k) {
    if (!own.url) { own.url = URL.createObjectURL(own.files[0]); own.paint = picker($('markHost'), own.url, () => keyLines().length, own.boxes, paintOwn); }
    own.paint();
    $('markText').textContent = `Step 3. Drag ${k} box${k > 1 ? 'es' : ''} on the first photo, in problem order: one around each problem and its working. Leave the name out. ${own.boxes.length} of ${k} drawn.`;
  }
  $('openOwn').disabled = !(n && k && own.boxes.length === k);
  $('ownHint').textContent = !(n && k) ? 'Add at least one photo and one answer.' : own.boxes.length < k ? `Draw ${k - own.boxes.length} more box${k - own.boxes.length > 1 ? 'es' : ''}.` : `${n} photo${n > 1 ? 's' : ''} × ${k} answers each`;
}
function addFiles(list) { for (const f of list) if (/^image\/(jpeg|png)$/.test(f.type)) own.files.push(f); paintOwn(); }
state.addFiles = addFiles; state.draftNote = draftNote; state.own = own;
const drop = $('drop');
drop.onclick = () => $('file').click(); drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } };
$('file').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); };
$('key').oninput = paintOwn; $('clearBoxes').onclick = () => { own.boxes.length = 0; paintOwn(); }; paintOwn();
$('openOwn').onclick = () => {
  const keys = keyLines();
  $('banner').textContent = 'Your photos are read in this tab and are not stored. Only the boxes you draw are read. If you ask about a wrong answer, that one box goes to cloud Gemini. Handwriting can still identify a student.';
  $('banner').className = 'synthetic own';
  openSet({ title: $('title').value.trim() || 'My homework set', pages: own.files.map((f, i) => ({
    file: f.name, student: 'S' + String(i + 1).padStart(2, '0'), own: true, thumb: URL.createObjectURL(f), blob: Promise.resolve(f),
    problems: keys.map((k, j) => ({ q: j + 1, answer_key: k, norm: own.boxes[j].slice() })),
  })) });
};

function openSet(set) {
  state.set = set; $('hero').hidden = true; $('set').hidden = false; $('setTitle').textContent = set.title;
  const n = set.pages.reduce((a, p) => a + p.problems.length, 0);
  $('setSub').textContent = `${set.pages.length} photos · ${n} answers · answer key loaded · students shown by code only`;
  // The reader can misread without flagging it, and a misread changes the grade. So a grade stays provisional until the tutor confirms the read.
  $('trust').textContent = 'Grades are provisional until you confirm them. A model reads each answer, and a misread changes the grade. Each read sits next to the crop the model saw: confirm it on its own row, type over it, or redraw the crop. There is no confirm-all button. An unconfirmed read is not counted in a score, is not sent to the cloud, and cannot go into a note. The app records your click; it cannot tell whether you looked. '
    + (set.pages[0]?.own ? 'Real handwriting is untested. The boxes from the first photo are reused on every photo, so check that each crop shows the right problem.' : 'Tested on these 30 synthetic answers only, not on real handwriting.');
  for (const p of set.pages) {
    const card = el('article', 'page'); const body = el('div');
    const th = el('div', 'thumb'); th.style.backgroundImage = `url("${p.thumb}")`; th.title = 'Open ' + p.file; th.onclick = () => window.open(p.thumb, '_blank', 'noopener');
    const h = el('h3', '', `Student ${esc(p.student)} <small>· ${esc(p.file)}</small>`);
    // No confirm-all button: each read is confirmed on its own row, next to its crop.
    p.confirmCount = el('span', 'confirm-count', ''); h.append(p.confirmCount); body.append(h);
    for (const q of p.problems) {
      const row = el('div', 'row');
      row.innerHTML = `<span class="q">Q${q.q}</span><input aria-label="Read answer for Q${q.q}" disabled placeholder="not read yet"><span class="chip">Waiting</span><span class="meta">Key: ${esc(q.answer_key)}</span>`;
      const under = el('div', 'under', `<img class="crop" hidden alt="The crop the model read for Q${q.q}" title="Click to enlarge"><div class="acts"></div>`);
      const it = { page: p, q, row, under, card, crop: under.querySelector('.crop'), acts: under.querySelector('.acts'), input: row.querySelector('input'), chip: row.querySelector('.chip'), meta: row.querySelector('.meta'), status: 'waiting', read: null, edited: false, confirmed: false };
      it.crop.onclick = () => it.crop.classList.toggle('zoom');
      // Typing an answer is the tutor's own reading, so it counts as confirmed.
      it.input.oninput = () => { it.edited = true; it.confirmed = true; it.read = { final_answer: it.input.value, legible: true }; setStatus(it, grade(it.read, q.answer_key)); };
      state.items.push(it); body.append(row, under);
    }
    card.append(th, body); $('pages').append(card);
  }
  paintTally();
}

function setStatus(it, s) {
  it.status = s;
  const graded = isGraded(it);
  it.chip.className = 'chip ' + s + (graded && !it.confirmed ? ' pending' : ''); it.chip.textContent = { waiting: 'Waiting', reading: 'Reading', correct: 'Correct', wrong: 'Wrong', check: 'Needs your eyes' }[s];
  it.meta.textContent = `Key: ${it.q.answer_key}` + (it.edited ? ' · typed by you' : (it.read?.where ? ' · read ' + (it.read.where === 'device' ? 'on device' : 'in cloud') : '') + (graded ? (it.confirmed ? ' · confirmed by you' : ' · provisional') : ''));
  if (it.note) { it.meta.append(' · ' + it.note); }
  if (s !== 'wrong') { it.whyEl?.remove(); it.whyEl = null; it.analysis = null; it.queued = false; }
  it.acts.innerHTML = '';
  const add = (cls, text, fn) => { const b = el('button', 'small ' + cls, text); b.onclick = fn; it.acts.append(b); };
  if (graded && !it.confirmed) add('confirm', 'Read matches the crop', () => { it.confirmed = true; setStatus(it, it.status); });
  if (s === 'wrong' && it.confirmed && !it.analysis && !it.queued) add('ask', 'Where did it go wrong?', () => askWhy(it));
  if (s !== 'waiting' && s !== 'reading') add('redraw', 'Redraw crop', () => redraw(it));
  paintTally();
}
function paintTally() {
  const c = (s) => state.items.filter((i) => i.status === s).length;
  const graded = state.items.filter(isGraded), conf = graded.filter((i) => i.confirmed).length;
  $('tally').innerHTML = `<span class="ok">${c('correct')} correct</span><span class="bad">${c('wrong')} wrong</span><span class="warn">${c('check')} need your eyes</span><span>${c('waiting') + c('reading')} to read</span>`
    + (graded.length ? `<span class="${conf === graded.length ? 'ok' : 'warn'}">${conf} of ${graded.length} confirmed by you</span>` : '');
  $('analyzeAll').disabled = !state.items.some((i) => i.status === 'wrong' && i.confirmed && !i.analysis && !i.queued);
  for (const p of state.set?.pages || []) {
    const its = state.items.filter((i) => i.page === p), open = its.filter((i) => isGraded(i) && !i.confirmed).length;
    const g = its.filter(isGraded).length; p.confirmCount.textContent = g ? `${g - open} of ${g} reads confirmed` : ''; p.confirmCount.className = 'confirm-count' + (g && !open ? ' done' : '');
  }
  paintStudents();
}

// ---------- grade: read on device, decide right/wrong in code ----------
function failRead(it, e) {
  it.read = { final_answer: '', legible: false }; it.input.disabled = false; it.input.placeholder = 'type the answer';
  it.note = e instanceof CapError ? e.message : 'could not read: ' + String(e?.message || e).slice(0, 80); setStatus(it, 'check');
}
function takeRead(it, r) {
  it.read = r; it.edited = false; it.confirmed = false; it.note = ''; it.input.value = r.final_answer ?? ''; it.input.disabled = false; it.input.placeholder = 'type the answer';
  setStatus(it, grade(r, it.q.answer_key));
}
async function readOne(it, useDevice) {
  it.note = ''; setStatus(it, 'reading'); it.input.placeholder = 'reading';
  try {
    const r = await readAnswer(await imageFor(it), useDevice);
    log(`Read answer · ${it.page.student} Q${it.q.q}`, r.where, r.where === 'device' ? 'Nothing left this laptop' : sentOf(it), r.ms); takeRead(it, r);
  } catch (e) { failRead(it, e); }
}
$('grade').onclick = async () => {
  if (state.busy) return; state.busy = true; $('grade').disabled = true;
  try {
    await ready;
    const a = await paintDevice(); const dev = hasDevice(a);
    if (!dev && !settings.cloud_read_fallback) throw new Error('this browser has no on-device model, and cloud reading is switched off in the settings.');
    if (dev) {
      say(a === 'available' ? 'Waking the on-device model' : 'Downloading the on-device model (one time)');
      await warmDevice((p) => say(`Downloading the on-device model ${Math.round(p * 100)}%`)); await paintDevice();
    }
    const todo = state.items.filter((x) => x.status === 'waiting'); let i = 0;
    for (const it of todo) { say(`Reading answer ${++i} of ${todo.length}`); await readOne(it, dev); }
    say('Reading finished. Compare each read with its crop and confirm it. Then ask about the wrong ones.');
  } catch (e) { say('Could not start: ' + (e.message || e)); $('grade').disabled = false; }
  state.busy = false;
};

// ---------- recovery: the crop shows the wrong part of the page -> draw the box again on that page, and the answer is read again ----------
function redraw(it) {
  if (it.pickEl) { it.pickEl.remove(); it.pickEl = null; return; }
  const host = el('div', 'repick', `<p class="sub">Drag one box around problem ${it.q.q} and its working on this page. Leave the name out. The answer is read again from the new crop.</p><div></div><button class="small">Cancel</button>`);
  it.pickEl = host; it.card.append(host); host.querySelector('button').onclick = () => redraw(it);
  const boxes = [];
  picker(host.children[1], it.page.thumb, () => 1, boxes, async () => {
    if (!boxes.length) return;
    if (state.busy) { say('Wait for the current reads to finish, then redraw.'); return; }
    host.remove(); it.pickEl = null; it.q.norm = boxes[0]; it.jpegP = null; state.queue = state.queue.filter((x) => x !== it);
    state.busy = true; say(`Reading ${it.page.student} Q${it.q.q} again from the new crop`);
    try { await ready; await readOne(it, hasDevice(await paintDevice())); say('Read again. Compare it with the new crop and confirm it.'); } finally { state.busy = false; }
  });
  host.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ---------- confirmed wrong answers only -> cloud ----------
// navigator.onLine can report "offline" on a working connection, so a queued item always has a "Send now" button that tries anyway.
function enqueue(it, text) {
  it.queued = true; if (!state.queue.includes(it)) state.queue.push(it);
  it.whyEl.textContent = text + ' ';
  const b = el('button', 'small', 'Send now'); b.onclick = () => askWhy(it, true); it.whyEl.append(b); paintTally();
}
async function askWhy(it, force = false) {
  if (it.status !== 'wrong' || !it.confirmed) return;
  it.acts.querySelector('.ask')?.remove();
  it.whyEl ??= el('div', 'why'); it.under.after(it.whyEl);
  if (!navigator.onLine && !force) return enqueue(it, 'Queued. This will be sent when the browser is back online.');
  it.queued = false; state.queue = state.queue.filter((x) => x !== it); it.whyEl.innerHTML = 'Asking cloud Gemini about this one problem <span class="skel"></span>';
  try {
    await ready;
    const a = await analyzeWrong({ jpegBase64: await imageFor(it), readAnswer: it.read.final_answer, answerKey: it.q.answer_key });
    if (!it.whyEl) return; // the read changed while the cloud was answering
    it.analysis = a;
    log(`Explain wrong answer · ${it.page.student} Q${it.q.q}`, a.where, sentOf(it).replace(', no name', '') + ', the confirmed answer, the key. No typed name', a.ms);
    it.whyEl.innerHTML = `<b>First wrong line:</b> ${esc(a.first_wrong_step)}<span class="tag">${esc(nice(a.misconception))}</span><br>${esc(a.explanation)}<br><b>Practice:</b><ul>${(a.practice || []).slice(0, 2).map((p) => `<li>${esc(p)}</li>`).join('')}</ul><small>Written by cloud Gemini from this one crop. It can be wrong: read it against the working.</small>`;
  } catch (e) {
    if (!it.whyEl) return;
    const m = String(e.message || e);
    if (force && !navigator.onLine && !(e instanceof CapError) && !/App Check|429|quota/i.test(m)) return enqueue(it, 'Could not reach the cloud just now. Still queued.');
    it.whyEl.textContent = e instanceof CapError ? m + ' It resets tomorrow. ' : /App Check/i.test(m) ? 'Cloud Gemini refused the call: this browser is not verified by App Check yet. ' : /429|quota/i.test(m) ? 'The free cloud quota is used up for now. ' : 'Cloud analysis failed: ' + m.slice(0, 140) + ' ';
    const b = el('button', 'small', 'Try again'); b.onclick = () => askWhy(it); it.whyEl.append(b);
  }
  paintTally();
}
async function drainQueue() { const q = state.queue.splice(0); for (const it of q) if (it.status === 'wrong') await askWhy(it); }
$('analyzeAll').onclick = async () => { for (const it of state.items.filter((i) => i.status === 'wrong' && i.confirmed && !i.analysis && !i.queued)) await askWhy(it); };

// ---------- by student: score, mistakes, and a note drafted on the device (the only text that carries a name) ----------
function statsOf(code) {
  const its = state.items.filter((i) => i.page.student === code);
  const graded = its.filter(isGraded);
  return {
    its, graded, open: graded.filter((i) => !i.confirmed).length, correct: its.filter((i) => i.status === 'correct' && i.confirmed).length, check: its.filter((i) => i.status === 'check').length,
    mistakes: its.filter((i) => i.status === 'wrong').map((i) => ({ q: i.q.q, file: i.page.file, got: i.read?.final_answer, key: i.q.answer_key, tag: i.analysis ? nice(i.analysis.misconception) : '' })),
  };
}
function paintStudents() {
  if (!state.items.some((i) => i.status !== 'waiting' && i.status !== 'reading')) return;
  $('byStudent').hidden = false;
  const counts = {}; for (const i of state.items) if (i.status === 'wrong' && i.analysis) counts[nice(i.analysis.misconception)] = (counts[nice(i.analysis.misconception)] || 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  $('patterns').textContent = top.length ? 'Across the set: ' + top.map(([k, v]) => `${k} ×${v}`).join(' · ') : 'Confirm the reads, then ask about the wrong answers to see which mistakes repeat across the set.';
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
    s.score.textContent = `${st.correct} of ${st.its.length} confirmed correct` + (st.open ? ` · ${st.open} unconfirmed, not counted` : '') + (st.check ? ` · ${st.check} need your eyes` : '');
    s.miss.innerHTML = st.mistakes.length ? st.mistakes.map((m) => `<li>Q${m.q}: wrote <b>${esc(m.got)}</b>, key ${esc(m.key)}${m.tag ? `<span class="tag">${esc(m.tag)}</span>` : ''}</li>`).join('') : `<li class="none">${st.graded.length ? 'No wrong answers so far.' : 'Not graded yet.'}</li>`;
    s.btn.disabled = s.writing || !st.graded.length || st.open > 0; s.btn.title = st.open ? 'Confirm this student\'s reads first' : '';
  }
}
function templateNote(name, st) {
  const m = st.mistakes[0];
  return `${name}, you got ${st.correct} of ${st.its.length} right this week. ` + (m ? `Look again at problem ${m.q}: you wrote ${m.got} and the answer is ${m.key}${m.tag ? ` (${m.tag})` : ''}. We will practice that together next time.` : 'Every answer I checked was correct. Keep going like this.');
}
async function writeNote(code) {
  const s = state.students.get(code), st = statsOf(code), name = s.name.value.trim() || 'there';
  if (st.open) return;
  s.note.hidden = false; s.note.innerHTML = 'Writing on this laptop <span class="skel"></span>'; s.writing = true; s.btn.disabled = true;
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
  s.writing = false; paintStudents();
}
