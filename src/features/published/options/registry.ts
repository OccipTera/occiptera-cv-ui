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
  /** The group it is shown under on the dataset page. */
  group: 'work' | 'try';
  /** Two letters in the tile on its card. */
  icon: string;
  /** A small tag on the card, e.g. Recommended. */
  tag?: string;
}

export const OPTION_GROUPS: readonly { id: DatasetOption['group']; title: string; hint: string }[] = [
  { id: 'work', title: 'Put this version to work', hint: 'Turn the annotations into a model or files.' },
  { id: 'try', title: 'Try and measure', hint: 'Not built yet. Previews of what is coming.' },
];

export const OPTIONS: readonly DatasetOption[] = [
  { id: 'train', title: 'Train a model', description: 'Fine-tune a YOLO model on this version.', status: 'live', needs: ['A base model', 'Epochs, batch and image size'], outputKind: 'training', group: 'work', icon: 'Tr', tag: 'Recommended' },
  { id: 'export', title: 'Export', description: 'YOLO, COCO JSON, Pascal VOC or mask PNGs.', status: 'live', needs: ['A format'], outputKind: 'export', group: 'work', icon: 'Ex' },
  { id: 'custom-script', title: 'Run a custom script', description: 'Run your own Python against the version and keep what it makes.', status: 'soon', needs: ['A script', 'A Python environment'], group: 'try', icon: 'Py' },
  { id: 'experiment', title: 'Experiment', description: 'Try a recipe on the data and compare the results side by side.', status: 'soon', needs: ['A recipe', 'One or more settings to vary'], group: 'try', icon: 'Xp' },
  { id: 'reinforcement-learning', title: 'Reinforcement learning', description: 'Use the labelled video as the environment for an agent.', status: 'soon', needs: ['A reward definition', 'A policy to start from'], group: 'try', icon: 'RL', tag: 'Advanced' },
  { id: 'evaluate-model', title: 'Evaluate a model', description: 'Score a trained model on this version and see where it is wrong.', status: 'soon', needs: ['A trained model'], group: 'try', icon: 'Ev' },
];

export function findOption(id: string): DatasetOption | undefined {
  return OPTIONS.find((option) => option.id === id);
}
