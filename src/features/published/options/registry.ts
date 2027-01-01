import { BrainCircuit, FileCode, FlaskConical, Gauge, Package, RefreshCcwDot, type LucideIcon } from 'lucide-react';

/**
 * What can be done with a dataset version (design: docs/design/published-datasets, section 4). Train, Export, Evaluate a model and Compare runs
 * work; the rest are previews that cannot start anything. A real option replaces a mock by changing its entry to `live` and adding its page to
 * `OptionRoutePage.tsx`.
 */
export type OptionId = 'train' | 'export' | 'custom-script' | 'experiment' | 'reinforcement-learning' | 'evaluate-model';

interface DatasetOption {
  id: OptionId;
  title: string;
  description: string;
  status: 'live' | 'soon';
  /** What the option will need from you, shown on its preview page. */
  needs: readonly string[];
  /** What its runs are called in the "Made from" list. */
  outputKind?: 'training' | 'export' | 'evaluation';
  /** The group it is shown under on the dataset page. */
  group: 'work' | 'try';
  /** The icon on its card and in lists. */
  icon: LucideIcon;
  /** A small tag on the card, e.g. Advanced. */
  tag?: string;
}

export const OPTION_GROUPS: readonly { id: DatasetOption['group']; title: string; hint: string }[] = [
  { id: 'work', title: 'Put this version to work', hint: 'Turn the annotations into a model or files.' },
  { id: 'try', title: 'Try and measure', hint: 'Not built yet. Previews of what is coming.' },
];

export const OPTIONS: readonly DatasetOption[] = [
  { id: 'train', title: 'Train a model', description: 'Fine-tune a detection or segmentation model on this version.', status: 'live', needs: ['A base model', 'Epochs, batch and image size'], outputKind: 'training', group: 'work', icon: BrainCircuit },
  { id: 'export', title: 'Export', description: 'YOLO, COCO JSON, Pascal VOC or mask PNGs.', status: 'live', needs: ['A format'], outputKind: 'export', group: 'work', icon: Package },
  { id: 'evaluate-model', title: 'Evaluate a model', description: 'Score a trained model on this version and see where it is wrong.', status: 'live', needs: ['A trained model'], outputKind: 'evaluation', group: 'work', icon: Gauge },
  { id: 'custom-script', title: 'Run a custom script', description: 'Run your own Python against the version and keep what it makes.', status: 'soon', needs: ['A script', 'A Python environment'], group: 'try', icon: FileCode },
  { id: 'experiment', title: 'Compare runs', description: 'Compare two to five finished training runs of this version side by side.', status: 'live', needs: ['Two to five finished runs'], group: 'work', icon: FlaskConical },
  { id: 'reinforcement-learning', title: 'Reinforcement learning', description: 'Use the labelled video as the environment for an agent.', status: 'soon', needs: ['A reward definition', 'A policy to start from'], group: 'try', icon: RefreshCcwDot, tag: 'Advanced' },
];

export function findOption(id: string): DatasetOption | undefined {
  return OPTIONS.find((option) => option.id === id);
}
