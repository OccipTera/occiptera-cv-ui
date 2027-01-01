import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { BrainCircuit, CircleCheck, Image as ImageIcon, Package, TriangleAlert } from 'lucide-react';
import { useApi } from '@/app/services.tsx';
import { QueryFailed } from '@/features/jobs/RunsCard.tsx';
import { runName, type HomeRun } from '@/features/jobs/homeRuns.ts';
import { runLink } from '@/features/jobs/runLinks.ts';
import type { components } from '@/shared/api/schema';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import { boxColor, classRows, factLine, healthWords, noPicturesReason, runRightText, samplePictures, trainTarget } from './datasetRows.ts';
import { datasetRunsOptions } from './queries.ts';
import './library.css';

type Dataset = components['schemas']['DatasetView'];
type VersionImage = components['schemas']['VersionImage'];

/** The health in words with its icon: the warning count in amber, "Passed" in green, "Not checked" muted. Words always, never colour alone. */
export function HealthWords({ health }: { health: Dataset['health'] }) {
  const words = healthWords(health);
  if (words.tone === 'muted') return <span className="muted">{words.text}</span>;
  return (
    <span className={`ds-health ${words.tone === 'warn' ? 'warn' : 'ok'}`}>
      {words.tone === 'warn' ? <TriangleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
      {words.text}
    </span>
  );
}

/** One of the four pictures: the frame itself, with the version's boxes drawn over it in the image's own pixels. */
function SamplePic({ pic, colors, palette }: { pic: VersionImage; colors?: Record<string, string> | null; palette: readonly string[] }) {
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  return (
    <span className="ds-pic">
      {pic.previewUrl ? (
        <AuthedImage
          src={pic.previewUrl}
          alt=""
          onLoad={(event) => {
            const image = event.currentTarget;
            if (image.naturalWidth > 0) setDims({ w: image.naturalWidth, h: image.naturalHeight });
          }}
        />
      ) : null}
      {dims ? (
        <svg viewBox={`0 0 ${dims.w} ${dims.h}`} preserveAspectRatio="none" aria-hidden="true">
          {(pic.boxes ?? []).map((box, index) => (
            <rect key={`${pic.frame}:${pic.split}:${index}`} x={box.box[0]} y={box.box[1]} width={box.box[2]} height={box.box[3]} fill="none" stroke={boxColor(box.className, box.classId, colors, palette)} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      ) : null}
    </span>
  );
}

/** One latest-run row: the run's name on the left, its score, progress or status on the right. */
function RunRow({ run }: { run: HomeRun }) {
  const target = runLink(run);
  return (
    <Link to={target.to} params={target.params} search={target.search} className="ds-run-row">
      <span className="ds-ellipsis">{runName(run)}</span>
      <span className="num">{runRightText(run)}</span>
    </Link>
  );
}

/** The preview beside the Datasets table: the selected dataset's pictures, its words, its actions, its classes and its three latest runs. */
export function DatasetPreview({ dataset, palette }: { dataset: Dataset; palette: readonly string[] }) {
  const api = useApi();
  const runs = useQuery(datasetRunsOptions(api, dataset.datasetId));
  const pics = samplePictures(dataset);
  const { versionId, reason } = trainTarget(dataset);
  // Train and Export gate on the same thing: the newest version is ready.
  const canAct = reason === '' && versionId != null;
  const rows = classRows(dataset, palette);
  const largest = rows.reduce((max, row) => Math.max(max, row.count), 0);

  return (
    <aside className="box ds-preview" aria-label="Preview">
      {pics.length > 0 ? (
        <div className="ds-pics">
          {pics.map((pic, index) => (
            <SamplePic key={`${pic.frame}:${pic.split}:${index}`} pic={pic} colors={dataset.classColors} palette={palette} />
          ))}
        </div>
      ) : (
        <div className="ds-noimg">
          <ImageIcon aria-hidden="true" />
          <p className="muted">{noPicturesReason(dataset)}</p>
        </div>
      )}
      <div className="ds-preview-body">
        <div>
          <h2>{dataset.name}</h2>
          <p className="num muted ds-fact">{factLine(dataset)}</p>
        </div>
        <div className="ds-actions">
          <Link to="/datasets/$datasetId" params={{ datasetId: dataset.datasetId }} className="btn btn-primary">
            Open
          </Link>
          {canAct ? (
            <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId: dataset.datasetId, versionId, optionId: 'train' }} className="btn">
              <BrainCircuit aria-hidden="true" />
              Train
            </Link>
          ) : (
            <button type="button" className="btn" disabled title={reason}>
              <BrainCircuit aria-hidden="true" />
              Train
            </button>
          )}
          {canAct ? (
            <Link to="/datasets/$datasetId/$versionId/$optionId" params={{ datasetId: dataset.datasetId, versionId, optionId: 'export' }} className="btn">
              <Package aria-hidden="true" />
              Export
            </Link>
          ) : (
            <button type="button" className="btn" disabled title={reason}>
              <Package aria-hidden="true" />
              Export
            </button>
          )}
        </div>
        {reason ? <p className="muted ds-reason">{reason}</p> : null}
        {rows.length > 0 ? (
          <div className="ds-boxes">
            <h3>Boxes per class</h3>
            {rows.map((row) => (
              <div className="ds-box-row" key={row.name}>
                <span className="ds-ellipsis">{row.name}</span>
                <span className="ds-box-bar" style={{ width: `${largest > 0 ? Math.max(2, (row.count / largest) * 100) : 0}%`, background: row.color }} />
                <span className="num">{row.count}</span>
              </div>
            ))}
          </div>
        ) : null}
        <div className="ds-health-row">
          <span className="muted">Health</span>
          <HealthWords health={dataset.health} />
        </div>
        <div className="ds-runs">
          <div className="ds-runs-head">
            <h3>Latest runs</h3>
            <Link to="/runs" search={{ dataset: dataset.datasetId }} className="box-link">
              All runs
            </Link>
          </div>
          {runs.isPending ? (
            <Skeleton shape="lines" count={3} label="Loading the runs" />
          ) : runs.isError ? (
            <QueryFailed text="The runs could not be loaded." onRetry={() => void runs.refetch()} />
          ) : (runs.data ?? []).length === 0 ? (
            <p className="muted ds-none">No runs in this list yet.</p>
          ) : (
            (runs.data ?? []).map((run) => <RunRow key={`${run.kind}:${run.runId}`} run={run} />)
          )}
        </div>
      </div>
    </aside>
  );
}
