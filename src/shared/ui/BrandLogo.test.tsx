import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandLogo } from './BrandLogo.tsx';

describe('BrandLogo', () => {
  it('has a logo for each theme, and only the light one is named for screen readers', () => {
    const { container } = render(<BrandLogo className="topbar-logo" alt="OccipLab" />);
    const light = container.querySelector('.brand-logo-on-light');
    const dark = container.querySelector('.brand-logo-on-dark');
    expect(light).toHaveAttribute('src', '/occiplab-logo-light-bg.svg');
    expect(light).toHaveAttribute('alt', 'OccipLab');
    expect(dark).toHaveAttribute('src', '/occiplab-logo-dark-bg.svg');
    expect(dark).toHaveAttribute('aria-hidden', 'true');
  });
});
