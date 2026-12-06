# Timing and frame-accuracy harness (design 74, stage 0)

Scripts that measure the Annotate player and the Review step the same way before and after every
stage of design 74, and prove frame accuracy with barcoded fixture videos. They drive the system
Chrome through `playwright-core` (the app's own `e2e/browser.mjs`), so they need no backend: with
`--mock <video file>` the API is routed in the page (like `e2e/annotate.mjs`), and without it the
scripts drive the real app at `--app <url>`.

The fixtures live in `out/` (git-ignored) and are built with `make-fixtures.mjs` (ffmpeg on PATH, or
Docker); the other scripts only read them. Never commit a video or picture file.

Every `--mock <file>` needs its make-fixtures sidecar `<file>.json` next to it (width, height, fps,
frameCount). A missing or incomplete sidecar is a usage error (exit 2): there is no fallback, because
a guessed frameCount would silently change what is measured. `e2e/media/clip.webm` has no sidecar, so
the `--mock` examples below use `e2e/perf/out/cfr30.mp4`.

## The scripts

| Script | What it measures |
|---|---|
| `frame-barcode.mjs` | A 24-bit frame number as 24 squares of 16x16 px at the top left (384x16). `--self-test` draws 1000 numbers in Chrome and decodes them back, then checks that a blank picture decodes as nothing; prints `ok 1000/1000`. |
| `make-fixtures.mjs` | Builds the six fixture videos `--print` prints the six ffmpeg command lines; `--verify` decodes every fixture's barcodes. |
| `add-edit-list.mjs` | Makes `bframes-elst.mp4` (the B-frame fixture with an edit list) from `bframes.mp4` and its sidecars; no ffmpeg needed. |
| `common.mjs` | Shared helpers: argument parsing, percentiles, CDP throttling, browser launch, opening the app with the mocked API, reading a fixture's sidecar, URL redaction. |
| `mock-app.mjs` | The mocked API for the `--mock` runs: the video with Range support, a workspace whose video facts come from the fixture's `.json` sidecar, review frames and flagged frames. |
| `video-timings.mjs` | The Annotate player: first frame, seeks, single-frame steps, back steps, playback. |
| `review-timings.mjs` | The Review step: All frames next / previous / cold jump, and Flagged next / previous. |
| `frame-accuracy.mjs` | Frame accuracy: for each sampled frame, the frame the app shows (decoded from the barcode) must equal the frame asked for. |
| `copy-switch.mjs` | A smooth copy that turns ready during the session (`--mock <original> --copy <copy>`; same frames, the copy has its own first-frame time): at the next pause the player moves to it on the same frame. Checks the barcode and the "Frame" label before and after. |

With `--mock`, a `<file>.frames.json` beside the video (the server's frame-table JSON, for example
built from the fixture with the media worker's MP4 reader) makes the mocked job frame-exact; without it
the job is mocked as one whose table could not be built.

## Flags

| Flag | Scripts | Meaning |
|---|---|---|
| `--direct <url>` | video-timings | A video URL: a rangeserver path (`http://127.0.0.1:8765/v/clip.webm`) or a blob storage SAS URL. A rangeserver is recognised by its `/stats` (a JSON body with numeric `bytes` and `requests`); for a storage URL the origin's own `/page.html`, `/reset` and `/stats` are never touched — the page is local and the bytes are counted through CDP. |
| `--app <url>` | all | The app address (the launcher puts it in `APP`). |
| `--job <id>` | all | The job to open (with `--app`). |
| `--mbps <n>` | video-timings, review-timings | Download throttle (CDP, 20 ms latency); 0 = none. |
| `--runs <n>` | video-timings | Fresh browser contexts for the seek/step/back/playback loop (default 3). |
| `--first-runs <n>` | video-timings | Fresh browser contexts for the first-frame loop (default 30). An integer >= 1. |
| `--fps <n>` | video-timings | Overrides the step size (1/fps seconds). Default: the workspace fps in app mode, 60 in direct mode. |
| `--back-from <n>` | frame-accuracy | Also goes to frame n and presses "Previous frame" eight times, checking each. |
| `--sample <k>` | frame-accuracy | Checks k evenly spread frames; an integer >= 2 (default: every frame). |
| `--copy <file>` | frame-accuracy, copy-switch | With `--mock`: a smooth copy of it, played instead (the workspace says the copy is ready). `frame-accuracy --detail` then reads the barcode from the original's full-resolution picture shown when paused. |
| `--mock <file>` | all | Routes the API in the page instead of a backend. Needs the `<file>.json` sidecar. |
| `--profile <dir>` | all | Persistent headed Chrome profile so an owner can sign in once. Refused (exit 2) when it resolves inside this repository. |

Missing, unknown or invalid arguments print the usage and exit 2. `--direct` cannot be combined with
`--app`/`--job`. A `--direct` URL is never echoed with its query string: every message the scripts
print goes through `redact()`, which strips the `?...` (and `#...`) of every http(s) URL, so a storage
SAS token cannot reach stdout, stderr, a JSON line, a Playwright error or a stack trace.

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
# ...direct against a blob storage SAS URL (bytes counted through CDP, byteSource "cdp"):
node e2e/perf/video-timings.mjs --direct "https://<account>.blob.core.windows.net/<container>/<file>.mp4?sv=...&sig=..." --first-runs 30

# Review step:
node e2e/perf/review-timings.mjs --app "$APP" --job 1001 [--mock e2e/perf/out/cfr30.mp4]

# Frame accuracy (expects mismatches on variable-frame-rate fixtures before stage 1):
node e2e/perf/frame-accuracy.mjs --app "$APP" --job 1001 --mock e2e/perf/out/cfr30.mp4 --sample 20
```

With `--profile <dir>` the browser keeps one context for the whole run, so a run cannot be fresh: the
cache is cleared with CDP `Network.clearBrowserCache` before every first-frame run instead. Its figures
are still not cold-cache figures (cookies, the service worker and the GPU process stay warm), and when a
run had to wait for the sign-in, discard it and run again.

## What each output means

Every script prints ONE JSON line to stdout; everything else goes to stderr. A `--mock` run carries
`"mock": true` and says once on stderr that its numbers are not performance numbers (the route-served
requests are not throttled).

`video-timings`: `mode` (direct/app), `mock`, `mbps`, `runs`, `firstRuns`, `firstFrameMs` (= p50 over
the first-frame loop), `firstFrameMsAll[]`, `firstFrameP50Ms`, `firstFrameP95Ms`, `seekMs[]`,
`seekP50Ms`, `seekP95Ms`, `stepMs[]`, `stepP50Ms`, `stepP95Ms`, `backStepMs[]`, `backStepP50Ms`,
`backStepP95Ms`, `playbackRuns[]` (one `{framesShown, dropped, stalls, wallMs}` per successful run),
`playback` (the field-by-field sum of `playbackRuns`, or `null` when there are none), `timeouts`, and
in direct mode `byteSource` (`"stats"` for a rangeserver, `"cdp"` for a storage URL), `bytes`,
`requests`. A timed-out operation is counted in `timeouts`, never recorded as a normal sample, and the
p50/p95 of a series that had one is `null`. The arrays hold numbers only.

The first frame is measured in its own loop of `--first-runs` fresh contexts, so it is never mixed with
the seek/step/playback loop; `--runs` fresh contexts measure the operations. In direct mode the bytes
and requests are counted over the operation runs only. A direct run that counted 0 requests is
rejected: the line carries an `error` and the exit status is 1.

`review-timings`: `mock`, `mbps`, `all: {nextMs[], nextP50Ms, nextP95Ms, prevMs[], prevP50Ms,
prevP95Ms, jumpMs[], jumpP50Ms, jumpP95Ms}`, `flagged: {nextMs[], ..., prevMs[], ...}`, `timeouts`.
An operation is timed from the click or input until the new frame is SHOWN: its picture has loaded (a
real picture, not the blank placeholder) and the view's counter or label shows the new frame (All
frames: no "Loading boxes" skeleton). Measured inside the page with performance.now(), a
MutationObserver and capture-phase load listeners — never with Playwright polling. Every series holds
at least 30 samples: when one pass over a page cannot give that many (a short video or a short flagged
list), further fresh pages are opened until it can, and a pass that yields nothing ends the search, so
the array lengths are the real counts.

`frame-accuracy`: `mock`, `fps`, `frameCount`, `sample`, `checked`, `mismatches`,
`firstMismatches[]` (at most 50). A frame is a mismatch when the barcode the app shows is not the frame
asked for, or when the app's own "Frame <m>" label is not it (a missing label counts as a mismatch).
Each mismatch prints `want <n>, decoded <m>, app label <l>` on stderr; the final line is
`checked <k> mismatches <m>`. Before stage 1 mismatches are EXPECTED on variable-frame-rate fixtures
(the app turns time into a frame with the average fps); the script does not work around that.

A blank or unloaded picture never decodes as frame 0: `decode()` returns `null` when a sampled pixel of
a square is transparent, when a square is neither clearly black (< 64) nor clearly white (> 192), or —
when the picture is taller than the 16 px barcode row — when the area below the row is flat (its sampled
brightness spans less than 32).

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every series was measured: no timeouts, no empty series, and (frame-accuracy) no mismatches. |
| 1 | A measurement failed: `timeouts > 0`, an empty series, `playback: null`, a mismatch, or an `error` field (a dead URL, a navigation failure). The JSON line is still printed. |
| 2 | Usage: a missing, unknown or invalid argument (`--sample` below 2, `--first-runs` below 1, a `--mock` file without its sidecar, a `--profile` inside the repository). |