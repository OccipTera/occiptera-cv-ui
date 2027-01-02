import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { TriangleAlert } from 'lucide-react';
import { formatBytes } from '@/features/dataset/datasetQueries.ts';
import { boxColor, samplePictures } from '@/features/library/datasetRows.ts';
import { hexColor } from '@/shared/lib/format.ts';
import { AuthedImage } from '@/shared/ui/AuthedImage.tsx';
import { Select } from '@/shared/ui/Select.tsx';
import type { components } from '@/shared/api/schema';
import './trainTool.css';

type Dataset = components['schemas']['DatasetView'];
type Version = components['schemas']['DatasetVersion'];
type ReadinessItem = components['schemas']['ReadinessWarningView'];

/** The fallback palette for classes the job has no colour of its own: the scheme's own tints, so no hex lives outside tokens.css. */
const PALETTE = ['var(--accent)', 'var(--brand-orange)', 'var(--amber)'];

/** A count the way the design's mock writes it: thousands separated (1,939). */
const num = (n: number): string => n.toLocaleString('en-US');

/** "<n> images, <k> boxes, <c> classes, <size>, from <video>": only the parts the data carries. */
function factLine(src: { frameCount?: number; classCounts?: Record<string, number> | null; sizeBytes?: number | null; sourceVideo?: string | null; jobName?: string | null }): string {
  const counts = Object.values(src.classCounts ?? {});
  const boxes = counts.reduce((total, count) => total + count, 0);
  const parts = [`${src.frameCount ?? 0} images`];
  if (counts.length > 0) parts.push(`${num(boxes)} boxes`, `${counts.length} ${counts.length === 1 ? 'class' : 'classes'}`);
  if (src.sizeBytes != null) parts.push(formatBytes(src.sizeBytes));
  const from = src.sourceVideo ?? src.jobName ?? '';
  return from ? `${parts.join(', ')}, from ${from}` : parts.join(', ');
}

/** One of the four pictures: the frame itself, with the version's boxes drawn over it in the image's own pixels. */
function SamplePic({ pic, colors }: { pic: components['schemas']['VersionImage']; colors?: Record<string, string> | null }) {
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  return (
    <span className="train-tool-pic">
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
            <rect key={`${pic.frame}:${pic.split}:${index}`} x={box.box[0]} y={box.box[1]} width={box.box[2]} height={box.box[3]} fill="none" stroke={boxColor(box.className, box.classId, colors, PALETTE)} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      ) : null}
    </span>
  );
}

interface Props {
  /** The dataset the address names. */
  dataset: Dataset;
  /** The version the address names, when it is one of the ready ones. */
  version: Version | null;
  /** The dataset's ready versions, newest first. */
  versions: Version[];
  versionId: string;
  onVersion: (versionId: string) => void;
  /** Clears the chosen dataset and version and shows the chooser again. */
  onChange: () => void;
  /** The version's readiness warnings, as the server wrote them. */
  readiness: ReadinessItem[] | null | undefined;
}

/**
 * The dataset card of the Train tool page: the name and its fact line, the version choice and Change, the four
 * pictures, the boxes per class and the split, and the version's health warnings with their "See health" link.
 */
export function DatasetCard({ dataset, version, versions, versionId, onVersion, onChange, readiness }: Props) {
  const pics = samplePictures(dataset);
  const counts = Object.entries(version?.classCounts ?? dataset.classCounts ?? {}).sort((a, b) => b[1] - a[1]);
  const largest = counts.reduce((max, [, count]) => Math.max(max, count), 0);
  const split = (version?.split ?? {}) as { train?: number; val?: number };
  const warnings = (readiness ?? []).filter((item) => item.severity === 'warn');
  return (
    <section className="train-step-card" aria-label="Dataset">
      <div className="train-step-head">
        <div className="train-tool-title">
          <h2>{dataset.name}</h2>
          <p className="train-tool-fact">{factLine({ ...dataset, ...version })}</p>
        </div>
        {versions.length > 0 ? (
          <Select aria-label="Dataset version" value={versionId} onChange={onVersion} options={versions.map((v) => ({ value: v.versionId, label: v.name ?? v.versionId }))} />
        ) : (
          <span className="muted">No version is ready yet</span>
        )}
        <button type="button" className="btn btn-sm" onClick={onChange}>
          Change
        </button>
      </div>
      <div className="train-tool-body">
        <div className="train-tool-pics">
          {pics.map((pic, index) => (
            <SamplePic key={`${pic.frame}:${pic.split}:${index}`} pic={pic} colors={dataset.classColors} />
          ))}
        </div>
        <div className="train-tool-facts">
          {counts.length > 0 ? <h3>Boxes per class</h3> : null}
          {counts.map(([name, count], index) => (
            <div className="train-tool-box-row" key={name}>
              <span className="train-tool-box-name">{name}</span>
              <span className="train-tool-box-bar" style={{ width: `${largest > 0 ? Math.max(2, (count / largest) * 100) : 0}%`, background: hexColor(dataset.classColors?.[name]) ?? PALETTE[index % PALETTE.length] }} />
              <span className="train-tool-box-count num">{num(count)}</span>
            </div>
          ))}
          {split.train != null && split.val != null ? (
            <p className="train-tool-split num">
              <span className="muted">Images</span> {split.train} train, {split.val} validation
              <span className="muted">The split is set by the dataset version.</span>
            </p>
          ) : null}
        </div>
      </div>
      {warnings.map((item, index) => (
        <div className="train-tool-warn" key={`${item.code}-${index}`}>
          <TriangleAlert aria-hidden="true" />
          <span>
            <b>{item.reason}</b> {item.nextStep}
          </span>
          <Link to="/datasets/$datasetId" params={{ datasetId: dataset.datasetId }} search={{ version: versionId, tab: 'health' }} className="box-link">
            See health
          </Link>
        </div>
      ))}
    </section>
  );
}
