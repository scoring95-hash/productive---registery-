import React from 'react';
import { Sparkles } from 'lucide-react';

export interface PersonalAssistantRequest {
  prompt: string;
  /** Plain label shown as the user's turn; internal prompt stays hidden. */
  displayLabel?: string;
}

/**
 * Contextual entry point into the Personal Assistant quick-ask sheet.
 * The prompt is auto-run by the sheet so the assistant starts from the
 * user's current context, while only the plain display label is shown
 * as the user's message. Calling with no prompt opens a blank sheet.
 */
export function openPersonalAssistant(prompt?: string, displayLabel?: string) {
  const detail: PersonalAssistantRequest | undefined = prompt?.trim()
    ? { prompt: prompt.trim(), displayLabel: displayLabel?.trim() || undefined }
    : undefined;
  window.dispatchEvent(new CustomEvent('pr-open-quick-ai', { detail }));
}

interface PersonalAssistantButtonProps {
  prompt: string;
  label?: string;
  displayLabel?: string;
  variant?: 'primary' | 'ghost';
  className?: string;
}

export function PersonalAssistantButton({
  prompt,
  label = 'Ask Personal Assistant',
  displayLabel,
  variant = 'ghost',
  className = '',
}: PersonalAssistantButtonProps) {
  return (
    <button
      type="button"
      onClick={() => openPersonalAssistant(prompt, displayLabel || label)}
      className={
        variant === 'primary'
          ? `pr-pill inline-flex min-h-[44px] items-center justify-center gap-1.5 bg-primary px-4 py-2 text-sm font-semibold text-primary-ink shadow-xs transition-colors hover:bg-primary-hover cursor-pointer ${className}`
          : `pr-pill inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer ${className}`
      }
    >
      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
