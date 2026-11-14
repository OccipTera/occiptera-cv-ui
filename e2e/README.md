# Browser checks

Real-browser checks of the flows that unit tests cannot see (video frames, layout, the loading animation). They drive
the system Chrome through `playwright-core` and mock the API with the app's own contract fixtures, so they need no
backend and no sign-in.

    npm run dev            # in one terminal (http://localhost:5173)
    npm run e2e            # in another; screenshots land in e2e/out/

`CHROME` points at a different browser, `APP` at a different address. `e2e/media/clip.webm` and `frame.png` are a
3-second test video and a picture (made with OpenCV; any small VP8 webm works).
