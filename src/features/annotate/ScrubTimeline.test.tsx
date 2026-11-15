import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScrubTimeline } from './ScrubTimeline.tsx';

const scrub = { cols: 10, rows: 10, count: 100, tileWidth: 160, tileHeight: 90, intervalSeconds: 2.5 };
const clock = (s: number) => `${Math.floor(s)}s`;

function mount(props: { video?: unknown; scrubUrl?: string | undefined } = {}) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 400, top: 0, right: 500, bottom: 20, height: 20, x: 100, y: 0, toJSON: () => ({}) });
  return render(
    <ScrubTimeline video={'video' in props ? props.video : { scrub }} scrubUrl={'scrubUrl' in props ? props.scrubUrl : 'https://blob.test/s.jpg?sig=1'} value={0} max={250} disabled={false} onChange={() => undefined} clock={clock} />,
  );
}

afterEach(() => vi.restoreAllMocks());

describe('the video timeline with previews', () => {
  it('shows the picture of the moment under the pointer, and hides it when the pointer leaves', () => {
    const { container } = mount();
    const wrap = container.querySelector('.video-timeline-wrap')!;
    expect(screen.queryByTestId('timeline-preview')).toBeNull();
    fireEvent.pointerMove(wrap, { clientX: 300 }); // halfway: 125 s of 250, picture 50
    const preview = screen.getByTestId('timeline-preview');
    expect(preview).toHaveTextContent('125s');
    const picture = preview.querySelector('.video-timeline-preview-picture') as HTMLElement;
    expect(picture.style.backgroundImage).toContain('https://blob.test/s.jpg?sig=1');
    expect(picture.style.backgroundSize).toBe('1600px 900px');
    expect(picture.style.backgroundPosition).toBe('0px -450px'); // index 50: first column of row 5
    fireEvent.pointerLeave(wrap);
    expect(screen.queryByTestId('timeline-preview')).toBeNull();
  });

  it('is just the plain slider when the video has no previews', () => {
    const { container } = mount({ video: {} });
    fireEvent.pointerMove(container.querySelector('.video-timeline-wrap')!, { clientX: 300 });
    expect(screen.queryByTestId('timeline-preview')).toBeNull();
    expect(screen.getByLabelText('Video timeline')).toBeInTheDocument();
  });

  it('shows nothing when the sprite link is missing', () => {
    const { container } = mount({ scrubUrl: undefined });
    fireEvent.pointerMove(container.querySelector('.video-timeline-wrap')!, { clientX: 300 });
    expect(screen.queryByTestId('timeline-preview')).toBeNull();
  });

  it('still seeks through the slider', () => {
    const changed = vi.fn();
    render(<ScrubTimeline video={{ scrub }} scrubUrl="https://x/s.jpg" value={0} max={250} disabled={false} onChange={changed} clock={clock} />);
    fireEvent.change(screen.getByLabelText('Video timeline'), { target: { value: '12' } });
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
