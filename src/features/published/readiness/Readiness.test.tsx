import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import fixture from '@/test/fixtures/dataset-versions-readiness.json';
import { Readiness, type ReadinessItem } from './Readiness.tsx';

const items = fixture.items[0]!.readiness as ReadinessItem[];

describe('Readiness', () => {
  it('renders nothing for a missing list, in both variants', () => {
    const { container } = render(<Readiness variant="panel" items={null} />);
    expect(container).toBeEmptyDOMElement();
    const again = render(<Readiness variant="line" items={undefined} datasetId="d" versionId="v" />);
    expect(again.container).toBeEmptyDOMElement();
  });

  it('the line is collapsed by default and shows its count', () => {
    render(<Readiness variant="line" items={items} datasetId="d" versionId="v" />);
    expect(screen.getByText('2 things to check about this dataset')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('the line renders nothing for an empty list', () => {
    const { container } = render(<Readiness variant="line" items={[]} datasetId="d" versionId="v" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('the panel shows one quiet line for an empty list', () => {
    render(<Readiness variant="panel" items={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('Looks ready to train. Checked: frames, validation split and classes.');
  });

  it('the panel lists the items with hidden severity words, and renders an unknown code and markup as text', () => {
    const odd: ReadinessItem = { code: 'brand_new_rule', severity: 'info', reason: 'Odd <b>reason</b>', nextStep: 'Do the thing.', classIds: [] };
    const { container } = render(<Readiness variant="panel" items={[...items, odd]} />);
    expect(screen.getByRole('heading', { name: '3 things to check before training' })).toBeInTheDocument();
    expect(screen.getByText('Advice only: you can still train.')).toBeInTheDocument();
    const list = screen.getAllByRole('listitem');
    expect(list[0]).toHaveTextContent('Warning: Only 3 frames are labelled.');
    expect(list[1]).toHaveTextContent('Note: Only one class is labelled (car).');
    expect(list[2]).toHaveTextContent('Note: Odd <b>reason</b>');
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByText('Do the thing.')).toBeInTheDocument();
  });

  it('says "1 thing" for one item', () => {
    render(<Readiness variant="panel" items={[items[0]!]} />);
    expect(screen.getByRole('heading', { name: '1 thing to check before training' })).toBeInTheDocument();
  });

  it('the quiet line mentions health warnings in the plural', () => {
    render(<Readiness variant="panel" items={[]} healthWarnings={3} />);
    expect(screen.getByRole('status')).toHaveTextContent('Looks ready to train. Checked: frames, validation split and classes. Health found 3 warnings; they do not block training.');
  });

  it('the quiet line uses the singular for one health warning', () => {
    render(<Readiness variant="panel" items={[]} healthWarnings={1} />);
    expect(screen.getByRole('status')).toHaveTextContent('Looks ready to train. Checked: frames, validation split and classes. Health found 1 warning; it does not block training.');
  });

  it('the quiet line is unchanged when healthWarnings is undefined or 0', () => {
    const { unmount } = render(<Readiness variant="panel" items={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('Looks ready to train. Checked: frames, validation split and classes.');
    unmount();
    render(<Readiness variant="panel" items={[]} healthWarnings={0} />);
    expect(screen.getByRole('status')).toHaveTextContent('Looks ready to train. Checked: frames, validation split and classes.');
  });
});

describe('Readiness order', () => {
  it('lists warnings before notes whatever order they arrive in', () => {
    render(<Readiness variant="panel" items={[items[1]!, items[0]!]} />);
    const list = screen.getAllByRole('listitem');
    expect(list[0]).toHaveTextContent('Warning:');
    expect(list[1]).toHaveTextContent('Note:');
  });

  it('only points aria-controls at the list while it is open', async () => {
    const { container } = render(<Readiness variant="line" items={items} datasetId="d" versionId="v" />);
    expect(screen.getByRole('button', { name: 'Show' })).not.toHaveAttribute('aria-controls');
    expect(container.querySelector('[aria-controls]')).toBeNull();
  });
});
