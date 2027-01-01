const PROFILE_USAGE_KEY = 'productive_registry_profile_usage_v1';
const QUICK_START_DISMISSED_KEY = 'productive_registry_quick_start_dismissed_v1';

export const DEFAULT_POPULAR_PROFILE_IDS = [
  'school-middle',
  'college-higher',
  'personal-goals',
] as const;

export function getProfileUsage(): Record<string, number> {
  try {
    const raw = localStorage.getItem(PROFILE_USAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        clean[key] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function recordProfileUsage(profileId: string): Record<string, number> {
  const usage = getProfileUsage();
  const next = { ...usage, [profileId]: (usage[profileId] || 0) + 1 };
  try {
    localStorage.setItem(PROFILE_USAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues for optional preferences.
  }
  return next;
}

export function getQuickProfileIds(availableIds: string[], limit = 3): string[] {
  const validSet = new Set(availableIds);
  const usage = getProfileUsage();
  const usedSorted = Object.entries(usage)
    .filter(([id]) => validSet.has(id))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);

  const result: string[] = [];
  for (const id of usedSorted) {
    if (result.length >= limit) break;
    if (!result.includes(id)) result.push(id);
  }
  for (const fallback of DEFAULT_POPULAR_PROFILE_IDS) {
    if (result.length >= limit) break;
    if (validSet.has(fallback) && !result.includes(fallback)) {
      result.push(fallback);
    }
  }
  for (const id of availableIds) {
    if (result.length >= limit) break;
    if (!result.includes(id)) result.push(id);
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
    window.dispatchEvent(new Event('pr-quick-start-updated'));
  } catch {
    // Ignore storage issues.
  }
}
