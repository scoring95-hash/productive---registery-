const PROFILE_USAGE_KEY = 'productive_registry_profile_usage_v1';
const QUICK_START_DISMISSED_KEY = 'productive_registry_quick_start_dismissed_v1';
const MAX_PROFILE_ID_LENGTH = 80;
const MAX_PROFILE_USAGE_ENTRIES = 20;
const MAX_PROFILE_USAGE_COUNT = 10_000;

export const DEFAULT_POPULAR_PROFILE_IDS = [
  'jee-prep',
  'school-middle',
  'skilled-worker',
] as const;

function cleanProfileId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  if (
    !id ||
    id.length > MAX_PROFILE_ID_LENGTH ||
    id === '__proto__' ||
    id === 'constructor' ||
    id === 'prototype'
  ) {
    return null;
  }
  return id;
}

function cleanUsageCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.min(MAX_PROFILE_USAGE_COUNT, Math.floor(value));
}

function pruneProfileUsage(
  usage: Record<string, number>
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(usage)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_PROFILE_USAGE_ENTRIES)
  );
}

export function getProfileUsage(): Record<string, number> {
  try {
    const raw = localStorage.getItem(PROFILE_USAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed)) {
      const id = cleanProfileId(key);
      const count = cleanUsageCount(val);
      if (id && count !== null) clean[id] = Math.max(clean[id] || 0, count);
    }
    return pruneProfileUsage(clean);
  } catch {
    return {};
  }
}

export function recordProfileUsage(profileId: string): Record<string, number> {
  const usage = getProfileUsage();
  const id = cleanProfileId(profileId);
  if (!id) return usage;
  const next = pruneProfileUsage({
    ...usage,
    [id]: Math.min(MAX_PROFILE_USAGE_COUNT, (usage[id] || 0) + 1),
  });
  try {
    localStorage.setItem(PROFILE_USAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues for optional preferences.
  }
  return next;
}

export function getQuickProfileIds(availableIds: string[], limit = 3): string[] {
  const safeLimit = Number.isFinite(limit)
    ? Math.max(0, Math.floor(limit))
    : 3;
  if (safeLimit === 0) return [];

  const available: string[] = [];
  for (const value of availableIds) {
    const id = cleanProfileId(value);
    if (id && !available.includes(id)) available.push(id);
  }
  const validSet = new Set(available);
  const usage = getProfileUsage();
  const usedSorted = Object.entries(usage)
    .filter(([id]) => validSet.has(id))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id]) => id);

  const result: string[] = [];
  for (const id of [
    ...usedSorted,
    ...DEFAULT_POPULAR_PROFILE_IDS,
    ...available,
  ]) {
    if (result.length >= safeLimit) break;
    if (validSet.has(id) && !result.includes(id)) result.push(id);
  }
  return result;
}

export function isQuickStartDismissed(): boolean {
  try {
    return localStorage.getItem(QUICK_START_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setQuickStartDismissed(dismissed: boolean): void {
  try {
    if (dismissed) localStorage.setItem(QUICK_START_DISMISSED_KEY, '1');
    else localStorage.removeItem(QUICK_START_DISMISSED_KEY);
  } catch {
    // Storage can be unavailable; still notify mounted views so the
    // current session reflects the user's onboarding choice.
  }
  try {
    window.dispatchEvent(new Event('pr-quick-start-updated'));
  } catch {
    // Ignore non-browser/test environments without window events.
  }
}
