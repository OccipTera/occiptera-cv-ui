# Sign-in page: approved design

The owner approved this design on 2027-01-01. Build it exactly as shown: same layout, copy, colours, sizes and motion.
It replaces `src/features/auth/SignInPage.tsx`. No other screen changes.

| File | Use |
|---|---|
| [mockup.html](mockup.html) | The approved page as plain HTML and CSS. **This is the source of truth for every value.** Open it in a browser from a checkout of this repository. |
| [cells-artwork.jpg](cells-artwork.jpg) | The picture behind the boxes, 1800 x 1875. Ship this file; do not redraw or regenerate it. |
| [screenshots/](screenshots) | What each screen must look like. |

Open any state with `mockup.html?theme=light|dark&screen=start|email|connecting|cancelled|linked&via=GitHub|Google|Microsoft|email`.
`mockup.html` is a reference, not code to ship: its script and its `.when` wrappers only switch states. Build React components with
class names, following this repository's conventions.

## Layout

- **860 px and wider:** two panels, 60% picture and 40% sign-in, at least the full window height.
- **Below 860 px:** the sign-in panel only. Do not download the picture there.
- The sign-in column is at most 360 px wide, centred, with the terms line at the bottom of the panel.
- The picture and the SVG boxes share one 1800 x 1875 coordinate space. Keep the image at `object-fit: cover; object-position: 50% 0%` and the SVG at
  `viewBox="0 0 1800 1875" preserveAspectRatio="xMidYMin slice"`, or the boxes come off the cells.
- Seven boxes, in the order and at the positions in the mockup. Labels are only "cell", "nucleus" and "dividing": no scores.

## Screens

| Screen | When | Screenshot |
|---|---|---|
| Start | Nobody is signed in | [desktop light](screenshots/desktop-light.png), [desktop dark](screenshots/desktop-dark.png), [phone light](screenshots/phone-light.png), [phone dark](screenshots/phone-dark.png) |
| Email | "Continue with email" | [phone](screenshots/phone-email.png) |
| Connecting | A provider was chosen, or the email was submitted, and the browser is leaving | [phone](screenshots/phone-connecting.png) |
| Not finished | The person cancelled, or the provider returned an error. Same as Start, with the notice, which names the provider | [phone](screenshots/phone-cancelled.png) |
| Already linked | The email belongs to an account that uses another provider | [phone](screenshots/phone-linked.png) |

On desktop every screen keeps the picture panel; only the 360 px column changes. All five screens exist in light and dark.
There is no separate "Create account" button, and Facebook is removed.

"alex@example.com" and "Google" on the Already linked screen are sample values. Show the person's own email and provider.

## Colours

Use the existing token where the value is the same. The others are deliberate approved values that differ slightly from the app's tokens:
add them to `src/shared/styles/tokens.css` (the one source of colour) as `--auth-*` tokens, and do not change the app's own tokens.

| Role | Light | Dark |
|---|---|---|
| Page | `#FFFFFF` (`--bg`) | `#0B1023` (`--bg`) |
| Button and field | `#FFFFFF` (`--surface`) | `#14192C` (`--surface`) |
| Text | `#14152B` (`--text`) | `#F3F5FB` |
| Secondary text | `#555B6E` | `#A6AEC2` |
| Lines and borders | `#CDD2DE` | `#343B55` |
| Link | `#2563C9` | `#7FB0FF` |
| Notice icon / background / border | `#9A5B00` / `#FFF7E3` / `#EBCF8B` | `#FFC53D` / `#2A2413` / `#5C4A17` |

Same in both themes: primary button, hover border and spinner `#2E73DB` (`--accent`); focus ring `#5C97FF`, 3 px with a 2 px offset;
boxes `#5C97FF` (cell), `#35D3DD` (nucleus), `#FFC53D` (dividing); picture panel `#0D1230`.
The theme comes from the existing `startingTheme()`, and the logo from the existing `BrandLogo`, 168 x 62 px, left aligned.

Use the mockup's font stack on this page. The screenshots were taken on Linux, so letter shapes differ slightly from Windows and macOS.

## Motion

- Boxes fade in one by one: 0.5 s each, the first after 0.5 s, then one every 0.28 s. They then stay.
- The picture and its boxes drift together, scale 1.01 to 1.05 over 48 s, back and forth.
- With `prefers-reduced-motion: reduce` there is no fade, drift or spin, and all boxes show at once. The screenshots were taken this way.

## Accessibility

- Real buttons, a labelled email field, `role="alert"` on the notice and `role="status"` on Connecting. Provider icons are `aria-hidden`.
- The page has one `h1` per screen. The picture's headline is a paragraph, not a heading.
- When the screen changes, move focus to the new screen's heading or field.

## How it meets the current sign-in code

Checked against `src/features/auth` and `src/app/main.tsx` on 2027-01-01.

- `onSignIn()` takes no argument today, so every button opens the same Microsoft Entra page. It needs to say which provider was chosen, and pass the email.
- MSAL's `loginRedirect` accepts `domainHint` and `loginHint`. Microsoft documents
  [`domain_hint=google`](https://learn.microsoft.com/en-us/entra/external-id/customers/concept-authentication-methods-customers) for Google and
  the issuer's domain for a custom OpenID Connect provider. This applies to an Entra External ID tenant: confirm which kind OccipLab uses first.
- **GitHub and Microsoft need set-up outside this repository.** That page lists only Google, Facebook and Apple as built-in social providers. Others go through a
  [custom OpenID Connect provider](https://learn.microsoft.com/en-us/entra/external-id/customers/how-to-custom-oidc-federation-customers).
  GitHub may need a bridging service in between: [one team used Auth0](https://learn.microsoft.com/en-us/answers/questions/5904359/architecture-guidance-request-github-identity-for).
- When a person cancels, `handleRedirectPromise()` can reject. `main.tsx` then shows "OccipLab cannot start". It must show the Not finished screen instead.
  Remember the chosen provider in session storage before leaving, so the notice can name it.
- If the browser's Back button restores the page on Connecting, return to Start.
- **Already linked needs a signal from the identity provider or the API**, and the API contract has none today. Build the screen, and show it only on a real
  signal. Never guess it in the browser, and do not add an unauthenticated lookup that reveals which emails have accounts.
- Terms and Privacy Policy need real addresses from the owner. The mockup's `#terms` and `#privacy` are placeholders.

## Also update

- `src/features/auth/signIn.test.tsx`, which expects the old buttons, and the comment in `SignInPage.tsx` that names Facebook.
- The sign-in line in `docs/user-guide.md`.
- The old `.auth-*` rules in `src/shared/styles/app.css` that nothing uses any more (`node scripts/unused-css.mjs` lists them).

## Picture source and licence

Redrawn in OccipLab's colours from human-cell microscope images in the
[CellProfiler examples](https://github.com/CellProfiler/examples/tree/master/ExampleHuman) (`AS_09125…D03f00d0`, `d1` and `d2`), recorded as CC0 when the artwork
was made, so commercial use is allowed and no credit is required. Keep this note with the file.
