import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, type LinkProps } from '@tanstack/react-router';

/** What the frame (side panel and header) shares with the page inside it: where the page's title and main action go, and the panel's state. */
interface Frame {
  titleSlot: HTMLElement;
  actionSlot: HTMLElement;
  /** How many pages have put their own heading in the header; with none, the header names the page from its address. */
  titleClaims: number;
  claimTitle: () => () => void;
  panelOpen: boolean;
  togglePanel: () => void;
}

export const FrameContext = createContext<Frame | null>(null);

/** The frame around the page, or null where a page is rendered alone (a test, a gallery). */
export function useFrame(): Frame | null {
  return useContext(FrameContext);
}

function makeSlot(className: string): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  return element;
}

/**
 * The two places in the header a page fills: its title and its main action. They are made before the header is, so a page can put
 * its content in them from the first render (the header then mounts them), and nothing inside is rebuilt when it does.
 */
export function useFrameSlots() {
  const [titleSlot] = useState(() => makeSlot('app-header-title-slot'));
  const [actionSlot] = useState(() => makeSlot('app-header-action-slot'));
  const [titleClaims, setTitleClaims] = useState(0);
  const claimTitle = useCallback(() => {
    setTitleClaims((n) => n + 1);
    return () => setTitleClaims((n) => n - 1);
  }, []);
  return { titleSlot, actionSlot, titleClaims, claimTitle };
}

export function FrameProvider({ slots, panelOpen, togglePanel, children }: { slots: ReturnType<typeof useFrameSlots>; panelOpen: boolean; togglePanel: () => void; children: ReactNode }) {
  const { titleSlot, actionSlot, titleClaims, claimTitle } = slots;
  const value = useMemo<Frame>(
    () => ({ titleSlot, actionSlot, titleClaims, claimTitle, panelOpen, togglePanel }),
    [titleSlot, actionSlot, titleClaims, claimTitle, panelOpen, togglePanel],
  );
  return <FrameContext.Provider value={value}>{children}</FrameContext.Provider>;
}

/**
 * The page's name as the one `h1`, in the header, with the count beside it. Where there is no frame around the page (a test,
 * the gallery) it is rendered in place.
 */
export function HeaderTitle({ title, count, className, trail }: { title: string; count?: number | undefined; className?: string; trail?: { label: string; link: LinkProps } }) {
  const frame = useFrame();
  const claim = frame?.claimTitle;
  useEffect(() => (claim ? claim() : undefined), [claim]);
  const heading = (
    <>
      {trail ? (
        <>
          <Link {...trail.link} className="app-header-trail">
            {trail.label}
          </Link>
          <span className="app-header-trail-sep" aria-hidden="true">
            /
          </span>
        </>
      ) : null}
      <h1 className={className ?? 'app-header-title'} tabIndex={-1}>
        {title}
      </h1>
      {count !== undefined ? <span className="app-header-count">{count}</span> : null}
    </>
  );
  return frame ? createPortal(heading, frame.titleSlot) : heading;
}

/** The page's main action, in the header beside the notifications. Rendered in place where there is no frame. */
export function HeaderAction({ children }: { children: ReactNode }) {
  const frame = useFrame();
  return frame ? createPortal(children, frame.actionSlot) : <>{children}</>;
}
