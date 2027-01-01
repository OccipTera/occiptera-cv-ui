import { useQuery } from '@tanstack/react-query';
import { Cloud, CircleHelp, Monitor } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { trainingContractOptions, type ContractEvaluationText } from '@/features/train/contract.ts';
import { placementLabel } from './format.ts';

/** The words of the contract's `evaluation` block, with the ones this page cannot do without if an older API sends none. */
const FALLBACK_TEXT: ContractEvaluationText = {
  title: 'Evaluate a model',
  help: '',
  splits: [
    { id: 'val', label: 'Validation', help: '' },
    { id: 'train', label: 'Training', help: '' },
    { id: 'all', label: 'All frames', help: '' },
  ],
  overlapNotes: {
    sameVersion: 'The model trained on these frames, so the scores will look better than they are.',
    sameVideo: 'This version comes from the same video the model trained on, so some frames may be ones it has seen.',
  },
  confusion: 'Counted at {confidence} confidence; a box counts as found when it overlaps a labelled box by at least 50%.',
  worstFramesHelp: '',
  classNotice: '',
};

/** The texts of this page: the contract's, or the built-in ones when the API has none. */
export function useEvaluationText(): ContractEvaluationText {
  const api = useApi();
  const contract = useQuery(trainingContractOptions(api)).data;
  return contract?.evaluation ?? FALLBACK_TEXT;
}

export function PlacementChip({ placement }: { placement: string }) {
  const Icon = placement === 'machine' ? Monitor : placement === 'cloud' ? Cloud : CircleHelp;
  return (
    <span className="ev-chip">
      <Icon aria-hidden="true" />
      {placementLabel(placement)}
    </span>
  );
}

