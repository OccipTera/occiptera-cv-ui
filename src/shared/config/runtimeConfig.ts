import { z } from 'zod';

/**
 * Per-environment settings the page reads at start-up from `/config.json`
 * so one build runs against dev and prod by swapping that file.
 *
 *     { "apiBaseUrl": "https://api.example.com" }
 *
 * The dev server serves the file from config/<profile>.json; a production build
 * gets it from its deployment. Without a valid one the app refuses to start.
 */

const httpsUrl = (field: string) =>
  z
    .string()
    .trim()
    .refine((value) => value.startsWith('https://') && URL.canParse(value), {
      error: `"${field}" must be a full address starting with https://`,
    })
    .transform((value) => value.replace(/\/+$/, ''));

const schema = z.object({
  apiBaseUrl: z
    .string({ error: '"apiBaseUrl" is required (the address of the API).' })
    .trim()
    .refine((value) => /^https?:\/\//.test(value) && URL.canParse(value), {
      error: '"apiBaseUrl" must be a full address starting with http:// or https://',
    })
    .transform((value) => value.replace(/\/+$/, '')),
  // The local-compute connector (optional: the app works without them, and says to use the docs).
  connectorDownloadUrl: httpsUrl('connectorDownloadUrl').optional(),
  connectorLinuxDownloadUrl: httpsUrl('connectorLinuxDownloadUrl').optional(),
  connectorDocsUrl: httpsUrl('connectorDocsUrl').optional(),
  // The sign-in page's terms line (optional: the line only shows for the addresses that are present).
  termsUrl: httpsUrl('termsUrl').optional(),
  privacyUrl: httpsUrl('privacyUrl').optional(),
});

export type RuntimeConfig = z.infer<typeof schema>;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export function parseRuntimeConfig(raw: unknown): RuntimeConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ConfigError('config.json must contain a JSON object.');
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new ConfigError(`config.json: ${result.error.issues[0]?.message ?? 'invalid'}`);
  }
  return result.data;
}

interface LoadOptions {
  fetchFn?: typeof fetch;
  production?: boolean;
  url?: string;
}

export async function loadRuntimeConfig(options: LoadOptions = {}): Promise<RuntimeConfig> {
  const fetchFn = options.fetchFn ?? fetch;
  const production = options.production ?? import.meta.env.PROD;

  let response: Response | null = null;
  try {
    response = await fetchFn(options.url ?? '/config.json', { cache: 'no-store' });
  } catch {
    response = null;
  }
  // A dev server answers unknown paths with index.html; that is "no file", not an error.
  const isJson = response?.ok && (response.headers.get('content-type') ?? '').includes('json');
  if (!response || !isJson) {
    if (production) {
      throw new ConfigError(
        'This deployment has no /config.json. Ask whoever deployed it to add one with the API address.',
      );
    }
    throw new ConfigError(
      'The dev server has no /config.json. Create public/config.json with the address of the API: { "apiBaseUrl": "http://127.0.0.1:8000" }.',
    );
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ConfigError('config.json is not valid JSON.');
  }
  return parseRuntimeConfig(body);
}
