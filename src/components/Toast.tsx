import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useStudy } from '../context/StudyContext';

export function Toast() {
  const { toast, dismissToast } = useStudy();
  const dismissRef = useRef(dismissToast);
  dismissRef.current = dismissToast;
  const timerRef = useRef<number | null>(null);

  const hasAction = Boolean(toast?.action);
  // Toasts with an action stay a little longer so the action is reachable,
  // but nothing persists indefinitely or covers the composer/actions below.
  const durationMs = hasAction ? 8000 : 4500;

  useEffect(() => {
    if (!toast) return;
    const clear = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
    const arm = () => {
      clear();
      timerRef.current = window.setTimeout(() => dismissRef.current(), durationMs);
    };
    arm();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismissRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clear();
      window.removeEventListener('keydown', onKeyDown);
    };
    // Re-arm only for a new toast, not on unrelated re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);

  if (!toast) return null;

  const pauseAutoDismiss = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };
  const resumeAutoDismiss = () => {
    pauseAutoDismiss();
    timerRef.current = window.setTimeout(() => dismissRef.current(), durationMs);
  };

  const toneStyle =
    toast.tone === 'warning'
      ? 'border-boards/45 bg-surface/95 text-ink'
      : toast.tone === 'success'
        ? 'border-primary/35 bg-surface/95 text-ink'
        : 'border-line-strong bg-surface/95 text-ink';

  return (
    <div
      className="pr-toast-mobile-offset fixed left-4 right-4 z-50 max-h-[calc(100dvh-7rem)] overflow-y-auto animate-soft-in sm:left-auto sm:right-6 sm:max-w-sm"
      style={{
        // Sit below the top bar instead of over bottom composers/actions.
        top: 'calc(4.75rem + env(safe-area-inset-top, 0px))',
        bottom: 'auto',
      }}
      role="status"
      aria-live="polite"
      onMouseEnter={pauseAutoDismiss}
      onMouseLeave={resumeAutoDismiss}
      onFocus={pauseAutoDismiss}
      onBlur={resumeAutoDismiss}
    >
      <div
        className={`pr-ios-toast flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-[13px] font-medium shadow-2xl backdrop-blur-xl ${toneStyle}`}
      >
        <span className="flex min-w-0 items-center gap-2.5 leading-snug">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              toast.tone === 'warning'
                ? 'bg-boards'
                : toast.tone === 'success'
                  ? 'bg-recovery'
                  : 'bg-primary'
            }`}
          />
          <span className="[overflow-wrap:anywhere]">{toast.text}</span>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.onClick();
                dismissToast();
              }}
              className="pr-pill inline-flex min-h-[44px] shrink-0 items-center bg-primary px-3.5 py-1 text-xs font-semibold text-primary-ink transition-colors hover:bg-primary-hover cursor-pointer"
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
