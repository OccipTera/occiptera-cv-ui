/**
 * The animated OccipTera logo that covers the page area while a job is loading. It sits over the
 * scrolling area only, so the top bar, the side rail and the step strip stay usable.
 */
export function PageLoader() {
  return (
    <div className="view-slot">
      <div className="page-loader" role="status" aria-label="Loading job">
        <img className="page-loader-logo" src="/occiptera_loader.svg" alt="" draggable={false} />
      </div>
    </div>
  );
}
