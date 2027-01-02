import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Ban, ChevronLeft, ChevronRight, ChartBar, CircleAlert, CircleCheck, ExternalLink, Info, Loader, RotateCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useApi } from '@/app/services.tsx';
import { CreateJobDialog } from '@/features/jobs/CreateJobDialog.tsx';
import { Chart } from '@/shared/charts/Chart.tsx';
import type { BarChartSpec } from '@/shared/charts/spec.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { PageHeader } from '@/shared/ui/PageHeader.tsx';
import { ProgressBar } from '@/shared/ui/ProgressBar.tsx';
import { Segmented } from '@/shared/ui/Segmented.tsx';
import { Skeleton } from '@/shared/ui/Skeleton.tsx';
import '@/shared/ui/Table.css';
import { Tooltip } from '@/shared/ui/Tooltip.tsx';
import { Breadcrumb } from '../Breadcrumb.tsx';
import { datasetOptions, datasetVersionOptions } from '../queries.ts';
import { ago, CheckError, countsText } from './HealthBox.tsx';
import { useCheckHealth, versionHealthOptions, type CheckStatus, type HealthReport } from './queries.ts';
import './health.css';

const PAGE_SIZE = 50;
export const JOB_DELETED = 'The job this version came from was deleted';

const STATUS: Record<CheckStatus, { label: string; cls: string; Icon: typeof Info }> = {
  warning: { label: 'Warning', cls: 'warn', Icon: TriangleAlert },
  note: { label: 'Note', cls: 'note', Icon: Info },
  passed: { label: 'Passed', cls: 'pass', Icon: CircleCheck },
  skipped: { label: 'Skipped', cls: 'skip', Icon: Ban },
};
const ORDER: CheckStatus[] = ['warning', 'note', 'passed', 'skipped'];
const SPLIT_NAME = { train: 'Train', val: 'Validation', both: 'Both' } as const;
const SPLIT_COLOR = { train: 'var(--accent)', val: 'var(--brand-orange)', both: 'var(--muted)' } as const;

const SERIES = (train: number[], val: number[]) => [
  { id: 'train', label: 'Train', colorToken: '--accent', values: train },
  { id: 'val', label: 'Validation', colorToken: '--brand-orange', values: val },
];

/** Each split's share of its own total, in percent with one decimal, so a 4:1 split does not flatten the validation bars. */
function shares(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  return values.map((v) => (total > 0 ? Math.round((v / total) * 1000) / 10 : 0));
}

const pct = (share: number) => `${parseFloat((share * 100).toPrecision(2))}%`;

/** The bins from the first to the last that hold anything in either split, so a long empty tail does not squeeze the bars. */
function used(h: { train: number[]; val: number[] }): [number, number] {
  const some = h.train.map((t, i) => t + (h.val[i] ?? 0) > 0);
  const first = some.indexOf(true);
  return first < 0 ? [0, h.train.length] : [first, some.lastIndexOf(true) + 1];
}

/** The four charts of a report, as specs for the shared chart component. */
export function chartSpecs(report: HealthReport): BarChartSpec[] {
  const { classes, histograms: h } = report;
  const [bLo, bHi] = used(h.boxArea);
  const box = (list: number[]) => shares(list).slice(bLo, bHi);
  const boxRange = h.boxArea.train.map((_, i) => `${pct(h.boxArea.edges[i] ?? 0)}-${pct(h.boxArea.edges[i + 1] ?? 0)} of the frame`).slice(bLo, bHi);
  const boxLabels = h.boxArea.train.map((_, i) => pct(h.boxArea.edges[i] ?? 0)).slice(bLo, bHi);
  const [oLo, oHi] = used(h.objectsPerFrame);
  const last = h.objectsPerFrame.train.length - 1;
  const objectName = (i: number) => (i === last ? `${i}+` : String(i));
  const objectLabels = h.objectsPerFrame.train.map((_, i) => objectName(i)).slice(oLo, oHi);
  const timelineLabels = h.timeline.train.map((_, i) => String(Math.round(h.timeline.edges[i] ?? 0)));
  const timelineRange = h.timeline.train.map((_, i) => `Frames ${Math.round(h.timeline.edges[i] ?? 0)}-${Math.round(h.timeline.edges[i + 1] ?? 0)}`);
  return [
    {
      kind: 'bar', title: 'Class balance by split', description: 'Boxes per class in train and validation.', categories: classes.map((c) => c.name || String(c.id)),
      series: SERIES(classes.map((c) => c.trainInstances), classes.map((c) => c.valInstances)), stacked: true, y: 'count',
    },
    {
      kind: 'bar', title: 'Box size', description: "Share of each split's boxes by box area as a share of the frame (log bins).", categories: boxLabels, details: boxRange,
      series: SERIES(box(h.boxArea.train), box(h.boxArea.val)), stacked: false, y: 'percent',
    },
    {
      kind: 'bar', title: 'Objects per frame', description: "Share of each split's frames by number of boxes.", categories: objectLabels,
      series: SERIES(shares(h.objectsPerFrame.train).slice(oLo, oHi), shares(h.objectsPerFrame.val).slice(oLo, oHi)), stacked: false, y: 'percent',
    },
    {
      kind: 'bar', title: 'Timeline', description: `Kept frames across the video, ${h.timeline.train.length} bins: where train and validation frames sit.`, categories: timelineLabels, details: timelineRange,
      series: SERIES(h.timeline.train, h.timeline.val), stacked: true, y: 'count',
    },
  ];
}

function StatusCell({ status }: { status: CheckStatus }) {
  const { label, cls, Icon } = STATUS[status];
  return (
    <span className={`hr-st ${cls}`}>
      <Icon aria-hidden="true" />
      {label}
    </span>
  );
}

function countText(check: HealthReport['checks'][number]): string {
  if (check.total > 0) return `${check.count.toLocaleString('en-US')} / ${check.total.toLocaleString('en-US')}`;
  return check.count > 0 ? check.count.toLocaleString('en-US') : '';
}

/** The unit of each check's count, so the number reads as what it counts; an id the map does not know falls back to "checked". */
const CHECK_UNITS: Record<string, string> = {
  masks: 'masks checked',
  'class-balance': 'classes',
  'split-tracks': 'tracked objects',
  'split-neighbours': 'validation frames',
  'near-duplicates-across': 'validation frames',
  'near-duplicates-within': 'frames compared',
  'box-sanity': 'boxes flagged',
  'tiny-boxes': 'boxes',
  'empty-frames': 'frames',
};

/**
 * The checks of a report, warnings first. The Health tab gives it its own summary line, a header action and a right-hand
 * cell per row ("Show images"); the report page leaves all three out.
 */
export function ChecksBox({ report, summary, headerAction, rowAction }: { report: HealthReport; summary?: string; headerAction?: ReactNode; rowAction?: (check: HealthReport['checks'][number]) => ReactNode }) {
  const checks = useMemo(() => [...report.checks].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)), [report.checks]);
  return (
    <section className="box" aria-label="Checks">
      <div className="box-head">
        <h2 className="box-title">
          <ShieldCheck aria-hidden="true" /> Checks
        </h2>
        <span className="box-count">{summary ?? (countsText(report.summary) || 'All checks passed')}</span>
        {headerAction}
      </div>
      <div className="dt-wrap">
        <table className="dt">
          <thead>
            <tr>
              <th>Status</th>
              <th>Check</th>
              <th>Finding</th>
              <th className="num" title="Flagged / checked">Count</th>
              {rowAction ? (
                <th className="num">
                  <span className="visually-hidden">Show images</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {checks.map((check) => (
              <tr key={check.id} className={check.status === 'skipped' ? 'skipped' : undefined}>
                <td className="shrink">
                  <StatusCell status={check.status} />
                </td>
                <td className="nowrap">
                  <span className="dt-strong">{check.title}</span>
                </td>
                <td className="finding">{check.reason}</td>
                <td className="num">
                  {countText(check) ? (
                    <>
                      {countText(check)} <span className="hr-unit">{CHECK_UNITS[check.id] ?? 'checked'}</span>
                    </>
                  ) : (
                    <span className="muted">-</span>
                  )}
                </td>
                {rowAction ? <td className="num">{rowAction(check)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function OpenInReview({ jobId, frame }: { jobId: string | null; frame: number }) {
  if (!jobId) {
    return (
      <Tooltip content={JOB_DELETED}>
        <span className="hr-tipwrap" tabIndex={0}>
          <button type="button" className="icon-btn icon-btn-sm" disabled aria-label={`Open frame ${frame} in Review (${JOB_DELETED.toLowerCase()})`}>
            <ExternalLink />
          </button>
        </span>
      </Tooltip>
    );
  }
  return (
    <Tooltip content="Open in Review">
      <Link to="/jobs/$jobId/review" params={{ jobId }} search={{ filter: 'all', frame }} className="icon-btn icon-btn-sm" aria-label={`Open frame ${frame} in Review`}>
        <ExternalLink />
      </Link>
    </Tooltip>
  );
}

function FlaggedBox({ report, jobId }: { report: HealthReport; jobId: string | null }) {
  const [reason, setReason] = useState('all'); // 'all', or 'r:' and a reason's own text
  const [page, setPage] = useState(0);
  const reasons = useMemo(() => [...new Set(report.flagged.flatMap((f) => f.reasons))], [report.flagged]);
  // "All" is the union: a frame with two reasons is one row, not two.
  const rows = reason === 'all' ? report.flagged : report.flagged.filter((f) => f.reasons.includes(reason.slice(2)));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);
  const hidden = report.truncated.flagged;
  const total = report.flagged.length + hidden;
  const listed = report.flagged.length.toLocaleString('en-US');
  return (
    <section className="box" aria-label="Flagged frames">
      <div className="box-head">
        <h2 className="box-title">
          <TriangleAlert aria-hidden="true" /> Flagged frames
        </h2>
        <span className="box-count">{total.toLocaleString('en-US')}</span>
      </div>
      {hidden > 0 ? <p className="hr-note">The first {listed} are listed, warnings first.</p> : null}
      {report.flagged.length === 0 ? (
        <p className="box-empty">No frames were flagged.</p>
      ) : (
        <>
          <div className="hr-filter">
            <span className="hr-filter-label">Reason</span>
            <Segmented
              label="Reason"
              value={reason}
              onChange={(next) => {
                setReason(next);
                setPage(0);
              }}
              segments={[
                { value: 'all', label: 'All', count: total },
                ...reasons.map((r) => ({ value: `r:${r}`, label: r, count: report.flagged.filter((f) => f.reasons.includes(r)).length })),
              ]}
            />
          </div>
          <p className="hr-note">
            <Info aria-hidden="true" />A frame can have several reasons, so the reason counts add up to more than the number of frames.
          </p>
          <div className="dt-wrap">
            <table className="dt">
              <thead>
                <tr>
                  <th>Frame</th>
                  <th>Split</th>
                  <th>Reasons</th>
                  <th>Detail</th>
                  <th className="actions" title="Open in Review" aria-label="Open in Review">Review</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((f) => (
                  <tr key={f.frame}>
                    <td className="nowrap">
                      <span className="mono hr-frame">{String(f.frame).padStart(6, '0')}</span>
                    </td>
                    <td className="shrink">
                      <span className="hr-split">
                        <i style={{ background: SPLIT_COLOR[f.split] }} aria-hidden="true" />
                        {SPLIT_NAME[f.split]}
                      </span>
                    </td>
                    <td>
                      <span className="hr-tags">
                        {f.reasons.map((r) => (
                          <span key={r} className="hr-tag">
                            {r}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td>{f.detail}</td>
                    <td className="actions">
                      <OpenInReview jobId={jobId} frame={f.frame} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="hr-pager">
            <span>
              {rows.length === 0 ? '0' : `${at * PAGE_SIZE + 1}-${at * PAGE_SIZE + shown.length}`} of {rows.length}
            </span>
            <span className="spacer" />
            <button type="button" className="icon-btn icon-btn-sm" disabled={at === 0} aria-label="Previous page" onClick={() => setPage(at - 1)}>
              <ChevronLeft />
            </button>
            <button type="button" className="icon-btn icon-btn-sm" disabled={at >= pages - 1} aria-label="Next page" onClick={() => setPage(at + 1)}>
              <ChevronRight />
            </button>
          </div>
        </>
      )}
      {hidden > 0 ? (
        <p className="hr-note">
          <Info aria-hidden="true" />
          {reason === 'all'
            ? `${hidden.toLocaleString('en-US')} more flagged frames are not listed.`
            : `Counts for this reason cover the ${listed} listed frames only. The ${hidden.toLocaleString('en-US')} not listed may carry it too.`}
        </p>
      ) : null}
      <p className="hr-note">
        <Info aria-hidden="true" />
        {jobId ? "Review shows the job's current draft, which may differ from this version." : 'The job this version came from was deleted, so these frames cannot be opened in Review.'}
      </p>
    </section>
  );
}

function ChartPlaceholder({ title }: { title: string }) {
  return (
    <section className="box" aria-label={title}>
      <div className="box-head">
        <h2 className="box-title">
          <ChartBar aria-hidden="true" /> {title}
        </h2>
      </div>
      <div className="hr-chart">
        <Skeleton shape="lines" count={1} label={`Loading ${title}`} />
        <Skeleton shape="block" height={190} label={`Loading the ${title} chart`} />
      </div>
    </section>
  );
}

/** The page's shape while the report loads: the headline, the checks, the four charts and the flagged frames. */
function Loading() {
  return (
    <>
      <Skeleton shape="lines" count={1} label="Loading the report" />
      <div className="hr-callout">
        <Skeleton shape="lines" count={4} label="Loading the headline" />
      </div>
      <section className="box" aria-label="Checks">
        <div className="box-head">
          <h2 className="box-title">
            <ShieldCheck aria-hidden="true" /> Checks
          </h2>
        </div>
        <div className="box-body">
          <Skeleton shape="lines" count={6} label="Loading checks" />
        </div>
      </section>
      <div className="hr-charts">
        {['Class balance by split', 'Box size', 'Objects per frame', 'Timeline'].map((title) => (
          <ChartPlaceholder key={title} title={title} />
        ))}
      </div>
      <section className="box" aria-label="Flagged frames">
        <div className="box-head">
          <h2 className="box-title">
            <TriangleAlert aria-hidden="true" /> Flagged frames
          </h2>
        </div>
        <div className="box-body">
          <Skeleton shape="lines" count={4} label="Loading flagged frames" />
        </div>
      </section>
    </>
  );
}

/** The health report of one version: the headline, the checks, four charts and the flagged frames, each of which opens Review on its frame. */
export function HealthPage() {
  const { datasetId, versionId } = useParams({ strict: false }) as { datasetId: string; versionId: string };
  const api = useApi();
  const dataset = useQuery(datasetOptions(api, datasetId)).data;
  const version = useQuery(datasetVersionOptions(api, datasetId, versionId)).data;
  const health = useQuery(versionHealthOptions(api, datasetId, versionId));
  const check = useCheckHealth(datasetId, versionId);
  const [newJob, setNewJob] = useState(false);
  const data = health.data;
  const report = data?.state === 'ready' ? data.report : null;
  const jobId = !dataset || dataset.jobDeleted ? null : (dataset.sourceJobIds[0] ?? null);
  const name = version?.name ?? versionId;

  let body;
  if (health.isPending || !dataset) {
    body = <Loading />;
  } else if (!data) {
    body = <p className="empty-hint">The health of this version could not be read.</p>;
  } else if (data.state === 'queued' || data.state === 'running') {
    body = (
      <section className="box hb-box" aria-label="Checking">
        <div className="hb-body">
          <p className="hb-line">
            <Loader className="hb-spin" aria-hidden="true" />
            Checking this version...
          </p>
          <ProgressBar percent={data.percent} label="Checking this version" />
          <span className="muted">The report appears here when the check ends.</span>
        </div>
      </section>
    );
  } else if (data.state === 'none') {
    body = (
      <section className="box hb-box" aria-label="Not checked">
        <div className="hb-body">
          <p className="hb-sentence">Not checked yet. This version was published before health checks existed.</p>
          <div className="hb-foot">
            <Button size="sm" busy={check.isPending} icon={<ShieldCheck aria-hidden="true" />} onClick={() => check.mutate()}>
              Check this version
            </Button>
          </div>
          <CheckError error={check.error} />
        </div>
      </section>
    );
  } else if (!report) {
    body = (
      <section className="box hb-box" aria-label="Check failed">
        <div className="hb-body">
          <p className="hb-line hb-fail">
            <CircleAlert aria-hidden="true" />
            <span>The check could not finish{data.error ? `: ${data.error}` : '.'}</span>
          </p>
          <div className="hb-foot">
            <Button size="sm" busy={check.isPending} icon={<RotateCw aria-hidden="true" />} onClick={() => check.mutate()}>
              Check again
            </Button>
          </div>
          <CheckError error={check.error} />
        </div>
      </section>
    );
  } else {
    const s = report.summary;
    body = (
      <>
        <p className="hr-meta">
          Checked {ago(data.finishedAt ?? report.createdAt)} - {s.frames.toLocaleString('en-US')} frames - {s.train.toLocaleString('en-US')} train / {s.val.toLocaleString('en-US')} validation
        </p>
        {report.headline ? (
          <section className="hr-callout" aria-label="Headline">
            <h2 className="hr-callout-title">
              <TriangleAlert aria-hidden="true" />
              {report.headline.title}
            </h2>
            <p>{report.headline.text}</p>
            {report.headline.nextStep ? (
              <div className="hr-next-row">
                <p className="hr-next">
                  <span>Next step:</span> {report.headline.nextStep}
                </p>
                <Button size="sm" onClick={() => setNewJob(true)}>Upload a different video</Button>
              </div>
            ) : null}
          </section>
        ) : null}
        <ChecksBox report={report} />
        <div className="hr-charts">
          {chartSpecs(report).map((spec) => (
            <section key={spec.title} className="box" aria-label={spec.title}>
              <div className="box-head">
                <h2 className="box-title">
                  <ChartBar aria-hidden="true" /> {spec.title}
                </h2>
              </div>
              <div className="hr-chart">
                <Chart spec={spec} />
              </div>
            </section>
          ))}
        </div>
        <FlaggedBox report={report} jobId={jobId} />
      </>
    );
  }

  return (
    <section className="view hr" aria-label="Health report">
      <Breadcrumb datasetId={datasetId} versionId={versionId} label="Health" />
      <PageHeader title={`Health of ${name}`} />
      {body}
      {newJob ? <CreateJobDialog onClose={() => setNewJob(false)} /> : null}
    </section>
  );
}
