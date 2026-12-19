// Nikita Visual Arts – nikitavisual.art
// Text inputs that commit on Enter/blur (one undo step per edit) and revert on Escape.

import { useEffect, useState } from 'react';
import { formatMS, parseTime } from '../../shared/timeFormat';

interface CommitProps<T> {
  value: T;
  onCommit: (v: T) => void;
  className?: string;
  disabled?: boolean;
  title?: string;
  placeholder?: string;
}

function useDraft(text: string) {
  const [draft, setDraft] = useState(text);
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setDraft(text); }, [text, editing]);
  return { draft, setDraft, editing, setEditing };
}

/** Accepts MM:SS.mmm, HH:MM:SS.mmm or plain seconds. */
export function TimeField({ value, onCommit, className, disabled, title, min = 0 }: CommitProps<number> & { min?: number }) {
  const { draft, setDraft, setEditing } = useDraft(formatMS(value));
  const parsed = parseTime(draft);
  const invalid = parsed === null || parsed < min;
  const commit = () => {
    setEditing(false);
    if (!invalid && parsed !== null && Math.abs(parsed - value) > 1e-9) onCommit(parsed);
    else setDraft(formatMS(value));
  };
  return (
    <input
      className={`field mono ${invalid ? 'invalid' : ''} ${className ?? ''}`}
      value={draft}
      disabled={disabled}
      title={title ?? 'MM:SS.mmm or seconds'}
      onFocus={() => setEditing(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') { setDraft(formatMS(value)); setEditing(false); (e.target as HTMLInputElement).blur(); }
      }}
    />
  );
}

export function NumberField({ value, onCommit, className, disabled, title, min, max, step = 1, integer = true }:
  CommitProps<number> & { min?: number; max?: number; step?: number; integer?: boolean }) {
  const { draft, setDraft, setEditing } = useDraft(String(value));
  const n = Number(draft.replace(',', '.'));
  const invalid = draft.trim() === '' || !Number.isFinite(n) || (integer && !Number.isInteger(n)) || (min !== undefined && n < min) || (max !== undefined && n > max);
  const commit = () => {
    setEditing(false);
    if (!invalid && n !== value) onCommit(n);
    else setDraft(String(value));
  };
  return (
    <input
      className={`field mono ${invalid ? 'invalid' : ''} ${className ?? ''}`}
      type="text"
      inputMode="decimal"
      value={draft}
      disabled={disabled}
      title={title}
      data-step={step}
      onFocus={() => setEditing(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') { setDraft(String(value)); setEditing(false); (e.target as HTMLInputElement).blur(); }
        if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !invalid) {
          e.preventDefault();
          const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
          let v = n + d;
          if (min !== undefined) v = Math.max(min, v);
          if (max !== undefined) v = Math.min(max, v);
          setDraft(String(integer ? Math.round(v) : Math.round(v * 1000) / 1000));
        }
      }}
    />
  );
}

export function TextField({ value, onCommit, className, disabled, title, placeholder, validate }:
  CommitProps<string> & { validate?: (v: string) => string | null }) {
  const { draft, setDraft, setEditing } = useDraft(value);
  const err = validate ? validate(draft) : null;
  const commit = () => {
    setEditing(false);
    if (!err && draft !== value) onCommit(draft);
    else if (err) setDraft(value);
  };
  return (
    <input
      className={`field ${err ? 'invalid' : ''} ${className ?? ''}`}
      value={draft}
      disabled={disabled}
      title={err ?? title}
      placeholder={placeholder}
      spellCheck={false}
      onFocus={() => setEditing(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') { setDraft(value); setEditing(false); (e.target as HTMLInputElement).blur(); }
      }}
    />
  );
}
