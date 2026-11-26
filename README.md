# Margin

Grade a stack of homework photos on your laptop. Ask the cloud only about the problems marked wrong.

Margin is a web app for private math tutors, built on **Firebase AI Logic hybrid inference** in desktop Chrome.

- Live demo: https://margin-hybrid-17a85.web.app
- Repository: https://github.com/coo001/margin-hybrid
- License: Apache-2.0
- **Status: prototype.** Every result below was measured on 10 synthetic pages (30 answers), rendered from handwriting-style fonts by `app/tools/make_samples.py`. It has not been tested on real handwriting, and no tutor other than the author has used it. There is no real student work in this repository.

## Screenshots

Taken from the hosted build with the sample set. The network was switched off with DevTools emulation in the first one.

| Graded offline: 30 reads on device, 0 in cloud | Wrong answers explained by cloud Gemini | Call ledger |
|---|---|---|
| ![Graded offline](docs/screenshots/3_graded_offline_30_device_0_cloud.jpg) | ![Explanations](docs/screenshots/5_cloud_explains_wrong_answers.jpg) | ![Ledger](docs/screenshots/7_call_ledger.jpg) |

## The problem

For example, a tutor with 15 students who each send three photographed pages a week has 45 pages to check. (The numbers are an illustration, not a measured case.) Most answers are usually right, and checking them is the slow, dull part. The useful part is the handful of wrong answers: where did the work go wrong, and what should the student practice next?

Sending every page to a cloud model costs a call per problem and puts each student's name on someone else's server. In Margin, when the browser has an on-device model, problems graded correct are not sent anywhere, and the name the tutor types is never sent to the cloud.

## How the work is split

| Step | Where it runs | Firebase AI Logic call | Why there |
|---|---|---|---|
| Read the handwritten final answer of each problem | On device (Chrome's built-in model) | `InferenceMode.PREFER_ON_DEVICE`, image + text in, JSON schema out | Many small reads with no cloud call. They cost local time instead (see "What was checked"). Works offline. Nothing is sent during this step |
| Decide right or wrong | Plain code (`app/src/grade.js`) | none | A model never compares the answer with the key. The grade still depends on the read being right |
| Explain a wrong answer: first wrong line, misconception tag, two practice problems | Cloud Gemini | `InferenceMode.ONLY_IN_CLOUD`, one problem image, enum + JSON schema out | Multi-step reasoning, needed for a few problems only |
| Draft a note to the student by name | On device | `InferenceMode.ONLY_ON_DEVICE`, text in | The only prompt that contains a name, so it is created without a cloud path |
| Browser without an on-device model | Cloud | the same `PREFER_ON_DEVICE` read falls back | Same flow on any machine. In this case every read image goes to the cloud |

What the tutor sees:

- **Call ledger.** Every model call is listed with where it ran (taken from `response.inferenceSource`), what was sent, and how long it took.
- **"Check before you trust a grade".** A notice next to the grades says that a misread changes the grade. Every read is an editable box next to the key, the page photo opens with a click, and typing over a read regrades it in code.
- **"Needs your eyes".** When the reader reports an answer as not legible, or returns something that is not a plain number, the row is not graded and the tutor types the answer. It is not sent to the cloud behind the tutor's back.
- **Offline.** With the network off, reading and grading keep working. Wrong answers wait in a queue and go to the cloud when the browser is back online. Each queued item also has a "Send now" button, because `navigator.onLine` can report offline on a working connection.
- **Names.** Students are shown by code (S01, S02...). On the sample set each problem is cropped, so the name box is never in the image; on your own photos the top strip of the page is blacked out before any model sees it. The claim is limited to this: the typed name and the name strip are not sent to the cloud. Handwriting, the working and anything else written on the page can still identify a student, and that is not removed. If there is no on-device model, the note is a fixed template instead of a cloud call.

## What leaves the browser

Margin has no backend of its own and no database. Model calls go through Firebase AI Logic to the Gemini Developer API, and the ledger lists each one.

| Case | Sent to the cloud |
|---|---|
| On-device read | nothing |
| Problem marked wrong, tutor asks why (sample set) | the cropped image of that one problem, the read answer, the key |
| Problem marked wrong, tutor asks why (own photos) | the whole page with the top strip blacked out, the read answer, the key |
| Read in a browser with no on-device model | the same images as above, for every problem or page |
| Note with the student's name | nothing (`ONLY_ON_DEVICE`; a template if there is no on-device model) |

Privacy with real homework photos has not been evaluated.

## The on-device model

Margin uses whatever model Chrome's Prompt API provides; it does not pick one. Firebase's documentation lists desktop Chrome 139 or later for on-device inference. The tests here ran on Chrome 158, where `chrome://on-device-internals` showed the installed component `nano_v3_gpu_component`, version 2025.8.8.1141. How that component maps to the model name in the hackathon brief was not verified, so no model version is claimed.

## Firebase products used

| Product | Use in Margin | Code |
|---|---|---|
| Firebase AI Logic (Gemini Developer API backend) | All four model calls above, through `getGenerativeModel(ai, { mode, inCloudParams, onDeviceParams })` | `app/src/ai.js` |
| App Check | reCAPTCHA Enterprise on the hosted domain, a registered debug token on localhost (dev server only) | `initApp()` in `app/src/ai.js` |
| Remote Config | `cloud_model`, `cloud_daily_cap` (cloud calls per day in this browser), `cloud_read_fallback` (`false` switches reading to `ONLY_ON_DEVICE`). In-app defaults apply offline | `loadSettings()` in `app/src/ai.js` |
| Hosting | The static build | `firebase.json` |

## Run locally

Requires a recent Node (built with Node 26) and desktop Chrome with the Prompt API multimodal flag enabled (`chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`). The first click on "Grade this set" starts the on-device model download if it is not there yet.

```
cd app
cp .env.example .env.local   # Firebase web config, reCAPTCHA Enterprise site key, App Check debug token
npm install
npm run dev                  # http://127.0.0.1:5179
```

Firebase project setup:

1. Create a project (the free Spark plan was enough for everything here) and register a web app.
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

All checks ran in headless desktop Chrome 158 on one Mac, on the 10 synthetic pages (30 answers) in `app/public/samples`. They are not a general accuracy claim.

| Check | Result | How to repeat |
|---|---|---|
| On-device read, one cropped problem per call | 30 of 30 read correctly | `app/public/probe.html`, `node app/tools/run_probe.mjs`, table in `PROBE_RESULT.md` |
| On-device read, one whole page per call | 27 of 30. The 3 misses (one page) came back as `4x=24x=8`, `Answer: 144`, `Answer: x=9` with `legible: true` | same |
| What the app does with those 3 strings | `grade()` returns "Needs your eyes" for all three, because none is a plain number. They are not graded. A misread digit would not be caught this way | `app/src/grade.js` |
| Network off (DevTools emulation) | 30 on-device reads, 0 cloud calls, grades match the key (25 right, 5 wrong). Back online, the 5 queued analyses ran | `node app/tools/e2e_offline.mjs <dir>` |
| Time for the 30 reads | 152 s in the demo recording and 180 s in the end-to-end check, GPU otherwise idle (5 to 6 s per answer). 1,203 s in an earlier recording while another job was using the GPU (about 40 s per answer) | same |
| "Send now" on a queued analysis, hosted build, with `navigator.onLine` forced to `false` | the analysis was queued, then sent and answered after the click | `node app/tools/e2e_sendnow.mjs <url> <dir>` |
| On-device note after the prompt change | 9 drafts read by hand, none with content outside the score and mistake list | not scripted |
| Own photos with a typed answer key | 6 of 6, using two of the synthetic pages as "own photos" | `node app/tools/e2e_more.mjs own <dir>` |
| No on-device model | all reads ran in the cloud, 9 of 9 | `node app/tools/e2e_more.mjs fallback <dir>` |
| Hosted build, App Check through reCAPTCHA Enterprise | token exchange 200; on-device reads; cloud-fallback reads; cloud analyses of wrong answers; Remote Config values loaded | `node app/tools/e2e_hosted.mjs <url> <dir>` |

## Known limits

- **No real handwriting.** Reading accuracy, the rate of unflagged misreads and the time saved are unknown for real homework. The sample pages are clean font renderings.
- **A misread can change a grade without a flag.** Code catches unreadable and non-numeric reads, not a wrong digit. The tutor has to compare the reads with the photo; the app says so next to the grades.
- The bundled sample is read one cropped problem per call because that was the reliable mode. Own photos are read one page per call, which was less reliable (see the table above), and for a wrong answer the whole page goes to the cloud.
- The cloud explanation can be wrong. In one run it described a correct line as the mistake. It is a starting point for the tutor, not a verdict.
- The on-device note can add things that are not in the grades. The prompt lists the only facts it may use, and a code check discards a draft that contains a number or one of a short list of claims that are not in those facts, then uses a template. The check is a word list, not a guarantee. Read the note before sending it.
- On-device reads are slow, and slower when the GPU is busy (about 6 to 40 seconds per answer on the test Mac).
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
