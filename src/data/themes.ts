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
    | 'dark · obsidian gold'
    | 'light · gallery pearl'
    | 'light · ivory atelier'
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

export const MAIN_THEME_IDS: ThemeId[] = ['night', 'calm'];

export const THEMES: ThemeMeta[] = [
  {
    id: 'night',
    name: 'Obsidian & Champagne',
    mode: 'dark · obsidian gold',
    description: 'Smoked architectural slate, satin champagne gold, and hairline depth for effortless focus.',
    swatches: ['#0A0B0D', '#DFBE7A', '#262118'],
    themeColor: '#0A0B0D',
    isLuxury: true,
    isDefault: true,
    preview: {
      canvas: '#0A0B0D',
      surface: '#111317',
      border: '#242830',
      ink: '#F4F1EA',
      muted: '#969187',
      primary: '#DFBE7A',
      accent: '#C9A156',
      hero: '#241E15',
      heroEnd: '#100F0C',
      heroInk: '#FAF5E8',
      ambient: 'rgba(223, 190, 122, 0.16)',
    },
  },
  {
    id: 'calm',
    name: 'Gallery Pearl',
    mode: 'light · gallery pearl',
    description: 'Warm gallery alabaster, porcelain surfaces, smoked obsidian ink, and brushed bronze.',
    swatches: ['#F4F3EF', '#17181C', '#9C722F'],
    themeColor: '#F4F3EF',
    isLuxury: true,
    preview: {
      canvas: '#F4F3EF',
      surface: '#FFFFFF',
      border: '#E2DFD7',
      ink: '#151518',
      muted: '#62605A',
      primary: '#17181C',
      accent: '#9C722F',
      hero: '#23211D',
      heroEnd: '#101012',
      heroInk: '#FAF8F4',
      ambient: 'rgba(156, 114, 47, 0.1)',
    },
  },
  {
    id: 'paper',
    name: 'Ivory Atelier',
    mode: 'light · ivory atelier',
    description: 'Cotton-rag vellum paired with deep Oxford sapphire and warm antique gold.',
    swatches: ['#F7F2EA', '#1C3D86', '#A87214'],
    themeColor: '#F7F2EA',
    isLuxury: true,
    preview: {
      canvas: '#F7F2EA',
      surface: '#FFFEFA',
      border: '#E4DACB',
      ink: '#151C2B',
      muted: '#635C52',
      primary: '#1C3D86',
      accent: '#A87214',
      hero: '#22479B',
      heroEnd: '#112554',
      heroInk: '#FFFEFA',
      ambient: 'rgba(168, 114, 20, 0.12)',
    },
  },
  {
    id: 'cyan',
    name: 'Espresso Travertine',
    mode: 'light · espresso linen',
    description: 'Sandstone travertine, chalk linen panels, walnut espresso, and burnished cognac.',
    swatches: ['#F2EDE6', '#3B2618', '#9A5D28'],
    themeColor: '#F2EDE6',
    isLuxury: true,
    preview: {
      canvas: '#F2EDE6',
      surface: '#FCFBF8',
      border: '#DBD1C4',
      ink: '#1D1712',
      muted: '#695C50',
      primary: '#3B2618',
      accent: '#9A5D28',
      hero: '#4B3222',
      heroEnd: '#22150D',
      heroInk: '#FAF6F0',
      ambient: 'rgba(154, 93, 40, 0.12)',
    },
  },
  {
    id: 'magenta',
    name: 'Midnight Slate',
    mode: 'dark · midnight slate',
    description: 'Executive deep navy slate with polished platinum ice and soft champagne highlights.',
    swatches: ['#0A0F17', '#CBD9F0', '#D8B67A'],
    themeColor: '#0A0F17',
    isLuxury: true,
    preview: {
      canvas: '#0A0F17',
      surface: '#111926',
      border: '#243046',
      ink: '#EFF3F9',
      muted: '#8E9DB5',
      primary: '#CBD9F0',
      accent: '#D8B67A',
      hero: '#1D2E4C',
      heroEnd: '#0D1524',
      heroInk: '#F4F7FC',
      ambient: 'rgba(203, 217, 240, 0.11)',
    },
  },
  {
    id: 'lime',
    name: 'Forest Velvet',
    mode: 'dark · forest velvet',
    description: 'Heritage racing green layered with warm parchment ivory and satin antique brass.',
    swatches: ['#09110D', '#DFBE7A', '#183024'],
    themeColor: '#09110D',
    isLuxury: true,
    preview: {
      canvas: '#09110D',
      surface: '#101B16',
      border: '#23362C',
      ink: '#F2F0E8',
      muted: '#8E9D90',
      primary: '#DFBE7A',
      accent: '#7BB89B',
      hero: '#1B3629',
      heroEnd: '#0B1812',
      heroInk: '#F4F2E8',
      ambient: 'rgba(223, 190, 122, 0.11)',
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
  return 'night';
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
  { id: 'porcelain', label: 'Sculpted', hint: 'Balanced depth & sheen' },
  { id: 'hairline', label: 'Architectural', hint: 'Crisp flat hairlines' },
  { id: 'frosted', label: 'Smoked Glass', hint: 'Translucent layered blur' },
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
