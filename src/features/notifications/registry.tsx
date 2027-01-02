import { Link } from '@tanstack/react-router';
import { Bell, BrainCircuit, Download, Gauge, ListChecks, Package, Route, ScanSearch, Upload, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Notification } from './queries.ts';

/**
 * How each kind of notification looks and where it goes. THIS is the one place on the web side to add a kind: the server sends a dotted
 * `type` (`publish.completed`) and the ids it is about (`source`); this file says which icon it gets and what opening it does. A type that
 * is not listed still shows, with the bell and no link, so a newer server never breaks the panel.
 *
 * To add one: give the server's `notify(type="upload.failed", …)` a line here.
 */
type Source = NonNullable<Notification['source']>;

/** Where opening a notification goes, or null for nowhere. Written as a router link so a moved page is a type error here, not a dead link. */
type Open = (source: Source, children: ReactNode, onClick: () => void) => ReactNode | null;

interface Kind {
  icon: LucideIcon;
  open?: Open;
}

const toJob =
  (to: '/jobs/$jobId/track' | '/jobs/$jobId/review' | '/jobs/$jobId/annotate'): Open =>
  (s, children, onClick) =>
    s.jobId ? (
      <Link to={to} params={{ jobId: s.jobId }} onClick={onClick} className="notification-main">
        {children}
      </Link>
    ) : null;

/** The jobs list itself: no ids needed, so the link is there whenever the notification is. */
const toJobsList: Open = (_source, children, onClick) => (
  <Link to="/jobs" onClick={onClick} className="notification-main">
    {children}
  </Link>
);

const toFlagged: Open = (s, children, onClick) =>
  s.jobId ? (
    <Link to="/jobs/$jobId/review" params={{ jobId: s.jobId }} search={{ filter: 'flagged' }} onClick={onClick} className="notification-main">
      {children}
    </Link>
  ) : null;

const toPublishDialog: Open = (s, children, onClick) =>
  s.jobId ? (
    <Link to="/jobs/$jobId/review" params={{ jobId: s.jobId }} search={{ publish: true }} onClick={onClick} className="notification-main">
      {children}
    </Link>
  ) : null;

const toDataset: Open = (s, children, onClick) =>
  s.datasetId ? (
    <Link to="/datasets/$datasetId" params={{ datasetId: s.datasetId }} {...(s.versionId ? { search: { version: s.versionId } } : {})} onClick={onClick} className="notification-main">
      {children}
    </Link>
  ) : null;

const toModel: Open = (s, children, onClick) =>
  s.runId ? (
    <Link to="/models/$runId" params={{ runId: s.runId }} onClick={onClick} className="notification-main">
      {children}
    </Link>
  ) : null;

/** A training notification opens its run page when it names one, else the Train tool on the dataset version. */
const toTrain: Open = (s, children, onClick) =>
  s.runId ? (
    <Link to="/runs/$runId" params={{ runId: s.runId }} onClick={onClick} className="notification-main">
      {children}
    </Link>
  ) : s.datasetId && s.versionId ? (
    <Link to="/tools/train" search={{ dataset: s.datasetId, version: s.versionId }} onClick={onClick} className="notification-main">
      {children}
    </Link>
  ) : null;

const toExportTool: Open = (s, children, onClick) =>
  s.datasetId && s.versionId ? (
    <Link to="/tools/export" search={{ dataset: s.datasetId, version: s.versionId }} onClick={onClick} className="notification-main">
      {children}
    </Link>
  ) : null;

/** An evaluation opens its result on the Evaluate page; one with no evaluation id opens the Evaluate tool's start part. */
const toEvaluation: Open = (s, children, onClick) =>
  s.datasetId && s.versionId ? (
    s.evaluationId ? (
      <Link
        to="/datasets/$datasetId/$versionId/$optionId"
        params={{ datasetId: s.datasetId, versionId: s.versionId, optionId: 'evaluate-model' }}
        search={{ evaluation: s.evaluationId }}
        onClick={onClick}
        className="notification-main"
      >
        {children}
      </Link>
    ) : (
      <Link to="/tools/evaluate" search={{ dataset: s.datasetId, version: s.versionId }} onClick={onClick} className="notification-main">
        {children}
      </Link>
    )
  ) : null;

/** A try-out opens its result on the model's try page; one with no run id opens nowhere. */
const toPrediction: Open = (s, children, onClick) =>
  s.runId ? (
    <Link to="/models/$runId/try" params={{ runId: s.runId }} {...(s.predictionId ? { search: { prediction: s.predictionId } } : {})} onClick={onClick} className="notification-main">
      {children}
    </Link>
  ) : null;

const KINDS: Record<string, Kind> = {
  'publish.completed': { icon: Package, open: toDataset },
  'publish.failed': { icon: Package, open: toPublishDialog },
  'tracking.completed': { icon: Route, open: toJob('/jobs/$jobId/track') },
  'tracking.failed': { icon: Route, open: toJob('/jobs/$jobId/track') },
  'reanchor.completed': { icon: Route, open: toFlagged },
  'reanchor.failed': { icon: Route, open: toFlagged },
  'quality.completed': { icon: ListChecks, open: toFlagged },
  'quality.failed': { icon: ListChecks, open: toJob('/jobs/$jobId/review') },
  'training.completed': { icon: BrainCircuit, open: toModel },
  'training.failed': { icon: BrainCircuit, open: toTrain },
  'model-export.completed': { icon: Download, open: toModel },
  'model-export.failed': { icon: Download, open: toModel },
  'model-evaluation.completed': { icon: Gauge, open: toEvaluation },
  'model-evaluation.failed': { icon: Gauge, open: toEvaluation },
  'model-prediction.completed': { icon: ScanSearch, open: toPrediction },
  'model-prediction.failed': { icon: ScanSearch, open: toPrediction },
  'export.completed': { icon: Download, open: toExportTool },
  'export.failed': { icon: Download, open: toExportTool },
  'upload.completed': { icon: Upload, open: toJob('/jobs/$jobId/annotate') },
  'upload.failed': { icon: Upload, open: toJobsList },
};

/** The icon of a notification's kind (the bell for a kind this registry does not know). */
export function KindIcon({ type }: { type: string }) {
  const Icon = KINDS[type]?.icon ?? Bell;
  return <Icon />;
}

/** The notification's content as a link to where it goes, or null when it goes nowhere (an unknown type, or ids it needs are missing). */
export function openLink(notification: Pick<Notification, 'type' | 'source'>, children: ReactNode, onClick: () => void): ReactNode | null {
  return KINDS[notification.type]?.open?.(notification.source ?? {}, children, onClick) ?? null;
}
