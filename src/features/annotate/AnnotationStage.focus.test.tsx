import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AnnotationStage, type StageBox } from './AnnotationStage.tsx';

const box = (selected: boolean): StageBox => ({
  key: '1:0', objectId: 1, frame: 0, box: { x1: 100, y1: 80, x2: 200, y2: 160 }, color: '#e11d48', label: 'car', selected,
});

function mount(selected: boolean) {
  const onBoxesChange = vi.fn();
  render(
    <AnnotationStage
      width={640} height={360} boxes={[box(selected)]} tool="select"
      onDraw={vi.fn()} onSelect={vi.fn()} onGestureStart={vi.fn()} onBoxesChange={onBoxesChange} onGestureEnd={vi.fn()}
    />,
  );
  return { onBoxesChange, stage: screen.getByRole('group', { name: 'Boxes on the current frame' }), rect: screen.getByRole('button', { name: 'car box' }) };
}

describe('who gets the arrow keys on the stage', () => {
  it('lets them through to the page when the stage itself has focus (clicking the video must not stop frame stepping)', () => {
    const { stage, onBoxesChange } = mount(true); // even with a box selected
    stage.focus();
    const event = createEvent.keyDown(stage, { key: 'ArrowRight' });
    fireEvent(stage, event);
    expect(event.defaultPrevented).toBe(false);
    expect(onBoxesChange).not.toHaveBeenCalled();
  });

  it('gives them to a box only while that box has keyboard focus', () => {
    const { rect, onBoxesChange } = mount(true);
    rect.focus();
    const event = createEvent.keyDown(rect, { key: 'ArrowRight' });
    fireEvent(rect, event);
    expect(event.defaultPrevented).toBe(true);
    expect(onBoxesChange).toHaveBeenCalledTimes(1);
    expect(onBoxesChange.mock.calls[0]![0][0].box.x1).toBe(101);
  });

  it('does not take keyboard focus on a mouse click, so the arrows keep stepping frames for pointer users', () => {
    const { rect } = mount(false);
    const down = createEvent.mouseDown(rect);
    fireEvent(rect, down);
    expect(down.defaultPrevented).toBe(true); // the browser's focus-on-click is cancelled
  });
});
