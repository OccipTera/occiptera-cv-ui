import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useRovingFocus } from './rovingFocus.tsx';

interface HarnessProps {
  count: number;
  direction?: 'horizontal' | 'vertical';
  disabled?: number[];
  onSelect?: (index: number) => void;
}

/** A row of buttons wired to the hook, so the helper can be exercised on its own. */
function Harness({ count, direction = 'horizontal', disabled = [], onSelect }: HarnessProps) {
  const [active, setActive] = useState(0);
  const { setItemRef, onKeyDown } = useRovingFocus({
    direction,
    count,
    activeIndex: active,
    onMove: setActive,
    onSelect,
    disabled,
  });
  return (
    <div role="group" aria-label="roving" onKeyDown={onKeyDown}>
      {Array.from({ length: count }, (_, i) => (
        <button key={i} type="button" ref={setItemRef(i)} tabIndex={i === active ? 0 : -1} disabled={disabled.includes(i)}>
          item {i}
        </button>
      ))}
    </div>
  );
}

describe('useRovingFocus', () => {
  it('keeps a single tab stop on the active item', () => {
    render(<Harness count={3} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
  });

  it('moves focus with the arrows and wraps at both ends', async () => {
    const user = userEvent.setup();
    render(<Harness count={3} />);
    const buttons = screen.getAllByRole('button');
    // From item 0: right -> 1, right -> 2, right wraps to 0.
    await user.click(buttons[0]!);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(buttons[1]!);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(buttons[2]!);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(buttons[0]!);
    // And left from 0 wraps to the last item.
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(buttons[2]!);
  });

  it('jumps to the first and last item with Home and End', async () => {
    const user = userEvent.setup();
    render(<Harness count={4} />);
    const buttons = screen.getAllByRole('button');
    await user.click(buttons[1]!);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(buttons[0]!);
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(buttons[3]!);
  });

  it('uses the vertical arrow pair when configured', async () => {
    const user = userEvent.setup();
    render(<Harness count={3} direction="vertical" />);
    const buttons = screen.getAllByRole('button');
    await user.click(buttons[0]!);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(buttons[1]!);
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(buttons[0]!);
    // The horizontal pair does nothing in a vertical group.
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(buttons[0]!);
  });

  it('skips disabled items when moving', async () => {
    const user = userEvent.setup();
    render(<Harness count={4} disabled={[1]} />);
    const buttons = screen.getAllByRole('button');
    await user.click(buttons[0]!);
    // 0 -> (1 disabled) -> 2
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(buttons[2]!);
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(buttons[0]!);
  });

  it('calls onSelect for the new index when provided', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Harness count={3} onSelect={onSelect} />);
    const buttons = screen.getAllByRole('button');
    await user.click(buttons[0]!);
    await user.keyboard('{ArrowRight}');
    expect(onSelect).toHaveBeenCalledWith(1);
    await user.keyboard('{ArrowRight}');
    expect(onSelect).toHaveBeenLastCalledWith(2);
  });

  it('does not move on a single item', async () => {
    const user = userEvent.setup();
    render(<Harness count={1} />);
    const button = screen.getByRole('button');
    await user.click(button);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(button);
  });
});
