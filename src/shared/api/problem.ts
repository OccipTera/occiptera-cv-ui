/**
 * RFC 9457 problem+json errors from the API: a stable `code` to switch
 * on, a `traceId` to quote to support, and for validation failures the fields.
 */

interface FieldError {
  loc: string;
  message: string;
  type: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly traceId: string | undefined;
  readonly errors: FieldError[];
  /** How long the server asked to wait before asking again (`Retry-After`), in milliseconds; undefined when it said nothing usable. */
  readonly retryAfterMs: number | undefined;

  constructor(init: {
    status: number;
    code: string;
    title?: string;
    detail?: string;
    traceId?: string;
    errors?: FieldError[];
    retryAfterMs?: number;
  }) {
    super(init.detail || init.title || `Request failed (${init.status})`);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.title = init.title ?? '';
    this.traceId = init.traceId;
    this.errors = init.errors ?? [];
    this.retryAfterMs = init.retryAfterMs;
  }

  is(code: string): boolean {
    return this.code === code;
  }
}

interface ProblemBody {
  status?: number;
  code?: string;
  title?: string;
  detail?: unknown;
  traceId?: string;
  errors?: FieldError[];
}

/** `Retry-After` as milliseconds: whole seconds, or an HTTP date; undefined when absent or not usable. */
export function retryAfterMs(response: Response): number | undefined {
  const value = response.headers.get('Retry-After')?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

/** Turn a failed response into an {@link ApiError}, tolerating non-JSON bodies. */
export async function errorFromResponse(response: Response): Promise<ApiError> {
  let body: ProblemBody = {};
  try {
    body = (await response.clone().json()) as ProblemBody;
  } catch {
    body = {};
  }
  return new ApiError({
    status: response.status,
    code: typeof body.code === 'string' ? body.code : `http.${response.status}`,
    title: body.title,
    detail: typeof body.detail === 'string' ? body.detail : undefined,
    traceId: body.traceId,
    errors: Array.isArray(body.errors) ? body.errors : undefined,
    retryAfterMs: retryAfterMs(response),
  });
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
