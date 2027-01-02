import React, { useId } from 'react';
import { Loader2, ShieldCheck, Sparkles } from 'lucide-react';
import {
  ASSISTANT_TRUST_COPY,
  AssistantPageContext,
} from '../utils/assistantContext';
import { openPersonalAssistant } from './PersonalAssistantButton';

interface AssistantActionBarProps {
  context: AssistantPageContext;
  /** Compact removes the description for dense settings/privacy areas. */
  compact?: boolean;
  className?: string;
  /** Optional local action for pages with an on-device suggestion flow. */
  onPrimary?: () => void;
  onSecondary?: () => void;
  busy?: boolean;
}

/**
 * The one contextual Personal Assistant pattern used across pages:
 * grounded title, one primary action, at most one secondary action, and
 * the same short trust copy. Deliberately no extra links or choices.
 * Actions open quick-ask with a context-aware prompt; only the plain
 * action label is shown as the user's message there.
 */
export function AssistantActionBar({
  context,
  compact = false,
  className = '',
  onPrimary,
  onSecondary,
  busy = false,
}: AssistantActionBarProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className={`pr-assistant-bar ${compact ? 'pr-assistant-bar-compact' : ''} ${className}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="pr-assistant-bar-icon" aria-hidden="true">
          <Sparkles className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="pr-assistant-bar-eyebrow">{context.eyebrow}</p>
          <h2 id={titleId} className="pr-assistant-bar-title">
            {context.title}
          </h2>
          {!compact && (
            <p className="pr-assistant-bar-description">{context.description}</p>
          )}
          <p className="pr-assistant-bar-trust">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{ASSISTANT_TRUST_COPY}</span>
          </p>
        </div>
      </div>

      <div className="pr-assistant-bar-actions">
        <button
          type="button"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={() =>
            onPrimary
              ? onPrimary()
              : openPersonalAssistant(context.primary.prompt, context.primary.label)
          }
          className="pr-pill inline-flex min-h-[44px] items-center justify-center gap-1.5 bg-primary disabled:opacity-60 px-4 py-2 text-sm font-semibold text-primary-ink shadow-xs transition-colors hover:bg-primary-hover cursor-pointer"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{busy ? 'Thinking…' : context.primary.label}</span>
        </button>
        {context.secondary && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onSecondary
                ? onSecondary()
                : openPersonalAssistant(
                    context.secondary!.prompt,
                    context.secondary!.label
                  )
            }
            className="pr-pill inline-flex min-h-[44px] items-center justify-center border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink disabled:opacity-60 cursor-pointer"
          >
            {context.secondary.label}
          </button>
        )}
      </div>
    </section>
  );
}
