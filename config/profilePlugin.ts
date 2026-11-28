import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { parseRuntimeConfig } from '../src/shared/config/runtimeConfig.ts';

/**
 * Serves /config.json from config/<profile>.json while `npm run dev` runs,
 * so the API address comes from a profile file instead of code.
 * The profile is CVF_PROFILE when set, else the Vite mode (plain `vite` = local).
 * config/me.json, when present, is laid over the profile (shallow merge).
 */

const PROFILE_NAME = /^[a-z0-9][a-z0-9-]*$/;

export function resolveProfile(env: { CVF_PROFILE?: string }, mode: string): string {
  const name = env.CVF_PROFILE ?? (mode === 'development' ? 'local' : mode);
  if (!PROFILE_NAME.test(name)) {
    throw new Error(
      `CVF_PROFILE must start with a lowercase letter or digit and contain only lowercase letters, digits and hyphens; got "${name}".`,
    );
  }
  return name;
}

export function readProfile(
  dir: string,
  profile: string,
): { body: Record<string, unknown>; files: string[] } {
  const profilePath = resolve(dir, `${profile}.json`);
  if (!existsSync(profilePath)) {
    throw new Error(
      `config/${profile}.json does not exist. Create it (copy config/local.json and change the address).`,
    );
  }
  const readJson = (path: string): Record<string, unknown> => {
    let raw: string;
    try {
      raw = readFileSync(path, 'utf8');
    } catch {
      throw new Error(`Could not read ${path}.`);
    }
    try {
      const value = JSON.parse(raw);
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error('not an object');
      }
      return value as Record<string, unknown>;
    } catch (error) {
      throw new Error(`${path} is not valid JSON: ${error instanceof Error ? error.message : error}`);
    }
  };
  const files = [`${profile}.json`];
  let body = readJson(profilePath);
  const mePath = resolve(dir, 'me.json');
  if (existsSync(mePath)) {
    body = { ...body, ...readJson(mePath) };
    files.push('me.json');
  }
  return { body, files };
}

export function configProfilePlugin(): Plugin {
  let mode = 'development';
  let root = process.cwd();
  let logged = false;
  return {
    name: 'cvf-config-profile',
    apply: 'serve',
    configResolved(config) {
      mode = config.mode;
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        const path = url.split('?')[0] ?? '';
        if (req.method !== 'GET' || path !== '/config.json') {
          next();
          return;
        }
        try {
          const profile = resolveProfile(process.env, mode);
          const { body, files } = readProfile(resolve(root, 'config'), profile);
          parseRuntimeConfig(body); // a broken profile must not serve a config the app cannot read
          if (!logged) {
            logged = true;
            server.config.logger.info(`[config] profile=${profile} (${files.join('+')})`);
          }
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json');
          res.setHeader('cache-control', 'no-store');
          res.end(JSON.stringify(body));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          res.statusCode = 404;
          res.setHeader('content-type', 'text/plain');
          res.end(message);
        }
      });
    },
  };
}
