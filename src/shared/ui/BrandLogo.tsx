import './BrandLogo.css';

/**
 * The OccipLab logo in the colours of the theme on screen. Both versions are in the page and the stylesheet shows
 * the one for `<html data-theme>`, which is set before the first paint, so the wordmark never starts out
 * dark on a dark bar and never depends on a later state update.
 */
export function BrandLogo({ className, alt = '' }: { className: string; alt?: string }) {
  return (
    <>
      <img className={`${className} brand-logo-on-light`} src="/occiplab-logo-light-bg.svg" alt={alt} />
      <img className={`${className} brand-logo-on-dark`} src="/occiplab-logo-dark-bg.svg" alt="" aria-hidden="true" />
    </>
  );
}
