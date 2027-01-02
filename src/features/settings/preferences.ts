import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useApi } from '@/app/services.tsx';
import type { Api } from '@/shared/api/client.ts';

/** What the server keeps for a person so it follows them between browsers. Every field is optional. */
const schema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional().catch(undefined),
  classPalette: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).optional().catch(undefined),
  trainingDefaults: z
    .object({
      preset: z.enum(['fast', 'balanced', 'best']).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  terminalDockCollapsed: z.boolean().optional().catch(undefined),
  // The tools pinned to the side panel, at most three; null or missing means nobody has chosen yet.
  pinnedTools: z.array(z.enum(['train', 'evaluate', 'export', 'try', 'compare'])).max(3).nullable().optional().catch(undefined),
});

export type Preferences = z.infer<typeof schema>;

const preferenceKeys = { all: ['preferences'] as const };

export function preferencesOptions(api: Api) {
  return queryOptions({
    queryKey: preferenceKeys.all,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }): Promise<Preferences> => {
      const { data } = await api.GET('/api/v1/me/preferences', { signal });
      const parsed = schema.safeParse(data ?? {});
      return parsed.success ? parsed.data : {};
    },
  });
}

/** The saved preferences, or `{}` until they arrive (every page works without them). */
export function usePreferences(): Preferences {
  const api = useApi();
  return useQuery(preferencesOptions(api)).data ?? {};
}

/**
 * Change some preferences. The screen follows at once; if the server refuses, the old values come back
 * and the shared error toast explains.
 */
export function useUpdatePreferences() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Preferences) => {
      const { data } = await api.PATCH('/api/v1/me/preferences', { body: patch });
      return schema.parse(data ?? {});
    },
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: preferenceKeys.all });
      const before = queryClient.getQueryData<Preferences>(preferenceKeys.all);
      queryClient.setQueryData<Preferences>(preferenceKeys.all, { ...(before ?? {}), ...patch });
      return { before };
    },
    onError: (_error, _patch, context) => {
      queryClient.setQueryData(preferenceKeys.all, context?.before ?? {});
    },
    onSuccess: (saved) => queryClient.setQueryData(preferenceKeys.all, saved),
  });
}
