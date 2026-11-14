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
| Annotate, track and fix, review, train, terminal, settings | not yet; the old client still serves them |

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
