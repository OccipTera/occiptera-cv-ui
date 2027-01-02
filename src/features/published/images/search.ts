import { parsePickIds } from '@/features/runs/comparable.ts';

/** The dataset page's address: the chosen version, the open tab, the Images filters (the gallery itself is Q218) and the ticked runs of the Runs tab. */
export interface DatasetSearch {
  version?: string;
  tab?: 'images' | 'health' | 'runs' | 'overview';
  split?: 'train' | 'val';
  cls?: string;
  finding?: string;
  every?: 'all';
  labels?: 'off';
  frame?: number;
  pick?: string;
}

/** The router parses an all-digit value as a number; ids are text, so it is turned back into one. */
const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');

/** Keeps each address value only when the page understands it; anything else is dropped. */
export function parseDatasetSearch(search: Record<string, unknown>): DatasetSearch {
  const out: DatasetSearch = {};
  const version = text(search.version);
  if (version) out.version = version;
  if (search.tab === 'images' || search.tab === 'health' || search.tab === 'runs' || search.tab === 'overview') out.tab = search.tab;
  if (search.split === 'train' || search.split === 'val') out.split = search.split;
  // The class id is a number in the address; anything that is not all digits is dropped, never sent as NaN.
  const cls = text(search.cls);
  if (/^\d+$/.test(cls)) out.cls = cls;
  const finding = text(search.finding);
  if (finding) out.finding = finding;
  if (search.every === 'all') out.every = 'all';
  if (search.labels === 'off') out.labels = 'off';
  const frame = typeof search.frame === 'number' && Number.isInteger(search.frame) && search.frame >= 0 ? search.frame : /^\d+$/.test(text(search.frame)) ? Number(search.frame) : undefined;
  if (frame !== undefined) out.frame = frame;
  // The ticked runs of the Runs tab, as on /runs: the safe ids, each once, at most five.
  const picked = parsePickIds(text(search.pick));
  if (picked.length > 0) out.pick = picked.join(',');
  return out;
}
