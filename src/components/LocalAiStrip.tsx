import React from 'react';
import { Sparkles, X } from 'lucide-react';
import { HeliumOrb3D } from './HeliumOrb3D';

interface LocalAiStripProps {
  headline: string;
  bullets: string[];
  engineLabel: string;
  onDismiss: () => void;
  primaryAction?: {
    label: string;
    onClick: () => void;
  };
  /** @deprecated Kept for call-site compatibility; the strip no longer adds competing Assistant links. */
  onOpenAiTab?: () => void;
}

export function LocalAiStrip({
  headline,
  bullets,
  engineLabel,
  onDismiss,
  primaryAction,
}: LocalAiStripProps) {
  const isAssistant = engineLabel.toLowerCase().includes('personal assistant');

  return (
      <section
        aria-label="Personal Assistant suggestion"
        aria-live="polite"
        className="pr-panel p-4 sm:p-6 space-y-3.5 animate-soft-in"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                {isAssistant ? (
                  <HeliumOrb3D size="xs" tone="ready" />
                ) : (
                  <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
                )}
                <span>{engineLabel}</span>
              </span>
            </div>
            <h2 className="pr-heading-sm text-[15px] font-semibold leading-snug tracking-[-0.015em] text-ink sm:text-base">
              {headline}
            </h2>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss suggestion"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {bullets.length > 0 && (
          <ul className="space-y-2 text-[13px] leading-relaxed text-ink-secondary">
            {bullets.map((b, i) => (
              <li key={`${b}-${i}`} className="flex items-start gap-2.5">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary/65" aria-hidden="true" />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        )}

        {primaryAction && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={primaryAction.onClick}
              className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 bg-primary px-4 py-2 text-sm font-semibold text-primary-ink hover:opacity-90 cursor-pointer"
            >
              <span>{primaryAction.label}</span>
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="pr-pill inline-flex min-h-[44px] items-center px-4 py-2 text-sm font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              Not now
            </button>
          </div>
        )}
        <p className="text-xs text-ink-muted">
          Nothing changes unless you tap the confirm action above.
        </p>
      </section>
  );
}
