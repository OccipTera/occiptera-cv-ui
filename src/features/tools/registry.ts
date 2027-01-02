import { BrainCircuit, Gauge, GitCompare, Notebook, Package, Play, RefreshCcwDot, Sparkles, type LucideIcon } from 'lucide-react';
import type { LinkProps } from '@tanstack/react-router';

/** The ids a person can pin to the side panel: the live tools, and nothing else. */
export type ToolId = 'train' | 'evaluate' | 'export' | 'try' | 'compare';

/** What a tool is started from, as the mock groups them. */
export type ToolGroupId = 'dataset' | 'model' | 'runs' | 'soon';

interface ToolBase {
  title: string;
  description: string;
  /** What the tool needs, shown on its card. */
  needs: string;
  group: ToolGroupId;
  icon: LucideIcon;
}

export interface LiveTool extends ToolBase {
  id: ToolId;
  status: 'live';
  /** Where the tool opens now; the next piece of work may move it. */
  link: LinkProps;
  /** The short name the side panel's pin row shows; the title when left out. */
  panelLabel?: string;
}

export interface SoonTool extends ToolBase {
  id: string;
  status: 'soon';
  link?: undefined;
}

export type Tool = LiveTool | SoonTool;

/** The groups, in the order the page shows them, with the mock's headings and hints. */
export const TOOL_GROUPS: readonly { id: ToolGroupId; title: string; hint: string }[] = [
  { id: 'dataset', title: 'From a dataset', hint: 'Pick a dataset version to start.' },
  { id: 'model', title: 'From a model', hint: '' },
  { id: 'runs', title: 'From finished runs', hint: '' },
  { id: 'soon', title: 'Coming soon', hint: 'Not built yet.' },
];

/**
 * The one list of tools: the page, the side panel and Search read this and nothing else.
 * The live tools open where they open today (the next pieces move Evaluate, Export and Try to their own pages);
 * the coming-soon ones open nothing and cannot be pinned.
 */
export const TOOLS: readonly Tool[] = [
  {
    id: 'train',
    title: 'Train a model',
    description: 'Fine-tune a detection, segmentation or classification model.',
    needs: 'Needs a dataset',
    group: 'dataset',
    icon: BrainCircuit,
    status: 'live',
    panelLabel: 'Train',
    // The dataset step at this address asks for the dataset, then opens the Train page for it.
    link: { to: '/tools/train' },
  },
  {
    id: 'evaluate',
    title: 'Evaluate a model',
    description: 'Score a trained model on a dataset and see where it is wrong.',
    needs: 'Needs a dataset and a model',
    group: 'dataset',
    icon: Gauge,
    status: 'live',
    panelLabel: 'Evaluate',
    // The Evaluate tool has its own page now; the dataset step asks for the dataset there.
    link: { to: '/tools/evaluate' },
  },
  {
    id: 'export',
    title: 'Export',
    description: 'Get the labels as YOLO, COCO JSON, Pascal VOC or mask PNGs.',
    needs: 'Needs a dataset',
    group: 'dataset',
    icon: Package,
    status: 'live',
    // The Export tool has its own page now; the dataset step asks for the dataset there.
    link: { to: '/tools/export' },
  },
  {
    id: 'try',
    title: 'Try a model',
    description: 'Run a model on a video or an image and look at the result.',
    needs: 'Needs a model',
    group: 'model',
    icon: Play,
    status: 'live',
    // Until the model pages piece gives it its own page.
    link: { to: '/models' },
  },
  {
    id: 'compare',
    title: 'Compare runs',
    description: 'Put two to five training runs of one dataset side by side.',
    needs: 'Needs two finished runs',
    group: 'runs',
    icon: GitCompare,
    status: 'live',
    link: { to: '/runs', search: { kind: 'training', dataset: '', status: 'finished' } },
  },
  { id: 'notebook', title: 'Open in a notebook', description: 'Work on a dataset version with your own Python.', needs: '', group: 'soon', icon: Notebook, status: 'soon' },
  { id: 'synthetic', title: 'Synthetic images', description: 'Add images composed from the objects you have labelled.', needs: '', group: 'soon', icon: Sparkles, status: 'soon' },
  { id: 'reinforcement', title: 'Reinforcement learning', description: 'Use the labelled video as the environment for an agent.', needs: '', group: 'soon', icon: RefreshCcwDot, status: 'soon' },
];

/** The live tools, in the list's order; Search and the pin ids read this. */
export function liveTools(): LiveTool[] {
  return TOOLS.filter((tool): tool is LiveTool => tool.status === 'live');
}