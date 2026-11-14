import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { datasetSummaryOptions, folderOptions, formatBytes, isImage, readFolder, type DatasetEntry } from './datasetQueries.ts';
import { useDatasetImage } from './useDatasetImage.ts';
import styles from './DatasetBrowser.module.css';

function Preview({ jobId, path }: { jobId: string; path: string }) {
  const { url, refresh } = useDatasetImage(jobId, isImage(path) ? path : null);
  if (!isImage(path)) return <p className={styles.muted}>No preview for this kind of file.</p>;
  if (!url) return <p className={styles.muted}>Loading the picture…</p>;
  return <img src={url} alt={`Preview of ${path}`} className={styles.image} onError={refresh} />;
}

function Folder({ jobId, path, onPick }: { jobId: string; path: string; onPick: (entry: DatasetEntry) => void }) {
  const api = useApi();
  const first = useQuery(folderOptions(api, jobId, path));
  // Later pages are appended to the first one here, so "show more" never replaces what is on screen.
  const [more, setMore] = useState<{ items: DatasetEntry[]; cursor: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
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

  if (first.isPending) return <p className={styles.muted}>Loading…</p>;
  if (first.isError) return <p role="alert">This folder could not be read.</p>;
  return (
    <div>
      <ul className={styles.list} aria-label={path ? `Files in ${path}` : 'Dataset'}>
        {items.map((entry) => (
          <li key={entry.path}>
            <button type="button" onClick={() => onPick(entry)}>
              <span aria-hidden="true">{entry.kind === 'directory' ? '📁' : '📄'}</span> {entry.name}
              <span className={styles.size}>
                {entry.kind === 'directory' ? `${entry.childCount ?? 0} files` : formatBytes(entry.sizeBytes)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {cursor ? (
        <Button busy={loading} onClick={() => void showMore()}>
          Show more
        </Button>
      ) : null}
    </div>
  );
}

/**
 * What tracking produced for this job: its folders and files, one folder at a time, with a picture
 * preview for images. It is empty until tracking has run.
 */
export function DatasetBrowser({ jobId }: { jobId: string }) {
  const api = useApi();
  const summary = useQuery(datasetSummaryOptions(api, jobId));
  const [path, setPath] = useState('');
  const [file, setFile] = useState<string | null>(null);

  if (summary.isPending) return <p className={styles.muted}>Looking for the dataset…</p>;
  if (summary.isError) return <p role="alert">The dataset could not be read.</p>;
  if (!summary.data) return <p className={styles.muted}>There is no dataset yet. It appears after tracking.</p>;

  function pick(entry: DatasetEntry) {
    if (entry.kind === 'directory') {
      setPath(entry.path);
      setFile(null);
    } else {
      setFile(entry.path);
    }
  }

  return (
    <div className={styles.browser}>
      <p className={styles.muted}>
        {summary.data.fileCount} files, {formatBytes(summary.data.totalBytes)}
      </p>
      <nav aria-label="Dataset location" className={styles.crumbs}>
        <button
          type="button"
          disabled={path === ''}
          onClick={() => {
            setPath('');
            setFile(null);
          }}
        >
          Dataset
        </button>
        {path ? <span> / {path}</span> : null}
      </nav>
      <div className={styles.panes}>
        <Folder key={path} jobId={jobId} path={path} onPick={pick} />
        {file ? (
          <div className={styles.preview}>
            <strong>{file}</strong>
            <Preview jobId={jobId} path={file} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
