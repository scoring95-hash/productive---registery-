import React from 'react';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import { HeliumOrb3D } from './HeliumOrb3D';
import { TiltCard3D } from './TiltCard3D';

interface LocalAiStripProps {
  headline: string;
  bullets: string[];
  engineLabel: string;
  onDismiss: () => void;
  primaryAction?: {
    label: string;
    onClick: () => void;
  };
  onOpenAiTab?: () => void;
}

export function LocalAiStrip({
  headline,
  bullets,
  engineLabel,
  onDismiss,
  primaryAction,
  onOpenAiTab,
}: LocalAiStripProps) {
  const isHelium = engineLabel.toLowerCase().includes('gemini helium');

  return (
    <TiltCard3D maxTilt={2.5} glare={false} className="rounded-[var(--radius-panel)]">
      <section
        aria-label="AI suggestion"
        className="pr-panel p-5 sm:p-6 space-y-3.5 animate-soft-in"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                {isHelium ? (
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
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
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

        {(primaryAction || onOpenAiTab) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="pr-pill inline-flex min-h-[34px] items-center gap-1.5 bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink hover:opacity-90 cursor-pointer whitespace-nowrap"
              >
                <span>{primaryAction.label}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent('pr-open-quick-ai', {
                    detail: `Help me follow up on: ${headline}`,
                  })
                )
              }
              className="pr-pill inline-flex min-h-[34px] items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
              <span>Ask follow-up</span>
            </button>
            {onOpenAiTab && (
              <button
                type="button"
                onClick={onOpenAiTab}
                className="inline-flex min-h-[34px] items-center gap-1 px-2 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
              >
                <span>Open AI</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </section>
    </TiltCard3D>
  );
}
