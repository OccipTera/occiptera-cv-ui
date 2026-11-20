import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { datasetSummaryOptions, folderOptions, formatBytes, isImage, readFolder, type DatasetEntry } from './datasetQueries.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { datasetImagePath } from './datasetImage.ts';

const TEXT_FILE = /\.(json|txt|xml|yaml|yml|csv|md)$/i;
const MAX_TEXT = 100_000;

function Preview({ jobId, file }: { jobId: string; file: DatasetEntry }) {
  const api = useApi();
  const image = isImage(file.path);
  const text = useQuery({
    queryKey: ['dataset-text', jobId, file.path],
    enabled: !image && TEXT_FILE.test(file.path),
    queryFn: async ({ signal }) => {
      const { data } = await api.GET('/api/v1/jobs/{job_id}/dataset/files/content', {
        params: { path: { job_id: jobId }, query: { path: file.path } },
        parseAs: 'text',
        signal,
      });
      return String(data ?? '').slice(0, MAX_TEXT);
    },
  });

  if (image) {
    return <AuthedImage className="export-preview-img" src={datasetImagePath(jobId, file.path)} alt={`Preview of ${file.path}`} />;
  }
  if (TEXT_FILE.test(file.path)) {
    if (text.isPending) return <Skeleton shape="lines" count={3} label={`Loading ${file.name}`} />;
    if (text.isError) return <p className="export-preview-empty">Could not load {file.name}.</p>;
    return <pre className="export-preview-text">{text.data}</pre>;
  }
  return <p className="export-preview-empty">{file.name} cannot be previewed here.</p>;
}

/** One folder's rows. Folders open in place; later pages are appended, never replacing what is on screen. */
function Level({ jobId, path, depth, onPick, picked }: { jobId: string; path: string; depth: number; onPick: (entry: DatasetEntry) => void; picked: string | null }) {
  const api = useApi();
  const first = useQuery(folderOptions(api, jobId, path));
  const [more, setMore] = useState<{ items: DatasetEntry[]; cursor: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const cursor = more ? more.cursor : (first.data?.nextCursor ?? null);
  const items = [...(first.data?.items ?? []), ...(more?.items ?? [])];

  async function showMore() {
    if (!cursor) return;
    setLoading(true);
    try {
      const page = await readFolder(api, jobId, path, cursor);
      setMore((prev) => ({ items: [...(prev?.items ?? []), ...page.items], cursor: page.nextCursor }));
    } finally {
      setLoading(false);
    }
  }

  if (first.isPending) return <Skeleton shape="lines" count={4} label="Loading files" />;
  if (first.isError) return <p role="alert" className="export-preview-empty">This folder could not be read.</p>;
  return (
    <div role={depth === 0 ? 'tree' : 'group'} aria-label={depth === 0 ? 'Dataset' : `Files in ${path}`}>
      {items.map((entry) => {
        const isDir = entry.kind === 'directory';
        return (
          <div className="export-node" key={entry.path}>
            <div
              className={`export-node-row export-node-row--${isDir ? 'dir' : 'file'}`}
              style={{ paddingLeft: 8 + depth * 16, ...(picked === entry.path ? { background: 'var(--accent-bg)' } : {}) }}
              role="treeitem"
              aria-expanded={isDir ? Boolean(open[entry.path]) : undefined}
              tabIndex={0}
              title={isDir ? entry.name : `Preview ${entry.name}`}
              onClick={() => (isDir ? setOpen((all) => ({ ...all, [entry.path]: !all[entry.path] })) : onPick(entry))}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                if (isDir) setOpen((all) => ({ ...all, [entry.path]: !all[entry.path] }));
                else onPick(entry);
              }}
            >
              <span className="export-node-icon" aria-hidden="true">
                {isDir ? (open[entry.path] ? '▾' : '▸') : '·'}
              </span>
              <span className="export-node-name">{entry.name}</span>
              <span className="export-node-size">{isDir ? `${entry.childCount ?? 0} files` : formatBytes(entry.sizeBytes)}</span>
            </div>
            {isDir && open[entry.path] ? <Level jobId={jobId} path={entry.path} depth={depth + 1} onPick={onPick} picked={picked} /> : null}
          </div>
        );
      })}
      {cursor ? (
        <Button size="sm" busy={loading} onClick={() => void showMore()}>
          Show more
        </Button>
      ) : null}
    </div>
  );
}

/**
 * What tracking produced for this job, as a tree you open folder by folder, with a preview of the file
 * you pick (pictures, and text such as JSON). Empty until tracking has run.
 */
export function DatasetBrowser({ jobId, name }: { jobId: string; name?: string }) {
  const api = useApi();
  const summary = useQuery(datasetSummaryOptions(api, jobId));
  const [file, setFile] = useState<DatasetEntry | null>(null);

  if (summary.isPending) return <Skeleton shape="lines" count={5} label="Loading dataset" />;
  if (summary.isError) return <p role="alert" className="export-preview-empty">The dataset could not be read.</p>;
  if (!summary.data) return <p className="export-preview-empty">The dataset is empty — run tracking first.</p>;

  return (
    <div className="export-dataset">
      <p className="export-dataset-hint">
        {name ? `Dataset for ${name}. ` : ''}
        {summary.data.fileCount} files, {formatBytes(summary.data.totalBytes)}. Click a file to preview it.
      </p>
      <div className="export-dataset-cols">
        <div className="export-tree">
          <Level jobId={jobId} path="" depth={0} onPick={setFile} picked={file?.path ?? null} />
        </div>
        <div className="export-preview">
          {file ? <Preview key={file.path} jobId={jobId} file={file} /> : <p className="export-preview-empty">Select a file to preview it.</p>}
        </div>
      </div>
    </div>
  );
}
