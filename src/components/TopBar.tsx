import React from 'react';
import { Plus } from 'lucide-react';
import { NavTab } from '../types/study';
import { useStudy } from '../context/StudyContext';

const NAV_ITEMS: { id: NavTab; label: string; shortLabel: string }[] = [
  { id: 'today', label: 'Today (3-Block)', shortLabel: 'Today' },
  { id: 'syllabus', label: 'Syllabus & Roadmap', shortLabel: 'Syllabus' },
  { id: 'tests', label: 'Tests & Error Log', shortLabel: 'Tests' },
  { id: 'grill', label: 'Grill Me', shortLabel: 'Grill Me' },
  { id: 'customize', label: 'Customize', shortLabel: 'Customize' },
];

export function TopBar() {
  const { state, activeTab, setActiveTab, openQuickLog } = useStudy();

  return (
    <header className="hud-header sticky top-0 z-30 border-b border-line">
      <div className="mx-auto flex h-14 max-w-[1560px] items-center justify-between gap-4 px-4 sm:px-7">
        {/* Zone 1: HUD Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('today')}
          className="hud-glow-text inline-flex items-center gap-2 font-editorial text-base font-black uppercase tracking-[0.1em] text-ink whitespace-nowrap shrink-0 cursor-pointer sm:text-lg"
        >
          <span className="text-primary text-lg leading-none" aria-hidden="true">
            ◈
          </span>
          <span>{state.settings.workspace.appName || 'My own Registery'}</span>
        </button>

        {/* Zone 2: Recessed HUD Nav Rail (desktop) */}
        <nav
          aria-label="Primary"
          className="hidden lg:flex items-center gap-1 rounded border border-line bg-primary-soft/35 p-[3px]"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`rounded-[2px] border px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  active
                    ? 'hud-glow-btn border-primary bg-primary font-bold text-primary-ink'
                    : 'border-transparent text-ink-secondary hover:text-ink hover:bg-surface-muted/60'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Outlined Neon CTA */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => openQuickLog('lecture')}
            className="hud-glow-btn inline-flex items-center gap-1.5 rounded-[3px] border border-primary bg-primary-soft px-3.5 py-1.5 font-editorial text-[11px] font-bold uppercase tracking-[0.1em] text-primary transition-colors hover:bg-primary hover:text-primary-ink whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
            <span>Quick Log</span>
          </button>
        </div>
      </div>

      {/* Compact mobile / tablet tab strip */}
      <nav
        aria-label="Mobile navigation"
        className="flex lg:hidden items-center justify-between gap-1 overflow-x-auto border-t border-line px-2 py-1"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex-1 rounded-[2px] px-2.5 py-1.5 text-center font-mono text-[10px] uppercase tracking-[0.06em] whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-primary font-bold text-primary-ink'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {item.shortLabel}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
