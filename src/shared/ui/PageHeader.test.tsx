import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageHeader } from './PageHeader.tsx';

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
