# Browser checks

Real-browser checks of the flows that unit tests cannot see (video frames, layout, the loading animation). They drive
the system Chrome through `playwright-core` and mock the API with the app's own contract fixtures, so they need no
backend and no sign-in.

    npm run dev            # in one terminal (http://localhost:5173)
    npm run e2e            # in another; screenshots land in e2e/out/

`CHROME` points at a different browser, `APP` at a different address. `e2e/media/clip.webm` and `frame.png` are a
3-second test video and a picture (made with OpenCV; any small VP8 webm works).

What each script covers:

- `annotate.mjs`: frame stepping, boxes on the right frame, selecting an object from the list.
- `flow.mjs`: the loading animation, Track & fix (a re-anchored frame leaves the list), counts on Track.
- `train.mjs`: the Train page layout (no file tree, chart does not overlap the buttons).
- `terminal.mjs`: the per-job terminal. Only the open job's lines show; lines missed while on another job appear in
  order and once; a refresh restores them; 50,000 live lines keep the DOM under 200 rows and scrolling at one frame
  per refresh (about 16.7 ms, headless).
- `cards.mjs`: a running job's card moves on Home and on All jobs from the live update stream.

In CI (`.github/workflows/ci.yml`, job `web-e2e`) the same scripts run against the dev server with the runner's Chrome
(`CHROME=/usr/bin/google-chrome`, `CI=true` adds `--no-sandbox`). Software rendering there is slower than a desktop GPU, so
the scroll-smoothness limit is relaxed with `FRAME_P95_MS` (default 20 ms).
