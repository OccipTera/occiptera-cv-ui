import { describe, expect, it } from 'vitest';
import { buildCsp, withCsp } from '../../scripts/csp.mjs';

const options = { apiOrigin: 'https://api.example.com/', storageOrigin: 'https://acct.blob.core.windows.net' };

describe('content security policy', () => {
  it('names only the API, the storage account and the sign-in authority', () => {
    const csp = buildCsp(options);
    expect(csp).toContain("connect-src 'self' https://api.example.com https://acct.blob.core.windows.net https://login.microsoftonline.com");
    expect(csp).toContain("media-src 'self' blob: https://api.example.com https://acct.blob.core.windows.net");
    expect(csp).toContain("img-src 'self' data: blob: https://acct.blob.core.windows.net");
  });

  it('refuses framing, plugins and scripts from anywhere else', () => {
    const csp = buildCsp(options);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(csp).not.toContain('*');
  });

  it('refuses an origin that is missing or not https', () => {
    expect(() => buildCsp({ ...options, apiOrigin: 'http://api.example.com' })).toThrow(/API_ORIGIN/);
    expect(() => buildCsp({ ...options, storageOrigin: '' })).toThrow(/STORAGE_ORIGIN/);
  });

  it('adds the policy next to the headers already in the config', () => {
    const next = withCsp<{ globalHeaders: Record<string, string> }>({ globalHeaders: { 'X-Content-Type-Options': 'nosniff' } }, options);
    expect(next.globalHeaders?.['X-Content-Type-Options']).toBe('nosniff');
    expect(next.globalHeaders?.['Content-Security-Policy']).toContain("default-src 'self'");
  });
});
