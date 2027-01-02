import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isApiError } from '@/shared/api/problem.ts';
import { isAway } from '@/shared/lib/idleAway.ts';
import { toast } from '@/shared/ui/toast.ts';

/**
 * What the user is told about a failed request. One message per error `code`
 * (the toast store de-duplicates by key), so ten failed requests for the same
 * reason show one toast, with the trace id to quote.
 */
function describeError(error: unknown): { key: string; message: string } {
  if (isApiError(error)) {
    const ref = error.traceId ? ` (ref ${error.traceId})` : '';
    return { key: error.code, message: `${error.message}${ref}` };
  }
  if (error instanceof TypeError) return { key: 'network', message: 'Could not reach the server. Check your connection.' };
  return { key: 'unknown', message: error instanceof Error ? error.message : 'Something went wrong.' };
}

function report(error: unknown): void {
  // Auth problems have their own prompt; a missing job is the route's error page.
  if (isApiError(error) && (error.status === 401 || error.status === 404)) return;
  const { key, message } = describeError(error);
  toast.error(message, key);
}

export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // Background refetches that fail while data is on screen are not worth a toast.
        if (query.state.data === undefined) report(error);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _onMutateResult, mutation) => {
        // A mutation that shows its error inline (the device refusals under the picker) must not
        // also show the generic toast: the mutation's `meta.inlineCodes` names the codes it shows.
        const inlineCodes = mutation.options.meta?.inlineCodes;
        if (isApiError(error) && Array.isArray(inlineCodes) && inlineCodes.includes(error.code)) return;
        // The same for a mutation that shows every refusal with these statuses (a 409 or 429 under its button).
        const inlineStatuses = mutation.options.meta?.inlineStatuses;
        if (isApiError(error) && Array.isArray(inlineStatuses) && inlineStatuses.includes(error.status)) return;
        report(error);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: true,
        // A hidden, idle tab asks for nothing, also when the network comes back; showing it refetches anyway.
        refetchOnReconnect: () => !isAway(),
        // Retry only what is safe to repeat: network failures and server errors, not 4xx.
        retry: (count, error) => count < 2 && (!isApiError(error) || error.status >= 500),
        // A 503 that says when to come back (the dataset version's images while its index builds) is asked again then, at most 30 s later.
        retryDelay: (count, error) =>
          isApiError(error) && error.status === 503 && error.retryAfterMs !== undefined
            ? Math.min(error.retryAfterMs, 30_000)
            : Math.min(1000 * 2 ** count, 30_000),
      },
      mutations: { retry: false },
    },
  });
  // A downloaded picture is an object URL; free it when its cache entry goes.
  client.getQueryCache().subscribe((event) => {
    if (event.type === 'removed' && event.query.queryKey[0] === 'image' && typeof event.query.state.data === 'string' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(event.query.state.data);
    }
  });
  return client;
}
