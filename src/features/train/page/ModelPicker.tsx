import { ChevronsUpDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { TrainModel } from './useTrainForm.ts';

interface Props {
  value: string;
  onChange: (id: string) => void;
  /** The allowed models grouped by their family's task, in the contract's task order. */
  groups: Array<{ label: string; models: TrainModel[] }>;
  /** The quiet line beside a row: its licence code, or "Licence not recorded". */
  note: (model: TrainModel) => string;
  disabled?: boolean;
}

/**
 * The base model list of the unlocked settings panel: one control that opens a searchable list, grouped by
 * task, each row its name, its short size/speed hint (when the catalogue carries one) and its licence code.
 * Keyboard: the trigger opens it, the search box takes the typing, the arrows walk the rows, Enter or Space
 * chooses one and Escape closes it. A search that matches nothing says so.
 */
export function ModelPicker({ value, onChange, groups, note, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const total = groups.reduce((count, group) => count + group.models.length, 0);
  const needle = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      groups
        .map((group) => ({
          label: group.label,
          models: group.models.filter((model) => needle === '' || model.name.toLowerCase().includes(needle) || (model.hint ?? '').toLowerCase().includes(needle)),
        }))
        .filter((group) => group.models.length > 0),
    [groups, needle],
  );
  const matches = shown.reduce((count, group) => count + group.models.length, 0);

  // A click anywhere else closes the list; the choice it made has already closed it.
  useEffect(() => {
    if (!open) return undefined;
    const away = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target != null && !triggerRef.current?.contains(target) && !popRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  // The arrows walk the rows from the search box or from any row; Escape closes from either.
  const rows = () => Array.from(popRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []);
  const move = (current: HTMLButtonElement | null, step: number) => {
    const list = rows();
    if (list.length === 0) return;
    const from = current ? list.indexOf(current) : -1;
    const next = from === -1 ? (step > 0 ? 0 : list.length - 1) : (from + step + list.length) % list.length;
    list[next]?.focus();
  };
  const onListKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(event.currentTarget, event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };

  const chosen = groups.flatMap((group) => group.models).find((model) => model.id === value);

  return (
    <div className="model-picker">
      <button
        ref={triggerRef}
        type="button"
        className="model-picker-trigger"
        aria-label="Base model"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled || total === 0}
        onClick={() => setOpen((shown) => !shown)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="model-picker-trigger-text">
          <span className="model-picker-trigger-name">{chosen?.name ?? (total === 0 ? 'No models are available' : 'Choose a base model')}</span>
          {chosen?.hint ? <span className="model-picker-trigger-hint">{chosen.hint}</span> : null}
        </span>
        <ChevronsUpDown aria-hidden="true" />
      </button>
      {open ? (
        <div ref={popRef} className="model-picker-pop">
          <div className="model-picker-search-row">
            <input
              ref={searchRef}
              type="search"
              className="model-picker-search"
              aria-label="Search base models"
              placeholder={`Search ${total} model${total === 1 ? '' : 's'}`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  move(null, 1);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  close();
                }
              }}
              autoFocus
            />
          </div>
          {matches === 0 ? (
            <p className="model-picker-none">No models match</p>
          ) : (
            shown.map((group) => (
              <div key={group.label} className="model-picker-group" role="group" aria-label={group.label}>
                {group.label ? <span className="model-picker-group-label">{group.label}</span> : null}
                {group.models.map((model) => (
                  <button
                    key={model.id}
                    type="button"
                    role="option"
                    aria-selected={model.id === value}
                    className="model-picker-row"
                    data-selected={model.id === value || undefined}
                    onClick={() => {
                      onChange(model.id);
                      close();
                    }}
                    onKeyDown={onListKey}
                  >
                    <span className="model-picker-row-text">
                      <span className="model-picker-row-name">{model.name}</span>
                      {model.hint ? <span className="model-picker-row-hint">{model.hint}</span> : null}
                    </span>
                    <span className="model-picker-row-note">{note(model)}</span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
