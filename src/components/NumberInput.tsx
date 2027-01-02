import React, { useEffect, useState } from 'react';

interface NumberInputProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  fallback?: number;
  onCommit: (next: number) => void;
  className?: string;
  'aria-label'?: string;
  placeholder?: string;
}

/**
 * Controlled numeric input that lets users backspace and type multi-digit
 * or decimal values freely without premature clamping on every keystroke.
 */
export function NumberInput({
  value,
  min,
  max,
  step = 1,
  fallback,
  onCommit,
  className = '',
  'aria-label': ariaLabel,
  placeholder,
}: NumberInputProps) {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const clamp = (num: number) => Math.max(min, Math.min(max, num));

  const commitValue = (raw: string) => {
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    const next =
      trimmed === '' || Number.isNaN(parsed)
        ? clamp(fallback ?? value)
        : clamp(parsed);
    setDraft(String(next));
    if (next !== value) {
      onCommit(next);
    }
  };

  return (
    <input
      type="number"
      inputMode={step < 1 ? 'decimal' : 'numeric'}
      min={min}
      max={max}
      step={step}
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() !== '') {
          const parsed = Number(raw);
          if (!Number.isNaN(parsed) && parsed >= min && parsed <= max) {
            onCommit(parsed);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        commitValue(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commitValue(draft);
        }
      }}
      className={className}
    />
  );
}
