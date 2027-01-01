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
    | 'main · monochrome'
    | 'light · warm ivory'
    | 'dark · obsidian gold'
    | 'light · espresso linen'
    | 'dark · midnight slate'
    | 'dark · forest velvet';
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
    mode: 'main · monochrome',
    description: 'Gallery pearl, crisp alabaster surfaces, smoked obsidian, and brushed bronze.',
    swatches: ['#F3F3F1', '#141417', '#9E7432'],
    themeColor: '#F3F3F1',
    isLuxury: true,
    preview: {
      canvas: '#F3F3F1',
      surface: '#FFFFFF',
      border: '#E4E2DD',
      ink: '#121215',
      muted: '#66656C',
      primary: '#16161A',
      accent: '#9E7432',
      hero: '#252320',
      heroEnd: '#101012',
      heroInk: '#FAF8F5',
      ambient: 'rgba(158, 116, 50, 0.08)',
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
    name: 'Espresso Linen',
    mode: 'light · espresso linen',
    description: 'Warm sandstone travertine, chalk linen cards, walnut espresso, and burnished cognac.',
    swatches: ['#F3EFEA', '#3D281A', '#9A5D28'],
    themeColor: '#F3EFEA',
    isLuxury: true,
    preview: {
      canvas: '#F3EFEA',
      surface: '#FCFBF8',
      border: '#DDD4C8',
      ink: '#1D1712',
      muted: '#6E6155',
      primary: '#3D281A',
      accent: '#9A5D28',
      hero: '#4B3222',
      heroEnd: '#23160E',
      heroInk: '#FAF6F0',
      ambient: 'rgba(154, 93, 40, 0.11)',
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
    name: 'Midnight Slate',
    mode: 'dark · midnight slate',
    description: 'Deep executive navy slate finished with polished platinum ice and soft champagne.',
    swatches: ['#0B1018', '#C9D8F0', '#D8B67A'],
    themeColor: '#0B1018',
    isLuxury: true,
    preview: {
      canvas: '#0B1018',
      surface: '#121926',
      border: '#253046',
      ink: '#EFF3F9',
      muted: '#8493AA',
      primary: '#C9D8F0',
      accent: '#D8B67A',
      hero: '#1D2E4C',
      heroEnd: '#0D1524',
      heroInk: '#F4F7FC',
      ambient: 'rgba(201, 216, 240, 0.1)',
    },
  },
  {
    id: 'lime',
    name: 'Forest Velvet',
    mode: 'dark · forest velvet',
    description: 'Heritage racing green balanced with warm parchment cream and satin antique brass.',
    swatches: ['#0A110E', '#D8BA74', '#193226'],
    themeColor: '#0A110E',
    isLuxury: true,
    preview: {
      canvas: '#0A110E',
      surface: '#111B16',
      border: '#24372E',
      ink: '#F1F0E8',
      muted: '#829183',
      primary: '#D8BA74',
      accent: '#7CB89A',
      hero: '#1B3629',
      heroEnd: '#0B1812',
      heroInk: '#F4F2E8',
      ambient: 'rgba(216, 186, 116, 0.1)',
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
  return id === 'night' || id === 'magenta' || id === 'lime';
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
