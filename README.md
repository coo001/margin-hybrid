# Margin

Grade a stack of homework photos on your laptop. Ask the cloud only about the problems you confirmed wrong.

Margin is a web app for private math tutors, built on **Firebase AI Logic hybrid inference** in desktop Chrome.

- Live demo: https://margin-hybrid-17a85.web.app
- Repository: https://github.com/coo001/margin-hybrid
- License: Apache-2.0
- **Status: prototype. Real handwriting is not tested.** Every result below was measured on 10 synthetic pages (30 answers), rendered from handwriting-style fonts by `app/tools/make_samples.py`. No real-handwriting pilot was run before the deadline, and no tutor other than the author has used it. In every test run and in the demo video the confirm buttons were clicked by a test script; no person compared reads with crops in those runs. There is no real student work in this repository.

## Screenshots

Taken from the hosted build with the sample set. The network was switched off with DevTools emulation in the first one.

| Graded offline, every grade provisional | Confirmed wrong answers explained by cloud Gemini | Own photo: draw the problem boxes |
|---|---|---|
| ![Graded offline](docs/screenshots/3_graded_offline_provisional.jpg) | ![Explanations](docs/screenshots/5_cloud_explains_confirmed_wrong.jpg) | ![Boxes](docs/screenshots/8_own_photo_draw_boxes.jpg) |

## The problem

For example, a tutor with 15 students who each send three photographed pages a week has 45 pages to check. (The numbers are an illustration, not a measured case.) Most answers are usually right, and checking them is the slow, dull part. The useful part is the handful of wrong answers: where did the work go wrong, and what should the student practice next?

Sending every page to a cloud model costs a call per problem and puts each student's name on someone else's server. In Margin, when the browser has an on-device model, problems graded correct are not sent anywhere, and the name the tutor types is never sent to the cloud.

## How the work is split

| Step | Where it runs | Firebase AI Logic call | Why there |
|---|---|---|---|
| Read the final answer from one cropped problem | On device (Chrome's built-in model) | `InferenceMode.PREFER_ON_DEVICE`, image + text in, JSON schema out | Many small reads with no cloud call. They cost local time instead (see "What was checked"). Works offline. Nothing is sent during this step |
| Decide right or wrong | Plain code (`app/src/grade.js`) | none | A model never compares the answer with the key. The grade still depends on the read being right |
| Confirm the read | The tutor | none | A grade is provisional until the tutor confirms the read next to the crop the model saw, types over it, or redraws the crop |
| Explain a confirmed wrong answer: first wrong line, misconception tag, two practice problems | Cloud Gemini | `InferenceMode.ONLY_IN_CLOUD`, one problem image, enum + JSON schema out | Multi-step reasoning, needed for a few problems only |
| Draft a note to the student by name | On device | `InferenceMode.ONLY_ON_DEVICE`, text in | The only prompt that contains a name, so it is created without a cloud path |
| Browser without an on-device model | Cloud | the same `PREFER_ON_DEVICE` read falls back | Same flow on any machine. In this case every crop goes to the cloud |

What the tutor sees:

- **Call ledger.** Every model call is listed with where it ran (taken from `response.inferenceSource`), what was sent, and how long it took.
- **Confirm before anything counts.** The reader can return a wrong answer without flagging it, and that changes the grade. So each grade starts as provisional. Every read is an editable box beside the exact crop the model was given. The tutor confirms it on its own row ("Read matches the crop"), types over it, or redraws the crop. There is no confirm-all button; an earlier build had a per-page one and it was removed because it confirmed reads nobody had to look at. Until a read is confirmed it is not counted in the student's score, it cannot be sent to the cloud, and the note for that student cannot be drafted. The app records the click. It cannot tell whether the tutor looked. This makes the check a step in the flow; it does not remove the work of looking at every read.
- **"Needs your eyes".** When the reader reports an answer as not legible, or returns something that is not a plain number, the row is not graded and the tutor types the answer. It is not sent to the cloud behind the tutor's back.
- **Offline.** With the network off, reading and grading keep working. Confirmed wrong answers wait in a queue and go to the cloud when the browser is back online. Each queued item also has a "Send now" button, because `navigator.onLine` can report offline on a working connection.
- **Your own photos.** One photo per student, same worksheet. The tutor types the answer key and drags one box around each problem on the first photo. The same boxes (as fractions of the page) are applied to every photo, only those boxes are read, and only the box of a confirmed wrong answer is sent to the cloud. If a photo is framed differently and a crop shows the wrong part of the page, "Redraw crop" on that row lets the tutor draw the box again on that page, and the answer is read again. There is no automatic box detection or page alignment.
- **Names.** Students are shown by code (S01, S02...). Sample crops are cut below the name box. On your own photos the crop is whatever box you drew, so keep the name out of it. The claim is limited to this: the name the tutor types is not sent to the cloud, and whole pages are never sent. Handwriting and the working inside a crop can still identify a student, and that is not removed. If there is no on-device model, the note is a fixed template instead of a cloud call.

## What leaves the browser

Margin has no backend of its own and no database. Model calls go through Firebase AI Logic to the Gemini Developer API, and the ledger lists each one.

| Case | Sent to the cloud |
|---|---|
| On-device read | nothing |
| Unconfirmed read, right or wrong | nothing |
| Confirmed wrong answer, tutor asks why (sample set) | the cropped image of that one problem, the confirmed answer, the key |
| Confirmed wrong answer, tutor asks why (own photos) | the one box the tutor drew for that problem, the confirmed answer, the key |
| Read in a browser with no on-device model | the crop of every problem (not the whole page) |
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
| Whole-page reading | removed from the app after that result. Every model call now gets one problem crop | `app/src/main.js` |
| Network off (DevTools emulation) | 30 on-device reads, 0 cloud calls, grades match the key (25 right, 5 wrong). Back online, the 5 queued analyses ran | `node app/tools/e2e_offline.mjs <dir>` |
| Time for the 30 reads | 225 s in the current demo recording (another job was running on the Mac); 134 s, 152 s and 170 s in earlier recordings and 180 s in the end-to-end check, GPU otherwise idle (4 to 6 s per answer). 1,203 s in an earlier recording while another job was using the GPU (about 40 s per answer) | same |
| "Send now" on a queued analysis, hosted build, with `navigator.onLine` forced to `false` | the analysis was queued, then sent and answered after the click | `node app/tools/e2e_sendnow.mjs <url> <dir>` |
| On-device note after the prompt change | 9 drafts read by hand, none with content outside the score and mistake list | not scripted |
| Own photos: boxes drawn with pointer events, answer key typed | 6 of 6 read as written, using one synthetic page twice as "own photos". Before confirming: no cloud button, "Explain wrong answers" disabled, note buttons disabled. After confirming one page (on the earlier build, with the per-page button that has since been removed; not rerun on this build): its wrong answer went to the cloud with the ledger line "The one box you drew for this problem, the confirmed answer, the key" | `node app/tools/e2e_v3.mjs <url> <dir>` |
| A crop that leaves out the answer box (drawn on purpose) | **Graded "Correct" in 3 of 5 tries, although the student's answer was wrong.** The model never reported the answer as missing. Three times it returned `-3`, the correct solution of the printed question (the student had written 3); once it returned `2` and once `-7` (the current demo recording), both graded wrong. Tries: 1 local, 4 hosted. One more try with "do not solve the problem yourself" added to the read prompt also returned `-3`, so the prompt was left as measured. Only the tutor's look at the crop catches this | `node app/tools/e2e_v3.mjs <url> <dir>`, demo recording |
| Redrawing that crop with the answer box inside | read again as `x = 3`, graded wrong, back to provisional | same |
| No on-device model | all reads ran in the cloud: 9 of 9 on an earlier build, 3 of 3 on the previous build and 3 of 3 on this build in the demo recording | `node app/tools/e2e_more.mjs fallback <dir>` |
| Hosted build, App Check through reCAPTCHA Enterprise | token exchange 200; on-device reads; cloud-fallback reads; cloud analyses of wrong answers; Remote Config values loaded | `node app/tools/e2e_hosted.mjs <url> <dir>` |

On the current build (per-row confirm, no confirm-all), the full sample flow was run once on the hosted app for the demo recording: network off, 30 on-device reads in 225 s, 0 cloud calls, 25 right and 5 wrong, then 5 cloud analyses after the network came back, and one on-device note draft, which the code check rejected (it contained "mastering" and "material"), so the fixed template was shown. **The 30 confirm clicks were made by the recording script (a local helper, not in this repository), one per row. Nobody compared the reads with the crops.** The same is true of the own-photo recording: the script drew the bad box, redrew it and clicked confirm. These runs show what the gate blocks. They are not evidence that a human review catches misreads. `e2e_v3` and the older scripts (`e2e_offline`, `e2e_hosted`, `e2e_sendnow`, `e2e_more`) were updated to click row by row but not rerun on this build.

## Pilot plan (not done yet)

The next step is a pilot on real homework, with consent from the students' families. It will record, per page set:

| Measure | How |
|---|---|
| Read accuracy | reads compared with a hand-made transcript of the same answers |
| Wrong digits the tutor missed | confirmed reads that differ from the transcript |
| Crops redrawn | "Redraw crop" clicks per 100 problems |
| Reads the tutor corrected | typed-over reads per 100 problems |
| Total time | read + confirm + explain, against the same tutor grading the same pages by hand |

Until these exist, this README makes no claim about accuracy or time saved on real homework.

## Known limits

- **No real handwriting.** Reading accuracy, the rate of unflagged misreads and the time saved are unknown for real homework. The sample pages are clean font renderings.
- **A misread can change a grade without a flag.** Code catches unreadable and non-numeric reads. It does not catch a wrong digit, and it does not catch the model answering a problem whose answer box is missing from the crop (see the table above). The confirm step puts the crop next to the read and asks for one click per read, but it relies on the tutor actually looking. A row can still be clicked without looking, and no test here had a person do the comparison.
- **Confirming is work.** 30 answers means 30 comparisons. Whether reading plus confirming is faster than grading by hand has not been measured, and neither has how carefully a tutor still looks at the 30th row.
- Own-photo boxes are drawn by hand once and reused on every photo. Photos framed differently need a redraw per page. The own-photo path was only exercised with the synthetic pages standing in as photos.
- The cloud explanation can be wrong. In one run it described a correct line as the mistake. It is a starting point for the tutor, not a verdict.
- The on-device note can add things that are not in the grades. The prompt lists the only facts it may use, and a code check discards a draft that contains a number or one of a short list of claims that are not in those facts, then uses a template. The check is a word list, not a guarantee. Read the note before sending it.
- On-device reads are slow, and slower when the GPU is busy (about 4 to 40 seconds per answer on the test Mac).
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
