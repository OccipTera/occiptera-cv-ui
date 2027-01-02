import { useQueries, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useApi } from '@/app/services.tsx';
import { datasetOutputsOptions } from '@/features/published/queries.ts';
import type { HomeRun } from '@/features/jobs/homeRuns.ts';
import { trainingContractOptions } from '@/features/train/contract.ts';
import { trainingModelsOptions } from '@/features/train/runs.ts';
import { tierHeld, useTierAllowed } from '@/features/train/entitlement.ts';

/** The ids the API accepts: the same characters and length its route checks before it reads anything. */
export const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The most runs a comparison may hold. */
export const MAX_RUNS = 5;

/** The `runs` address as ids: 2 to 5 of the safe characters, each once; null when the list is not that. */
export function parseRunIds(value: string | undefined): string[] | null {
  if (!value) return null;
  const ids = value.split(',');
  if (ids.length < 2 || ids.length > MAX_RUNS) return null;
  if (!ids.every((id) => SAFE_ID.test(id))) return null;
  if (new Set(ids).size !== ids.length) return null;
  return ids;
}

/** The `pick` address as ids: the safe ones, each once, at most five; the ones not in the shown rows are simply not ticked. */
export function parsePickIds(value: string | undefined): string[] {
  if (!value) return [];
  return [...new Set(value.split(',').filter((id) => SAFE_ID.test(id)))].slice(0, MAX_RUNS);
}

/** A finished training run the comparison can take: it carries its id, its dataset version and its task. */
export function isComparableRun(run: HomeRun): boolean {
  return (
    run.kind === 'training' &&
    run.state.toUpperCase() === 'COMPLETED' &&
    run.trainingRunId != null &&
    run.versionId != null &&
    run.datasetId != null &&
    run.task != null &&
    run.task !== ''
  );
}

/** One row as the tick reasoning reads it: the version and the task the first tick fixes. */
export interface ComparableRow {
  datasetId: string | null;
  versionId: string | null;
  task: string;
}

/**
 * Why a row cannot be ticked, or null when it can: once one run is ticked the others must do its dataset
 * version and its task, and after the fifth tick the unticked rows are full. A ticked row is never disabled,
 * so it carries no reason. The order of the reasons is the version, then the task, then the five.
 */
export function tickReason(run: ComparableRow, first: ComparableRow | null, tickedCount: number): string | null {
  if (first == null) return null;
  if (run.datasetId !== first.datasetId || run.versionId !== first.versionId) return 'Different dataset version';
  if (run.task !== first.task) return `Different task: ${run.task}`;
  if (tickedCount >= MAX_RUNS) return 'Five runs at most';
  return null;
}

/**
 * The finished training runs the account may compare: the ones the tier rule holds. The runs list carries no
 * settings, so the outputs of each distinct (dataset, version) among them are read (cached, a handful); a run
 * whose output the account lacks the tier for has no tick box. A run whose output the list does not name stays
 * tickable, so a missing output never hides a tick.
 */
export function useComparable(runs: readonly HomeRun[]): Set<string> {
  const api = useApi();
  const tierAllowed = useTierAllowed();
  const contract = useQuery(trainingContractOptions(api)).data;
  const models = useQuery(trainingModelsOptions(api)).data;
  const comparable = useMemo(() => runs.filter(isComparableRun), [runs]);
  const pairs = useMemo(() => {
    const seen = new Map<string, [string, string]>();
    for (const run of comparable) seen.set(`${run.datasetId}/${run.versionId}`, [run.datasetId!, run.versionId!]);
    return [...seen.values()];
  }, [comparable]);
  const outputs = useQueries({ queries: pairs.map(([datasetId, versionId]) => datasetOutputsOptions(api, datasetId, versionId)) });
  return useMemo(() => {
    const refused = new Set<string>();
    for (const query of outputs) {
      for (const output of query.data?.items ?? []) {
        if (!tierHeld(output.settings, models ?? [], contract, tierAllowed)) refused.add(output.outputId);
      }
    }
    return new Set(comparable.filter((run) => !refused.has(run.trainingRunId!)).map((run) => run.trainingRunId!));
  }, [comparable, outputs, models, contract, tierAllowed]);
}