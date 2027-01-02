import React, { useMemo } from 'react';
import { NotebookPen, Play, Sparkles } from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { getBlockLog, getExecutionBlocks, getTodayKey } from '../utils/storage';
import { openPersonalAssistant } from './PersonalAssistantButton';

/**
 * Mobile-only thumb actions. The top-left sidebar remains the navigation;
 * this dock only removes starting/logging/asking friction. Main content
 * reserves bottom padding in App so the dock never covers the last card.
 */
export function FloatingQuickActions() {
  const {
    state,
    activeTab,
    timer,
    startTimer,
    openFocusMode,
    openQuickLog,
    setActiveTab,
    focusModeOpen,
    quickLogOpen,
    planImportOpen,
    showToast,
  } = useStudy();

  const nextBlock = useMemo(() => {
    const todayKey = getTodayKey();
    const log = state.dailyLogs[todayKey];
    return (
      getExecutionBlocks(state.settings)
        .filter((block) => !block.isRecovery)
        .find((block) => !(log && getBlockLog(log, block.id).completed)) ?? null
    );
  }, [state]);

  if (focusModeOpen || quickLogOpen || planImportOpen || activeTab === 'ai') return null;

  const startFocus = () => {
    if (timer) {
      openFocusMode();
      return;
    }
    if (!nextBlock) {
      setActiveTab('today');
      return;
    }
    startTimer(nextBlock.id);
    openFocusMode('two-minute');
    showToast('Focus started. Two minutes is enough to begin.', 'success');
  };

  const askAssistant = () => {
    // Ask means ask: open a blank sheet with suggestions, never auto-run
    // a brief the user did not request.
    openPersonalAssistant();
  };

  return (
    <nav aria-label="Quick actions" className="pr-floating-actions lg:hidden">
      <button type="button" onClick={startFocus} className="pr-floating-action pr-floating-action-primary">
        <Play className="h-4 w-4" aria-hidden="true" />
        <span>{timer ? 'Focus' : 'Start'}</span>
      </button>
      <button type="button" onClick={() => openQuickLog()} className="pr-floating-action">
        <NotebookPen className="h-4 w-4" aria-hidden="true" />
        <span>Log</span>
      </button>
      <button type="button" onClick={askAssistant} aria-label="Ask Personal Assistant" className="pr-floating-action">
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        <span>Ask</span>
      </button>
    </nav>
  );
}
