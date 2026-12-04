import { useEffect, useState } from 'react';

/**
 * A number box you can actually clear and retype. The text is kept as typed; the number is
 * passed up whenever it's valid, and on leaving the box it snaps into [min, max].
 */
export function NumberField({ value, onChange, min, max, step = 1, ...rest }:
  { value: number; onChange: (n: number) => void; min: number; max: number; step?: number } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'min' | 'max' | 'step' | 'type'>) {
  const [text, setText] = useState(String(value));
  // follow outside changes (e.g. a preset button), but not while the user's text already means that number
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input {...rest} type="number" inputMode="decimal" min={min} max={max} step={step} value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= min && n <= max) onChange(n);
      }}
      onBlur={() => {
        const n = Number(text);
        const v = text.trim() === '' || !Number.isFinite(n) ? value : Math.min(max, Math.max(min, n));
        setText(String(v));
        if (v !== value) onChange(v);
      }} />
  );
}
