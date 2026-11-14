# CV Foundry web app (React)

The rewrite of the browser client (plan 11). It lives beside the old `client/` until it
covers every flow, then replaces it. It talks only to `/api/v1`.

```
npm install
npm run dev        # http://localhost:5173, API at http://127.0.0.1:8000 unless public/config.json says otherwise
npm test           # unit and component tests
npm run lint
npm run build
npm run gen:api    # regenerate src/shared/api/schema.d.ts from ../docs/openapi.v1.json
```

## What is here

| Area | State |
|---|---|
| Runtime config (`/config.json`), typed API client, problem+json errors, token refresh on 401 | done |
| Router with typed routes; the job route owns the job; locked steps redirect | done |
| Home and All jobs (filters in the URL, cursor paging), job cards with live progress | done |
| Live updates: job-updates stream patches the cached lists | done |
| Toasts (one per error code), error boundary, buttons, badges, progress bars | done |
| Sign-in (MSAL, access tokens, silent renewal, session-ended prompt), user menu and profile | done (needs a real Entra tenant to try) |
| Create job (labels, drag-and-drop video, resumable block upload with progress, retry, cancel), delete job | done |
| Annotate: video with frame-accurate stepping, draw / move / resize boxes (SVG overlay), labels, multi-select, undo and redo, autosave, save conflict handling, leave guard | done |
| Terminal under every job: history then live, resumes from the newest line, one buffer per job (most recent 10 kept), virtualised, level and text filters, load older, collapsible; its events refresh the run and check panels | done |
| Track (model, start with idempotency key, run progress, stop, restores after refresh); Fix (quality check, flagged-frame strip, bulk actions, re-anchor in one request) | done |
| Review: one request per frame (picture and boxes always match, late answers ignored), next frames warmed, edit boxes with one batched save of only the changes, use tracked boxes, leave frames out / put back (moves to the next one still in), finish with a confirm and the train step opens, leave guard | done |
| Train (dataset check, base model and settings checked against the server's limits, start with idempotency key, progress, stop, epoch charts, download weights, past runs); dataset files browser | done |
| Background-jobs tray in the top bar; the video link is renewed during playback; an interrupted upload can be continued; unsaved boxes survive a forced sign-in; terminal filters by output kind; reset the quality check | done |
| Settings (theme, label colours, training defaults, output panel; kept on the server, applied at once) | done |

## Look and feel

The visual design is the first client's: `src/shared/styles/foundry.css` is its stylesheet, unchanged, and components use its
class names (`.btn`, `.panel`, `.job-card`, `.step-strip`, ...). New styling goes there, not in per-component files.

## How it is put together

- **Server state** is TanStack Query. Query keys live next to each feature
  (`features/jobs/queries.ts`). Every `queryFn` passes the request `signal`, so leaving
  a page cancels its requests.
- **The route owns the job.** `features/workspace/JobLayout` shows the job whose id is in
  the URL, from one aggregate request. Moving to another job changes the id; nothing of
  the previous job is kept anywhere that could leak.
- **Steps are not client state.** The server derives which steps are open from the job
  (`workflow`), and the app only reads it.
- **Errors** become an `ApiError` with a stable `code` and a `traceId`. A failed request
  shows one toast per code. 401 asks the auth provider for a new token and retries once.
- **Boxes are SVG, not Konva.** The plan named react-konva; the Annotate step shows a handful of boxes per frame, so an SVG overlay in video-pixel space is simpler, accessible, keyed per box and testable without a canvas. Revisit if a step needs hundreds of shapes.
- **One editor per job.** `features/annotate/editorStore` holds the boxes, labels, selection and undo history; `JobLayout` mounts it with the job id as key, so another job always starts clean. Every edit is a pure function on the object map (`editorModel`); a drag is one undo step.
- **Shortcuts are scoped** to the editor region (`useHotkeys`) and ignored while typing in a field.
- **Live progress** comes from `GET /api/v1/me/job-updates` over `fetch` (the token goes
  in a header, never the URL). Events patch the job lists in the query cache, so only
  the card that changed re-renders.

## Testing

Component tests run the real router, providers and API client against a small in-memory
API (`src/test/mockApi.ts`). Fixtures in `src/test/fixtures` are real responses written by
`backend/foundry_api/tests/test_web_contract_fixtures.py`; that test fails when the API
changes shape, so the app's tests cannot drift from the server.

vitest is pinned to 3.x: 4.x and 5.x fail to start tests in this setup (the runner is not
found). Revisit when upgrading.
