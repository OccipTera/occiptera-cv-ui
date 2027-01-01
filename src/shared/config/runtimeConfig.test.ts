import { describe, expect, it } from 'vitest';
import { ConfigError, loadRuntimeConfig, parseRuntimeConfig } from './runtimeConfig.ts';

const json = (body: unknown, type = 'application/json') =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': type } });

describe('runtime config', () => {
  it('accepts a valid address and strips trailing slashes', () => {
    expect(parseRuntimeConfig({ apiBaseUrl: ' https://api.example.com// ' })).toEqual({
      apiBaseUrl: 'https://api.example.com',
    });
  });

  it('names what is wrong', () => {
    expect(() => parseRuntimeConfig(null)).toThrow(ConfigError);
    expect(() => parseRuntimeConfig({})).toThrow(/apiBaseUrl/);
    expect(() => parseRuntimeConfig({ apiBaseUrl: 'ftp://x' })).toThrow(/http/);
    expect(() => parseRuntimeConfig({ apiBaseUrl: 'not a url' })).toThrow(/apiBaseUrl/);
  });

  it('reads the optional terms and privacy addresses, and refuses the ones that are not https', () => {
    expect(
      parseRuntimeConfig({
        apiBaseUrl: 'https://a.test',
        termsUrl: 'https://a.test/terms',
        privacyUrl: 'https://a.test/privacy',
      }),
    ).toEqual({
      apiBaseUrl: 'https://a.test',
      termsUrl: 'https://a.test/terms',
      privacyUrl: 'https://a.test/privacy',
    });
    expect(() => parseRuntimeConfig({ apiBaseUrl: 'https://a.test', termsUrl: 'http://a.test/terms' })).toThrow(/termsUrl/);
    expect(() => parseRuntimeConfig({ apiBaseUrl: 'https://a.test', privacyUrl: 'not a url' })).toThrow(/privacyUrl/);
  });

  it('reads the file', async () => {
    const config = await loadRuntimeConfig({
      fetchFn: async () => json({ apiBaseUrl: 'https://a.test' }),
      production: true,
    });
    expect(config.apiBaseUrl).toBe('https://a.test');
  });

  it('refuses to start in production without the file, and treats the dev server fallback page as missing', async () => {
    const html = async () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    await expect(loadRuntimeConfig({ fetchFn: html, production: true })).rejects.toThrow(/no \/config.json/);
  });

  it('in development without the file, says to create public/config.json', async () => {
    const html = async () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    await expect(loadRuntimeConfig({ fetchFn: html, production: false })).rejects.toThrow(
      /Create public\/config\.json/,
    );
  });

  it('rejects a file that is present but broken', async () => {
    const bad = async () => new Response('{nope', { status: 200, headers: { 'content-type': 'application/json' } });
    await expect(loadRuntimeConfig({ fetchFn: bad, production: false })).rejects.toThrow(/not valid JSON/);
  });
});
