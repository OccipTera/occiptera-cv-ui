/**
 * The animated OccipTera logo that covers the page area while a job is loading. It sits over the scrolling area only, so the top
 * bar, the side rail and the step strip stay usable. With `overlay` it covers the page it is placed in.
 */
export function PageLoader({ overlay = false, label = 'Loading job' }: { overlay?: boolean; label?: string }) {
  const loader = (
    <div className="page-loader" role="status" aria-label={label}>
      <img className="page-loader-logo" src="/occiptera_loader.svg" alt="" draggable={false} />
    </div>
  );
  return overlay ? loader : <div className="view-slot">{loader}</div>;
}
