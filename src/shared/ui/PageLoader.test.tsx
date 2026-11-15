import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageLoader } from './PageLoader.tsx';

describe('PageLoader', () => {
  it('renders a status region over the view slot', () => {
    render(<PageLoader />);
    const loader = screen.getByRole('status', { name: 'Loading job' });
    expect(loader).toHaveClass('page-loader');
    expect(loader.closest('.view-slot')).not.toBeNull();
  });

  it('shows the animated logo without alt text', () => {
    render(<PageLoader />);
    const logo = screen.getByRole('status', { name: 'Loading job' }).querySelector('.page-loader-logo');
    expect(logo).not.toBeNull();
    expect(logo).toHaveAttribute('src', '/occiptera_loader.svg');
    expect(logo).toHaveAttribute('alt', '');
  });
});
