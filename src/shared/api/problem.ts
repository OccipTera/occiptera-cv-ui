/**
 * RFC 9457 problem+json errors from the API (plan 05): a stable `code` to switch
 * on, a `traceId` to quote to support, and for validation failures the fields.
 */

export interface FieldError {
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

  constructor(init: {
    status: number;
    code: string;
    title?: string;
    detail?: string;
    traceId?: string;
    errors?: FieldError[];
  }) {
    super(init.detail || init.title || `Request failed (${init.status})`);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.title = init.title ?? '';
    this.traceId = init.traceId;
    this.errors = init.errors ?? [];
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
  });
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
