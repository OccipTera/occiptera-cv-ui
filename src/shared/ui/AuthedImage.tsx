import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import { useServices } from '@/app/services.tsx';
import { fetchBlob } from '@/shared/api/blob.ts';

/** A transparent pixel shown until the picture arrives (or when there is none), so the layout never jumps. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  /** An API path (`/api/v1/jobs/1001/thumbnail`). Null or missing shows nothing. */
  src: string | null | undefined;
  /** Called when the picture could not be loaded. */
  onFail?: () => void;
}

/**
 * A picture that is read from the API with the user's sign-in rather than from an open link. It is fetched only when it
 * is on screen (or about to be), so a long strip of frames does not start hundreds of downloads at once. Downloaded
 * pictures are cached by path, and their object URLs are freed when the cache drops them (see createQueryClient).
 */
export function AuthedImage({ src, onFail, ...img }: Props) {
  const { config, auth, streamFetch } = useServices();
  const ref = useRef<HTMLImageElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (near) return;
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);

  const picture = useQuery({
    queryKey: ['image', src ?? ''],
    enabled: near && Boolean(src),
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const blob = await fetchBlob(src!, { baseUrl: config.apiBaseUrl, auth, signal, ...(streamFetch ? { fetch: streamFetch } : {}) });
      return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : BLANK;
    },
  });

  useEffect(() => {
    if (picture.isError) onFail?.();
  }, [picture.isError]); // eslint-disable-line react-hooks/exhaustive-deps

  return <img ref={ref} src={picture.data ?? BLANK} data-source={src ?? undefined} {...img} />;
}
