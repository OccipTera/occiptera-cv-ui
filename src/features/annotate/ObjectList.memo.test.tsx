import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorProvider } from './EditorProvider.tsx';
import { ObjectList } from './ObjectList.tsx';

// Server format: EditorProvider parses it into the editor model.
const objects = [
  { object_id: 1, class_id: 0, start_frame: 12, initial_bbox: { x1: 10, y1: 20, x2: 110, y2: 90 } },
  { object_id: 2, class_id: 0, start_frame: 4, initial_bbox: { x1: 5, y1: 5, x2: 50, y2: 50 } },
  { object_id: 3, class_id: 1, start_frame: 40, initial_bbox: { x1: 1, y1: 1, x2: 40, y2: 40 } },
];
const classes = [
  { id: '0', name: 'car', color: '#ef4444' },
  { id: '1', name: 'dog', color: '#2563eb' },
];

function renderList() {
  return render(
    <EditorProvider objects={objects} classes={classes}>
      <ObjectList onGoToFrame={() => {}} activeClass={null} onPickClass={() => {}} />
    </EditorProvider>,
  );
}

/**
 * Count only the sorts ObjectList itself performs. happy-dom and user-event also call
 * Array.prototype.sort internally (for querySelectorAll, computed style, etc.), so a raw
 * spy is noisy; filter the stack to this component's module.
 */
function objectListSortSpy() {
  const original = Array.prototype.sort;
  let count = 0;
  const spy = vi
    .spyOn(Array.prototype, 'sort')
    .mockImplementation(function (this: unknown[], ...args: Array<((a: unknown, b: unknown) => number) | undefined>) {
      const stack = new Error().stack ?? '';
      if (stack.includes('ObjectList.tsx')) count += 1;
      return original.call(this, ...args);
    });
  return { spy, count: () => count };
}

describe('the object list', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lists the objects sorted by start frame, under their label', () => {
    renderList();
    const items = within(screen.getByRole('list', { name: 'Objects' })).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('strong')!.textContent)).toEqual(['#2', '#1', '#3']);
    // Each label's head carries the count and the number key.
    expect(screen.getByRole('button', { name: /^car/ }).textContent).toContain('car');
  });

  it('does not re-sort when the selection changes, and does when the objects change', async () => {
    renderList();
    const { count } = objectListSortSpy();
    const before = count();

    await userEvent.click(screen.getByRole('button', { name: /#1\b/ })); // selects it: no new objects
    expect(screen.getByRole('button', { name: /#1\b/ })).toHaveAttribute('aria-pressed', 'true');
    expect(count()).toBe(before); // selection change must not re-sort

    fireEvent.click(screen.getByRole('button', { name: 'Delete object 2' })); // a real objects change
    expect(screen.queryByRole('button', { name: /#2\b/ })).toBeNull();
    expect(count()).toBe(before + 1); // objects change re-sorts exactly once
  });
});

describe('the object list tracking state', () => {
  it('shows each object\'s state, and will not delete one that is being tracked', async () => {
    const { render, screen } = await import('@testing-library/react');
    const { EditorProvider } = await import('./EditorProvider.tsx');
    const { ObjectList } = await import('./ObjectList.tsx');
    const objects = [1, 2].map((id) => ({
      object_id: id, class_id: 0, class_name: 'car', start_frame: 0, initial_bbox: { x1: 1, y1: 1, x2: 10, y2: 10 }, reanchors: [],
    }));
    render(
      <EditorProvider objects={objects} classes={[{ id: '0', name: 'car', color: '#f00' }]}>
        <ObjectList onGoToFrame={() => undefined} trackStates={{ 1: 'tracking', 2: 'stale' }} activeClass={null} onPickClass={() => undefined} />
      </EditorProvider>,
    );
    expect(screen.getByText('Tracking')).toBeInTheDocument();
    expect(screen.getByText('Stale')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete object 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete object 2' })).toBeEnabled();
  });
});
