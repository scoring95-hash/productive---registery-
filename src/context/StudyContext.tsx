import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AiProposedAction,
  BlockLog,
  BlockTextConfig,
  BudgetPlan,
  CatchUpSnapshot,
  ChapterItem,
  ChapterStatus,
  CustomBudgetTracker,
  CustomGrillCard,
  DailyLog,
  ErrorLogEntry,
  ExamCardConfig,
  ExecutionBlockDef,
  FeatureToggles,
  GoalHorizon,
  GoalItem,
  HabitDef,
  HabitMark,
  MonthNote,
  MvdTaskItem,
  NavTab,
  NavTabLabels,
  PhaseCardConfig,
  PlanMeta,
  PWLectureLog,
  ScheduledDayTask,
  ScheduledTest,
  StatusLabels,
  StudyOSState,
  StudySettings,
  TrackCategory,
  WeeklyPlanItem,
  WorkspaceConfig,
  YouTubeSource,
} from '../types/study';
import { createDefaultState, STATE_VERSION } from '../data/defaults';
import type { WorkspaceBlueprint } from '../data/blueprints';
import {
  applySurfaceFinish,
  DepthMode,
  getThemeMeta,
  isDarkTheme,
  loadSurfaceFinish,
  MAIN_THEME_IDS,
  normalizeThemeId,
  saveDepthMode,
  ThemeId,
} from '../data/themes';
import {
  clearWorkspaceOverwriteBlock,
  EMPTY_BLOCK_LOG,
  getBudgetTrackers,
  getExecutionBlocks,
  getOrCreateDailyLog,
  getTodayKey,
  getWorkspaceOverwriteBlock,
  isValidState,
  loadState,
  loadTimerState,
  normalizeState,
  PersistedTimerState,
  saveState,
  saveTimerState,
  splitTimerAtMidnight,
  timerMinutesFloor,
} from '../utils/storage';
import {
  cancelPendingProposals,
  loadAgentAccessStore,
  saveAgentAccessStore,
} from '../utils/agentAccess';
import { secureRandomToken } from '../utils/secureRandom';
import { MonthlyArchiveFile } from '../utils/monthlyArchive';
import {
  advanceReview,
  initialReviewSchedule,
} from '../utils/reviewSchedule';
import { validateBackupCandidate } from '../utils/backup';
import {
  guardAiAction,
  isAutoApplySafe,
  recordAiActionAudit,
  resolveExactTitleMatch,
} from '../utils/aiActionGuard';
import { setQuickStartDismissed } from '../utils/profilePrefs';
import { isPlainAltShortcut } from '../utils/keyboardShortcuts';
import { stripSecretFields } from '../utils/privacy';
import {
  flushVaultNow,
  isVaultLocked,
  MAX_IMPORT_BYTES,
  stripDangerousKeys,
} from '../utils/privacyCrypto';

export type TimerSlotKey = string;
export type FocusModeKind = 'standard' | 'two-minute';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'warning' | 'success';
  action?: ToastAction;
}

interface StudyContextValue {
  state: StudyOSState;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  selectedDate: string;
  setSelectedDate: (dateKey: string) => void;
  sundayPreviewOverride: boolean | null;
  setSundayPreviewOverride: (val: boolean | null) => void;
  quickLogOpen: boolean;
  setQuickLogOpen: (open: boolean) => void;
  quickLogMode: 'lecture' | 'error';
  openQuickLog: (mode?: 'lecture' | 'error') => void;
  planImportOpen: boolean;
  setPlanImportOpen: (open: boolean) => void;
  focusModeOpen: boolean;
  focusModeKind: FocusModeKind;
  openFocusMode: (kind?: FocusModeKind) => void;
  closeFocusMode: () => void;
  activeLog: DailyLog;
  toast: ToastMessage | null;
  showToast: (
    text: string,
    tone?: 'info' | 'warning' | 'success',
    action?: ToastAction
  ) => void;
  dismissToast: () => void;
  storageWarning: string | null;

  // Timer
  timer: PersistedTimerState | null;
  startTimer: (slot: TimerSlotKey) => void;
  pauseTimer: () => void;
  resetTimer: () => void;
  saveTimerToBlock: () => void;

  // Settings & Workspace
  updateSettings: (partial: Partial<StudySettings>) => void;
  updateWorkspace: (partial: Partial<WorkspaceConfig>) => void;
  updateFeatures: (partial: Partial<FeatureToggles>) => void;
  updateNavLabels: (partial: Partial<NavTabLabels>) => void;
  updateStatusLabels: (partial: Partial<StatusLabels>) => void;
  updateBlockTrack: (slot: 'block1' | 'block2' | 'block3', track: TrackCategory) => void;
  updateBlockConfig: (slot: TimerSlotKey, partial: Partial<BlockTextConfig>) => void;
  setTheme: (theme: ThemeId) => void;
  toggleTheme: () => void;
  applyBlueprint: (blueprintId: string) => void;

  // Daily blocks & modes
  updateBlock: (dateKey: string, slot: TimerSlotKey, partial: Partial<BlockLog>) => void;
  addExecutionBlock: (def?: Partial<ExecutionBlockDef>) => string;
  updateExecutionBlock: (id: string, partial: Partial<ExecutionBlockDef>) => void;
  deleteExecutionBlock: (id: string) => void;
  moveExecutionBlock: (id: string, direction: 'up' | 'down') => void;
  toggleMvdMode: (dateKey: string) => void;
  toggleMvdCheck: (dateKey: string, taskId: string) => void;
  updateMvdTask: (id: string, partial: Partial<MvdTaskItem>) => void;
  toggleSundayCheck: (dateKey: string, key: keyof DailyLog['sundayChecks']) => void;
  adjustTechMinutes: (dateKey: string, deltaOrExact: number, exact?: boolean) => void;
  addBudgetTracker: (def?: Partial<CustomBudgetTracker>) => string;
  updateBudgetTracker: (id: string, partial: Partial<CustomBudgetTracker>) => void;
  deleteBudgetTracker: (id: string) => void;
  moveBudgetTracker: (id: string, direction: 'up' | 'down') => void;
  adjustTrackerMinutes: (
    dateKey: string,
    trackerId: string,
    deltaOrExact: number,
    exact?: boolean
  ) => void;
  addExtraStudyMinutes: (
    dateKey: string,
    bucket: keyof DailyLog['extraStudyMinutes'],
    deltaMinutes: number
  ) => void;

  // Sessions / Lectures
  addPwLecture: (dateKey: string, entry: Omit<PWLectureLog, 'id' | 'createdAt'>) => void;
  togglePwLectureCheck: (
    dateKey: string,
    lectureId: string,
    field: 'notesRevised' | 'dppSolved'
  ) => void;
  deletePwLecture: (dateKey: string, lectureId: string) => void;

  // Chapters / Roadmap Items
  addChapter: (entry: Omit<ChapterItem, 'id'>) => void;
  updateChapter: (id: string, partial: Partial<ChapterItem>) => void;
  setChapterStatus: (id: string, status: ChapterStatus) => void;
  startChapterTimeBox: (id: string, daysBudget?: number) => void;
  clearChapterTimeBox: (id: string) => void;
  deleteChapter: (id: string) => void;

  // Phase 3 Milestones
  togglePhase3Milestone: (id: string) => void;
  addPhase3Milestone: (label: string, group: string) => void;
  deletePhase3Milestone: (id: string) => void;

  // Tests / Checkpoints
  addTest: (entry: Omit<ScheduledTest, 'id' | 'originalDate' | 'rescheduleCount'>) => void;
  updateTest: (id: string, partial: Partial<ScheduledTest>) => void;
  rescheduleTest: (id: string, newDate: string) => void;
  deleteTest: (id: string) => void;

  // Error / Lessons Log
  addErrorLog: (entry: Omit<ErrorLogEntry, 'id'>) => void;
  updateErrorLog: (id: string, partial: Partial<ErrorLogEntry>) => void;
  /** Record a spaced review; passing the final interval resolves the entry. */
  reviewErrorLog: (id: string, passed: boolean) => void;
  deleteErrorLog: (id: string) => void;

  // Customizable Phase & Countdown cards
  updatePhaseCard: (phase: 1 | 2 | 3, partial: Partial<PhaseCardConfig>) => void;
  resetPhaseCards: () => void;
  updateExamCard: (
    id: ExamCardConfig['id'],
    partial: Partial<ExamCardConfig> & { date?: string }
  ) => void;
  resetExamCards: () => void;

  // Grill Me / Recall custom cards
  addGrillCard: (entry: Omit<CustomGrillCard, 'id'>) => void;
  updateGrillCard: (id: string, partial: Partial<CustomGrillCard>) => void;
  /** Record a spaced recall review for a card. */
  reviewGrillCard: (id: string, passed: boolean) => void;
  deleteGrillCard: (id: string) => void;

  // YouTube Study Library & Freefall AI Action Runner
  addYouTubeSource: (entry: Omit<YouTubeSource, 'id' | 'createdAt'>) => string;
  updateYouTubeSource: (id: string, partial: Partial<YouTubeSource>) => void;
  toggleYouTubeWatched: (id: string) => void;
  deleteYouTubeSource: (id: string) => void;
  applyProposedAction: (
    action: AiProposedAction,
    opts?: { source?: 'built-in-assistant' | 'linked-ai-mcp' }
  ) => { ok: boolean; message: string };
  applyProposedActionsBatch: (
    actions: AiProposedAction[],
    opts?: { autoApply?: boolean; source?: 'built-in-assistant' | 'linked-ai-mcp' }
  ) => {
    applied: number;
    failed: number;
    heldForReview: number;
    appliedIds: string[];
    failedIds: string[];
    results: Array<{ id: string; ok: boolean; message: string }>;
  };
  undoLastHeliumRun: () => boolean;
  canUndoHelium: boolean;

  // Goals (Daily / Weekly / Monthly) & Batch AI Import + Catch-Up
  addGoal: (entry: Omit<GoalItem, 'id' | 'createdAt'>) => void;
  addGoalsBatch: (entries: Array<Omit<GoalItem, 'id' | 'createdAt'>>) => void;
  toggleGoal: (id: string) => void;
  updateGoal: (id: string, partial: Partial<GoalItem>) => void;
  deleteGoal: (id: string) => void;
  addChaptersBatch: (entries: Array<Omit<ChapterItem, 'id'>>) => void;
  addTestsBatch: (entries: Array<Omit<ScheduledTest, 'id' | 'originalDate' | 'rescheduleCount'>>) => void;
  setLastCatchUp: (snapshot: CatchUpSnapshot | undefined) => void;
  stepChapterUnit: (id: string, delta: number) => void;

  // Monthly Plan, Recharge Days, Habit Matrix, Weekly Roadmap & Dated Tasks
  setPlanMeta: (meta: PlanMeta | undefined) => void;
  setBudgetPlan: (budget: BudgetPlan | undefined) => void;
  toggleRechargeDate: (dateKey: string) => void;
  addRechargeDatesBatch: (dates: string[]) => void;
  addHabit: (label: string, detail?: string) => void;
  addHabitsBatch: (entries: Array<{ label: string; detail?: string }>) => void;
  updateHabit: (id: string, patch: { label?: string; detail?: string }) => void;
  moveHabit: (id: string, direction: 'left' | 'right') => void;
  deleteHabit: (id: string) => void;
  cycleHabitMark: (dateKey: string, habitId: string) => void;
  setHabitMark: (dateKey: string, habitId: string, mark: HabitMark | undefined) => void;
  setMonthNote: (monthKey: string, patch: Partial<MonthNote>) => void;
  addWeeklyPlan: (entry: Omit<WeeklyPlanItem, 'id'>) => void;
  addWeeklyPlansBatch: (entries: Array<Omit<WeeklyPlanItem, 'id'>>) => void;
  toggleWeeklyPlan: (id: string) => void;
  deleteWeeklyPlan: (id: string) => void;
  addScheduledTask: (entry: Omit<ScheduledDayTask, 'id'>) => void;
  addScheduledTasksBatch: (entries: Array<Omit<ScheduledDayTask, 'id'>>) => void;
  toggleScheduledTask: (id: string) => void;
  deleteScheduledTask: (id: string) => void;

  // Backup / Reset
  importJsonState: (rawText: string) => { ok: boolean; error?: string };
  markBackupExported: () => void;
  mergeMonthlyArchive: (archive: MonthlyArchiveFile) => void;
  resetAllData: () => void;
}

const StudyContext = createContext<StudyContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${secureRandomToken(6)}`;
}

export function StudyProvider({ children }: { children: React.ReactNode }) {
  const vaultHydratedRef = useRef<boolean>(!isVaultLocked());
  const [state, setState] = useState<StudyOSState>(() =>
    isVaultLocked() ? createDefaultState() : loadState()
  );
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [selectedDate, setSelectedDateRaw] = useState<string>(() => getTodayKey());
  const [sundayPreviewOverride, setSundayPreviewOverride] = useState<boolean | null>(null);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogMode, setQuickLogMode] = useState<'lecture' | 'error'>('lecture');
  const [planImportOpen, setPlanImportOpen] = useState(false);
  const [focusModeOpen, setFocusModeOpen] = useState(false);
  const [focusModeKind, setFocusModeKind] = useState<FocusModeKind>('standard');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(() =>
    getWorkspaceOverwriteBlock()
  );
  // Assistant undo snapshot lives here (not beside the action runner) so
  // workspace replacement / erase / lock can always clear it: undo must
  // never resurrect data from a previous workspace.
  const heliumUndoRef = useRef<{
    scheduledTasks: StudyOSState['scheduledTasks'];
    goals: StudyOSState['goals'];
    chapters: StudyOSState['chapters'];
    rechargeDates: StudyOSState['rechargeDates'];
    customGrillCards: StudyOSState['customGrillCards'];
    dailyLogs: StudyOSState['dailyLogs'];
    errorLog: StudyOSState['errorLog'];
    tests: StudyOSState['tests'];
    habits: StudyOSState['habits'];
    habitLogs: StudyOSState['habitLogs'];
    settings: StudyOSState['settings'];
    timer: PersistedTimerState | null;
    theme: ThemeId;
    depth: DepthMode;
  } | null>(null);
  const [canUndoHelium, setCanUndoHelium] = useState(false);

  const [timer, setTimer] = useState<PersistedTimerState | null>(() =>
    isVaultLocked() ? null : loadTimerState()
  );

  const latestStateRef = useRef<StudyOSState>(state);
  latestStateRef.current = state;

  const latestTimerRef = useRef<PersistedTimerState | null>(timer);
  latestTimerRef.current = timer;

  const clearAssistantUndo = useCallback(() => {
    heliumUndoRef.current = null;
    setCanUndoHelium(false);
  }, []);

  /**
   * Workspace replacement (restore/reset/template/erase/month restore):
   * Assistant undo snapshots and pending Linked AI proposals belong to the
   * old workspace and must not apply to the new one. Also the only path
   * that unblocks saving over a corrupt/future stored workspace.
   */
  const prepareWorkspaceReplacement = useCallback(
    (reason: string) => {
      clearAssistantUndo();
      clearWorkspaceOverwriteBlock();
      setStorageWarning(null);
      try {
        const store = loadAgentAccessStore();
        if (store.proposals.some((p) => p.status === 'pending')) {
          saveAgentAccessStore(cancelPendingProposals(store, reason));
        }
      } catch {
        // Linked AI store is best-effort here; approval revalidation is the backstop.
      }
    },
    [clearAssistantUndo]
  );

  // Clear Sunday preview override when switching dates so weekday caps aren't skewed
  const setSelectedDate = useCallback((dateKey: string) => {
    setSelectedDateRaw(dateKey);
    setSundayPreviewOverride(null);
  }, []);

  // Sync data-theme, dark mode class, data-finish, and theme-color meta on <html>
  useEffect(() => {
    const root = document.documentElement;
    const themeId = normalizeThemeId(state.settings.theme);
    const meta = getThemeMeta(themeId);
    root.setAttribute('data-theme', themeId);
    applySurfaceFinish(loadSurfaceFinish());
    if (isDarkTheme(themeId)) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTag = document.querySelector('meta[name="theme-color"]');
    if (metaTag) {
      metaTag.setAttribute('content', meta.themeColor);
    }
  }, [state.settings.theme]);

  // Keep browser document.title synced with custom app name & subtitle
  useEffect(() => {
    // Discreet Mode masks the tab title; never unmask it from here.
    if (document.documentElement.getAttribute('data-privacy-blur') === 'true') return;
    const appName = state.settings.workspace.appName || 'Productive Registry';
    const sub = state.settings.workspace.subtitle;
    document.title = sub ? `${appName} — ${sub}` : appName;
  }, [state.settings.workspace.appName, state.settings.workspace.subtitle]);

  // Persist state to localStorage (or AES-GCM encrypted vault when unlocked) with brief debounce + flush on pagehide
  useEffect(() => {
    if (isVaultLocked() || !vaultHydratedRef.current) return;
    const timeout = window.setTimeout(() => {
      if (isVaultLocked()) return;
      const res = saveState(state);
      if (!res.ok) {
        setStorageWarning(res.error || 'Could not save changes to browser storage.');
      } else {
        setStorageWarning(null);
      }
    }, 150);
    return () => window.clearTimeout(timeout);
  }, [state]);

  useEffect(() => {
    const flush = () => {
      if (isVaultLocked() || !vaultHydratedRef.current) return;
      saveState(latestStateRef.current);
      void flushVaultNow();
    };
    const onVaultUnlocked = () => {
      vaultHydratedRef.current = false;
      const nextState = loadState();
      const nextTimer = loadTimerState();
      latestStateRef.current = nextState;
      latestTimerRef.current = nextTimer;
      setState(nextState);
      setTimer(nextTimer);
      setStorageWarning(getWorkspaceOverwriteBlock());
      vaultHydratedRef.current = true;
    };
    const onVaultLocked = () => {
      vaultHydratedRef.current = false;
      const blank = createDefaultState();
      latestStateRef.current = blank;
      latestTimerRef.current = null;
      setState(blank);
      setTimer(null);
      setQuickLogOpen(false);
      setPlanImportOpen(false);
      setFocusModeOpen(false);
      // Decrypted undo snapshot must not survive locking.
      heliumUndoRef.current = null;
      setCanUndoHelium(false);
      setToast(null);
    };
    const onVaultError = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      setStorageWarning(detail || 'Could not save encrypted workspace locally.');
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('pr-vault-unlocked', onVaultUnlocked);
    window.addEventListener('pr-vault-locked', onVaultLocked);
    window.addEventListener('pr-vault-storage-error', onVaultError);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('pr-vault-unlocked', onVaultUnlocked);
      window.removeEventListener('pr-vault-locked', onVaultLocked);
      window.removeEventListener('pr-vault-storage-error', onVaultError);
    };
  }, []);

  // Persist active timer state across reloads
  useEffect(() => {
    if (isVaultLocked() || !vaultHydratedRef.current) return;
    saveTimerState(timer);
  }, [timer]);

  // Midnight rollover: split a running timer at midnight, and move the
  // selected date forward when the user was viewing "today".
  const lastObservedTodayRef = useRef<string>(getTodayKey());
  const lastRolloverCheckRef = useRef<number>(Date.now());
  useEffect(() => {
    const checkRollover = () => {
      const now = Date.now();
      const todayKey = getTodayKey();
      const previousToday = lastObservedTodayRef.current;
      // Carry only when checks were running continuously across midnight;
      // a suspended tab resumed next morning must not credit the night.
      const checkGapMs = now - lastRolloverCheckRef.current;
      lastRolloverCheckRef.current = now;
      const observedDateChange =
        previousToday !== todayKey && checkGapMs <= 5 * 60 * 1000;
      const dateChanged = previousToday !== todayKey;
      if (dateChanged) {
        lastObservedTodayRef.current = todayKey;
        setSelectedDateRaw((cur) => (cur === previousToday ? todayKey : cur));
        setSundayPreviewOverride(null);
      }
      const currentTimer = latestTimerRef.current;
      if (!currentTimer || currentTimer.dateKey >= todayKey) return;
      // Carry across midnight only if this session saw the date change;
      // a stale timer found on reopen stops at midnight instead of
      // crediting the whole night/morning.
      const split = splitTimerAtMidnight(currentTimer, now, observedDateChange);
      if (!split) return;
      if (split.minutesToLog > 0) {
        setState((cur) => {
          const log = getOrCreateDailyLog(cur.dailyLogs, split.logDateKey);
          const existing = log.blocks[split.slot] ?? EMPTY_BLOCK_LOG;
          return {
            ...cur,
            dailyLogs: {
              ...cur.dailyLogs,
              [split.logDateKey]: {
                ...log,
                blocks: {
                  ...log.blocks,
                  [split.slot]: {
                    ...existing,
                    minutesLogged: existing.minutesLogged + split.minutesToLog,
                  },
                },
              },
            },
          };
        });
      }
      latestTimerRef.current = split.nextTimer;
      setTimer(split.nextTimer);
      setToast({
        id: makeId('toast'),
        text: split.nextTimer
          ? `Midnight: saved ${split.minutesToLog} min to yesterday and kept today's timer running.`
          : `Saved ${split.minutesToLog} min to ${split.logDateKey} and stopped the timer at midnight.`,
        tone: 'info',
      });
    };
    checkRollover();
    // 1s cadence matches the old nowTick-driven checks while a timer ran
    // (midnight split/toast within ~1s). This only reads refs/Date and
    // sets state when the date actually rolls over, so it never
    // re-renders the provider or its consumers per second.
    const id = window.setInterval(checkRollover, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-dismiss toast (longer when an Undo action is present)
  useEffect(() => {
    if (!toast) return;
    const duration = toast.action ? 5200 : 3200;
    const id = window.setTimeout(() => setToast(null), duration);
    return () => window.clearTimeout(id);
  }, [toast?.id]);

  // Keyboard shortcut: Alt+L opens Quick Log (Cmd/Ctrl+K is reserved for Command & AI Palette)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isVaultLocked() || !isPlainAltShortcut(e, 'l')) return;
      e.preventDefault();
      setQuickLogMode('lecture');
      setQuickLogOpen((prev) => !prev);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const showToast = useCallback(
    (
      text: string,
      tone: 'info' | 'warning' | 'success' = 'info',
      action?: ToastAction
    ) => {
      setToast({ id: makeId('toast'), text, tone, action });
    },
    []
  );

  const dismissToast = useCallback(() => setToast(null), []);

  const openQuickLog = useCallback((mode: 'lecture' | 'error' = 'lecture') => {
    setQuickLogMode(mode);
    setQuickLogOpen(true);
  }, []);

  const openFocusMode = useCallback((kind: FocusModeKind = 'standard') => {
    setFocusModeKind(kind);
    setFocusModeOpen(true);
  }, []);

  const closeFocusMode = useCallback(() => {
    setFocusModeOpen(false);
  }, []);

  const activeLog = useMemo(
    () => getOrCreateDailyLog(state.dailyLogs, selectedDate),
    [state.dailyLogs, selectedDate]
  );

  const startTimer = useCallback(
    (slot: TimerSlotKey) => {
      const now = Date.now();
      const prev = latestTimerRef.current;
      // Timer identity is (date, slot) and a fresh timer always belongs to
      // today — viewing a past/future date must not log focus there.
      const todayKey = getTodayKey();

      if (prev && prev.slot === slot && prev.dateKey === todayKey) {
        setTimer({ ...prev, running: true, startedAtMs: now });
        return;
      }

      if (prev) {
        const split = splitTimerAtMidnight(prev, now, false);
        const prevSec = split
          ? split.minutesToLog * 60
          : prev.accumulatedSec +
            (prev.running && prev.startedAtMs !== null
              ? Math.max(0, Math.floor((now - prev.startedAtMs) / 1000))
              : 0);
        const savedMin = split ? split.minutesToLog : timerMinutesFloor(prevSec);
        if (savedMin > 0) {
          setState((cur) => {
            const log = getOrCreateDailyLog(cur.dailyLogs, prev.dateKey);
            const existing = log.blocks[prev.slot] ?? EMPTY_BLOCK_LOG;
            return {
              ...cur,
              dailyLogs: {
                ...cur.dailyLogs,
                [prev.dateKey]: {
                  ...log,
                  blocks: {
                    ...log.blocks,
                    [prev.slot]: {
                      ...existing,
                      minutesLogged: existing.minutesLogged + savedMin,
                    },
                  },
                },
              },
            };
          });
          showToast(`Auto-saved ${savedMin} min from previous timer.`, 'info');
        }
      }

      setTimer({
        dateKey: todayKey,
        slot,
        running: true,
        accumulatedSec: 0,
        startedAtMs: now,
      });
    },
    [showToast]
  );

  const pauseTimer = useCallback(() => {
    const now = Date.now();
    setTimer((prev) => {
      if (!prev || !prev.running || prev.startedAtMs === null) return prev;
      const elapsed = Math.max(0, Math.floor((now - prev.startedAtMs) / 1000));
      return {
        ...prev,
        running: false,
        accumulatedSec: prev.accumulatedSec + elapsed,
        startedAtMs: null,
      };
    });
  }, []);

  const resetTimer = useCallback(() => {
    setTimer(null);
  }, []);

  const saveTimerToBlock = useCallback(() => {
    if (!timer) return;
    const now = Date.now();
    // A timer left running past midnight only earns time up to midnight on
    // its start date; overnight/forgotten time is never credited.
    const split = splitTimerAtMidnight(timer, now, false);
    const totalSec = split
      ? split.minutesToLog * 60
      : timer.accumulatedSec +
        (timer.running && timer.startedAtMs !== null
          ? Math.max(0, Math.floor((now - timer.startedAtMs) / 1000))
          : 0);
    const addedMin = split ? split.minutesToLog : timerMinutesFloor(totalSec);
    if (addedMin <= 0) {
      setTimer(null);
      showToast('Timer was under a minute — nothing logged.', 'info');
      return;
    }
    const slotLabel =
      getExecutionBlocks(latestStateRef.current.settings).find(
        (b) => b.id === timer.slot
      )?.title || timer.slot;
    setState((prev) => {
      const log = getOrCreateDailyLog(prev.dailyLogs, timer.dateKey);
      const existing = log.blocks[timer.slot] ?? EMPTY_BLOCK_LOG;
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [timer.dateKey]: {
            ...log,
            blocks: {
              ...log.blocks,
              [timer.slot]: {
                ...existing,
                minutesLogged: existing.minutesLogged + addedMin,
              },
            },
          },
        },
      };
    });
    setTimer(null);
    showToast(`Logged ${addedMin} min to ${slotLabel}.`, 'success');
  }, [timer, showToast]);

  const updateSettings = useCallback((partial: Partial<StudySettings>) => {
    setState((prev) => {
      let nextCustomBlocks = partial.customBlocks ?? prev.settings.customBlocks;
      if (
        !partial.customBlocks &&
        Array.isArray(prev.settings.customBlocks) &&
        prev.settings.customBlocks.length > 0 &&
        (partial.gymHours !== undefined || partial.gymWindow !== undefined)
      ) {
        let updated = [...prev.settings.customBlocks];
        if (partial.gymHours !== undefined) {
          const nextHrs = Math.max(0.25, Math.min(16, partial.gymHours));
          updated = updated.map((b) =>
            b.id === 'gym' ? { ...b, targetHours: nextHrs } : b
          );
        }
        if (partial.gymWindow !== undefined) {
          const gymIdx = updated.findIndex((b) => b.id === 'gym');
          if (gymIdx >= 0) {
            const [gymItem] = updated.splice(gymIdx, 1);
            if (partial.gymWindow === 'morning') {
              updated.unshift(gymItem);
            } else {
              const targetIdx = Math.max(0, updated.length - 1);
              updated.splice(targetIdx, 0, gymItem);
            }
          }
        }
        nextCustomBlocks = updated;
      }

      let nextCustomTrackers = partial.customTrackers ?? prev.settings.customTrackers;
      if (
        !partial.customTrackers &&
        Array.isArray(prev.settings.customTrackers) &&
        prev.settings.customTrackers.length > 0 &&
        (partial.techWeekdayCapMin !== undefined || partial.techSundayCapMin !== undefined)
      ) {
        nextCustomTrackers = prev.settings.customTrackers.map((t) => {
          if (t.id !== 'tech') return t;
          return {
            ...t,
            weekdayCapMin:
              partial.techWeekdayCapMin !== undefined
                ? Math.max(0, Math.min(720, Math.round(partial.techWeekdayCapMin)))
                : t.weekdayCapMin,
            sundayCapMin:
              partial.techSundayCapMin !== undefined
                ? Math.max(0, Math.min(720, Math.round(partial.techSundayCapMin)))
                : t.sundayCapMin,
          };
        });
      }

      return {
        ...prev,
        settings: {
          ...prev.settings,
          ...partial,
          customBlocks: nextCustomBlocks,
          customTrackers: nextCustomTrackers,
        },
      };
    });
  }, []);

  const runWithThemeTransition = useCallback((fn: () => void) => {
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => void;
    };
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(fn);
    } else {
      fn();
    }
  }, []);

  const setTheme = useCallback(
    (theme: ThemeId) => {
      runWithThemeTransition(() => {
        setState((prev) => {
          const cur = normalizeThemeId(prev.settings.theme);
          const curIsDark = isDarkTheme(cur);
          const savedLightRaw = prev.settings.lastLightTheme
            ? normalizeThemeId(prev.settings.lastLightTheme)
            : null;
          const savedLight: ThemeId =
            savedLightRaw && !isDarkTheme(savedLightRaw)
              ? savedLightRaw
              : !curIsDark
                ? cur
                : 'calm';

          // Clicking the currently active theme shifts directly between light and dark.
          if (theme === cur) {
            const nextTheme: ThemeId = curIsDark ? savedLight : 'night';
            return {
              ...prev,
              settings: {
                ...prev.settings,
                theme: nextTheme,
                lastLightTheme: curIsDark ? savedLight : cur,
              },
            };
          }

          return {
            ...prev,
            settings: {
              ...prev.settings,
              theme,
              lastLightTheme: isDarkTheme(theme) ? savedLight : theme,
            },
          };
        });
      });
    },
    [runWithThemeTransition]
  );

  const toggleTheme = useCallback(() => {
    runWithThemeTransition(() => {
      setState((prev) => {
        const cur = normalizeThemeId(prev.settings.theme);
        const curIsDark = isDarkTheme(cur);
        const savedLightRaw = prev.settings.lastLightTheme
          ? normalizeThemeId(prev.settings.lastLightTheme)
          : null;
        const savedLight: ThemeId =
          savedLightRaw && !isDarkTheme(savedLightRaw) ? savedLightRaw : 'calm';
        const next: ThemeId = curIsDark ? savedLight : 'night';
        return {
          ...prev,
          settings: {
            ...prev.settings,
            theme: next,
            lastLightTheme: curIsDark ? savedLight : cur,
          },
        };
      });
    });
  }, [runWithThemeTransition]);

  const updateWorkspace = useCallback((partial: Partial<WorkspaceConfig>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        workspace: {
          ...prev.settings.workspace,
          ...partial,
        },
      },
    }));
  }, []);

  const updateFeatures = useCallback((partial: Partial<FeatureToggles>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        workspace: {
          ...prev.settings.workspace,
          features: {
            ...prev.settings.workspace.features,
            ...partial,
          },
        },
      },
    }));
  }, []);

  const updateNavLabels = useCallback((partial: Partial<NavTabLabels>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        workspace: {
          ...prev.settings.workspace,
          navLabels: {
            ...prev.settings.workspace.navLabels,
            ...partial,
          },
        },
      },
    }));
  }, []);

  const updateStatusLabels = useCallback((partial: Partial<StatusLabels>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        workspace: {
          ...prev.settings.workspace,
          statusLabels: {
            ...prev.settings.workspace.statusLabels,
            ...partial,
          },
        },
      },
    }));
  }, []);

  const updateBlockTrack = useCallback(
    (slot: 'block1' | 'block2' | 'block3', track: TrackCategory) => {
      setState((prev) => {
        const nextCustom = prev.settings.customBlocks?.map((b) =>
          b.id === slot ? { ...b, track } : b
        );
        return {
          ...prev,
          settings: {
            ...prev.settings,
            customBlocks: nextCustom,
            workspace: {
              ...prev.settings.workspace,
              blockTracks: {
                ...prev.settings.workspace.blockTracks,
                [slot]: track,
              },
            },
          },
        };
      });
    },
    []
  );

  const updateBlockConfig = useCallback(
    (slot: TimerSlotKey, partial: Partial<BlockTextConfig>) => {
      setState((prev) => {
        const isLegacy =
          slot === 'block1' || slot === 'block2' || slot === 'gym' || slot === 'block3';
        const nextCustom = prev.settings.customBlocks?.map((b) =>
          b.id === slot ? { ...b, ...partial } : b
        );
        return {
          ...prev,
          settings: {
            ...prev.settings,
            customBlocks: nextCustom,
            workspace: {
              ...prev.settings.workspace,
              blocks: isLegacy
                ? {
                    ...prev.settings.workspace.blocks,
                    [slot]: {
                      ...prev.settings.workspace.blocks[slot],
                      ...partial,
                    },
                  }
                : prev.settings.workspace.blocks,
            },
          },
        };
      });
    },
    []
  );

  const applyBlueprint = useCallback(
    (blueprintId: string) => {
      // Blueprints (~84KB of template builders) load on demand instead of
      // in the initial bundle. Callers stay fire-and-forget; the workspace
      // is only touched after the chunk loads and the id resolves, and the
      // success toast fires after the profile is applied. In practice the
      // calling views (Overview/Customize) already loaded this chunk.
      void (async () => {
        let bp: WorkspaceBlueprint | undefined;
        try {
          const { WORKSPACE_BLUEPRINTS } = await import('../data/blueprints');
          bp = WORKSPACE_BLUEPRINTS.find((b) => b.id === blueprintId);
        } catch {
          showToast('Could not load that profile. Please try again.', 'warning');
          return;
        }
        if (!bp) return;
        prepareWorkspaceReplacement('Workspace template loaded.');
        const next = normalizeState(bp.build());
        setQuickStartDismissed(true);
        setState((prev) => ({
          ...next,
          onboardingTemplateId: bp.id,
          lastBackupAt: prev.lastBackupAt,
          settings: {
            ...next.settings,
            theme: normalizeThemeId(prev.settings.theme),
            studentName: prev.settings.studentName || next.settings.studentName,
            workspace: {
              ...next.settings.workspace,
              // Primary navigation labels stay consistent across templates;
              // users can still rename them later in Customize.
              navLabels: createDefaultState().settings.workspace.navLabels,
            },
          },
        }));
        setSelectedDateRaw(getTodayKey());
        setSundayPreviewOverride(null);
        setTimer(null);
        showToast(`Loaded profile: ${bp.name}`, 'success');
      })();
    },
    [showToast, prepareWorkspaceReplacement]
  );

  const updateBlock = useCallback(
    (dateKey: string, slot: TimerSlotKey, partial: Partial<BlockLog>) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        const existing = log.blocks[slot] ?? EMPTY_BLOCK_LOG;
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              blocks: {
                ...log.blocks,
                [slot]: {
                  ...existing,
                  ...partial,
                },
              },
            },
          },
        };
      });
    },
    []
  );

  const addExecutionBlock = useCallback(
    (def?: Partial<ExecutionBlockDef>): string => {
      const id = makeId('blk');
      setState((prev) => {
        const current = getExecutionBlocks(prev.settings);
        const focusCount = current.filter((b) => !b.isRecovery).length;
        const isRecovery = Boolean(def?.isRecovery);
        const newBlock: ExecutionBlockDef = {
          id,
          title:
            def?.title?.trim() ||
            (isRecovery ? 'Break & Recharge' : `Focus Block ${focusCount + 1}`),
          subtitle:
            def?.subtitle?.trim() ||
            (isRecovery ? 'Walk, stretch, rest, or exercise' : 'Deep work session'),
          peosLabel: def?.peosLabel?.trim() || (isRecovery ? 'Recharge' : 'Focus'),
          targetHours:
            typeof def?.targetHours === 'number' &&
            Number.isFinite(def.targetHours) &&
            def.targetHours > 0
              ? Math.min(16, Math.max(0.25, def.targetHours))
              : isRecovery
                ? 0.5
                : 1,
          track: def?.track ?? (isRecovery ? 'langPe' : 'main12'),
          isRecovery,
        };
        return {
          ...prev,
          settings: {
            ...prev.settings,
            customBlocks: [...current, newBlock],
          },
        };
      });
      showToast('Added a new daily block.', 'success');
      return id;
    },
    [showToast]
  );

  const updateExecutionBlock = useCallback(
    (id: string, partial: Partial<ExecutionBlockDef>) => {
      setState((prev) => {
        const current = getExecutionBlocks(prev.settings);
        const nextList = current.map((b) => {
          if (b.id !== id) return b;
          const nextHours =
            typeof partial.targetHours === 'number' && Number.isFinite(partial.targetHours)
              ? Math.min(16, Math.max(0.25, partial.targetHours))
              : b.targetHours;
          return {
            ...b,
            ...partial,
            targetHours: nextHours,
          };
        });

        const updated = nextList.find((b) => b.id === id);
        const legacyHours: Partial<StudySettings> = {};
        if (updated) {
          if (id === 'block1') legacyHours.block1Hours = updated.targetHours;
          if (id === 'block2') legacyHours.block2Hours = updated.targetHours;
          if (id === 'block3') legacyHours.block3Hours = updated.targetHours;
          if (id === 'gym') legacyHours.gymHours = updated.targetHours;
        }

        const isLegacy =
          id === 'block1' || id === 'block2' || id === 'gym' || id === 'block3';
        const nextWsBlocks =
          updated && isLegacy
            ? {
                ...prev.settings.workspace.blocks,
                [id]: {
                  title: updated.title,
                  subtitle: updated.subtitle,
                  peosLabel: updated.peosLabel,
                },
              }
            : prev.settings.workspace.blocks;

        const nextTracks =
          updated && (id === 'block1' || id === 'block2' || id === 'block3')
            ? {
                ...prev.settings.workspace.blockTracks,
                [id]: updated.track,
              }
            : prev.settings.workspace.blockTracks;

        return {
          ...prev,
          settings: {
            ...prev.settings,
            ...legacyHours,
            customBlocks: nextList,
            workspace: {
              ...prev.settings.workspace,
              blocks: nextWsBlocks,
              blockTracks: nextTracks,
            },
          },
        };
      });
    },
    []
  );

  const deleteExecutionBlock = useCallback(
    (id: string) => {
      const current = getExecutionBlocks(latestStateRef.current.settings);
      if (current.length <= 1) {
        showToast('Keep at least 1 daily block.', 'warning');
        return;
      }
      const idx = current.findIndex((b) => b.id === id);
      if (idx < 0) return;
      const removed = current[idx];

      setState((prev) => {
        const list = getExecutionBlocks(prev.settings);
        if (list.length <= 1) return prev;
        return {
          ...prev,
          settings: {
            ...prev.settings,
            customBlocks: list.filter((b) => b.id !== id),
          },
        };
      });

      setTimer((prev) => (prev && prev.slot === id ? null : prev));

      showToast(`Removed "${removed.title}".`, 'info', {
        label: 'Undo',
        onClick: () => {
          setState((prev) => {
            const list = getExecutionBlocks(prev.settings);
            if (list.some((b) => b.id === removed.id)) return prev;
            const copy = [...list];
            copy.splice(Math.min(idx, copy.length), 0, removed);
            return {
              ...prev,
              settings: {
                ...prev.settings,
                customBlocks: copy,
              },
            };
          });
        },
      });
    },
    [showToast]
  );

  const moveExecutionBlock = useCallback((id: string, direction: 'up' | 'down') => {
    setState((prev) => {
      const list = [...getExecutionBlocks(prev.settings)];
      const idx = list.findIndex((b) => b.id === id);
      if (idx < 0) return prev;
      const target = direction === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= list.length) return prev;
      const [item] = list.splice(idx, 1);
      list.splice(target, 0, item);
      return {
        ...prev,
        settings: {
          ...prev.settings,
          customBlocks: list,
        },
      };
    });
  }, []);

  const toggleMvdMode = useCallback((dateKey: string) => {
    setState((prev) => {
      const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: {
            ...log,
            mvdActive: !log.mvdActive,
          },
        },
      };
    });
  }, []);

  const toggleMvdCheck = useCallback((dateKey: string, taskId: string) => {
    setState((prev) => {
      const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
      return {
        ...prev,
        dailyLogs: {
          ...prev.dailyLogs,
          [dateKey]: {
            ...log,
            mvdChecks: {
              ...log.mvdChecks,
              [taskId]: !log.mvdChecks[taskId],
            },
          },
        },
      };
    });
  }, []);

  const updateMvdTask = useCallback((id: string, partial: Partial<MvdTaskItem>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        mvdTasks: prev.settings.mvdTasks.map((t) =>
          t.id === id ? { ...t, ...partial } : t
        ),
      },
    }));
  }, []);

  const toggleSundayCheck = useCallback(
    (dateKey: string, key: keyof DailyLog['sundayChecks']) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              sundayChecks: {
                ...log.sundayChecks,
                [key]: !log.sundayChecks[key],
              },
            },
          },
        };
      });
    },
    []
  );

  const adjustTechMinutes = useCallback(
    (dateKey: string, deltaOrExact: number, exact = false) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        const next = Math.max(
          0,
          Math.round(exact ? deltaOrExact : log.techMinutesUsed + deltaOrExact)
        );
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              techMinutesUsed: next,
              trackerMinutes: {
                ...(log.trackerMinutes ?? {}),
                tech: next,
              },
            },
          },
        };
      });
    },
    []
  );

  const addBudgetTracker = useCallback(
    (def?: Partial<CustomBudgetTracker>): string => {
      const id = makeId('trk');
      setState((prev) => {
        const current = getBudgetTrackers(prev.settings);
        const newTracker: CustomBudgetTracker = {
          id,
          label: def?.label?.trim() || `Daily Limit ${current.length + 1}`,
          weekdayCapMin:
            typeof def?.weekdayCapMin === 'number' && Number.isFinite(def.weekdayCapMin)
              ? Math.max(0, Math.min(720, Math.round(def.weekdayCapMin)))
              : 30,
          sundayCapMin:
            typeof def?.sundayCapMin === 'number' && Number.isFinite(def.sundayCapMin)
              ? Math.max(0, Math.min(720, Math.round(def.sundayCapMin)))
              : 45,
          stepMin:
            typeof def?.stepMin === 'number' && Number.isFinite(def.stepMin) && def.stepMin >= 1
              ? Math.min(120, Math.round(def.stepMin))
              : 15,
        };
        return {
          ...prev,
          settings: {
            ...prev.settings,
            customTrackers: [...current, newTracker],
          },
        };
      });
      showToast('Added a new daily tracker.', 'success');
      return id;
    },
    [showToast]
  );

  const updateBudgetTracker = useCallback(
    (id: string, partial: Partial<CustomBudgetTracker>) => {
      setState((prev) => {
        const current = getBudgetTrackers(prev.settings);
        const nextList = current.map((t) => {
          if (t.id !== id) return t;
          return {
            ...t,
            ...partial,
            weekdayCapMin:
              typeof partial.weekdayCapMin === 'number' && Number.isFinite(partial.weekdayCapMin)
                ? Math.max(0, Math.min(720, Math.round(partial.weekdayCapMin)))
                : t.weekdayCapMin,
            sundayCapMin:
              typeof partial.sundayCapMin === 'number' && Number.isFinite(partial.sundayCapMin)
                ? Math.max(0, Math.min(720, Math.round(partial.sundayCapMin)))
                : t.sundayCapMin,
            stepMin:
              typeof partial.stepMin === 'number' &&
              Number.isFinite(partial.stepMin) &&
              partial.stepMin >= 1
                ? Math.min(120, Math.round(partial.stepMin))
                : t.stepMin,
          };
        });

        const updated = nextList.find((t) => t.id === id);
        const isPrimary = id === 'tech';
        return {
          ...prev,
          settings: {
            ...prev.settings,
            customTrackers: nextList,
            techWeekdayCapMin:
              isPrimary && updated ? updated.weekdayCapMin : prev.settings.techWeekdayCapMin,
            techSundayCapMin:
              isPrimary && updated ? updated.sundayCapMin : prev.settings.techSundayCapMin,
            workspace:
              isPrimary && updated
                ? {
                    ...prev.settings.workspace,
                    techLabel: updated.label || prev.settings.workspace.techLabel,
                  }
                : prev.settings.workspace,
          },
        };
      });
    },
    []
  );

  const deleteBudgetTracker = useCallback(
    (id: string) => {
      const current = getBudgetTrackers(latestStateRef.current.settings);
      if (current.length <= 1) {
        showToast('Keep at least 1 tracker here.', 'warning');
        return;
      }
      const idx = current.findIndex((t) => t.id === id);
      if (idx < 0) return;
      const removed = current[idx];

      setState((prev) => {
        const list = getBudgetTrackers(prev.settings);
        if (list.length <= 1) return prev;
        return {
          ...prev,
          settings: {
            ...prev.settings,
            customTrackers: list.filter((t) => t.id !== id),
          },
        };
      });

      showToast(`Removed "${removed.label}".`, 'info', {
        label: 'Undo',
        onClick: () => {
          setState((prev) => {
            const list = getBudgetTrackers(prev.settings);
            if (list.some((t) => t.id === removed.id)) return prev;
            const copy = [...list];
            copy.splice(Math.min(idx, copy.length), 0, removed);
            return {
              ...prev,
              settings: {
                ...prev.settings,
                customTrackers: copy,
              },
            };
          });
        },
      });
    },
    [showToast]
  );

  const moveBudgetTracker = useCallback((id: string, direction: 'up' | 'down') => {
    setState((prev) => {
      const list = [...getBudgetTrackers(prev.settings)];
      const idx = list.findIndex((t) => t.id === id);
      if (idx < 0) return prev;
      const target = direction === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= list.length) return prev;
      const [item] = list.splice(idx, 1);
      list.splice(target, 0, item);
      return {
        ...prev,
        settings: {
          ...prev.settings,
          customTrackers: list,
        },
      };
    });
  }, []);

  const adjustTrackerMinutes = useCallback(
    (dateKey: string, trackerId: string, deltaOrExact: number, exact = false) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        const curVal =
          trackerId === 'tech'
            ? log.techMinutesUsed ?? log.trackerMinutes?.tech ?? 0
            : log.trackerMinutes?.[trackerId] ?? 0;
        const next = Math.max(0, Math.round(exact ? deltaOrExact : curVal + deltaOrExact));
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              techMinutesUsed: trackerId === 'tech' ? next : log.techMinutesUsed,
              trackerMinutes: {
                ...(log.trackerMinutes ?? {}),
                [trackerId]: next,
              },
            },
          },
        };
      });
    },
    []
  );

  const addExtraStudyMinutes = useCallback(
    (
      dateKey: string,
      bucket: keyof DailyLog['extraStudyMinutes'],
      deltaMinutes: number
    ) => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              extraStudyMinutes: {
                ...log.extraStudyMinutes,
                [bucket]: Math.max(0, log.extraStudyMinutes[bucket] + deltaMinutes),
              },
            },
          },
        };
      });
    },
    []
  );

  const addPwLecture = useCallback(
    (dateKey: string, entry: Omit<PWLectureLog, 'id' | 'createdAt'>) => {
      const singular = latestStateRef.current.settings.workspace.sessionSingular;
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        const lecture: PWLectureLog = {
          ...entry,
          id: makeId('ses'),
          createdAt: new Date().toISOString(),
        };
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              pwLectures: [...log.pwLectures, lecture],
            },
          },
        };
      });
      showToast(`${singular} logged to today’s desk.`, 'success');
    },
    [showToast]
  );

  const togglePwLectureCheck = useCallback(
    (dateKey: string, lectureId: string, field: 'notesRevised' | 'dppSolved') => {
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              pwLectures: log.pwLectures.map((l) =>
                l.id === lectureId ? { ...l, [field]: !l[field] } : l
              ),
            },
          },
        };
      });
    },
    []
  );

  const deletePwLecture = useCallback(
    (dateKey: string, lectureId: string) => {
      const existing = latestStateRef.current.dailyLogs[dateKey]?.pwLectures.find(
        (l) => l.id === lectureId
      );
      setState((prev) => {
        const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              ...log,
              pwLectures: log.pwLectures.filter((l) => l.id !== lectureId),
            },
          },
        };
      });
      if (existing) {
        showToast(`Removed "${existing.chapter}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
              if (log.pwLectures.some((l) => l.id === existing.id)) return prev;
              return {
                ...prev,
                dailyLogs: {
                  ...prev.dailyLogs,
                  [dateKey]: {
                    ...log,
                    pwLectures: [...log.pwLectures, existing],
                  },
                },
              };
            });
          },
        });
      }
    },
    [showToast]
  );

  const addChapter = useCallback(
    (entry: Omit<ChapterItem, 'id'>) => {
      setState((prev) => ({
        ...prev,
        chapters: [
          ...prev.chapters,
          {
            ...entry,
            isBridge: entry.classLevel === 11 ? Boolean(entry.isBridge) : false,
            id: makeId('item'),
          },
        ],
      }));
      showToast('Item added to roadmap.', 'success');
    },
    [showToast]
  );

  const updateChapter = useCallback((id: string, partial: Partial<ChapterItem>) => {
    setState((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch) => {
        if (ch.id !== id) return ch;
        const nextLevel = partial.classLevel ?? ch.classLevel;
        return {
          ...ch,
          ...partial,
          isBridge:
            nextLevel === 11 ? (partial.isBridge ?? ch.isBridge) : false,
        };
      }),
    }));
  }, []);

  const setChapterStatus = useCallback((id: string, status: ChapterStatus) => {
    setState((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch) =>
        ch.id === id
          ? {
              ...ch,
              status,
              timeBox: status === 'Done' ? undefined : ch.timeBox,
            }
          : ch
      ),
    }));
  }, []);

  const startChapterTimeBox = useCallback(
    (id: string, daysBudget?: number) => {
      setState((prev) => {
        const budget = daysBudget ?? prev.settings.defaultTimeBoxDays;
        return {
          ...prev,
          chapters: prev.chapters.map((ch) =>
            ch.id === id
              ? {
                  ...ch,
                  timeBox: {
                    daysBudget: Math.max(1, Math.min(60, budget)),
                    startDate: getTodayKey(),
                  },
                }
              : ch
          ),
        };
      });
      showToast('Time-box started.', 'success');
    },
    [showToast]
  );

  const clearChapterTimeBox = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch) =>
        ch.id === id ? { ...ch, timeBox: undefined } : ch
      ),
    }));
  }, []);

  const deleteChapter = useCallback(
    (id: string) => {
      const idx = latestStateRef.current.chapters.findIndex((c) => c.id === id);
      const removed = idx >= 0 ? latestStateRef.current.chapters[idx] : undefined;
      setState((prev) => ({
        ...prev,
        chapters: prev.chapters.filter((ch) => ch.id !== id),
      }));
      if (removed) {
        showToast(`Deleted "${removed.title}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.chapters.some((c) => c.id === removed.id)) return prev;
              const copy = [...prev.chapters];
              copy.splice(Math.min(idx, copy.length), 0, removed);
              return { ...prev, chapters: copy };
            });
          },
        });
      }
    },
    [showToast]
  );

  const togglePhase3Milestone = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      phase3Milestones: prev.phase3Milestones.map((m) =>
        m.id === id ? { ...m, done: !m.done } : m
      ),
    }));
  }, []);

  const addPhase3Milestone = useCallback(
    (label: string, group: string) => {
      setState((prev) => ({
        ...prev,
        phase3Milestones: [
          ...prev.phase3Milestones,
          { id: makeId('p3'), label, group: group || 'Final Sprint', done: false },
        ],
      }));
      showToast('Milestone added.', 'success');
    },
    [showToast]
  );

  const deletePhase3Milestone = useCallback(
    (id: string) => {
      const removed = latestStateRef.current.phase3Milestones.find((m) => m.id === id);
      setState((prev) => ({
        ...prev,
        phase3Milestones: prev.phase3Milestones.filter((m) => m.id !== id),
      }));
      if (removed) {
        showToast(`Removed "${removed.label}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.phase3Milestones.some((m) => m.id === removed.id)) return prev;
              return {
                ...prev,
                phase3Milestones: [...prev.phase3Milestones, removed],
              };
            });
          },
        });
      }
    },
    [showToast]
  );

  const addTest = useCallback(
    (entry: Omit<ScheduledTest, 'id' | 'originalDate' | 'rescheduleCount'>) => {
      const label = latestStateRef.current.settings.workspace.milestoneLabel;
      setState((prev) => ({
        ...prev,
        tests: [
          ...prev.tests,
          {
            ...entry,
            id: makeId('test'),
            originalDate: entry.scheduledDate,
            rescheduleCount: 0,
          },
        ],
      }));
      showToast(`${label} scheduled.`, 'success');
    },
    [showToast]
  );

  const updateTest = useCallback((id: string, partial: Partial<ScheduledTest>) => {
    setState((prev) => ({
      ...prev,
      tests: prev.tests.map((t) => (t.id === id ? { ...t, ...partial } : t)),
    }));
  }, []);

  const rescheduleTest = useCallback(
    (id: string, newDate: string) => {
      setState((prev) => ({
        ...prev,
        tests: prev.tests.map((t) =>
          t.id === id && t.scheduledDate !== newDate
            ? {
                ...t,
                scheduledDate: newDate,
                rescheduleCount: t.rescheduleCount + 1,
              }
            : t
        ),
      }));
      showToast('Date updated.', 'info');
    },
    [showToast]
  );

  const deleteTest = useCallback(
    (id: string) => {
      const removed = latestStateRef.current.tests.find((t) => t.id === id);
      setState((prev) => ({
        ...prev,
        tests: prev.tests.filter((t) => t.id !== id),
      }));
      if (removed) {
        showToast(`Deleted "${removed.title}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.tests.some((t) => t.id === removed.id)) return prev;
              return { ...prev, tests: [...prev.tests, removed] };
            });
          },
        });
      }
    },
    [showToast]
  );

  const addErrorLog = useCallback(
    (entry: Omit<ErrorLogEntry, 'id'>) => {
      const logName = latestStateRef.current.settings.workspace.errorLogTitle;
      setState((prev) => ({
        ...prev,
        errorLog: [
          {
            ...initialReviewSchedule(entry.date || getTodayKey()),
            ...entry,
            id: makeId('err'),
          },
          ...prev.errorLog,
        ],
      }));
      showToast(`Added to ${logName}.`, 'success');
    },
    [showToast]
  );

  const updateErrorLog = useCallback((id: string, partial: Partial<ErrorLogEntry>) => {
    setState((prev) => ({
      ...prev,
      errorLog: prev.errorLog.map((e) => (e.id === id ? { ...e, ...partial } : e)),
    }));
  }, []);

  const reviewErrorLog = useCallback(
    (id: string, passed: boolean) => {
      const today = getTodayKey();
      const current = latestStateRef.current.errorLog.find((e) => e.id === id);
      const preview = advanceReview(current, today, passed);
      const mastered = preview.mastered;
      const intervalDays = preview.intervalDays;
      setState((prev) => ({
        ...prev,
        errorLog: prev.errorLog.map((e) => {
          if (e.id !== id) return e;
          const next = advanceReview(e, today, passed);
          return {
            ...e,
            reviewStage: next.reviewStage,
            reviewDueDate: next.reviewDueDate,
            lastReviewedAt: next.lastReviewedAt,
            reviewCount: next.reviewCount,
            status: next.mastered ? ('Resolved' as const) : ('Revisit' as const),
          };
        }),
      }));
      showToast(
        mastered
          ? 'Mastered — this mistake is resolved.'
          : passed
            ? `Nice. Next review in ${intervalDays} day${intervalDays === 1 ? '' : 's'}.`
            : 'No problem — it will come back tomorrow.',
        mastered || passed ? 'success' : 'info'
      );
    },
    [showToast]
  );

  const deleteErrorLog = useCallback(
    (id: string) => {
      const idx = latestStateRef.current.errorLog.findIndex((e) => e.id === id);
      const removed = idx >= 0 ? latestStateRef.current.errorLog[idx] : undefined;
      setState((prev) => ({
        ...prev,
        errorLog: prev.errorLog.filter((e) => e.id !== id),
      }));
      if (removed) {
        showToast('Entry removed.', 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.errorLog.some((e) => e.id === removed.id)) return prev;
              const copy = [...prev.errorLog];
              copy.splice(Math.min(idx, copy.length), 0, removed);
              return { ...prev, errorLog: copy };
            });
          },
        });
      }
    },
    [showToast]
  );

  const updatePhaseCard = useCallback(
    (phase: 1 | 2 | 3, partial: Partial<PhaseCardConfig>) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          phaseCards: prev.settings.phaseCards.map((card) =>
            card.phase === phase ? { ...card, ...partial } : card
          ),
        },
      }));
      showToast(`Phase ${phase} card updated.`, 'success');
    },
    [showToast]
  );

  const resetPhaseCards = useCallback(() => {
    const def = createDefaultState();
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        phaseCards: def.settings.phaseCards,
      },
    }));
    showToast('Phase cards reset to defaults.', 'info');
  }, [showToast]);

  const updateExamCard = useCallback(
    (
      id: ExamCardConfig['id'],
      partial: Partial<ExamCardConfig> & { date?: string }
    ) => {
      const { date, ...cardFields } = partial;
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          examDates:
            date !== undefined
              ? { ...prev.settings.examDates, [id]: date }
              : prev.settings.examDates,
          examCards: prev.settings.examCards.map((card) =>
            card.id === id ? { ...card, ...cardFields } : card
          ),
        },
      }));
      showToast('Countdown card updated.', 'success');
    },
    [showToast]
  );

  const resetExamCards = useCallback(() => {
    const def = createDefaultState();
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        examCards: def.settings.examCards,
      },
    }));
    showToast('Countdown cards reset to defaults.', 'info');
  }, [showToast]);

  const addGrillCard = useCallback(
    (entry: Omit<CustomGrillCard, 'id'>) => {
      setState((prev) => ({
        ...prev,
        customGrillCards: [
          {
            ...initialReviewSchedule(getTodayKey()),
            ...entry,
            id: makeId('grill'),
          },
          ...prev.customGrillCards,
        ],
      }));
      showToast('Custom recall card saved.', 'success');
    },
    [showToast]
  );

  const updateGrillCard = useCallback(
    (id: string, partial: Partial<CustomGrillCard>) => {
      setState((prev) => ({
        ...prev,
        customGrillCards: prev.customGrillCards.map((c) =>
          c.id === id ? { ...c, ...partial } : c
        ),
      }));
      showToast('Card updated.', 'success');
    },
    [showToast]
  );

  const reviewGrillCard = useCallback(
    (id: string, passed: boolean) => {
      const today = getTodayKey();
      const current = latestStateRef.current.customGrillCards.find((c) => c.id === id);
      const preview = advanceReview(current, today, passed);
      const mastered = preview.mastered;
      const intervalDays = preview.intervalDays;
      setState((prev) => ({
        ...prev,
        customGrillCards: prev.customGrillCards.map((c) => {
          if (c.id !== id) return c;
          const next = advanceReview(c, today, passed);
          return {
            ...c,
            reviewStage: next.reviewStage,
            reviewDueDate: next.reviewDueDate,
            lastReviewedAt: next.lastReviewedAt,
            reviewCount: next.reviewCount,
          };
        }),
      }));
      showToast(
        mastered
          ? 'Mastered — this card moves to long-term review.'
          : passed
            ? `Got it. Next review in ${intervalDays} day${intervalDays === 1 ? '' : 's'}.`
            : 'It will come back tomorrow.',
        mastered || passed ? 'success' : 'info'
      );
    },
    [showToast]
  );

  const deleteGrillCard = useCallback(
    (id: string) => {
      const idx = latestStateRef.current.customGrillCards.findIndex((c) => c.id === id);
      const removed = idx >= 0 ? latestStateRef.current.customGrillCards[idx] : undefined;
      setState((prev) => ({
        ...prev,
        customGrillCards: prev.customGrillCards.filter((c) => c.id !== id),
      }));
      if (removed) {
        showToast('Custom card deleted.', 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              if (prev.customGrillCards.some((c) => c.id === removed.id)) return prev;
              const copy = [...prev.customGrillCards];
              copy.splice(Math.min(idx, copy.length), 0, removed);
              return { ...prev, customGrillCards: copy };
            });
          },
        });
      }
    },
    [showToast]
  );

  const addYouTubeSource = useCallback(
    (entry: Omit<YouTubeSource, 'id' | 'createdAt'>): string => {
      const existing = (latestStateRef.current.youtubeSources ?? []).find(
        (x) => x.videoId === entry.videoId
      );
      const savedId = existing ? existing.id : makeId('yt');
      const item: YouTubeSource = {
        ...entry,
        id: savedId,
        createdAt: existing ? existing.createdAt : new Date().toISOString(),
        watched: existing ? existing.watched : entry.watched,
        lastTimestampSec: entry.lastTimestampSec ?? existing?.lastTimestampSec,
      };
      setState((prev) => {
        const list = prev.youtubeSources ?? [];
        const existingIdx = list.findIndex((x) => x.videoId === item.videoId);
        if (existingIdx >= 0) {
          const updated = [...list];
          updated[existingIdx] = {
            ...updated[existingIdx],
            ...entry,
            watched: updated[existingIdx].watched,
            lastTimestampSec: entry.lastTimestampSec ?? updated[existingIdx].lastTimestampSec,
          };
          return { ...prev, youtubeSources: updated };
        }
        return { ...prev, youtubeSources: [item, ...list] };
      });
      showToast(existing ? 'Updated saved video.' : 'Saved to YouTube Library.', 'success');
      return savedId;
    },
    [showToast]
  );

  const updateYouTubeSource = useCallback(
    (id: string, partial: Partial<YouTubeSource>) => {
      setState((prev) => ({
        ...prev,
        youtubeSources: (prev.youtubeSources ?? []).map((x) =>
          x.id === id ? { ...x, ...partial } : x
        ),
      }));
    },
    []
  );

  const toggleYouTubeWatched = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      youtubeSources: (prev.youtubeSources ?? []).map((x) =>
        x.id === id ? { ...x, watched: !x.watched } : x
      ),
    }));
  }, []);

  const deleteYouTubeSource = useCallback(
    (id: string) => {
      const list = latestStateRef.current.youtubeSources ?? [];
      const removed = list.find((x) => x.id === id);
      setState((prev) => ({
        ...prev,
        youtubeSources: (prev.youtubeSources ?? []).filter((x) => x.id !== id),
      }));
      if (removed) {
        showToast('Removed video from library.', 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              const cur = prev.youtubeSources ?? [];
              if (cur.some((x) => x.id === removed.id)) return prev;
              return { ...prev, youtubeSources: [removed, ...cur] };
            });
          },
        });
      }
    },
    [showToast]
  );

  const captureHeliumUndo = useCallback(() => {
    const snap = latestStateRef.current;
    let currentDepth: DepthMode = 'sculpted';
    try {
      const attr = document.documentElement.getAttribute('data-depth');
      if (attr === 'immersive' || attr === 'flat' || attr === 'sculpted') currentDepth = attr;
    } catch {
      // Ignore
    }
    heliumUndoRef.current = {
      scheduledTasks: JSON.parse(JSON.stringify(snap.scheduledTasks ?? [])),
      goals: JSON.parse(JSON.stringify(snap.goals ?? [])),
      chapters: JSON.parse(JSON.stringify(snap.chapters)),
      rechargeDates: [...(snap.rechargeDates ?? [])],
      customGrillCards: JSON.parse(JSON.stringify(snap.customGrillCards)),
      dailyLogs: JSON.parse(JSON.stringify(snap.dailyLogs)),
      errorLog: JSON.parse(JSON.stringify(snap.errorLog)),
      tests: JSON.parse(JSON.stringify(snap.tests)),
      habits: JSON.parse(JSON.stringify(snap.habits ?? [])),
      habitLogs: JSON.parse(JSON.stringify(snap.habitLogs ?? {})),
      settings: JSON.parse(JSON.stringify(snap.settings)),
      timer: latestTimerRef.current ? { ...latestTimerRef.current } : null,
      theme: normalizeThemeId(snap.settings.theme),
      depth: currentDepth,
    };
    setCanUndoHelium(true);
  }, []);

  const undoLastHeliumRun = useCallback((): boolean => {
    const snap = heliumUndoRef.current;
    if (!snap) return false;
    setState((prev) => ({
      ...prev,
      settings: { ...snap.settings, theme: snap.theme },
      scheduledTasks: snap.scheduledTasks,
      goals: snap.goals,
      chapters: snap.chapters,
      rechargeDates: snap.rechargeDates,
      customGrillCards: snap.customGrillCards,
      dailyLogs: snap.dailyLogs,
      errorLog: snap.errorLog,
      tests: snap.tests,
      habits: snap.habits,
      habitLogs: snap.habitLogs,
    }));
    setTimer(snap.timer);
    saveDepthMode(snap.depth);
    heliumUndoRef.current = null;
    setCanUndoHelium(false);
    showToast('Undid the last Personal Assistant action plan.', 'info');
    return true;
  }, [showToast]);

  const applyProposedActionInner = useCallback(
    (
      action: AiProposedAction,
      opts?: { skipUndo?: boolean; silent?: boolean; auto?: boolean }
    ): { ok: boolean; message: string } => {
      const curState = latestStateRef.current;
      const defaultSubject = curState.settings.workspace.subjects[0] || 'General';
      const defaultLevel = curState.settings.workspace.grillLevels[0] || 'Core';
      const defaultMistake = curState.settings.workspace.mistakeTypes[0] || 'Conceptual';
      const defaultTestType = curState.settings.workspace.testTypes[0] || 'Mock';
      const args = action.args || {};
      const selectedKey = selectedDate || getTodayKey();
      const packetDate =
        typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
          ? args.date
          : selectedKey;
      const dateKey = packetDate;
      const notify = (msg: string, kind: 'success' | 'info' | 'warning' = 'success') => {
        if (!opts?.silent) showToast(msg, kind);
      };

      switch (action.name) {
        case 'logStudySession': {
          const subject = typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : defaultSubject;
          const chapter = typeof args.chapter === 'string' && args.chapter.trim() ? args.chapter.trim() : 'General';
          const topic = typeof args.topic === 'string' && args.topic.trim() ? args.topic.trim() : chapter;
          const durationMin = Math.max(5, Math.min(600, Number(args.durationMin) || 60));
          const trackRaw = args.track;
          const track: TrackCategory =
            trackRaw === 'bridgeOrBacklog' || trackRaw === 'langPe' ? trackRaw : 'main12';
          const entry: PWLectureLog = {
            id: makeId('pw'),
            subject,
            chapter,
            topic,
            durationMin,
            track,
            notesRevised: Boolean(args.notesRevised),
            dppSolved: Boolean(args.dppSolved),
            createdAt: new Date().toISOString(),
          };
          setState((prev) => {
            const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
            return {
              ...prev,
              dailyLogs: {
                ...prev.dailyLogs,
                [dateKey]: { ...log, pwLectures: [entry, ...log.pwLectures] },
              },
            };
          });
          notify(`Logged ${durationMin}m ${subject} session.`);
          return { ok: true, message: `Logged ${durationMin}m session in ${subject}.` };
        }
        case 'addScheduledTask': {
          const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'New Task';
          const taskDate =
            typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
              ? args.date
              : dateKey;
          const slot =
            typeof args.slot === 'string' && args.slot.trim() ? args.slot.trim() : 'Anytime';
          const hoursRaw = Number(args.hours);
          const hours = Number.isFinite(hoursRaw) && hoursRaw > 0 ? Math.min(12, hoursRaw) : undefined;
          const task: ScheduledDayTask = {
            id: makeId('task'),
            date: taskDate,
            slot,
            title,
            hours,
            done: false,
            isRest: Boolean(args.isRest),
          };
          setState((prev) => ({
            ...prev,
            scheduledTasks: [task, ...(prev.scheduledTasks ?? [])],
          }));
          notify(`Added task "${title}" for ${taskDate}.`);
          return { ok: true, message: `Added task "${title}".` };
        }
        case 'rescheduleTask': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const taskId = typeof args.taskId === 'string' ? args.taskId : '';
          const toDate =
            typeof args.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.toDate)
              ? args.toDate
              : dateKey;
          const toSlot =
            typeof args.toSlot === 'string' && args.toSlot.trim() ? args.toSlot.trim() : 'Off-Day';
          const target = taskId
            ? (curState.scheduledTasks ?? []).find((t) => t.id === taskId && !t.done)
            : resolveExactTitleMatch(
                (curState.scheduledTasks ?? []).filter((t) => !t.done),
                args.titleMatch
              ).match ?? undefined;
          const movedTitle = target?.title ?? '';
          if (target) {
            setState((prev) => ({
              ...prev,
              scheduledTasks: (prev.scheduledTasks ?? []).map((t) =>
                t.id === target.id ? { ...t, date: toDate, slot: toSlot } : t
              ),
            }));
          }
          notify(movedTitle ? `Moved "${movedTitle}" to ${toDate}.` : 'No matching task found.', movedTitle ? 'success' : 'warning');
          return { ok: Boolean(movedTitle), message: movedTitle ? `Moved "${movedTitle}" to ${toDate}.` : 'Task not found.' };
        }
        case 'rebalanceMissedTasks': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const rawMoves = (Array.isArray(args.moves) ? args.moves : []).filter((m) => {
            if (!m || typeof m !== 'object') return false;
            const taskId = (m as { taskId?: unknown }).taskId;
            return typeof taskId === 'string' &&
              (curState.scheduledTasks ?? []).some((t) => t.id === taskId && !t.done);
          });
          if (rawMoves.length === 0) {
            return { ok: false, message: 'No matching open tasks to rebalance.' };
          }
          setState((prev) => {
            const existing = [...(prev.scheduledTasks ?? [])];
            const splitRemovedIds = new Set<string>();
            const additions: ScheduledDayTask[] = [];

            for (const m of rawMoves) {
              if (!m || typeof m !== 'object') continue;
              const rec = m as {
                taskId?: string;
                title?: string;
                toDate?: string;
                toSlot?: string;
                hours?: number;
                isSplitPart?: boolean;
              };
              const toDate =
                typeof rec.toDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.toDate)
                  ? rec.toDate
                  : dateKey;
              const toSlot =
                typeof rec.toSlot === 'string' && rec.toSlot.trim()
                  ? rec.toSlot.trim()
                  : 'Off-Day';
              if (rec.isSplitPart && rec.taskId) {
                splitRemovedIds.add(rec.taskId);
                additions.push({
                  id: makeId('task'),
                  date: toDate,
                  slot: toSlot,
                  title: rec.title || 'Recovered task',
                  hours: Number(rec.hours) || 1,
                  done: false,
                  isRest: false,
                });
              } else if (rec.taskId) {
                const idx = existing.findIndex((t) => t.id === rec.taskId);
                if (idx >= 0) {
                  existing[idx] = { ...existing[idx], date: toDate, slot: toSlot };
                }
              }
            }
            const remaining = existing.filter((t) => !splitRemovedIds.has(t.id));
            return { ...prev, scheduledTasks: [...additions, ...remaining] };
          });
          notify(`Balanced ${rawMoves.length} task move${rawMoves.length === 1 ? '' : 's'} into your off days.`);
          return { ok: true, message: `Shifted ${rawMoves.length} task move${rawMoves.length === 1 ? '' : 's'} into off days.` };
        }
        case 'completeTask': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const taskId = typeof args.taskId === 'string' ? args.taskId : '';
          const target = taskId
            ? (curState.scheduledTasks ?? []).find((t) => t.id === taskId && !t.done)
            : resolveExactTitleMatch(
                (curState.scheduledTasks ?? []).filter((t) => !t.done),
                args.titleMatch
              ).match ?? undefined;
          const doneTitle = target?.title ?? '';
          if (target) {
            setState((prev) => ({
              ...prev,
              scheduledTasks: (prev.scheduledTasks ?? []).map((t) =>
                t.id === target.id ? { ...t, done: true } : t
              ),
            }));
          }
          notify(doneTitle ? `Completed "${doneTitle}".` : 'No matching task found.', doneTitle ? 'success' : 'warning');
          return { ok: Boolean(doneTitle), message: doneTitle ? `Marked "${doneTitle}" done.` : 'Task not found.' };
        }
        case 'addChapterItem': {
          const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'New Topic';
          const subject = typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : defaultSubject;
          const statusRaw = args.status;
          const status: ChapterStatus =
            statusRaw === 'Done' ||
            statusRaw === 'Needs Practice' ||
            statusRaw === 'Priority Pending' ||
            statusRaw === 'Backlog'
              ? statusRaw
              : 'Priority Pending';
          const classLevel: 11 | 12 = Number(args.classLevel) === 11 ? 11 : 12;
          const item: ChapterItem = {
            id: makeId('ch'),
            subject,
            classLevel,
            title,
            status,
            isBridge: classLevel === 11 ? Boolean(args.isBridge ?? true) : false,
            highRoi: Boolean(args.highRoi),
          };
          setState((prev) => ({ ...prev, chapters: [item, ...prev.chapters] }));
          notify(`Added "${title}" to roadmap.`);
          return { ok: true, message: `Added "${title}" (${subject}).` };
        }
        case 'updateChapterStatus': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const chId = typeof args.chapterId === 'string' ? args.chapterId : '';
          const statusRaw = args.status;
          const nextStatus: ChapterStatus =
            statusRaw === 'Done' ||
            statusRaw === 'Needs Practice' ||
            statusRaw === 'Priority Pending' ||
            statusRaw === 'Backlog'
              ? statusRaw
              : 'Done';
          const target = chId
            ? curState.chapters.find((c) => c.id === chId)
            : resolveExactTitleMatch(curState.chapters, args.titleMatch).match ?? undefined;
          const updatedTitle = target?.title ?? '';
          if (target) {
            setState((prev) => ({
              ...prev,
              chapters: prev.chapters.map((c) =>
                c.id === target.id ? { ...c, status: nextStatus } : c
              ),
            }));
          }
          notify(updatedTitle ? `Updated "${updatedTitle}" to ${nextStatus}.` : 'Chapter not found.', updatedTitle ? 'success' : 'warning');
          return { ok: Boolean(updatedTitle), message: updatedTitle ? `Updated "${updatedTitle}".` : 'Chapter not found.' };
        }
        case 'addGoalItem': {
          const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'New Goal';
          const horizonRaw = args.horizon;
          const horizon: GoalHorizon =
            horizonRaw === 'weekly' || horizonRaw === 'monthly' ? horizonRaw : 'daily';
          const goal: GoalItem = {
            id: makeId('goal'),
            horizon,
            title,
            subject: typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : undefined,
            dueDate:
              typeof args.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate)
                ? args.dueDate
                : undefined,
            targetValue:
              typeof args.targetValue === 'number' && Number.isFinite(args.targetValue) && args.targetValue > 0
                ? args.targetValue
                : undefined,
            unit: typeof args.unit === 'string' && args.unit.trim() ? args.unit.trim() : undefined,
            done: false,
            createdAt: new Date().toISOString(),
          };
          setState((prev) => ({ ...prev, goals: [goal, ...(prev.goals ?? [])] }));
          notify(`Added ${horizon} goal: "${title}".`);
          return { ok: true, message: `Added ${horizon} goal "${title}".` };
        }
        case 'completeGoal': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const goalId = typeof args.goalId === 'string' ? args.goalId : '';
          const target = goalId
            ? (curState.goals ?? []).find((g) => g.id === goalId && !g.done)
            : resolveExactTitleMatch(
                (curState.goals ?? []).filter((g) => !g.done),
                args.titleMatch
              ).match ?? undefined;
          const doneTitle = target?.title ?? '';
          if (target) {
            setState((prev) => ({
              ...prev,
              goals: (prev.goals ?? []).map((g) =>
                g.id === target.id ? { ...g, done: true } : g
              ),
            }));
          }
          notify(doneTitle ? `Completed goal "${doneTitle}".` : 'Goal not found.', doneTitle ? 'success' : 'warning');
          return { ok: Boolean(doneTitle), message: doneTitle ? `Completed goal "${doneTitle}".` : 'Goal not found.' };
        }
        case 'addErrorLogEntry': {
          const entry: ErrorLogEntry = {
            id: makeId('err'),
            date: dateKey,
            subject: typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : defaultSubject,
            chapter: typeof args.chapter === 'string' && args.chapter.trim() ? args.chapter.trim() : 'General',
            summary: typeof args.summary === 'string' && args.summary.trim() ? args.summary.trim() : 'Logged mistake',
            mistakeType:
              typeof args.mistakeType === 'string' && args.mistakeType.trim()
                ? args.mistakeType.trim()
                : defaultMistake,
            takeaway:
              typeof args.takeaway === 'string' && args.takeaway.trim()
                ? args.takeaway.trim()
                : 'Review before next test.',
            status: 'Revisit',
            ...initialReviewSchedule(dateKey),
          };
          setState((prev) => ({ ...prev, errorLog: [entry, ...prev.errorLog] }));
          notify('Added entry to Error Log.');
          return { ok: true, message: 'Added entry to Error Log.' };
        }
        case 'addGrillCard': {
          const card: CustomGrillCard = {
            id: makeId('gr'),
            subject: typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : defaultSubject,
            chapter: typeof args.chapter === 'string' && args.chapter.trim() ? args.chapter.trim() : 'General',
            level: typeof args.level === 'string' && args.level.trim() ? args.level.trim() : defaultLevel,
            question: typeof args.question === 'string' ? args.question.trim() : 'Recall question',
            answer: typeof args.answer === 'string' ? args.answer.trim() : 'Answer',
            formulaCue: typeof args.formulaCue === 'string' && args.formulaCue.trim() ? args.formulaCue.trim() : undefined,
            ...initialReviewSchedule(dateKey),
          };
          setState((prev) => ({
            ...prev,
            customGrillCards: [card, ...prev.customGrillCards],
          }));
          notify('Added flashcard to Grill Me.');
          return { ok: true, message: 'Added flashcard to Grill Me.' };
        }
        case 'generateErrorFlashcards': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const limit = Math.max(1, Math.min(10, Number(args.limit) || 5));
          const openErrs = curState.errorLog.filter((e) => e.status === 'Revisit').slice(0, limit);
          if (openErrs.length === 0) {
            return { ok: false, message: 'No open mistakes to convert.' };
          }
          const created: CustomGrillCard[] = openErrs.map((e) => ({
            id: makeId('gr'),
            subject: e.subject || defaultSubject,
            chapter: e.chapter || 'Review',
            level: defaultLevel,
            question: `Avoid this mistake in ${e.chapter}: ${e.summary}`,
            answer: e.takeaway || 'Verify steps carefully before submitting.',
            formulaCue: e.mistakeType,
            ...initialReviewSchedule(dateKey),
          }));
          setState((prev) => ({
            ...prev,
            customGrillCards: [...created, ...prev.customGrillCards],
          }));
          notify(`Created ${created.length} Grill Me flashcards from open mistakes.`);
          return { ok: true, message: `Created ${created.length} flashcards.` };
        }
        case 'addScheduledTest': {
          const dateStr =
            typeof args.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.scheduledDate)
              ? args.scheduledDate
              : getTodayKey();
          const test: ScheduledTest = {
            id: makeId('test'),
            title: typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'Checkpoint Test',
            type: typeof args.type === 'string' && args.type.trim() ? args.type.trim() : defaultTestType,
            scope: typeof args.scope === 'string' && args.scope.trim() ? args.scope.trim() : 'Selected topics',
            originalDate: dateStr,
            scheduledDate: dateStr,
            rescheduleCount: 0,
            status: 'Upcoming',
          };
          setState((prev) => ({ ...prev, tests: [...prev.tests, test] }));
          notify(`Scheduled "${test.title}" for ${dateStr}.`);
          return { ok: true, message: `Scheduled "${test.title}".` };
        }
        case 'markHabitDone': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const habitId = typeof args.habitId === 'string' ? args.habitId : '';
          const target = habitId
            ? (curState.habits ?? []).find((h) => h.id === habitId)
            : resolveExactTitleMatch(curState.habits ?? [], args.titleMatch).match ?? undefined;
          if (!target) return { ok: false, message: 'Habit not found.' };
          setState((prev) => ({
            ...prev,
            habitLogs: {
              ...(prev.habitLogs ?? {}),
              [dateKey]: { ...(prev.habitLogs?.[dateKey] ?? {}), [target.id]: 'done' },
            },
          }));
          notify(`Marked habit "${target.label}" done.`);
          return { ok: true, message: `Marked habit "${target.label}" done.` };
        }
        case 'addRechargeDate': {
          const d =
            typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
              ? args.date
              : getTodayKey();
          setState((prev) => ({
            ...prev,
            rechargeDates: Array.from(new Set([...(prev.rechargeDates ?? []), d])).sort(),
          }));
          notify(`Protected ${d} as an off/recharge day.`);
          return { ok: true, message: `Added off day ${d}.` };
        }
        case 'removeRechargeDate': {
          const d = typeof args.date === 'string' ? args.date : '';
          setState((prev) => ({
            ...prev,
            rechargeDates: (prev.rechargeDates ?? []).filter((x) => x !== d),
          }));
          notify(`Removed ${d} from off days.`, 'info');
          return { ok: true, message: `Removed off day ${d}.` };
        }
        case 'setMvdMode': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const enabled = Boolean(args.enabled);
          setState((prev) => {
            const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
            return {
              ...prev,
              dailyLogs: {
                ...prev.dailyLogs,
                [dateKey]: { ...log, mvdActive: enabled },
              },
            };
          });
          notify(enabled ? 'MVD mode turned on.' : 'Returned to your daily plan.', 'info');
          return { ok: true, message: enabled ? 'MVD mode enabled.' : 'MVD mode disabled.' };
        }
        case 'logTechMinutes': {
          const minutes = Math.max(0, Math.round(Number(args.minutes) || 0));
          const exact = args.mode === 'set';
          setState((prev) => {
            const log = getOrCreateDailyLog(prev.dailyLogs, dateKey);
            const nextVal = exact ? minutes : Math.max(0, log.techMinutesUsed + minutes);
            return {
              ...prev,
              dailyLogs: {
                ...prev.dailyLogs,
                [dateKey]: {
                  ...log,
                  techMinutesUsed: nextVal,
                  trackerMinutes: {
                    ...(log.trackerMinutes ?? {}),
                    tech: nextVal,
                  },
                },
              },
            };
          });
          notify('Updated daily Tech & AI time.');
          return { ok: true, message: 'Updated daily Tech & AI time.' };
        }
        case 'startFocusTimer': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const blocks = getExecutionBlocks(curState.settings);
          const slot =
            typeof args.slot === 'string' && args.slot.trim()
              ? args.slot.trim()
              : blocks.find((b) => !b.isRecovery)?.id || 'block1';
          startTimer(slot);
          notify(`Focus timer started (${slot}).`);
          return { ok: true, message: `Started timer (${slot}).` };
        }
        case 'pauseFocusTimer': {
          if (!opts?.skipUndo) captureHeliumUndo();
          pauseTimer();
          notify('Focus timer paused.', 'info');
          return { ok: true, message: 'Paused focus timer.' };
        }
        case 'navigateToTab': {
          const raw = String(args.tab || 'overview');
          const valid: NavTab[] = ['overview', 'today', 'syllabus', 'tests', 'grill', 'ai', 'customize'];
          const tab = valid.includes(raw as NavTab) ? (raw as NavTab) : 'overview';
          setActiveTab(tab);
          return { ok: true, message: `Opened ${tab}.` };
        }
        case 'setAppTheme': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const theme = normalizeThemeId(args.theme);
          setState((prev) => ({
            ...prev,
            settings: {
              ...prev.settings,
              theme,
              ...(!isDarkTheme(theme) ? { lastLightTheme: theme } : {}),
            },
          }));
          notify(`Switched theme to ${getThemeMeta(theme).name}.`, 'info');
          return { ok: true, message: `Switched theme to ${theme}.` };
        }
        case 'setDepthMode': {
          if (!opts?.skipUndo) captureHeliumUndo();
          const raw = String(args.depth || 'sculpted');
          const depth: DepthMode =
            raw === 'immersive' || raw === 'flat' ? raw : 'sculpted';
          saveDepthMode(depth);
          notify(`3D depth set to ${depth}.`, 'info');
          return { ok: true, message: `3D depth set to ${depth}.` };
        }
        default:
          return { ok: false, message: `Unknown action: ${String(action.name)}` };
      }
    },
    [selectedDate, showToast, captureHeliumUndo, startTimer, pauseTimer, setActiveTab, setTheme]
  );

  const applyProposedAction = useCallback(
    (
      action: AiProposedAction,
      opts?: {
        skipUndo?: boolean;
        silent?: boolean;
        auto?: boolean;
        source?: 'built-in-assistant' | 'linked-ai-mcp';
      }
    ): { ok: boolean; message: string } => {
      const guarded = guardAiAction(action.name, action.args);
      if (!guarded.ok) {
        if (!opts?.silent) showToast(guarded.error || 'Disallowed AI action.', 'warning');
        recordAiActionAudit({
          at: new Date().toISOString(),
          name: String(action.name),
          summary: String(action.summary || '').slice(0, 200),
          ok: false,
          auto: Boolean(opts?.auto),
          source: opts?.source ?? 'built-in-assistant',
        });
        return { ok: false, message: guarded.error || 'Disallowed AI action.' };
      }
      if (opts?.auto && !isAutoApplySafe(action.name)) {
        return { ok: false, message: 'Held for your review (high-impact action).' };
      }
      const result = applyProposedActionInner(
        { ...action, args: guarded.args },
        opts
      );
      recordAiActionAudit({
        at: new Date().toISOString(),
        name: action.name,
        summary: String(action.summary || '').slice(0, 200),
        ok: result.ok,
        auto: Boolean(opts?.auto),
        source: opts?.source ?? 'built-in-assistant',
      });
      return result;
    },
    [applyProposedActionInner, showToast]
  );

  const applyProposedActionsBatch = useCallback(
    (
      actions: AiProposedAction[],
      opts?: { autoApply?: boolean; source?: 'built-in-assistant' | 'linked-ai-mcp' }
    ): {
      applied: number;
      failed: number;
      heldForReview: number;
      appliedIds: string[];
      failedIds: string[];
      results: Array<{ id: string; ok: boolean; message: string }>;
    } => {
      if (actions.length === 0) {
        return { applied: 0, failed: 0, heldForReview: 0, appliedIds: [], failedIds: [], results: [] };
      }
      captureHeliumUndo();
      let applied = 0;
      let failed = 0;
      let heldForReview = 0;
      const appliedIds: string[] = [];
      const failedIds: string[] = [];
      const results: Array<{ id: string; ok: boolean; message: string }> = [];
      for (const act of actions) {
        if (opts?.autoApply && !isAutoApplySafe(act.name)) {
          // Auto-apply never executes high-impact/destructive actions.
          heldForReview += 1;
          results.push({ id: act.id, ok: false, message: 'Held for your review.' });
          continue;
        }
        const res = applyProposedAction(act, {
          skipUndo: true,
          silent: true,
          auto: Boolean(opts?.autoApply),
          source: opts?.source,
        });
        results.push({ id: act.id, ok: res.ok, message: res.message });
        if (res.ok) {
          applied += 1;
          appliedIds.push(act.id);
        } else {
          failed += 1;
          failedIds.push(act.id);
        }
      }
      if (applied > 0) {
        showToast(
          `${opts?.source === 'linked-ai-mcp' ? 'Approved linked-AI proposal' : 'Personal Assistant'} applied ${applied} action${applied === 1 ? '' : 's'} — Undo available anytime.${
            heldForReview > 0
              ? ` ${heldForReview} high-impact action${heldForReview === 1 ? '' : 's'} held for your review.`
              : ''
          }`,
          'success'
        );
      } else if (heldForReview > 0) {
        showToast(
          `${heldForReview} high-impact action${heldForReview === 1 ? '' : 's'} held for your review — nothing was auto-applied.`,
          'info'
        );
      }
      return { applied, failed, heldForReview, appliedIds, failedIds, results };
    },
    [captureHeliumUndo, applyProposedAction, showToast]
  );

  const addGoal = useCallback(
    (entry: Omit<GoalItem, 'id' | 'createdAt'>) => {
      const cleanTitle = entry.title.trim();
      if (!cleanTitle) return;
      const item: GoalItem = {
        ...entry,
        title: cleanTitle,
        id: makeId('goal'),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({ ...prev, goals: [item, ...(prev.goals ?? [])] }));
      showToast(`Added ${entry.horizon} goal.`, 'success');
    },
    [showToast]
  );

  const addGoalsBatch = useCallback(
    (entries: Array<Omit<GoalItem, 'id' | 'createdAt'>>) => {
      const valid = entries.filter((e) => e.title && e.title.trim().length > 0);
      if (valid.length === 0) return;
      const now = new Date().toISOString();
      const created: GoalItem[] = valid.map((entry, idx) => ({
        ...entry,
        title: entry.title.trim(),
        id: `${makeId('goal')}-${idx}`,
        createdAt: now,
      }));
      setState((prev) => ({ ...prev, goals: [...created, ...(prev.goals ?? [])] }));
    },
    []
  );

  const toggleGoal = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      goals: (prev.goals ?? []).map((g) => (g.id === id ? { ...g, done: !g.done } : g)),
    }));
  }, []);

  const updateGoal = useCallback((id: string, partial: Partial<GoalItem>) => {
    setState((prev) => ({
      ...prev,
      goals: (prev.goals ?? []).map((g) => (g.id === id ? { ...g, ...partial } : g)),
    }));
  }, []);

  const deleteGoal = useCallback(
    (id: string) => {
      const removed = (latestStateRef.current.goals ?? []).find((g) => g.id === id);
      setState((prev) => ({
        ...prev,
        goals: (prev.goals ?? []).filter((g) => g.id !== id),
      }));
      if (removed) {
        showToast(`Removed goal "${removed.title}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              const cur = prev.goals ?? [];
              if (cur.some((g) => g.id === removed.id)) return prev;
              return { ...prev, goals: [removed, ...cur] };
            });
          },
        });
      }
    },
    [showToast]
  );

  const addChaptersBatch = useCallback((entries: Array<Omit<ChapterItem, 'id'>>) => {
    const valid = entries.filter((e) => e.title && e.title.trim().length > 0);
    if (valid.length === 0) return;
    const created: ChapterItem[] = valid.map((entry, idx) => ({
      ...entry,
      title: entry.title.trim(),
      isBridge: entry.classLevel === 11 ? Boolean(entry.isBridge) : false,
      id: `${makeId('item')}-${idx}`,
    }));
    setState((prev) => {
      const existingSubjects = new Set(prev.settings.workspace.subjects.map((s) => s.toLowerCase()));
      const extraSubjects: string[] = [];
      for (const ch of created) {
        const s = ch.subject.trim();
        if (s && !existingSubjects.has(s.toLowerCase())) {
          existingSubjects.add(s.toLowerCase());
          extraSubjects.push(s);
        }
      }
      return {
        ...prev,
        settings:
          extraSubjects.length > 0
            ? {
                ...prev.settings,
                workspace: {
                  ...prev.settings.workspace,
                  subjects: [...prev.settings.workspace.subjects, ...extraSubjects],
                },
              }
            : prev.settings,
        chapters: [...created, ...prev.chapters],
      };
    });
  }, []);

  const addTestsBatch = useCallback(
    (entries: Array<Omit<ScheduledTest, 'id' | 'originalDate' | 'rescheduleCount'>>) => {
      const valid = entries.filter((e) => e.title && e.title.trim().length > 0);
      if (valid.length === 0) return;
      const created: ScheduledTest[] = valid.map((entry, idx) => ({
        ...entry,
        title: entry.title.trim(),
        id: `${makeId('test')}-${idx}`,
        originalDate: entry.scheduledDate,
        rescheduleCount: 0,
      }));
      setState((prev) => ({ ...prev, tests: [...prev.tests, ...created] }));
    },
    []
  );

  const setLastCatchUp = useCallback((snapshot: CatchUpSnapshot | undefined) => {
    setState((prev) => ({ ...prev, lastCatchUp: snapshot }));
  }, []);

  const stepChapterUnit = useCallback((id: string, delta: number) => {
    setState((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch) => {
        if (ch.id !== id) return ch;
        const total = Math.max(1, ch.totalUnits ?? 1);
        const cur = Math.max(0, ch.completedUnits ?? (ch.status === 'Done' ? total : 0));
        const next = Math.max(0, Math.min(total, cur + delta));
        const nextStatus: ChapterStatus =
          next >= total ? 'Done' : ch.status === 'Done' ? 'Needs Practice' : ch.status;
        return {
          ...ch,
          totalUnits: ch.totalUnits ?? total,
          completedUnits: next,
          status: nextStatus,
        };
      }),
    }));
  }, []);

  const setPlanMeta = useCallback((meta: PlanMeta | undefined) => {
    setState((prev) => ({ ...prev, planMeta: meta }));
  }, []);

  const setBudgetPlan = useCallback((budget: BudgetPlan | undefined) => {
    setState((prev) => ({ ...prev, budgetPlan: budget }));
  }, []);

  const toggleRechargeDate = useCallback(
    (dateKey: string) => {
      let added = false;
      setState((prev) => {
        const cur = prev.rechargeDates ?? [];
        if (cur.includes(dateKey)) {
          added = false;
          return { ...prev, rechargeDates: cur.filter((d) => d !== dateKey) };
        }
        added = true;
        return { ...prev, rechargeDates: [...cur, dateKey].sort() };
      });
      showToast(
        added ? 'Marked as protected recharge day.' : 'Returned to regular study day.',
        'info'
      );
    },
    [showToast]
  );

  const addRechargeDatesBatch = useCallback((dates: string[]) => {
    const valid = dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    if (valid.length === 0) return;
    setState((prev) => ({
      ...prev,
      rechargeDates: Array.from(new Set([...(prev.rechargeDates ?? []), ...valid])).sort(),
    }));
  }, []);

  const addHabit = useCallback(
    (label: string, detail?: string) => {
      const clean = label.trim();
      if (!clean) return;
      const item: HabitDef = {
        id: makeId('hab'),
        label: clean.slice(0, 60),
        detail: detail?.trim() ? detail.trim().slice(0, 100) : undefined,
      };
      setState((prev) => ({ ...prev, habits: [...(prev.habits ?? []), item] }));
      showToast('Habit added.', 'success');
    },
    [showToast]
  );

  const addHabitsBatch = useCallback(
    (entries: Array<{ label: string; detail?: string }>) => {
      const valid = entries.filter((e) => e.label && e.label.trim().length > 0);
      if (valid.length === 0) return;
      setState((prev) => {
        const cur = prev.habits ?? [];
        const existing = new Set(cur.map((h) => h.label.toLowerCase()));
        const added: HabitDef[] = [];
        valid.forEach((e, idx) => {
          const clean = e.label.trim().slice(0, 60);
          if (!existing.has(clean.toLowerCase())) {
            existing.add(clean.toLowerCase());
            added.push({
              id: `${makeId('hab')}-${idx}`,
              label: clean,
              detail: e.detail?.trim() ? e.detail.trim().slice(0, 100) : undefined,
            });
          }
        });
        return { ...prev, habits: [...cur, ...added] };
      });
    },
    []
  );

  const updateHabit = useCallback(
    (id: string, patch: { label?: string; detail?: string }) => {
      setState((prev) => ({
        ...prev,
        habits: (prev.habits ?? []).map((h) => {
          if (h.id !== id) return h;
          const nextLabel =
            typeof patch.label === 'string' && patch.label.trim()
              ? patch.label.trim().slice(0, 60)
              : h.label;
          const nextDetail =
            patch.detail !== undefined
              ? patch.detail.trim()
                ? patch.detail.trim().slice(0, 100)
                : undefined
              : h.detail;
          return { ...h, label: nextLabel, detail: nextDetail };
        }),
      }));
      showToast('Habit updated.', 'success');
    },
    [showToast]
  );

  const moveHabit = useCallback((id: string, direction: 'left' | 'right') => {
    setState((prev) => {
      const list = [...(prev.habits ?? [])];
      const idx = list.findIndex((h) => h.id === id);
      if (idx === -1) return prev;
      const target = direction === 'left' ? idx - 1 : idx + 1;
      if (target < 0 || target >= list.length) return prev;
      const [moved] = list.splice(idx, 1);
      list.splice(target, 0, moved);
      return { ...prev, habits: list };
    });
  }, []);

  const deleteHabit = useCallback(
    (id: string) => {
      let removed: HabitDef | undefined;
      let removedIndex = -1;
      setState((prev) => {
        const list = prev.habits ?? [];
        removedIndex = list.findIndex((h) => h.id === id);
        if (removedIndex === -1) return prev;
        removed = list[removedIndex];
        return {
          ...prev,
          habits: list.filter((h) => h.id !== id),
        };
      });
      if (removed) {
        const snap = removed;
        const idx = removedIndex;
        showToast(`Removed habit "${snap.label}".`, 'info', {
          label: 'Undo',
          onClick: () => {
            setState((prev) => {
              const list = [...(prev.habits ?? [])];
              if (list.some((h) => h.id === snap.id)) return prev;
              list.splice(Math.min(Math.max(0, idx), list.length), 0, snap);
              return { ...prev, habits: list };
            });
          },
        });
      }
    },
    [showToast]
  );

  const setMonthNote = useCallback((monthKey: string, patch: Partial<MonthNote>) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) return;
    setState((prev) => {
      const cur = prev.monthNotes?.[monthKey] ?? {};
      return {
        ...prev,
        monthNotes: {
          ...(prev.monthNotes ?? {}),
          [monthKey]: {
            ...cur,
            ...patch,
          },
        },
      };
    });
  }, []);

  const cycleHabitMark = useCallback((dateKey: string, habitId: string) => {
    // Habits are earned on the day, never pre-marked for a future date.
    if (dateKey > getTodayKey()) return;
    setState((prev) => {
      const allLogs = prev.habitLogs ?? {};
      const dayMap = { ...(allLogs[dateKey] ?? {}) };
      const cur = dayMap[habitId];
      if (!cur) dayMap[habitId] = 'done';
      else if (cur === 'done') dayMap[habitId] = 'miss';
      else if (cur === 'miss') dayMap[habitId] = 'rest';
      else delete dayMap[habitId];
      return {
        ...prev,
        habitLogs: {
          ...allLogs,
          [dateKey]: dayMap,
        },
      };
    });
  }, []);

  const setHabitMark = useCallback(
    (dateKey: string, habitId: string, mark: HabitMark | undefined) => {
      if (dateKey > getTodayKey()) return;
      setState((prev) => {
        const allLogs = prev.habitLogs ?? {};
        const dayMap = { ...(allLogs[dateKey] ?? {}) };
        if (mark) dayMap[habitId] = mark;
        else delete dayMap[habitId];
        return {
          ...prev,
          habitLogs: {
            ...allLogs,
            [dateKey]: dayMap,
          },
        };
      });
    },
    []
  );

  const addWeeklyPlan = useCallback(
    (entry: Omit<WeeklyPlanItem, 'id'>) => {
      const clean = entry.label.trim();
      if (!clean) return;
      setState((prev) => ({
        ...prev,
        weeklyPlans: [...(prev.weeklyPlans ?? []), { ...entry, label: clean, id: makeId('wk') }],
      }));
      showToast('Week added to roadmap.', 'success');
    },
    [showToast]
  );

  const addWeeklyPlansBatch = useCallback((entries: Array<Omit<WeeklyPlanItem, 'id'>>) => {
    const valid = entries.filter((e) => e.label && e.label.trim().length > 0);
    if (valid.length === 0) return;
    const created: WeeklyPlanItem[] = valid.map((e, idx) => ({
      ...e,
      label: e.label.trim(),
      id: `${makeId('wk')}-${idx}`,
    }));
    setState((prev) => ({
      ...prev,
      weeklyPlans: [...(prev.weeklyPlans ?? []), ...created],
    }));
  }, []);

  const toggleWeeklyPlan = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      weeklyPlans: (prev.weeklyPlans ?? []).map((w) =>
        w.id === id ? { ...w, done: !w.done } : w
      ),
    }));
  }, []);

  const deleteWeeklyPlan = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      weeklyPlans: (prev.weeklyPlans ?? []).filter((w) => w.id !== id),
    }));
  }, []);

  const addScheduledTask = useCallback(
    (entry: Omit<ScheduledDayTask, 'id'>) => {
      const clean = entry.title.trim();
      if (!clean) return;
      setState((prev) => ({
        ...prev,
        scheduledTasks: [
          ...(prev.scheduledTasks ?? []),
          { ...entry, title: clean, id: makeId('tsk') },
        ],
      }));
      showToast('Sprint task scheduled.', 'success');
    },
    [showToast]
  );

  const addScheduledTasksBatch = useCallback(
    (entries: Array<Omit<ScheduledDayTask, 'id'>>) => {
      const valid = entries.filter(
        (e) => e.title && e.title.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(e.date)
      );
      if (valid.length === 0) return;
      const created: ScheduledDayTask[] = valid.map((e, idx) => ({
        ...e,
        title: e.title.trim(),
        id: `${makeId('tsk')}-${idx}`,
      }));
      setState((prev) => ({
        ...prev,
        scheduledTasks: [...(prev.scheduledTasks ?? []), ...created],
      }));
    },
    []
  );

  const toggleScheduledTask = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      scheduledTasks: (prev.scheduledTasks ?? []).map((t) =>
        t.id === id ? { ...t, done: !t.done } : t
      ),
    }));
  }, []);

  const deleteScheduledTask = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      scheduledTasks: (prev.scheduledTasks ?? []).filter((t) => t.id !== id),
    }));
  }, []);

  const importJsonState = useCallback(
    (rawText: string): { ok: boolean; error?: string } => {
      try {
        if (rawText.length > MAX_IMPORT_BYTES) {
          return {
            ok: false,
            error: 'Backup file is too large (maximum 10 MB).',
          };
        }
        const parsed = stripSecretFields(stripDangerousKeys(JSON.parse(rawText)));
        const validation = validateBackupCandidate(parsed, STATE_VERSION);
        if (!validation.ok || !isValidState(parsed)) {
          return {
            ok: false,
            error:
              validation.error ||
              'Invalid backup file. Expected a Productive Registry JSON export.',
          };
        }
        prepareWorkspaceReplacement('Workspace replaced by backup restore.');
        setState(normalizeState(parsed));
        setSelectedDateRaw(getTodayKey());
        setSundayPreviewOverride(null);
        setTimer(null);
        setFocusModeOpen(false);
        showToast('Backup restored successfully.', 'success');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Could not parse JSON file.' };
      }
    },
    [showToast, prepareWorkspaceReplacement]
  );

  const markBackupExported = useCallback(() => {
    setState((prev) => ({ ...prev, lastBackupAt: new Date().toISOString() }));
  }, []);

  const mergeMonthlyArchive = useCallback(
    (archive: MonthlyArchiveFile) => {
      // Partial workspace replacement: old undo/proposals must not apply
      // against restored month data. Saving stays blocked if the stored
      // workspace was corrupt/future — merge alone must not overwrite it.
      clearAssistantUndo();
      try {
        const store = loadAgentAccessStore();
        if (store.proposals.some((p) => p.status === 'pending')) {
          saveAgentAccessStore(
            cancelPendingProposals(store, 'Monthly archive restored.')
          );
        }
      } catch {
        // Approval revalidation remains the backstop.
      }
      const prefix = `${archive.monthKey}-`;
      setState((prev) => {
        // Daily logs: swap only dates belonging to archive month
        const nextDailyLogs: Record<string, DailyLog> = {};
        for (const [k, v] of Object.entries(prev.dailyLogs || {})) {
          if (!k.startsWith(prefix)) nextDailyLogs[k] = v;
        }
        for (const [k, v] of Object.entries(archive.dailyLogs || {})) {
          if (k.startsWith(prefix) && v) nextDailyLogs[k] = v;
        }

        // Scheduled tasks for this month
        const otherTasks = (prev.scheduledTasks || []).filter(
          (t) => !t.date?.startsWith(prefix)
        );
        const nextScheduledTasks = [...otherTasks, ...(archive.scheduledTasks || [])];

        // Tests scoped to this month
        const archiveTestIds = new Set((archive.tests || []).map((t) => t.id));
        const otherTests = (prev.tests || []).filter(
          (t) =>
            !archiveTestIds.has(t.id) &&
            !t.scheduledDate?.startsWith(prefix) &&
            !t.originalDate?.startsWith(prefix)
        );
        const nextTests = [...otherTests, ...(archive.tests || [])];

        // Error/review log entries for this month
        const otherErrors = (prev.errorLog || []).filter(
          (e) => !e.date?.startsWith(prefix)
        );
        const nextErrorLog = [...(archive.errorLog || []), ...otherErrors];

        // Recharge dates for this month
        const otherRecharge = (prev.rechargeDates || []).filter(
          (d) => !d.startsWith(prefix)
        );
        const nextRechargeDates = Array.from(
          new Set([...otherRecharge, ...(archive.rechargeDates || [])])
        ).sort();

        // Habit definitions (add missing ones without deleting current ones)
        const existingHabitIds = new Set((prev.habits || []).map((h) => h.id));
        const addedHabits = (archive.habits || []).filter(
          (h) => !existingHabitIds.has(h.id)
        );
        const nextHabits = [...(prev.habits || []), ...addedHabits];

        // Habit logs for this month
        const nextHabitLogs: Record<string, Record<string, HabitMark>> = {};
        for (const [k, v] of Object.entries(prev.habitLogs || {})) {
          if (!k.startsWith(prefix)) nextHabitLogs[k] = v;
        }
        for (const [k, v] of Object.entries(archive.habitLogs || {})) {
          if (k.startsWith(prefix) && v) nextHabitLogs[k] = v;
        }

        // Weekly plans overlapping this month
        const archiveWeekIds = new Set((archive.weeklyPlans || []).map((w) => w.id));
        const otherWeeks = (prev.weeklyPlans || []).filter(
          (w) =>
            !archiveWeekIds.has(w.id) &&
            !w.startDate?.startsWith(prefix) &&
            !w.endDate?.startsWith(prefix)
        );
        const nextWeeklyPlans = [...otherWeeks, ...(archive.weeklyPlans || [])];

        // Goals scoped to this month
        const archiveGoalIds = new Set((archive.goals || []).map((g) => g.id));
        const otherGoals = (prev.goals || []).filter((g) => !archiveGoalIds.has(g.id));
        const nextGoals = [...(archive.goals || []), ...otherGoals];

        return normalizeState({
          ...prev,
          dailyLogs: nextDailyLogs,
          scheduledTasks: nextScheduledTasks,
          tests: nextTests,
          errorLog: nextErrorLog,
          rechargeDates: nextRechargeDates,
          habits: nextHabits,
          habitLogs: nextHabitLogs,
          monthNotes: archive.monthNote
            ? {
                ...(prev.monthNotes ?? {}),
                [archive.monthKey]: archive.monthNote,
              }
            : prev.monthNotes,
          weeklyPlans: nextWeeklyPlans,
          goals: nextGoals,
          planMeta: archive.planMeta ?? prev.planMeta,
          budgetPlan: archive.budgetPlan ?? prev.budgetPlan,
        });
      });
      showToast(`Restored ${archive.label} from private monthly file.`, 'success');
    },
    [showToast, clearAssistantUndo]
  );

  const resetAllData = useCallback(() => {
    prepareWorkspaceReplacement('Workspace reset.');
    const fresh = createDefaultState();
    setState(fresh);
    setSelectedDateRaw(getTodayKey());
    setSundayPreviewOverride(null);
    setTimer(null);
    setFocusModeOpen(false);
    setQuickLogOpen(false);
    setPlanImportOpen(false);
    showToast('Workspace reset to defaults.', 'info');
  }, [showToast, prepareWorkspaceReplacement]);

  // Memoized so a provider re-render that changes nothing in the value
  // does not re-render every consumer. Deps must list every field below
  // (all are state, stable setters, or useCallback/useMemo results).
  const value = useMemo<StudyContextValue>(
    () => ({
      state,
      activeTab,
      setActiveTab,
      selectedDate,
      setSelectedDate,
      sundayPreviewOverride,
      setSundayPreviewOverride,
      quickLogOpen,
      setQuickLogOpen,
      quickLogMode,
      openQuickLog,
      planImportOpen,
      setPlanImportOpen,
      focusModeOpen,
      focusModeKind,
      openFocusMode,
      closeFocusMode,
      activeLog,
      toast,
      showToast,
      dismissToast,
      storageWarning,
      timer,
      startTimer,
      pauseTimer,
      resetTimer,
      saveTimerToBlock,
      updateSettings,
      updateWorkspace,
      updateFeatures,
      updateNavLabels,
      updateStatusLabels,
      updateBlockTrack,
      updateBlockConfig,
      setTheme,
      toggleTheme,
      applyBlueprint,
      updateBlock,
      addExecutionBlock,
      updateExecutionBlock,
      deleteExecutionBlock,
      moveExecutionBlock,
      toggleMvdMode,
      toggleMvdCheck,
      updateMvdTask,
      toggleSundayCheck,
      adjustTechMinutes,
      addBudgetTracker,
      updateBudgetTracker,
      deleteBudgetTracker,
      moveBudgetTracker,
      adjustTrackerMinutes,
      addExtraStudyMinutes,
      addPwLecture,
      togglePwLectureCheck,
      deletePwLecture,
      addChapter,
      updateChapter,
      setChapterStatus,
      startChapterTimeBox,
      clearChapterTimeBox,
      deleteChapter,
      togglePhase3Milestone,
      addPhase3Milestone,
      deletePhase3Milestone,
      addTest,
      updateTest,
      rescheduleTest,
      deleteTest,
      addErrorLog,
      updateErrorLog,
      reviewErrorLog,
      deleteErrorLog,
      updatePhaseCard,
      resetPhaseCards,
      updateExamCard,
      resetExamCards,
      addGrillCard,
      updateGrillCard,
      reviewGrillCard,
      deleteGrillCard,
      addYouTubeSource,
      updateYouTubeSource,
      toggleYouTubeWatched,
      deleteYouTubeSource,
      applyProposedAction,
      applyProposedActionsBatch,
      undoLastHeliumRun,
      canUndoHelium,
      addGoal,
      addGoalsBatch,
      toggleGoal,
      updateGoal,
      deleteGoal,
      addChaptersBatch,
      addTestsBatch,
      setLastCatchUp,
      stepChapterUnit,
      setPlanMeta,
      setBudgetPlan,
      toggleRechargeDate,
      addRechargeDatesBatch,
      addHabit,
      addHabitsBatch,
      updateHabit,
      moveHabit,
      deleteHabit,
      cycleHabitMark,
      setHabitMark,
      setMonthNote,
      addWeeklyPlan,
      addWeeklyPlansBatch,
      toggleWeeklyPlan,
      deleteWeeklyPlan,
      addScheduledTask,
      addScheduledTasksBatch,
      toggleScheduledTask,
      deleteScheduledTask,
      importJsonState,
      markBackupExported,
      mergeMonthlyArchive,
      resetAllData,
    }),
    [
    state, activeTab, setActiveTab, selectedDate, setSelectedDate, sundayPreviewOverride,
    setSundayPreviewOverride, quickLogOpen, setQuickLogOpen, quickLogMode, openQuickLog,
    planImportOpen, setPlanImportOpen, focusModeOpen, focusModeKind, openFocusMode, closeFocusMode,
    activeLog, toast, showToast, dismissToast, storageWarning, timer, startTimer, pauseTimer,
    resetTimer, saveTimerToBlock, updateSettings, updateWorkspace, updateFeatures, updateNavLabels,
    updateStatusLabels, updateBlockTrack, updateBlockConfig, setTheme, toggleTheme, applyBlueprint,
    updateBlock, addExecutionBlock, updateExecutionBlock, deleteExecutionBlock, moveExecutionBlock,
    toggleMvdMode, toggleMvdCheck, updateMvdTask, toggleSundayCheck, adjustTechMinutes,
    addBudgetTracker, updateBudgetTracker, deleteBudgetTracker, moveBudgetTracker,
    adjustTrackerMinutes, addExtraStudyMinutes, addPwLecture, togglePwLectureCheck,
    deletePwLecture, addChapter, updateChapter, setChapterStatus, startChapterTimeBox,
    clearChapterTimeBox, deleteChapter, togglePhase3Milestone, addPhase3Milestone,
    deletePhase3Milestone, addTest, updateTest, rescheduleTest, deleteTest, addErrorLog,
    updateErrorLog, reviewErrorLog, deleteErrorLog, updatePhaseCard, resetPhaseCards,
    updateExamCard, resetExamCards, addGrillCard, updateGrillCard, reviewGrillCard,
    deleteGrillCard, addYouTubeSource, updateYouTubeSource, toggleYouTubeWatched,
    deleteYouTubeSource, applyProposedAction, applyProposedActionsBatch, undoLastHeliumRun,
    canUndoHelium, addGoal, addGoalsBatch, toggleGoal, updateGoal, deleteGoal, addChaptersBatch,
    addTestsBatch, setLastCatchUp, stepChapterUnit, setPlanMeta, setBudgetPlan, toggleRechargeDate,
    addRechargeDatesBatch, addHabit, addHabitsBatch, updateHabit, moveHabit, deleteHabit,
    cycleHabitMark, setHabitMark, setMonthNote, addWeeklyPlan, addWeeklyPlansBatch,
    toggleWeeklyPlan, deleteWeeklyPlan, addScheduledTask, addScheduledTasksBatch,
    toggleScheduledTask, deleteScheduledTask, importJsonState, markBackupExported,
    mergeMonthlyArchive, resetAllData
    ]
  );

  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>;
}

export function useStudy() {
  const ctx = useContext(StudyContext);
  if (!ctx) {
    throw new Error('useStudy must be used inside StudyProvider');
  }
  return ctx;
}

/**
 * Live elapsed seconds for the active timer, ticking locally in the
 * calling component only. The provider deliberately does not tick:
 * a per-second context update used to re-render every useStudy()
 * consumer in the app. Only components that display the running
 * clock (TopBar/Sidebar, Focus Mode, Today) should call this.
 *
 * Value semantics match the old provider computation exactly:
 * accumulatedSec plus whole seconds since startedAtMs while running,
 * accumulatedSec when paused, 0 with no timer. Pause/resume/save are
 * still computed from Date.now() in the provider handlers, so the
 * displayed second can lag the wall clock by <1s (interval phase)
 * but logged minutes never depend on this hook.
 */
export function useTimerElapsedSec(): number {
  const { timer } = useStudy();
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const running = Boolean(timer?.running);
  const startedAtMs = timer?.startedAtMs ?? null;

  useEffect(() => {
    if (!running) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, startedAtMs]);

  if (!timer) return 0;
  if (timer.running && timer.startedAtMs !== null) {
    return (
      timer.accumulatedSec +
      Math.max(0, Math.floor((nowTick - timer.startedAtMs) / 1000))
    );
  }
  return timer.accumulatedSec;
}
