// Content-Security-Policy for the single-page app (plan 08 §3.4).
//
// The policy names the API and the storage account, which differ per environment, so it is
// written into the built staticwebapp.config.json at deploy time (apply-csp.mjs) rather than
// kept in public/. Everything not listed is refused: no third-party scripts, no framing.

const ORIGIN = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i;

function origin(name, value) {
  const v = String(value ?? '').trim().replace(/\/+$/, '');
  if (!ORIGIN.test(v)) throw new Error(`${name} must be an https origin such as https://example.com, got "${value ?? ''}"`);
  return v;
}

/** @param {{apiOrigin: string, storageOrigin: string, authorityOrigin?: string}} o */
export function buildCsp({ apiOrigin, storageOrigin, authorityOrigin = 'https://login.microsoftonline.com' }) {
  const api = origin('API_ORIGIN', apiOrigin);
  const storage = origin('STORAGE_ORIGIN', storageOrigin);
  const authority = origin('AUTHORITY_ORIGIN', authorityOrigin);
  return [
    "default-src 'self'",
    "script-src 'self'",
    // React sets inline style attributes (box positions, progress bars), so styles allow inline.
    "style-src 'self' 'unsafe-inline'",
    `connect-src 'self' ${api} ${storage} ${authority}`,
    `img-src 'self' data: blob: ${storage}`,
    // The job video is streamed from the API with a short-lived ticket, so the API origin is allowed too.
    `media-src 'self' blob: ${api} ${storage}`,
    "font-src 'self'",
    // MSAL renews tokens in a hidden frame on the sign-in authority.
    `frame-src 'self' ${authority}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** Returns a copy of a staticwebapp.config.json object with the policy added to its global headers. */
export function withCsp(config, options) {
  return {
    ...config,
    globalHeaders: { ...(config.globalHeaders ?? {}), 'Content-Security-Policy': buildCsp(options) },
  };
}
