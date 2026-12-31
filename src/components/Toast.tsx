import React from 'react';
import { X } from 'lucide-react';
import { useStudy } from '../context/StudyContext';

export function Toast() {
  const { toast, dismissToast } = useStudy();
  if (!toast) return null;

  const toneStyle =
    toast.tone === 'warning'
      ? 'border-boards/55 bg-boards-soft text-ink'
      : toast.tone === 'success'
        ? 'border-primary/45 bg-primary-soft text-ink'
        : 'border-line-strong bg-surface text-ink';

  return (
    <div
      className="pr-toast-mobile-offset fixed left-3 right-3 z-50 animate-soft-in sm:left-auto sm:right-4 sm:max-w-sm"
      role="status"
      aria-live="polite"
    >
      <div
        className={`pr-card flex items-center gap-3 border px-4 py-3 text-xs font-medium shadow-lg backdrop-blur-md ${toneStyle}`}
      >
        <span className="leading-snug">{toast.text}</span>
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.onClick();
              dismissToast();
            }}
            className="pr-btn-radius shrink-0 border border-primary/50 bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-ink hover:bg-primary-hover cursor-pointer"
          >
            {toast.action.label}
          </button>
        )}
        <button
          type="button"
          onClick={dismissToast}
          aria-label="Dismiss notification"
          className="shrink-0 text-ink-secondary hover:text-ink cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
