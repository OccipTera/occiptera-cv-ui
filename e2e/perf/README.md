# Timing and frame-accuracy harness (design 74, stage 0)

Scripts that measure the Annotate player and the Review step the same way before and after every
stage of design 74, and prove frame accuracy with barcoded fixture videos. They drive the system
Chrome through `playwright-core` (the app's own `e2e/browser.mjs`), so they need no backend: with
`--mock <video file>` the API is routed in the page (like `e2e/annotate.mjs`), and without it the
scripts drive the real app at `--app <url>`.

The fixtures live in `out/` (git-ignored) and are built with `make-fixtures.mjs` (ffmpeg on PATH, or
Docker); the other scripts only read them. Never commit a video or picture file.

## The scripts

| Script | What it measures |
|---|---|
| `frame-barcode.mjs` | A 24-bit frame number as 24 squares of 16x16 px at the top left (384x16). `--self-test` draws 1000 numbers in Chrome and decodes them back; prints `ok 1000/1000`. |
| `make-fixtures.mjs` | Builds the six fixture videos `--print` prints the six ffmpeg command lines; `--verify` decodes every fixture's barcodes. |
| `common.mjs` | Shared helpers: argument parsing, percentiles, CDP throttling, browser launch, opening the app with the mocked API. |
| `mock-app.mjs` | The mocked API for the `--mock` runs: the video with Range support, a workspace whose video facts come from the fixture's `.json` sidecar, review frames and flagged frames. |
| `video-timings.mjs` | The Annotate player: first frame, seeks, single-frame steps, back steps, playback. |
| `review-timings.mjs` | The Review step: All frames next / previous / cold jump, and Flagged next / previous. |
| `frame-accuracy.mjs` | Frame accuracy: for each sampled frame, the frame the app shows (decoded from the barcode) must equal the frame asked for. |

## Running

The app must be running (the launcher serves it; its address is in `APP`). Nothing here starts or
stops a server.

```
node e2e/perf/frame-barcode.mjs --self-test          # ok 1000/1000
node e2e/perf/make-fixtures.mjs --print              # six ffmpeg command lines
node e2e/perf/make-fixtures.mjs --docker cvf-worker-media:latest            # build (omit --docker with ffmpeg on PATH)
node e2e/perf/make-fixtures.mjs --verify --docker cvf-worker-media:latest   # every frame's barcode must decode

# Annotate player, against the real app (no mock):
node e2e/perf/video-timings.mjs --app "$APP" --job 1001
# ...against a mocked video file (proves the script works; NOT a performance number):
node e2e/perf/video-timings.mjs --app "$APP" --job 1001 --mock e2e/perf/out/cfr30.mp4
# ...direct against a range server (the bench method), throttled:
python -I <workspace>/docs/design/74-video-review-performance/bench/rangeserver.py 8765 clip=<file> &
node e2e/perf/video-timings.mjs --direct http://127.0.0.1:8765/v/clip --mbps 50

# Review step:
node e2e/perf/review-timings.mjs --app "$APP" --job 1001 [--mock e2e/perf/out/cfr30.mp4]

# Frame accuracy (expects mismatches on variable-frame-rate fixtures before stage 1):
node e2e/perf/frame-accuracy.mjs --app "$APP" --job 1001 --mock e2e/perf/out/cfr30.mp4 --sample 20
```

`--mbps <n>` throttles the download (CDP, 20 ms latency; 0 = none). `--runs <n>` uses fresh browser
contexts per run (cold cache). `--profile <dir>` opens a persistent headed Chrome so an owner can
sign in once to a deployed app (its cache is
kept between runs, so first-frame and byte figures from a profile are not cold; when a run had to wait for the sign-in, discard it and run again). `--fps <n>` overrides the step size (default: the workspace fps in
app mode, 60 in direct mode). Missing or unknown arguments print the usage and exit 2.

## What each output means

Every script prints ONE JSON line to stdout; everything else goes to stderr.

`video-timings`: `mode` (direct/app), `mbps`, `runs`, `firstFrameMs` (median over runs),
`firstFrameMsAll[]`, `firstFrameP50Ms`, `firstFrameP95Ms`, `seekMs[]`, `seekP50Ms`, `seekP95Ms`,
`stepMs[]`, `stepP50Ms`, `stepP95Ms`, `backStepMs[]`, `backStepP50Ms`, `backStepP95Ms`,
`playback: {framesShown, dropped, stalls, wallMs}`, `timeouts`, and in direct mode `bytes`,
`requests`. A timed-out operation is counted in `timeouts`, never recorded as a normal sample.

`review-timings`: `mbps`, `all: {nextMs[], nextP50Ms, nextP95Ms, prevMs[], prevP50Ms, prevP95Ms,
jumpMs[], jumpP50Ms, jumpP95Ms}`, `flagged: {nextMs[], ..., prevMs[], ...}`, `timeouts`. An
operation is timed from the click or input until the new frame is SHOWN: its picture has loaded (a
real picture, not the blank placeholder) and the view's counter or label shows the new frame (All
frames: no "Loading boxes" skeleton). Measured inside the page with performance.now(), a
MutationObserver and capture-phase load listeners — never with Playwright polling.

`frame-accuracy`: `mock`, `fps`, `frameCount`, `sample`, `checked`, `mismatches`,
`firstMismatches[]` (at most 50), `labelDiffs`, `firstLabelDiffs[]`. Each mismatch prints
`want <n>, decoded <m>, app label <l>` on stderr; the final line is `checked <k> mismatches <m>`.
Exit 1 when there are mismatches, 0 otherwise. Before stage 1 this is EXPECTED to fail on
variable-frame-rate fixtures (the app turns time into a frame with the average fps); the script does
not work around that.

## A note on `--mock` runs

The results of `--mock` runs prove the scripts work, but they are NOT performance numbers: the
route-served requests are not throttled (the mock fulfills them from Node, bypassing the network
stack), so timings under `--mock` are optimistic. Use `--direct` against a range server, or the real
app, for performance numbers.