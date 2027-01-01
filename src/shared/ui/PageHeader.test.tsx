import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageHeader } from './PageHeader.tsx';
import { FrameProvider, useFrameSlots } from '@/app/frame.tsx';

describe('PageHeader', () => {
  it('renders the title as a level-1 heading', () => {
    render(<PageHeader title="Jobs" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Jobs' })).toBeInTheDocument();
  });

  it('renders the count and the actions', () => {
    render(
      <PageHeader title="Jobs" count={7}>
        <button type="button">New job</button>
      </PageHeader>,
    );
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New job' })).toBeInTheDocument();
  });

  it('shows no count and no actions when there are none', () => {
    const { container } = render(<PageHeader title="Jobs" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Jobs' })).toBeInTheDocument();
    expect(container.querySelector('.page-header-count')).not.toBeInTheDocument();
    expect(container.querySelector('.page-header-actions')).not.toBeInTheDocument();
  });
});

function InFrame({ children }: { children: React.ReactNode }) {
  const slots = useFrameSlots();
  return (
    <FrameProvider slots={slots} panelOpen togglePanel={() => undefined}>
      <div data-testid="title-place" ref={(el) => void el?.replaceChildren(slots.titleSlot)} />
      <div data-testid="action-place" ref={(el) => void el?.replaceChildren(slots.actionSlot)} />
      <main data-testid="page">{children}</main>
    </FrameProvider>
  );
}

describe('PageHeader in the frame', () => {
  it('puts the title and count in the header, the main action beside the notifications, and leaves the other actions on the page', () => {
    render(
      <InFrame>
        <PageHeader title="Jobs" count={3} primary={<button type="button">New job</button>}>
          <input aria-label="Search jobs" />
        </PageHeader>
      </InFrame>,
    );
    const title = screen.getByTestId('title-place');
    expect(within(title).getByRole('heading', { level: 1, name: 'Jobs' })).toBeInTheDocument();
    expect(title).toHaveTextContent('3');
    expect(within(screen.getByTestId('action-place')).getByRole('button', { name: 'New job' })).toBeInTheDocument();
    const page = within(screen.getByTestId('page'));
    expect(page.getByRole('textbox', { name: 'Search jobs' })).toBeInTheDocument();
    expect(page.queryByRole('heading')).toBeNull();
    expect(page.queryByRole('button', { name: 'New job' })).toBeNull();
  });
});
