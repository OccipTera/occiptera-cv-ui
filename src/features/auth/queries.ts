import { queryOptions } from '@tanstack/react-query';
import type { Api } from '@/shared/api/client.ts';

export const meKeys = { me: ['me'] as const };

export function meOptions(api: Api) {
  return queryOptions({
    queryKey: meKeys.me,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => (await api.GET('/api/v1/me', { signal })).data!,
  });
}
