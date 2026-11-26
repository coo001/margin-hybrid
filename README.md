# Margin

Grade a stack of homework photos on your laptop. Ask the cloud only about the problems a student got wrong.

Margin is a web app for private math tutors, built on **Firebase AI Logic hybrid inference** in desktop Chrome.

- Live demo: https://margin-hybrid-17a85.web.app (desktop Chrome 139+; on other browsers the reads fall back to the cloud)
- License: Apache-2.0
- All sample pages in this repository are synthetic, rendered from handwriting-style fonts by `app/tools/make_samples.py`. There is no real student work here.

## The problem

For example, a tutor with 15 students who each send three photographed pages a week has 45 pages to check. (The numbers are an illustration, not a measured case.) Most answers are usually right, and checking them is the slow, dull part. The useful part is the handful of wrong answers: where did the work go wrong, and what should the student practice next?

Sending every page to a cloud model costs a call per problem and puts each student's name and handwriting on someone else's server. Margin sends neither the right answers nor the names.

## How the work is split

| Step | Where it runs | Firebase AI Logic call | Why there |
|---|---|---|---|
| Read the handwritten final answer of each problem | On device (Gemini Nano in Chrome) | `InferenceMode.PREFER_ON_DEVICE`, image + text in, JSON schema out | Many small reads. Free, works offline, the photo stays on the laptop |
| Decide right or wrong | Plain code (`app/src/grade.js`) | none | A model never decides the grade |
| Explain a wrong answer: first wrong line, misconception tag, two practice problems | Cloud Gemini | `InferenceMode.ONLY_IN_CLOUD`, one problem image, enum + JSON schema out | Multi-step reasoning, needed for a few problems only |
| Draft a note to the student by name | On device | `InferenceMode.ONLY_ON_DEVICE`, text in | The only prompt that contains a name, so it must not leave the laptop |
| Browser without an on-device model | Cloud | the same `PREFER_ON_DEVICE` read falls back | Same flow on any machine |

What the tutor sees:

- **Call ledger.** Every model call is listed with where it ran (taken from `response.inferenceSource`), what was sent, and how long it took.
- **"Needs your eyes".** When the reader reports an answer as not legible, the tutor types it. It is not sent to the cloud behind the tutor's back.
- **Offline.** With the network off, reading and grading keep working. Wrong answers wait in a queue and go to the cloud when the network is back.
- **Names.** Students are shown by code (S01, S02...). The name strip at the top of each page is cropped or blacked out before any model sees the image. The claim is limited to this: names are not sent to the cloud. If there is no on-device model, the note is a fixed template instead of a cloud call.

## Firebase products used

| Product | Use in Margin | Code |
|---|---|---|
| Firebase AI Logic (Gemini Developer API backend) | All four model calls above, through `getGenerativeModel(ai, { mode, inCloudParams, onDeviceParams })` | `app/src/ai.js` |
| App Check | reCAPTCHA Enterprise on the hosted domain, a registered debug token on localhost (dev server only) | `initApp()` in `app/src/ai.js` |
| Remote Config | `cloud_model`, `cloud_daily_cap` (cloud calls per day in this browser), `cloud_read_fallback` (`false` switches reading to `ONLY_ON_DEVICE`). In-app defaults apply offline | `loadSettings()` in `app/src/ai.js` |
| Hosting | The static build | `firebase.json` |

There is no backend of our own and no database. Photos, answer keys and names stay in the browser tab.

## Run locally

Requires a recent Node (built with Node 26) and desktop Chrome 139+ with the Prompt API multimodal flag enabled (`chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`). The first click on "Grade this set" starts the on-device model download if it is not there yet.

```
cd app
cp .env.example .env.local   # Firebase web config, reCAPTCHA Enterprise site key, App Check debug token
npm install
npm run dev                  # http://127.0.0.1:5179
```

Firebase project setup:

1. Create a project (the free Spark plan is enough) and register a web app.
2. AI Logic: enable the Gemini Developer API.
3. App Check: register the web app with reCAPTCHA Enterprise, and add a debug token for localhost.
4. Remote Config (optional): publish `cloud_model`, `cloud_daily_cap`, `cloud_read_fallback`.

`.env.local` is ignored by git. The App Check debug token is read only by the dev server; production builds do not contain it.

## Deploy

```
cd app && npm run build && cd ..
./app/node_modules/.bin/firebase deploy --only hosting   # needs `firebase login` once
```

`.firebaserc` points at the demo project. Change it to your own project ID.

## What was checked

All checks ran in headless desktop Chrome on one Mac, on the 10 synthetic pages (30 answers) in `app/public/samples`. They are not a general accuracy claim.

| Check | Result | How to repeat |
|---|---|---|
| On-device read, one cropped problem per call | 30 of 30 read correctly | `app/public/probe.html`, `node app/tools/run_probe.mjs`, table in `PROBE_RESULT.md` |
| On-device read, one whole page per call | 27 of 30. The 3 misses were read wrong without being flagged | same |
| Network off | 30 on-device reads, 0 cloud calls, grades match the key (25 right, 5 wrong). Back online, the 5 queued analyses ran | `node app/tools/e2e_offline.mjs <dir>` |
| Own photos with a typed answer key | 6 of 6 | `node app/tools/e2e_more.mjs own <dir>` |
| No on-device model | all reads ran in the cloud, 9 of 9 | `node app/tools/e2e_more.mjs fallback <dir>` |
| Hosted build, App Check through reCAPTCHA Enterprise | token exchange 200; 5 on-device reads; 3 cloud-fallback reads, all correct; Remote Config values loaded | `node app/tools/e2e_hosted.mjs <url> <dir>` |

## Known limits

- The bundled sample is read one cropped problem per call because that was the reliable mode. Own photos are read one page per call, which was less reliable on the easiest-looking pages (see the table above). Check the answers Margin read before trusting a grade.
- Own photos have been tried only with the synthetic pages, not with real handwriting.
- The cloud explanation can be wrong. In one run it described a correct line as the mistake. It is a starting point for the tutor, not a verdict.
- On-device reads are slow when the GPU is busy (from about 6 seconds to over a minute per answer on the test Mac).
- The daily cloud cap is counted per browser in `localStorage`. It limits accidental use; it is not a security control.
- On-device inference needs desktop Chrome. Phones and other browsers use the cloud fallback.

## Repository layout

```
app/src/ai.js        every Firebase AI Logic call, App Check, Remote Config
app/src/grade.js     answer comparison (no model)
app/src/main.js      screen, queue, ledger
app/public/samples   10 synthetic homework pages + manifest
app/tools            sample generator, probe runner, end-to-end checks
firebase.json        Hosting config
```

## How this was built

Written for #BuildHybridAI 2026 with an AI coding assistant. No pre-existing code was reused; dependencies are the Firebase JS SDK and Vite.

## License

Apache-2.0. See `LICENSE`.
