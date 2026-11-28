# occiptera-cv-ui

The CV Foundry web app (React 19, TypeScript strict, Vite, TanStack Router and Query, MSAL sign-in).
It talks only to `/api/v1`: uploads go to Blob Storage in parallel blocks, images and video come back
through short-lived signed links, and live logs and progress arrive over server-sent events.

## Develop
```
npm ci
npm run dev        # http://localhost:5173, API address from config/local.json
npm test           # unit and component tests
npm run lint
npm run build
npm run gen:api    # regenerate src/shared/api/schema.d.ts from contracts/openapi.v1.json
```
The API and its local stack (Azurite, Redis) come from the workspace repository's `dev/compose.yaml`.

## Profiles
The API address comes from `config/<profile>.json`, which the dev server serves as `/config.json`.
`npm run dev` uses the profile `local` (this machine's API); `npm run dev:remote` uses `dev-remote`
(the deployed dev API); `CVF_PROFILE=<name> npm run dev` uses any other profile. Your own overrides
go in `config/me.json` (git-ignored), which is laid over the chosen profile.

## The API contract
`contracts/openapi.v1.json` is the API's published contract. When the API publishes a release, the
`update-contract.yml` workflow downloads it, regenerates the typed client and opens a pull request, so
a change to the API shows up here as a reviewable diff. Do not hand-edit `src/shared/api/schema.d.ts`.

## What is here
The annotation editor (SVG overlay in video-pixel space), the step-by-step job workflow
(annotate, track, fix, review, train), the job lists with live progress, the terminal, the Activity
center and the published-dataset pages. `src/shared/styles/foundry.css` is the one stylesheet;
components use its class names.

## Deploy
A push to `development` builds the app and publishes it to the dev Static Web App (`cvf-dev-spa`);
a manual run of `.github/workflows/deploy.yml` can choose `prod`. The deployment writes the
environment's `config.json` (the API's URL) and the Content-Security-Policy. The infrastructure
repository owns the Static Web App itself.
