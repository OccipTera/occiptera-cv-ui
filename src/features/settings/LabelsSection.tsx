import { useEffect, useRef, useState } from 'react';
import { Plus, RotateCcw, X } from 'lucide-react';
import { contrastText, DEFAULT_PALETTE, nextPaletteColor } from '@/shared/lib/color.ts';
import { Button } from '@/shared/ui/Button.tsx';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog.tsx';
import { IconButton } from '@/shared/ui/IconButton.tsx';
import { useUpdatePreferences, type Preferences } from './preferences.ts';
import { SettingsCard } from './parts.tsx';
import sampleFrame from './sample-frame.jpg';

export const MIN_COLOURS = 1;
export const MAX_COLOURS = 32;

/** The sample boxes drawn on the frame: a name, and where (in percent of the picture). Each takes the next colour of the list, in order. */
const SAMPLE_BOXES = [
  { name: 'car', left: 60, top: 29.5, width: 5, height: 8.5 },
  { name: 'truck', left: 43.5, top: 40, width: 7, height: 25 },
  { name: 'van', left: 89, top: 43.5, width: 7, height: 9.5 },
  { name: 'taxi', left: 36, top: 63, width: 7, height: 9.5 },
];

/** A colour swatch that follows the picker while it is open and is saved once, when the person settles on a colour. */
function Swatch({ value, label, onCommit }: { value: string; label: string; onCommit: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => {
    const element = input.current;
    if (!element) return undefined;
    const done = () => {
      setDraft(null);
      if (element.value !== value) onCommit(element.value);
    };
    element.addEventListener('change', done);
    return () => element.removeEventListener('change', done);
  }, [value, onCommit]);

  return (
    <>
      <label className="settings-swatch">
        <input ref={input} type="color" value={draft ?? value} aria-label={label} onChange={(event) => setDraft(event.target.value)} />
      </label>
      <span className="settings-colour-value">{draft ?? value}</span>
    </>
  );
}

/** Labels: the colours new labels take, in order, and how they look on a frame. */
export function LabelsSection({ saved }: { saved: Preferences }) {
  const save = useUpdatePreferences();
  const [confirmReset, setConfirmReset] = useState(false);
  const palette = saved.classPalette && saved.classPalette.length > 0 ? saved.classPalette : [...DEFAULT_PALETTE];
  const setPalette = (next: string[]) => save.mutate({ classPalette: next.map((colour) => colour.toLowerCase()) });

  return (
    <>
      <SettingsCard
        title="Label colours"
        action={
          <span className="settings-actions">
            <Button size="sm" icon={<RotateCcw />} onClick={() => setConfirmReset(true)}>
              Reset
            </Button>
            <Button size="sm" icon={<Plus />} disabled={palette.length >= MAX_COLOURS} onClick={() => setPalette([...palette, nextPaletteColor(palette.length)])}>
              Add a colour
            </Button>
          </span>
        }
      >
        <div className="settings-card-body">
          <p className="settings-lede">New labels take these colours in order. Labels you already made keep theirs.</p>
          <ol className="settings-colours" aria-label="Label colours">
            {palette.map((colour, index) => (
              <li key={index}>
                <Swatch value={colour} label={`Colour ${index + 1}`} onCommit={(next) => setPalette(palette.map((c, i) => (i === index ? next : c)))} />
                <IconButton label={`Remove colour ${index + 1}`} size="sm" disabled={palette.length <= MIN_COLOURS} onClick={() => setPalette(palette.filter((_, i) => i !== index))}>
                  <X />
                </IconButton>
              </li>
            ))}
          </ol>
          {palette.length >= MAX_COLOURS ? <p className="settings-lede">That is the most colours a list can hold ({MAX_COLOURS}).</p> : null}
        </div>
      </SettingsCard>
      <SettingsCard title="On a frame">
        <div className="settings-frame">
          <img src={sampleFrame} alt="A street crossing from above with four sample boxes" />
          {SAMPLE_BOXES.map((box, index) => {
            const colour = nextPaletteColor(index, palette);
            return (
              <span key={box.name} className="settings-box" style={{ left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%`, borderColor: colour }}>
                <b style={{ background: colour, color: contrastText(colour) }}>{box.name}</b>
              </span>
            );
          })}
        </div>
      </SettingsCard>
      {confirmReset ? (
        <ConfirmDialog
          title="Reset label colours"
          confirmLabel="Reset colours"
          onConfirm={() => {
            setPalette([...DEFAULT_PALETTE]);
            setConfirmReset(false);
          }}
          onCancel={() => setConfirmReset(false)}
        >
          <p>Go back to the standard colours? Labels you already made keep the colours they have.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
