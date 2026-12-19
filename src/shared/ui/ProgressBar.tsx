interface Props {
  /** 0-100. Ignored when `indeterminate` is set. */
  percent: number;
  label?: string;
  /** A secondary line under the label, e.g. an ETA ("2 min left"). */
  detail?: string;
  done?: boolean;
  /** The bar has no known end: a segment slides along the track instead of a value. */
  indeterminate?: boolean;
}

export function ProgressBar({ percent, label, detail, done = false, indeterminate = false }: Props) {
  const value = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <div
      className={`job-progress${done ? ' job-progress--done' : ''}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      {...(indeterminate ? {} : { 'aria-valuenow': Math.round(value) })}
      aria-label={label}
    >
      <div className="job-progress-track">
        <div className={`job-progress-fill${indeterminate ? ' is-indeterminate' : ''}`} style={indeterminate ? undefined : { width: `${value}%` }} />
      </div>
      {label ? <span className="job-progress-label">{label}</span> : null}
      {detail ? <span className="job-progress-label">{detail}</span> : null}
    </div>
  );
}
