import React, { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { useStudy } from '../../context/StudyContext';

const DESKTOP_INSTALL_CMD =
  'curl -fsSL https://walidboulanouar.github.io/freefall/install.sh | sh';
const DESKTOP_SOURCE_CMD =
  'git clone https://github.com/walidboulanouar/freefall && cd freefall && make app';

export function DesktopAppTab() {
  const { showToast } = useStudy();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const voicePrompts = [
    `Open Chrome and go to ${currentOrigin || 'my Productive Registry site'}`,
    'Open YouTube and search for my next lecture on Class 12 Electrostatics',
    'Open Google NotebookLM and create a new notebook for this week’s study pack',
    'Pause my YouTube video and wait while I finish solving these practice questions',
  ];

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(label, 'success');
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      showToast('Copy failed.', 'warning');
    }
  };

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="pr-panel p-4 space-y-4 lg:col-span-7 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              Optional Desktop Voice Companion
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              If you want voice control over desktop apps like YouTube, NotebookLM, and your browser, you can install the open-source{' '}
              <a
                href="https://github.com/walidboulanouar/freefall"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline underline-offset-2"
              >
                walidboulanouar/freefall
              </a>{' '}
              desktop agent (macOS 14+ Apple Silicon, plus early Windows/Linux previews).
            </p>
          </div>
          <a
            href="https://github.com/walidboulanouar/freefall"
            target="_blank"
            rel="noreferrer"
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong whitespace-nowrap"
          >
            <span>GitHub Repo</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-ink">Quick Install (macOS / Linux)</p>
            <button
              type="button"
              onClick={() => void copyText('dt-install', DESKTOP_INSTALL_CMD, 'Install command copied.')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
            >
              <Copy className="h-3 w-3" /> {copiedKey === 'dt-install' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="pr-control overflow-x-auto px-3 py-2.5 font-mono text-xs text-ink">
            {DESKTOP_INSTALL_CMD}
          </pre>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-ink">Build From Source</p>
            <button
              type="button"
              onClick={() => void copyText('dt-source', DESKTOP_SOURCE_CMD, 'Build command copied.')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
            >
              <Copy className="h-3 w-3" /> {copiedKey === 'dt-source' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="pr-control overflow-x-auto px-3 py-2.5 font-mono text-xs text-ink">
            {DESKTOP_SOURCE_CMD}
          </pre>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
          {[
            { title: 'Preview Before Acting', body: 'Dry-run mode lets you inspect every step before it clicks.' },
            { title: 'Password Masking', body: 'Automatically blacks out password fields and managers.' },
            { title: 'Action Confirmations', body: 'Asks before sending messages, paying, or deleting.' },
            { title: 'Instant Kill Switch', body: 'Press Esc twice within 1 second (or move mouse) to halt.' },
          ].map((feat) => (
            <div key={feat.title} className="pr-card bg-canvas p-3">
              <p className="font-semibold text-ink">{feat.title}</p>
              <p className="mt-0.5 text-ink-secondary">{feat.body}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="pr-panel p-4 space-y-3 lg:col-span-5 sm:p-5">
        <h3 className="pr-heading-sm text-sm font-bold text-ink">Voice Commands to Try</h3>
        <p className="text-xs text-ink-secondary">
          Once installed on your computer (with Gemini, Claude, OpenAI, or local Ollama), say or copy these commands:
        </p>
        <div className="space-y-2">
          {voicePrompts.map((cmd, i) => (
            <div key={cmd} className="pr-card flex items-start justify-between gap-2 bg-canvas p-3">
              <p className="text-xs leading-relaxed text-ink">{cmd}</p>
              <button
                type="button"
                onClick={() => void copyText(`vc-${i}`, cmd, 'Voice command copied.')}
                className="shrink-0 text-primary cursor-pointer"
                aria-label="Copy voice command"
              >
                {copiedKey === `vc-${i}` ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-ink-muted">
          MIT licensed open-source companion app by walidboulanouar. Supports cloud models and local Ollama.
        </p>
      </div>
    </section>
  );
}
