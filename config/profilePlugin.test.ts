import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { configProfilePlugin, readProfile, resolveProfile } from './profilePlugin.ts';

type Middleware = (req: { method: string; url: string }, res: FakeRes, next: () => void) => void;

function pluginMiddleware(root: string, mode = 'development'): Middleware {
  const plugin = configProfilePlugin();
  const middlewares: Middleware[] = [];
  const server = {
    config: { mode, root, logger: { info: () => {} } },
    middlewares: { use: (fn: Middleware) => middlewares.push(fn) },
  };
  // Vite calls configResolved with the resolved config, not the server.
  (plugin.configResolved as ((config: unknown) => void) | undefined)?.(server.config);
  (plugin.configureServer as ((server: unknown) => void) | undefined)?.(server);
  expect(middlewares).toHaveLength(1);
  return middlewares[0]!;
}

interface FakeRes {
  statusCode: number;
  headers: Record<string, string>;
  chunks: string[];
  setHeader: (name: string, value: string) => void;
  end: (body?: string) => void;
}

function fakeRes(): FakeRes {
  const res: FakeRes = {
    statusCode: 0,
    headers: {},
    chunks: [],
    setHeader(name, value) {
      res.headers[name.toLowerCase()] = value;
    },
    end(body) {
      res.chunks.push(body ?? '');
    },
  };
  return res;
}

describe('resolveProfile', () => {
  it('uses local for the plain development mode', () => {
    expect(resolveProfile({}, 'development')).toBe('local');
  });

  it('uses the mode name for any other mode', () => {
    expect(resolveProfile({}, 'dev-remote')).toBe('dev-remote');
  });

  it('lets CVF_PROFILE win over the mode', () => {
    expect(resolveProfile({ CVF_PROFILE: 'dev' }, 'dev-remote')).toBe('dev');
  });

  it('throws on a name that is not lowercase letters, digits and hyphens', () => {
    expect(() => resolveProfile({ CVF_PROFILE: 'Dev' }, 'development')).toThrow(/CVF_PROFILE/);
    expect(() => resolveProfile({ CVF_PROFILE: '-dev' }, 'development')).toThrow(/CVF_PROFILE/);
  });
});

describe('readProfile', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cvf-config-'));

  it('reads the profile file', () => {
    writeFileSync(join(dir, 'one.json'), JSON.stringify({ apiBaseUrl: 'http://a.test' }));
    expect(readProfile(dir, 'one')).toEqual({
      body: { apiBaseUrl: 'http://a.test' },
      files: ['one.json'],
    });
  });

  it('lays me.json over the profile', () => {
    writeFileSync(join(dir, 'two.json'), JSON.stringify({ apiBaseUrl: 'http://a.test', extra: 1 }));
    writeFileSync(join(dir, 'me.json'), JSON.stringify({ apiBaseUrl: 'http://me.test' }));
    expect(readProfile(dir, 'two')).toEqual({
      body: { apiBaseUrl: 'http://me.test', extra: 1 },
      files: ['two.json', 'me.json'],
    });
  });

  it('names the missing file and says to create it', () => {
    expect(() => readProfile(dir, 'missing')).toThrow(/config\/missing\.json/);
    expect(() => readProfile(dir, 'missing')).toThrow(/config\/local\.json/);
  });

  it('names the file with invalid JSON', () => {
    writeFileSync(join(dir, 'broken.json'), '{nope');
    expect(() => readProfile(dir, 'broken')).toThrow(/broken\.json/);
  });
});

describe('the /config.json middleware', () => {
  // The plugin reads profiles from <root>/config, mirroring the repository layout.
  const root = mkdtempSync(join(tmpdir(), 'cvf-config-mw-'));
  const dir = join(root, 'config');
  mkdirSync(dir, { recursive: true });

  it('serves the merged config as JSON with no-store', () => {
    writeFileSync(join(dir, 'local.json'), JSON.stringify({ apiBaseUrl: 'http://a.test' }));
    writeFileSync(join(dir, 'me.json'), JSON.stringify({ connectorDocsUrl: 'https://docs.test' }));
    const use = pluginMiddleware(root);
    const nextCalled = { value: false };
    const res = fakeRes();
    use({ method: 'GET', url: '/config.json' }, res, () => (nextCalled.value = true));
    expect(nextCalled.value).toBe(false);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/json');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(res.chunks.join(''))).toEqual({
      apiBaseUrl: 'http://a.test',
      connectorDocsUrl: 'https://docs.test',
    });
  });

  it('ignores the query string', () => {
    writeFileSync(join(dir, 'local.json'), JSON.stringify({ apiBaseUrl: 'http://a.test' }));
    const use = pluginMiddleware(root);
    const res = fakeRes();
    use({ method: 'GET', url: '/config.json?t=1' }, res, () => {});
    expect(res.statusCode).toBe(200);
  });

  it('answers 404 text when the profile file is missing', () => {
    const use = pluginMiddleware(root, 'nope');
    const res = fakeRes();
    use({ method: 'GET', url: '/config.json' }, res, () => {});
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toBe('text/plain');
    expect(res.chunks.join('')).toContain('config/nope.json');
  });

  it('answers 404 text when the profile file is broken', () => {
    writeFileSync(join(dir, 'bad.json'), '{nope');
    const use = pluginMiddleware(root, 'bad');
    const res = fakeRes();
    use({ method: 'GET', url: '/config.json' }, res, () => {});
    expect(res.statusCode).toBe(404);
    expect(res.chunks.join('')).toContain('bad.json');
  });

  it('passes every other path to next()', () => {
    const use = pluginMiddleware(root);
    const nextCalled = { value: false };
    const res = fakeRes();
    use({ method: 'GET', url: '/src/main.tsx' }, res, () => (nextCalled.value = true));
    expect(nextCalled.value).toBe(true);
    expect(res.statusCode).toBe(0);
  });
});
