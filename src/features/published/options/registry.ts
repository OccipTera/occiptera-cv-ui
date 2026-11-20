/**
 * What can be done with a dataset version (design: docs/design/published-datasets, section 4). Train and Export work; the rest are
 * previews that cannot start anything. A real option replaces a mock by changing its entry to `live` and adding its page to
 * `OptionRoutePage.tsx`.
 */
export type OptionId = 'train' | 'export' | 'custom-script' | 'experiment' | 'reinforcement-learning' | 'evaluate-model';

export interface DatasetOption {
  id: OptionId;
  title: string;
  description: string;
  status: 'live' | 'soon';
  /** What the option will need from you, shown on its preview page. */
  needs: readonly string[];
  /** What its runs are called in the "Made from" list. */
  outputKind?: 'training' | 'export';
}

export const OPTIONS: readonly DatasetOption[] = [
  { id: 'train', title: 'Train a model', description: 'Fine-tune a YOLO model on this version.', status: 'live', needs: ['A base model', 'Epochs, batch and image size'], outputKind: 'training' },
  { id: 'export', title: 'Export', description: 'YOLO, COCO JSON, Pascal VOC or mask PNGs.', status: 'live', needs: ['A format'], outputKind: 'export' },
  { id: 'custom-script', title: 'Run a custom script', description: 'Run your own Python against the version and keep what it makes.', status: 'soon', needs: ['A script', 'A Python environment'] },
  { id: 'experiment', title: 'Experiment', description: 'Try a recipe on the data and compare the results side by side.', status: 'soon', needs: ['A recipe', 'One or more settings to vary'] },
  { id: 'reinforcement-learning', title: 'Reinforcement learning', description: 'Use the labelled video as the environment for an agent.', status: 'soon', needs: ['A reward definition', 'A policy to start from'] },
  { id: 'evaluate-model', title: 'Evaluate a model', description: 'Score a trained model on this version and see where it is wrong.', status: 'soon', needs: ['A trained model'] },
];

export function findOption(id: string): DatasetOption | undefined {
  return OPTIONS.find((option) => option.id === id);
}
