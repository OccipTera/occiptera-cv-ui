# Browser checks

Real-browser checks of the flows that unit tests cannot see (video frames, layout, the loading animation). They drive
the system Chrome through `playwright-core` and mock the API with the app's own contract fixtures, so they need no
backend and no sign-in.

    npm run dev            # in one terminal (http://localhost:5173); on Windows start it from a path with an UPPERCASE drive letter (D:\...)
    npm run e2e            # in another; screenshots land in e2e/out/

`CHROME` points at a different browser, `APP` at a different address. `e2e/media/clip.webm` and `frame.png` are a
3-second test video and a picture (made with OpenCV; any small VP8 webm works).

What each script covers:

- `annotate.mjs`: frame stepping, boxes on the right frame, selecting an object from the list.
- `player-states.mjs`: the Annotate player with a frame table, while it is being indexed, without one, and while dragging the timeline,
  with screenshots in both themes (`e2e/out/annotate-player-*.png`).
- `upload.mjs`: a multi-block upload through the API's block route survives three dropped requests, completes, opens Annotate on the new job, plays from a ticketed link that is renewed without losing the position, and shows the timeline preview (mocked API; screenshots `e2e/out/upload-*.png`).
- `uploads-indicator.mjs`: the uploads pill and panel in the top bar (#259 part 2): the pill's states (percent, checking, failed, ready), the panel's rows and footer, the cancel question, the refused row and the narrow layout, driven by real uploads through the mocked API (screenshots `e2e/out/uploads-*.png`).
- `flow.mjs`: a job opens without the logo cover, Track, and the Flagged view of Review (a re-anchored frame leaves the list).
- `lifecycle.mjs`: a tracking run's life on Track: only what changed, re-tracking everything with its warning, progress that never
  shows 100% while running, a reload mid-run, stopping, and one bar through the quality check.
- `review-fix.mjs`: the All frames view of Review (zoom starts at 100%, the wheel raises it, floors at 100%) and the Flagged view
  (Shift+click ranges, the accept / ignore / not-visible marks that stay on the picture and the strip).
- `train.mjs`: the Train page layout on a dataset version (no file tree, chart does not overlap the buttons). Also resizes the window (1440, 900, 1600) with the charts showing: each plot keeps the width of its box and stays inside its card, no reload.
- `train-page.mjs`: the Train tool page (#845) at /tools/train: the five states - the dataset chooser, the open dataset card with its earlier runs and the settings panel, the open base model list, the banner while a run trains on the version, and the panel after "Use settings" - in light and dark at 1440x900, light at 1280x800 and 390x844 (`e2e/out/train-page-<state>-<theme>-<width>.png`), for comparing with `docs/design/786-train-and-run-pages/mocks/`.
- `core-flow.mjs`: Publish (blocked, then ready, then published as a named dataset: the job stays on Publish and has four steps), the
  dataset page (class balance, what was made from it, back to the job to fix labels), the options page with the live Compare runs
  option and the two previews that are not built yet, an option page under its breadcrumb, the Datasets and Models pages,
  the model page, the old `/jobs/<id>/train` address, and the Activity center (running, while you were away, earlier, the seen dot).
  It also saves screenshots in both themes.
- `compare.mjs`: the Compare runs page (#265): the picker's tick limits and the different-task reason, the empty state, the loading
  shape, the refused comparison, the comparison itself (the letters, "Best" and ties, "Not comparable", "Not used", the unranked
  losses, "Only differences" and its same-settings sentence, the legend hiding one chart's lines, the address and a reload,
  "Change runs" keeping the ticks) and the narrow layout with no sideways scroll, in both themes
  (`e2e/out/compare-<state>[-dark].png`), for comparing with `docs/design/265-compare-experiments/mocks/`.
- `health.mjs`: dataset health (#266): the Health box on the dataset page in its five states, the health report in four, Check this version posting once, and Open in Review landing on its frame (`?frame=`, bad values open on frame 0), at 1440x900 and 1440x2300 in both themes (`e2e/out/dataset-health-box-*.png`, `health-report-*.png`), for comparing with `docs/design/266-dataset-health/mocks/`.
- `readiness.mjs`: the readiness advice (#165): the panel on the dataset page (warnings, single class, nothing flagged), class names and the rare-class mark in Class balance, and the version's health warnings on the Train tool's dataset card (warnings with their health-tab link, clean, and the banner while a run trains), at 1440x900 in both themes (`e2e/out/{dataset,train}-readiness-*.png`), for comparing with `docs/design/165-dataset-readiness/mocks/`.
- `export-retry.mjs`: the retry copy while a failed export waits for its next attempt (workspace#149): the export page and the dataset page for a `QUEUED`-with-error, `RETRYING`, `FAILED` and plain `QUEUED` export output — "Waiting to retry" with the reason and a locked form, "Failed" with the reason and an open form, "Queued" with neither — at 1440x900 in both themes (`e2e/out/export-retry-*.png`).
- `terminal.mjs`: the per-job terminal. Only the open job's lines show; lines missed while on another job appear in
  order and once; a refresh restores them; 50,000 live lines keep the DOM under 200 rows and scrolling at one frame
  per refresh (about 16.7 ms, headless).
- `run-output.mjs`: the training run page's Output dock (#844): at the bottom of the main column beside the settings
  panel and dark in both themes, this run's lines only, the three sizes and the choice the browser remembers, the
  failed run's taller opening, following live lines until the reader scrolls up, the level filter, the search, Copy
  and Download, and the deleted job's one sentence (`e2e/out/run-output-<state>-<theme>-<width>.png`).
- `screens.mjs`: screenshots of Home, All jobs, Datasets, Models, Settings and a job's Annotate step in both themes (`e2e/out/screen-*.png`), for
  comparing the look before and after a design change.
- `datasets-size.mjs`: the size of a dataset in the preview's fact line at 1366x768 in both themes: MB and GB, a dash when unknown, and no
  sideways scroll (`e2e/out/datasets-size*.png`).
- `datasets-preview.mjs`: the Datasets list with its preview (#834): the selected row, the no-pictures, empty and error states, in both
  themes at 1440x1130, 1280x800 and 390x844 (`$SHOTS_DIR`, default `H:/occiptera-cv-workspace/.qwen/acceptance/834-screens/`, as
  `datasets-<state>-<theme>-<width>.png`), for comparing with `docs/design/784-datasets-tools-runs/mocks/`.
- `cards.mjs`: a running job's card moves on Home and on All jobs from the live update stream.
- `jobs-list.mjs`: the Jobs list (design 788): the filter strip's counts add up to All jobs, a filter click changes the address and the
  request (`step=`), pressing the chosen filter again returns to All, an old address value opens the nearest new filter, the next-step
  buttons open where the step lives, the search narrows the list, the live update moves the running job, and dropping a video opens the
  New job dialog; one screenshot per state (`e2e/out/jobs-list-<state>.png`), for comparing with
  `docs/design/788-jobs-and-job-page/mocks/`.
- `review-states.mjs`: one screenshot per state and theme of the Review views (All frames and Flagged: ready, loading, error,
  zoomed) and the New job dialog (default, too-large, beyond-tested), at the owner's mock pixel size (`e2e/out/review-frames-*.png`,
  `e2e/out/upload-limits-*.png`), for comparing the look against `docs/design/74-video-review-performance/mocks/`.
- `job-frame.mjs`: the job frame around the three steps (#788): one header (back, the job's name and its menu, the three
  steps, the button to go on), one picture place, one 320 px panel and the docked Output on Annotate, Track and Review;
  the frames count from 0; at a phone width one column with the steps showing their numbers only; screenshots in both
  themes at 1440x900 and light at 480x800 (`e2e/out/job-frame-<step>-<theme>-<width>.png`), for comparing with the mock.
- `step-bar.mjs`: the job bar's locked steps say why they are locked — a new job (no objects) at Annotate: hovering Track shows
  "Box at least one object first." and Tab-focusing it shows the same, Review shows "Track the objects first.", and the bar keeps
  its 56 px height (mocked API; screenshots `e2e/out/step-bar-hover.png` and `e2e/out/step-bar-focus.png`).
- `gpu-pick.mjs`: the GPU pick (workspace#75) in every mock state and both themes — the Track "Run tracking" card and the Train tool's
  settings panel, cropped to the element (`e2e/out/gpu-<state>.png`, `e2e/out/gpu-<state>-dark.png`), for comparing with
  `docs/design/75-gpu-picker/mocks/`.
- `licence.mjs`: the model licence line under the Base model field on Train (#242): the line and the family warning for a detection and a segmentation model, the Details panel (obligations, checked date, source link), the not-recorded and loading states, the phone width, a `javascript:` or `http:` source shown as text and never a link, HTML in the warning shown literally, licensed models kept out of the list, and Details by keyboard. The mock strips the licence from every model so the not-recorded and source states can be reached (screenshots `e2e/out/licence-*.png`, both themes).
- `segmentation.mjs`: the segmentation screens (#293) in every mock state and both themes — the grouped base-model picker, the
  results panel of a segmentation run (five tiles, the Mask accuracy chart, the Mask shape view) and the sample-masks overlay card
  (grid, larger view, boxes and labels off, unreadable document, three frames, narrow, phone)
  (`e2e/out/seg-<state>.png`, `e2e/out/seg-<state>-dark.png`), for comparing with
  `docs/design/235-common-training-mechanism/mocks/`.
- `obb.mjs`: the oriented-box screens (#459) in both themes — the third picker group, the family hint, the licence line with the AGPL
  warning behind its Details toggle, the earlier runs table, and an OBB run's results (four tiles, Loss with Box position / Box angle /
  Class name, no mask chart, confusion matrix, sample predictions) (`e2e/out/obb-<state>.png`, `-dark.png`), for comparing with
  `docs/design/239-ultralytics-segment-obb/mocks/`.
- `model-licence-options.mjs`: the licence line under each option of the Train page's Base model list (workspace#447): every option
  shows its licence code as a quiet second line, and "Licence not recorded" when no licence is recorded — the phase1 and
  not-recorded states in both themes at 1440x1330 (`e2e/out/model-licence-*.png`), for comparing with
  `docs/design/239-ultralytics-segment-obb/mocks/picker-licence-tags-*.png`.
- `try-model.mjs`: Try a model (#267): the ten mock states in both themes and the two narrow ones at 390 px, one start POST with an
  Idempotency-Key, the image start's raw bytes, the Confidence slider filtering at once and the download carrying it, polling that
  stops when the run is over, and a hostile class name drawn as text (`e2e/out/try-model-<state>[-dark|-narrow].png`), for comparing
  with `docs/design/267-try-a-model/mocks/`.
- `sign-in.mjs`: the sign-in page (#780): the five screens in both themes at 1440x900 and 390x844, the app's page through
  `sign-in-harness.html` beside the approved mock (`e2e/out/sign-in-*.png`, `mock-sign-in-*.png`), the real app's Start screen
  (`sign-in-app-*.png`), the SVG boxes' on-screen rects matching the mock's at four widths, the picture never requested below
  860 px, no animations under reduced motion and no sideways scroll at 390 px.
- `detection-gate.mjs`: the detection gate (#293): the fresh Train page, the open base-model list and the detection results panel
  with its sample card, written to `$OUT` (default `e2e/out/gate`), so the lead can run it before and after a change and compare the
  PNGs byte for byte; deterministic (frozen clock, reduced motion, charts waited for).
- `old-addresses.mjs`: every address of the app (workspace#818): each route of `src/app/routes.tsx` and each old address the redesign
  READMEs keep (784, 786, 788, 790, 792) — one table row per address, checking the final pathname, a heading or role+name, and the
  search values that must survive; an unknown address ends at Home, a locked job's page redirects to its furthest unlocked step.
- `whole-flow.mjs`: the whole path in one browser script (workspace#818): a new video becomes a job, a box is drawn on the canvas,
  tracking runs, a flagged frame is accepted, a version is published, a model is trained and the model is tried on an image — one
  stateful mocked API that moves on as the person acts, steps reached through the app's own buttons and links, found by role and name.

In CI (`.github/workflows/ci.yml`, job `web-e2e`) the same scripts run against the dev server with the runner's Chrome
(`CHROME=/usr/bin/google-chrome`, `CI=true` adds `--no-sandbox`). Software rendering there is slower than a desktop GPU, so
the scroll-smoothness limit is relaxed with `FRAME_P95_MS` (default 20 ms).

## Real-stack checks (upload and playback)

`upload.mjs` and `upload-soak.mjs` are not mocked: they drive a real browser against a real API, Azurite storage, Redis and
the media worker, so they are not part of `npm run e2e`. They were written to close the deploy-time checks.

Start the stack (all on loopback; the ports are chosen so they do not clash with `docker compose up`):

    docker run -d --name cvf-verify-azurite -p 127.0.0.1:20000:10000 -p 127.0.0.1:20001:10001 -p 127.0.0.1:20002:10002 \
        mcr.microsoft.com/azure-storage/azurite:3.35.0 azurite --blobHost 0.0.0.0 --queueHost 0.0.0.0 --tableHost 0.0.0.0 --skipApiVersionCheck --loose
    docker run -d --name cvf-verify-redis -p 127.0.0.1:26379:6379 redis:7.4-alpine

then the API from `backend/` with the Azurite connection strings (Microsoft's published development account) pointed at those
ports, `AUTH_MODE=disabled`, `REDIS_PORT=26379`, `BLOB_PUBLIC_ACCOUNT_URL=http://127.0.0.1:20000/devstoreaccount1`,
`UPLOAD_BLOCK_SIZE_BYTES=4194304` and `BLOB_SIGNED_URL_TTL_SECONDS=150` (so the playback link is renewed within a minute), and
the media image as the worker (`WORKER_QUEUES=jobs-media`, the same strings with `host.docker.internal` in place of `127.0.0.1`).
Put a webm or mp4 of 20 MB or more in `e2e/out/big.webm` (or set `VIDEO`), keep `npm run dev` running, then:

    API=http://127.0.0.1:18000 node e2e/upload.mjs         # dropped connection, resume, signed link, renewal, thumbnail
    node e2e/upload-soak.mjs                                # browser memory while a large file uploads (VIDEO, THROTTLE_MBIT)
