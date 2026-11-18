import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { ServicesProvider, type Services } from '@/app/services.tsx';
import { noAuth } from '@/shared/api/auth.ts';
import { createApi } from '@/shared/api/client.ts';
import { ScrubTimeline } from './ScrubTimeline.tsx';

const scrub = { cols: 10, rows: 10, count: 100, tileWidth: 160, tileHeight: 90, intervalSeconds: 2.5 };
const clock = (s: number) => `${Math.floor(s)}s`;
const SPRITE = '/api/v1/jobs/1001/scrub';

/** A fake API that hands the sprite back as a blob (read with the sign-in, like the app does). */
function services(sprite: Blob | 'fail'): Services {
  const fetchFn = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/scrub')) {
      if (sprite === 'fail') return new Response('nope', { status: 500 });
      return new Response(sprite, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }
    throw new Error(`No mock for ${url}`);
  }) as typeof fetch;
  return {
    api: createApi({ baseUrl: 'http://api.test', fetch: fetchFn }),
    config: { apiBaseUrl: 'http://api.test' },
    auth: noAuth,
    session: null,
    streamFetch: fetchFn,
  };
}

function mount(services: Services, props: { video?: unknown; scrubUrl?: string | undefined } = {}) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 400, top: 0, right: 500, bottom: 20, height: 20, x: 100, y: 0, toJSON: () => ({}) });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
  return render(
    <ServicesProvider services={services}>
      <QueryClientProvider client={queryClient}>
        <ScrubTimeline video={'video' in props ? props.video : { scrub }} scrubUrl={'scrubUrl' in props ? props.scrubUrl : SPRITE} value={0} max={250} disabled={false} onChange={() => undefined} clock={clock} />
      </QueryClientProvider>
    </ServicesProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe('the video timeline with previews', () => {
  it('shows the picture of the moment under the pointer, and hides it when the pointer leaves', async () => {
    const { container } = mount(services(new Blob(['sprite'])));
    const wrap = container.querySelector('.video-timeline-wrap')!;
    expect(screen.queryByTestId('timeline-preview')).toBeNull();
    fireEvent.pointerMove(wrap, { clientX: 300 }); // halfway: 125 s of 250, picture 50
    const preview = await screen.findByTestId('timeline-preview');
    expect(preview).toHaveTextContent('125s');
    const picture = preview.querySelector('.video-timeline-preview-picture') as HTMLElement;
    // The sprite is read through the API with the sign-in: an object URL, never a storage link.
    expect(picture.style.backgroundImage).not.toContain('blob.test');
    expect(picture.style.backgroundImage).toMatch(/url\("(blob:|data:)/);
    expect(picture.style.backgroundSize).toBe('1600px 900px');
    expect(picture.style.backgroundPosition).toBe('0px -450px'); // index 50: first column of row 5
    fireEvent.pointerLeave(wrap);
    expect(screen.queryByTestId('timeline-preview')).toBeNull();
  });

  it('is just the plain slider when the video has no previews', () => {
    const { container } = mount(services(new Blob(['sprite'])), { video: {} });
    fireEvent.pointerMove(container.querySelector('.video-timeline-wrap')!, { clientX: 300 });
    expect(screen.queryByTestId('timeline-preview')).toBeNull();
    expect(screen.getByLabelText('Video timeline')).toBeInTheDocument();
  });

  it('shows nothing when the sprite link is missing', () => {
    const { container } = mount(services(new Blob(['sprite'])), { scrubUrl: undefined });
    fireEvent.pointerMove(container.querySelector('.video-timeline-wrap')!, { clientX: 300 });
    expect(screen.queryByTestId('timeline-preview')).toBeNull();
  });

  it('shows no preview when the sprite cannot be read', async () => {
    const { container } = mount(services('fail'));
    fireEvent.pointerMove(container.querySelector('.video-timeline-wrap')!, { clientX: 300 });
    await waitFor(() => expect(screen.queryByTestId('timeline-preview')).toBeNull());
    expect(screen.getByLabelText('Video timeline')).toBeInTheDocument();
  });

  it('still seeks through the slider', () => {
    const changed = vi.fn();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } });
    render(
      <ServicesProvider services={services(new Blob(['sprite']))}>
        <QueryClientProvider client={queryClient}>
          <ScrubTimeline video={{ scrub }} scrubUrl={SPRITE} value={0} max={250} disabled={false} onChange={changed} clock={clock} />
        </QueryClientProvider>
      </ServicesProvider>,
    );
    fireEvent.change(screen.getByLabelText('Video timeline'), { target: { value: '12' } });
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
