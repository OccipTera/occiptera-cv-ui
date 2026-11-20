/**
 * The tools of the Dataset step (design contract section 6). A tool takes a published version (and sometimes a model), runs,
 * and leaves an output listed under that version. Only tools that work are listed, so nobody opens an empty page; a new tool
 * is one entry here plus its page in `toolRoutes.tsx`.
 */
export type ToolGroupId = 'check-data' | 'change-data' | 'build-model' | 'check-model' | 'take-out' | 'label-more';

/** The groups, in the order they are shown, named by what the person wants to do. */
export const TOOL_GROUPS: readonly { id: ToolGroupId; title: string }[] = [
  { id: 'check-data', title: 'Check the data' },
  { id: 'change-data', title: 'Change the data' },
  { id: 'build-model', title: 'Build a model' },
  { id: 'check-model', title: 'Check a model' },
  { id: 'take-out', title: 'Take it out' },
  { id: 'label-more', title: 'Label more video' },
];

export type ToolId = 'train' | 'export';

export interface DatasetTool {
  id: ToolId;
  group: ToolGroupId;
  title: string;
  description: string;
  /** True when the tool also needs a trained model (evaluate, test on a video, auto-label). */
  needsModel: boolean;
  /** What its runs are called in the outputs list. */
  outputKind: 'training' | 'export';
}

export const TOOLS: readonly DatasetTool[] = [
  { id: 'train', group: 'build-model', title: 'Train', description: 'Fine-tune a YOLO model on this version.', needsModel: false, outputKind: 'training' },
  { id: 'export', group: 'take-out', title: 'Export', description: 'YOLO, COCO JSON, Pascal VOC or mask PNGs.', needsModel: false, outputKind: 'export' },
];

export function getTool(id: string): DatasetTool | undefined {
  return TOOLS.find((tool) => tool.id === id);
}

/** The tools of one group, for the workspace (an empty group is not shown). */
export function toolsInGroup(group: ToolGroupId): DatasetTool[] {
  return TOOLS.filter((tool) => tool.group === group);
}
