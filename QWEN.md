# Project instructions: occiptera-cv-ui

The CV Foundry web app (React 19, TypeScript strict, Vite). TanStack Router and Query, MSAL sign-in,
one stylesheet (`src/shared/styles/foundry.css`), and an SVG annotation overlay in video-pixel space.
The typed API client is generated from `contracts/openapi.v1.json`.

## Commands
- Install: `npm ci`
- Dev server: `npm run dev` (http://localhost:5173; the API at http://127.0.0.1:8000 unless `public/config.json` says otherwise)
- Tests: `npm test` (vitest; component tests run the real router and API client against `src/test/mockApi.ts`)
- Type check: `npx tsc --noEmit`
- Lint: `npm run lint`
- Build: `npm run build`
- Regenerate the typed client: `npm run gen:api` (from `contracts/openapi.v1.json`)

## Rules
1. Confirm every route, field and function with a search before using it. Never invent any of them.
2. Do not hand-edit `src/shared/api/schema.d.ts`; the contract in `contracts/openapi.v1.json` is updated
   by the `update-contract.yml` workflow when the API publishes a release.
3. Bounding boxes are in source-video pixels. The app talks only to `/api/v1`.
4. Fixtures in `src/test/fixtures` are real API responses; the API's own test fails when the contract
   changes shape, so the app's tests cannot drift from the server.
5. Never put secrets or machine-specific paths in committed files.
6. Commit messages never mention an AI tool and carry no `Co-Authored-By` trailer. Do not push, and do not touch `development` or `main`; you work only on `qwen/lane-1`.
