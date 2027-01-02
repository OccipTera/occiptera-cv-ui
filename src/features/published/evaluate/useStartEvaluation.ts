import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useRef } from 'react';
import { useApi } from '@/app/services.tsx';
import { publishedKeys } from '../queries.ts';
import { evaluationKeys, readEvaluation } from './queries.ts';

/**
 * Starts an evaluation and goes to the Runs page, where the new run sits on top (#837). One Idempotency-Key per attempt, so
 * retrying a request that may have arrived cannot start a second evaluation. The API's refusals (409, 429, 503) are shown by
 * the page under its button, as the API words them, so the app-wide toast is skipped for them.
 */
export function useStartEvaluation(datasetId: string, versionId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const attemptKey = useRef<string | null>(null);
  return useMutation({
    meta: { inlineStatuses: [409, 429, 503] },
    mutationFn: async (choice: { modelRunId: string; split: 'val' | 'train' | 'all' }) => {
      attemptKey.current ??= crypto.randomUUID();
      const response = await api.POST('/api/v1/datasets/{dataset_id}/versions/{version_id}/evaluations', {
        params: { path: { dataset_id: datasetId, version_id: versionId }, header: { 'Idempotency-Key': attemptKey.current } },
        body: choice,
        // The 200 (a finished evaluation of the same weights, version and split) has a body the typed client does not know.
        parseAs: 'json',
      });
      return readEvaluation(response.data);
    },
    onSuccess: () => {
      attemptKey.current = null;
      void queryClient.invalidateQueries({ queryKey: evaluationKeys.list(datasetId, versionId) });
      void queryClient.invalidateQueries({ queryKey: publishedKeys.outputs(datasetId, versionId) });
      void queryClient.invalidateQueries({ queryKey: ['activity', 'runs'] });
      void navigate({ to: '/runs', search: { kind: 'evaluation', dataset: datasetId } });
    },
    onError: () => {
      // A later attempt sends a fresh key.
      attemptKey.current = null;
    },
  });
}
