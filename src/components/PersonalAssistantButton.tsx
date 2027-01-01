import React from 'react';
import { Sparkles } from 'lucide-react';

/**
 * Contextual entry point into the Personal Assistant quick-ask sheet.
 * The prompt is prefilled (and auto-run by the sheet) so the assistant
 * starts from the user's current context instead of a blank chat.
 */
export function openPersonalAssistant(prompt: string) {
  window.dispatchEvent(new CustomEvent('pr-open-quick-ai', { detail: prompt }));
}

interface PersonalAssistantButtonProps {
  prompt: string;
  label?: string;
  variant?: 'primary' | 'ghost';
  className?: string;
}

export function PersonalAssistantButton({
  prompt,
  label = 'Ask Personal Assistant',
  variant = 'ghost',
  className = '',
}: PersonalAssistantButtonProps) {
  return (
    <button
      type="button"
      onClick={() => openPersonalAssistant(prompt)}
      className={
        variant === 'primary'
          ? `pr-pill inline-flex min-h-[40px] items-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold text-primary-ink shadow-xs transition-colors hover:bg-primary-hover cursor-pointer ${className}`
          : `pr-pill inline-flex min-h-[40px] items-center gap-1.5 border border-line bg-surface px-4 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer ${className}`
      }
    >
      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
