export type ThemeId = 'calm' | 'paper' | 'night' | 'cyan' | 'magenta' | 'lime';

export interface ThemePreviewPalette {
  canvas: string;
  surface: string;
  border: string;
  ink: string;
  muted: string;
  primary: string;
  accent: string;
  hero: string;
  heroEnd: string;
  heroInk: string;
  ambient: string;
}

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  mode:
    | 'main · alabaster slate'
    | 'light · warm ivory'
    | 'dark · obsidian gold'
    | 'light · porcelain sky'
    | 'light · cashmere rose'
    | 'light · eucalyptus stone';
  description: string;
  swatches: [string, string, string]; // canvas, primary, accent
  themeColor: string;
  preview: ThemePreviewPalette;
  isLuxury?: boolean;
  isSoftAura?: boolean;
  isDefault?: boolean;
}

export const MAIN_THEME_IDS: ThemeId[] = ['calm', 'night'];

export const THEMES: ThemeMeta[] = [
  {
    id: 'calm',
    name: 'Minimal Studio',
    mode: 'main · alabaster slate',
    description: 'Sunlit alabaster, deep midnight slate, crisp porcelain surfaces, and brushed champagne gold.',
    swatches: ['#F6F4F0', '#1B2A41', '#9B732B'],
    themeColor: '#F6F4F0',
    isLuxury: true,
    preview: {
      canvas: '#F6F4F0',
      surface: '#FFFFFF',
      border: '#E6E1D8',
      ink: '#131A26',
      muted: '#666B73',
      primary: '#1B2A41',
      accent: '#9B732B',
      hero: '#273852',
      heroEnd: '#0E1725',
      heroInk: '#FAF8F3',
      ambient: 'rgba(155, 115, 43, 0.09)',
    },
    isDefault: true,
  },
  {
    id: 'paper',
    name: 'Warm Ivory',
    mode: 'light · warm ivory',
    description: 'Cotton-rag alabaster paired with deep Oxford sapphire and antique champagne gold.',
    swatches: ['#F8F3EC', '#1B3B82', '#A87214'],
    themeColor: '#F8F3EC',
    isLuxury: true,
    preview: {
      canvas: '#F8F3EC',
      surface: '#FFFEFA',
      border: '#E7DDD0',
      ink: '#151C2B',
      muted: '#666056',
      primary: '#1B3B82',
      accent: '#A87214',
      hero: '#22479B',
      heroEnd: '#12295E',
      heroInk: '#FFFEFA',
      ambient: 'rgba(168, 114, 20, 0.11)',
    },
  },
  {
    id: 'cyan',
    name: 'Porcelain Sky',
    mode: 'light · porcelain sky',
    description: 'Airy porcelain pearl, deep Atlantic navy, and whisper-soft champagne bronze.',
    swatches: ['#F4F7FA', '#16426E', '#9E7432'],
    themeColor: '#F4F7FA',
    isLuxury: true,
    preview: {
      canvas: '#F4F7FA',
      surface: '#FFFFFF',
      border: '#DCE4EC',
      ink: '#101926',
      muted: '#5C6B7D',
      primary: '#16426E',
      accent: '#9E7432',
      hero: '#1B4D7E',
      heroEnd: '#0F2D4D',
      heroInk: '#F7FAFD',
      ambient: 'rgba(22, 66, 110, 0.06)',
    },
  },
  {
    id: 'night',
    name: 'Obsidian Gold',
    mode: 'dark · obsidian gold',
    description: 'Velvet charcoal graphite lit by satin champagne gold for quiet late-night focus.',
    swatches: ['#0B0B0E', '#E2BD75', '#24201A'],
    themeColor: '#0B0B0E',
    isLuxury: true,
    preview: {
      canvas: '#0B0B0E',
      surface: '#141418',
      border: '#26252B',
      ink: '#F5F2EB',
      muted: '#9A968E',
      primary: '#E2BD75',
      accent: '#C9A156',
      hero: '#282218',
      heroEnd: '#13110D',
      heroInk: '#FAF5E8',
      ambient: 'rgba(226, 189, 117, 0.13)',
    },
  },
  {
    id: 'magenta',
    name: 'Cashmere Rose',
    mode: 'light · cashmere rose',
    description: 'Warm alabaster silk paired with velvet Bordeaux and brushed antique gold.',
    swatches: ['#F7F4F4', '#6E2C42', '#9B7432'],
    themeColor: '#F7F4F4',
    isLuxury: true,
    preview: {
      canvas: '#F7F4F4',
      surface: '#FFFFFF',
      border: '#E6DCDF',
      ink: '#1E171B',
      muted: '#6E6167',
      primary: '#6E2C42',
      accent: '#9B7432',
      hero: '#7A3249',
      heroEnd: '#4A1B2B',
      heroInk: '#FCF7F8',
      ambient: 'rgba(110, 44, 66, 0.06)',
    },
  },
  {
    id: 'lime',
    name: 'Eucalyptus Stone',
    mode: 'light · eucalyptus stone',
    description: 'Serene limestone neutral balanced with deep cypress and warm brushed brass.',
    swatches: ['#F2F4F2', '#1E4638', '#9A7228'],
    themeColor: '#F2F4F2',
    isLuxury: true,
    preview: {
      canvas: '#F2F4F2',
      surface: '#FFFFFF',
      border: '#D9E0DC',
      ink: '#141E1A',
      muted: '#5A6862',
      primary: '#1E4638',
      accent: '#9A7228',
      hero: '#245443',
      heroEnd: '#122D24',
      heroInk: '#F6F9F7',
      ambient: 'rgba(30, 70, 56, 0.06)',
    },
  },
];

export function normalizeThemeId(value: unknown): ThemeId {
  if (value === 'dark') return 'night';
  if (value === 'light') return 'paper';
  if (value === 'harbor') return 'cyan';
  if (value === 'parchment') return 'magenta';
  if (value === 'sage') return 'lime';
  if (
    value === 'calm' ||
    value === 'paper' ||
    value === 'night' ||
    value === 'cyan' ||
    value === 'magenta' ||
    value === 'lime'
  ) {
    return value;
  }
  return 'calm';
}

export function isDarkTheme(id: ThemeId): boolean {
  return id === 'night';
}

export function getThemeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}

export type SurfaceFinish = 'porcelain' | 'hairline' | 'frosted';

export const SURFACE_FINISH_KEY = 'productive_registry_finish_v1';

export const SURFACE_FINISHES: Array<{
  id: SurfaceFinish;
  label: string;
  hint: string;
}> = [
  { id: 'porcelain', label: 'Porcelain', hint: 'Soft layered depth' },
  { id: 'hairline', label: 'Hairline', hint: 'Ultra-flat crisp lines' },
  { id: 'frosted', label: 'Frosted', hint: 'Translucent glass feel' },
];

export function loadSurfaceFinish(): SurfaceFinish {
  try {
    const raw = localStorage.getItem(SURFACE_FINISH_KEY);
    if (raw === 'hairline' || raw === 'frosted' || raw === 'porcelain') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'porcelain';
}

export function applySurfaceFinish(finish: SurfaceFinish): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-finish', finish);
  }
}

export function saveSurfaceFinish(finish: SurfaceFinish): void {
  try {
    localStorage.setItem(SURFACE_FINISH_KEY, finish);
  } catch {
    // Ignore storage errors
  }
  applySurfaceFinish(finish);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pr-finish-updated'));
  }
}

export type DepthMode = 'sculpted' | 'immersive' | 'flat';

export const DEPTH_MODE_KEY = 'productive_registry_depth_v1';

export const DEPTH_MODES: Array<{
  id: DepthMode;
  label: string;
  hint: string;
}> = [
  { id: 'sculpted', label: 'Sculpted', hint: 'Refined tactile 3D elevation & key depth' },
  { id: 'immersive', label: 'Immersive 3D', hint: 'Interactive perspective tilt & orbital depth' },
  { id: 'flat', label: 'Flat', hint: 'Minimal static elevation with zero tilt' },
];

export function loadDepthMode(): DepthMode {
  try {
    const raw = localStorage.getItem(DEPTH_MODE_KEY);
    if (raw === 'sculpted' || raw === 'immersive' || raw === 'flat') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'sculpted';
}

export function applyDepthMode(mode: DepthMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-depth', mode);
  }
}

export function saveDepthMode(mode: DepthMode): void {
  try {
    localStorage.setItem(DEPTH_MODE_KEY, mode);
  } catch {
    // Ignore storage errors
  }
  applyDepthMode(mode);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pr-depth-updated'));
  }
}
