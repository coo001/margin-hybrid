// All model calls in Margin go through Firebase AI Logic. Three models, three jobs:
//   reader   - PREFER_ON_DEVICE: reads handwritten final answers (one cropped problem, or one page with the name strip blacked out).
//   analyst  - ONLY_IN_CLOUD:    explains a wrong answer (only ever called for answers the code marked wrong).
//   noter    - ONLY_ON_DEVICE:   drafts the note that contains the student's name, so the typed name is not sent to the cloud.
// Which cloud model, how many cloud calls a day, and whether reads may fall back to cloud come from Firebase Remote Config.
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import { getRemoteConfig, fetchAndActivate, getValue, ensureInitialized } from 'firebase/remote-config';

// Each key is referenced explicitly so the build inlines only these values (never the whole env object).
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY, authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET, messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID, appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
const SITE_KEY = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY || '';
// The App Check debug token exists only in the dev server. Production builds drop this branch.
const DEBUG_TOKEN = import.meta.env.DEV ? import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || '' : '';
export const configured = !!firebaseConfig.apiKey;

// Remote Config keys and their in-app defaults (used offline, or before a template is published).
const DEFAULTS = { cloud_model: 'gemini-3.5-flash-lite', cloud_daily_cap: 40, cloud_read_fallback: true };
export const settings = { ...DEFAULTS, source: 'defaults' };

const ANSWER = { final_answer: { type: 'string' }, legible: { type: 'boolean' } };
const READ_SCHEMA = { type: 'object', properties: ANSWER, required: ['final_answer', 'legible'] };
const PAGE_SCHEMA = {
  type: 'object',
  properties: { answers: { type: 'array', items: { type: 'object', properties: { q: { type: 'integer' }, ...ANSWER }, required: ['q', 'final_answer', 'legible'] } } },
  required: ['answers'],
};
export const MISCONCEPTIONS = ['sign_error', 'arithmetic_slip', 'order_of_operations', 'distribution_error', 'inverse_operation_error', 'fraction_operation_error', 'copying_error', 'other'];
const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    first_wrong_step: { type: 'string' },
    misconception: { type: 'string', enum: MISCONCEPTIONS },
    explanation: { type: 'string' },
    practice: { type: 'array', items: { type: 'string' } },
  },
  required: ['first_wrong_step', 'misconception', 'explanation', 'practice'],
};
const READ_PROMPT = 'This is a photo of one homework problem. Read ONLY what is handwritten inside the box next to "Answer:". Copy it exactly as written (keep minus signs, fractions like 3/4, decimals). Ignore crossed-out work. If the box is empty or you cannot read it with confidence, set legible to false. Return JSON.';
const pagePrompt = (n) => `This is a photo of one homework page with ${n} numbered problems (1 to ${n}), top to bottom. For each problem, read ONLY the student's handwritten final answer. Copy it exactly as written (keep minus signs, fractions like 3/4, decimals). Ignore crossed-out work and the printed question. If a final answer is missing or you cannot read it with confidence, set legible to false for that problem. Return JSON with one entry per problem, q = the problem number.`;

let app, reader, pageReader, analyst, noter;
export function initApp() {
  if (!configured) throw new Error('Firebase config missing. Copy .env.example to .env.local.');
  app = initializeApp(firebaseConfig);
  // App Check is required by Firebase AI Logic. Localhost uses a debug token; hosted builds use reCAPTCHA Enterprise.
  if (DEBUG_TOKEN && ['localhost', '127.0.0.1'].includes(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = DEBUG_TOKEN;
  if (SITE_KEY || self.FIREBASE_APPCHECK_DEBUG_TOKEN) {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(SITE_KEY || 'debug-only'), isTokenAutoRefreshEnabled: true });
  }
}

// Never blocks grading: on a slow or missing network the last activated values (or the defaults) are used.
export async function loadSettings() {
  try {
    const rc = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = 60 * 60 * 1000; rc.settings.fetchTimeoutMillis = 4000;
    rc.defaultConfig = { ...DEFAULTS };
    await ensureInitialized(rc);
    try { await Promise.race([fetchAndActivate(rc), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 4500))]); } catch { /* offline: keep what we have */ }
    const model = getValue(rc, 'cloud_model'), cap = getValue(rc, 'cloud_daily_cap'), fb = getValue(rc, 'cloud_read_fallback');
    if (model.asString()) settings.cloud_model = model.asString();
    if (cap.asNumber() > 0) settings.cloud_daily_cap = cap.asNumber();
    settings.cloud_read_fallback = fb.asBoolean();
    settings.source = [model, cap, fb].some((v) => v.getSource() === 'remote') ? 'Remote Config' : 'defaults';
  } catch { /* Remote Config unavailable: defaults stand */ }
  return settings;
}

export function initModels() {
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const imgIO = { expectedInputs: [{ type: 'image' }, { type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
  const readMode = settings.cloud_read_fallback ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE;
  const mkReader = (schema) => getGenerativeModel(ai, {
    mode: readMode,
    inCloudParams: { model: settings.cloud_model, generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 } },
    onDeviceParams: { createOptions: imgIO, promptOptions: { responseConstraint: schema } },
  });
  reader = mkReader(READ_SCHEMA); pageReader = mkReader(PAGE_SCHEMA);
  analyst = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: { model: settings.cloud_model, generationConfig: { responseMimeType: 'application/json', responseSchema: ANALYSIS_SCHEMA, temperature: 0 } },
  });
  noter = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: { createOptions: { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] } },
  });
}

export async function deviceAvailability() {
  if (!('LanguageModel' in self)) return 'unsupported';
  try { return await LanguageModel.availability({ expectedInputs: [{ type: 'image' }, { type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] }); }
  catch { return 'unsupported'; }
}
// Must be called from a user gesture (Chrome requires user activation to start a model download).
export const warmDevice = (onProgress) => reader.initializeDeviceModel(onProgress);

// ---------- cloud budget: a per-day counter kept in this browser, capped by Remote Config ----------
const dayKey = () => 'margin.cloud.' + new Date().toISOString().slice(0, 10);
export const cloudUsed = () => +(localStorage.getItem(dayKey()) || 0);
export const cloudLeft = () => Math.max(0, settings.cloud_daily_cap - cloudUsed());
const spent = (w) => { if (w === 'cloud') localStorage.setItem(dayKey(), cloudUsed() + 1); };
export class CapError extends Error {}
const needBudget = () => { if (cloudLeft() <= 0) throw new CapError(`Today's cloud limit (${settings.cloud_daily_cap} calls) is used up.`); };

const imagePart = (jpegBase64) => ({ inlineData: { data: jpegBase64, mimeType: 'image/jpeg' } });
const where = (r) => (/on_device/i.test(r.response.inferenceSource || '') ? 'device' : 'cloud');
const done = (r, t, out) => { const w = where(r); spent(w); return { ...out, where: w, ms: Math.round(performance.now() - t) }; };

export async function readAnswer(jpegBase64, deviceReady = true) {
  if (!deviceReady) needBudget();
  const t = performance.now();
  const r = await reader.generateContent([READ_PROMPT, imagePart(jpegBase64)]);
  let out; try { out = JSON.parse(r.response.text()); } catch { out = { final_answer: '', legible: false }; }
  return done(r, t, out);
}

export async function readPage(jpegBase64, n, deviceReady = true) {
  if (!deviceReady) needBudget();
  const t = performance.now();
  const r = await pageReader.generateContent([pagePrompt(n), imagePart(jpegBase64)]);
  let answers = []; try { answers = JSON.parse(r.response.text()).answers || []; } catch { /* nothing usable */ }
  return done(r, t, { answers });
}

export async function analyzeWrong({ jpegBase64, readAnswer: got, answerKey, q }) {
  needBudget();
  const t = performance.now();
  const which = q ? `This is a homework page. Look only at problem ${q} and the student's handwritten work for it.` : `This is one math homework problem with the student's handwritten work.`;
  const prompt = `${which} The student's final answer is "${got}". The correct answer is "${answerKey}".
Find the first line the student wrote that is mathematically wrong and quote it exactly. Skip any line the student crossed out. If every working line is right, or no work is shown, quote the final answer.
Classify the misconception: sign_error (a minus sign was lost or flipped, including subtracting a larger number from a smaller one), arithmetic_slip (a plain add/subtract/multiply/divide mistake with the right method), order_of_operations, distribution_error (brackets expanded wrongly), inverse_operation_error (moved a term or factor across the equals sign with the wrong operation), fraction_operation_error, copying_error (a number was copied wrongly from the line above), other.
Explain it to the tutor in at most two short sentences. State only what is visible on the page; do not guess at steps that are not written.
Write exactly two practice problems that target the same mistake. Return JSON.`;
  const r = await analyst.generateContent([prompt, imagePart(jpegBase64)]);
  return done(r, t, JSON.parse(r.response.text()));
}

// The only prompt that contains a student's name. ONLY_ON_DEVICE: if there is no device model this throws and the caller uses a plain template.
// The model is given the score and the mistake list and nothing else, so anything beyond those is made up.
// noteIssues() is a plain-code check: a draft that carries a number or a claim that is not in the facts is thrown away.
const UNSUPPORTED = /handwrit\w*|neat\w*|effort|hard work|step[- ]by[- ]step|your steps|show\w* your|setting up|set up|equations?|quadratic\w*|word problems?|algebra\w*|geometr\w*|concepts?|last week|as always/gi;
export function noteIssues(text, { correct, total, mistakes }) {
  const facts = [correct, total, ...mistakes.flatMap((m) => [m.q, m.got, m.key, m.tag])].join(' ').toLowerCase();
  const allowed = new Set(facts.match(/\d+(?:\.\d+)?/g) || []);
  const issues = [];
  for (const n of text.match(/\d+(?:\.\d+)?/g) || []) if (!allowed.has(n)) issues.push('number ' + n);
  for (const w of text.match(UNSUPPORTED) || []) if (!facts.includes(w.toLowerCase())) issues.push('"' + w.toLowerCase() + '"');
  if (text.length > 420) issues.push('too long');
  return [...new Set(issues)];
}
export async function draftNote({ name, correct, total, mistakes }) {
  const t = performance.now();
  const list = mistakes.length ? mistakes.map((m) => `- problem ${m.q}: wrote ${m.got}, correct answer ${m.key}${m.tag ? ` (${m.tag})` : ''}`).join('\n') : '- none';
  const ask = mistakes.length
    ? `Write three sentences. First, state the score. Second, name the problem to redo and say what was written and what the correct answer is. Third, a short encouragement.`
    : `Write two sentences only. First, state the score. Second, a short encouragement.`;
  const prompt = `You are a math tutor writing a short note to your student ${name} about this week's homework. Plain text, one paragraph. Start with the name and a comma. No "Hi", no sign-off.
FACTS (this is everything you know):
Score: ${correct} of ${total} correct.
Mistakes:
${list}
${ask}
Use only the FACTS. You have not seen the homework: do not mention topics, problem types, equations, steps, handwriting, effort, earlier weeks, or anything else that is not in the FACTS.`;
  let r, text = '', issues = [], tries = 0;
  while (tries < 2) {
    tries++; r = await noter.generateContent(prompt); text = r.response.text().trim();
    issues = noteIssues(text, { correct, total, mistakes }); if (!issues.length) break;
  }
  return done(r, t, { text: issues.length ? '' : text, rejected: issues.length ? text : '', issues, tries });
}
