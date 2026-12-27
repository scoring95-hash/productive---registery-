import React from 'react';
import { X } from 'lucide-react';
import { useStudy } from '../context/StudyContext';

export function Toast() {
  const { toast, dismissToast } = useStudy();
  if (!toast) return null;

  const toneStyle =
    toast.tone === 'warning'
      ? 'border-boards/40 bg-boards-soft text-ink'
      : toast.tone === 'success'
        ? 'border-primary/35 bg-primary-soft text-ink'
        : 'border-line-strong bg-surface text-ink';

  return (
    <div
      className="fixed bottom-4 right-4 z-50 max-w-sm animate-soft-in"
      role="status"
      aria-live="polite"
    >
      <div
        className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-xs font-medium shadow-md ${toneStyle}`}
      >
        <span>{toast.text}</span>
        <button
          type="button"
          onClick={dismissToast}
          aria-label="Dismiss notification"
          className="text-ink-muted hover:text-ink cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
