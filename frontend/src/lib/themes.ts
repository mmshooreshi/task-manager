export type ThemeMode = 'dark' | 'light';

export type ThemeId =
  | 'github-dark'
  | 'tokyo-night'
  | 'catppuccin-mocha'
  | 'nord'
  | 'one-dark'
  | 'gruvbox-dark'
  | 'rose-pine'
  | 'catppuccin-latte'
  | 'solarized-light'
  | 'rose-pine-dawn'
  | 'github-light'
  | 'tokyo-day';

export interface ThemePalette {
  canvas: string;       // Root app background (#0d1117)
  chrome: string;       // Header / bottom nav / inset inputs (#101214)
  surface: string;      // Cards / modals / drawers (#161a1d)
  elevated: string;     // Subtle elevated surface / skeletons (#1e2328)
  hover: string;        // Hover state / active tab (#22272b)
  border: string;       // Subtle borders / dividers (#22272b)
  borderStrong: string; // Input / focus borders (#2d343b)
  fg: string;           // Primary text (#f8fafc)
  fgSecondary: string;  // Secondary text (#cbd5e1)
  fgMuted: string;      // Muted text (#94a3b8)
  fgSubtle: string;     // Subtle / placeholder text (#64748b)
  accent: string;       // Primary accent color (500 stop)
  accentHover: string;  // Slightly deeper/punchier hover accent (600 stop)
}

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  subtitle: string;
  mode: ThemeMode;
  badge?: string;
  palette: ThemePalette;
}

export const THEMES: ThemeDefinition[] = [
  // -------- Eye-Friendly Dark VS Code Themes --------
  {
    id: 'github-dark',
    name: 'GitHub Dark',
    subtitle: 'Crisp obsidian contrast · Default',
    mode: 'dark',
    palette: {
      canvas: '#0d1117',
      chrome: '#101214',
      surface: '#161a1d',
      elevated: '#1e2328',
      hover: '#22272b',
      border: '#22272b',
      borderStrong: '#2d343b',
      fg: '#f1f5f9',
      fgSecondary: '#cbd5e1',
      fgMuted: '#94a3b8',
      fgSubtle: '#64748b',
      accent: '#4472ee',
      accentHover: '#3459d6',
    },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    subtitle: 'Calm twilight indigo · Low eye strain',
    mode: 'dark',
    badge: 'VS Code',
    palette: {
      canvas: '#1a1b26',
      chrome: '#16161e',
      surface: '#24283b',
      elevated: '#292e42',
      hover: '#2f3549',
      border: '#2c324a',
      borderStrong: '#3b4261',
      fg: '#c0caf5',
      fgSecondary: '#a9b1d6',
      fgMuted: '#7aa2f7',
      fgSubtle: '#565f89',
      accent: '#7aa2f7',
      accentHover: '#5d88e6',
    },
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    subtitle: 'Soothing pastel lavender dark',
    mode: 'dark',
    badge: 'VS Code',
    palette: {
      canvas: '#1e1e2e',
      chrome: '#181825',
      surface: '#252538',
      elevated: '#313244',
      hover: '#36384d',
      border: '#313244',
      borderStrong: '#45475a',
      fg: '#cdd6f4',
      fgSecondary: '#bac2de',
      fgMuted: '#a6adc8',
      fgSubtle: '#6c7086',
      accent: '#89b4fa',
      accentHover: '#74a2ec',
    },
  },
  {
    id: 'nord',
    name: 'Nord Arctic',
    subtitle: 'Matte glacier slate · Soft frost',
    mode: 'dark',
    badge: 'VS Code',
    palette: {
      canvas: '#242933',
      chrome: '#1f242d',
      surface: '#2e3440',
      elevated: '#3b4252',
      hover: '#434c5e',
      border: '#3b4252',
      borderStrong: '#4c566a',
      fg: '#eceff4',
      fgSecondary: '#d8dee9',
      fgMuted: '#9aa7bd',
      fgSubtle: '#6c7a93',
      accent: '#88c0d0',
      accentHover: '#6eb0c4',
    },
  },
  {
    id: 'one-dark',
    name: 'One Dark Pro',
    subtitle: 'Balanced editor slate · Sky blue',
    mode: 'dark',
    badge: 'VS Code',
    palette: {
      canvas: '#21252b',
      chrome: '#1b1f23',
      surface: '#282c34',
      elevated: '#2f343f',
      hover: '#353b45',
      border: '#333842',
      borderStrong: '#424854',
      fg: '#e6ebf5',
      fgSecondary: '#abb2bf',
      fgMuted: '#8b93a3',
      fgSubtle: '#636b78',
      accent: '#61afef',
      accentHover: '#4899dc',
    },
  },
  {
    id: 'gruvbox-dark',
    name: 'Gruvbox Warm',
    subtitle: 'Minimal blue light · Warm sepia amber',
    mode: 'dark',
    badge: 'Eye Care',
    palette: {
      canvas: '#1d2021',
      chrome: '#17191a',
      surface: '#282828',
      elevated: '#32302f',
      hover: '#3c3836',
      border: '#3c3836',
      borderStrong: '#504945',
      fg: '#ebdbb2',
      fgSecondary: '#d5c4a1',
      fgMuted: '#bdae93',
      fgSubtle: '#928374',
      accent: '#d79921',
      accentHover: '#b87f14',
    },
  },
  {
    id: 'rose-pine',
    name: 'Rosé Pine Moon',
    subtitle: 'Velvet twilight · Muted iris',
    mode: 'dark',
    badge: 'VS Code',
    palette: {
      canvas: '#232136',
      chrome: '#1d1b2e',
      surface: '#2a273f',
      elevated: '#34304d',
      hover: '#393552',
      border: '#393552',
      borderStrong: '#4d486e',
      fg: '#e0def4',
      fgSecondary: '#c5c1df',
      fgMuted: '#908caa',
      fgSubtle: '#6e6a86',
      accent: '#c4a7e7',
      accentHover: '#aa89d6',
    },
  },

  // -------- Eye-Friendly Light VS Code Themes --------
  {
    id: 'catppuccin-latte',
    name: 'Catppuccin Latte',
    subtitle: 'Soft studio cream · Gentle contrast',
    mode: 'light',
    badge: 'VS Code',
    palette: {
      canvas: '#eff1f5',
      chrome: '#e6e9ef',
      surface: '#ffffff',
      elevated: '#e6e9ef',
      hover: '#dce0e8',
      border: '#d6dae4',
      borderStrong: '#bcc0cc',
      fg: '#2c3042',
      fgSecondary: '#4c4f69',
      fgMuted: '#5c5f77',
      fgSubtle: '#7c7f93',
      accent: '#1e66f5',
      accentHover: '#1754d1',
    },
  },
  {
    id: 'solarized-light',
    name: 'Solarized Light',
    subtitle: 'Warm parchment · Built for all-day focus',
    mode: 'light',
    badge: 'Eye Care',
    palette: {
      canvas: '#fdf6e3',
      chrome: '#eee8d5',
      surface: '#fffcf2',
      elevated: '#f3ecd8',
      hover: '#e6dfc8',
      border: '#dfd6bc',
      borderStrong: '#c9bf9f',
      fg: '#2e3e44',
      fgSecondary: '#495b62',
      fgMuted: '#657b83',
      fgSubtle: '#839496',
      accent: '#268bd2',
      accentHover: '#1b72b0',
    },
  },
  {
    id: 'rose-pine-dawn',
    name: 'Rosé Pine Dawn',
    subtitle: 'Warm sunlit linen · Deep pine',
    mode: 'light',
    badge: 'VS Code',
    palette: {
      canvas: '#faf4ed',
      chrome: '#f2e9e1',
      surface: '#fffaf3',
      elevated: '#f2e9e1',
      hover: '#eadfd5',
      border: '#e4d8cd',
      borderStrong: '#cfc0b3',
      fg: '#3e3859',
      fgSecondary: '#575279',
      fgMuted: '#797593',
      fgSubtle: '#9893a5',
      accent: '#286983',
      accentHover: '#1f5368',
    },
  },
  {
    id: 'github-light',
    name: 'GitHub Light',
    subtitle: 'Clean daylight workspace',
    mode: 'light',
    palette: {
      canvas: '#f4f6f8',
      chrome: '#eaeef2',
      surface: '#ffffff',
      elevated: '#eaeef2',
      hover: '#dfe4ea',
      border: '#d8dee4',
      borderStrong: '#bec7d1',
      fg: '#1f2328',
      fgSecondary: '#32383f',
      fgMuted: '#59636e',
      fgSubtle: '#6e7781',
      accent: '#0969da',
      accentHover: '#0550ae',
    },
  },
  {
    id: 'tokyo-day',
    name: 'Tokyo Light',
    subtitle: 'Cool crisp paper · Cobalt blue',
    mode: 'light',
    badge: 'VS Code',
    palette: {
      canvas: '#e6e7ed',
      chrome: '#dcdde5',
      surface: '#f5f6fa',
      elevated: '#e2e4ec',
      hover: '#d5d8e4',
      border: '#cfd3e0',
      borderStrong: '#b5bacd',
      fg: '#24293b',
      fgSecondary: '#343b58',
      fgMuted: '#565a6e',
      fgSubtle: '#737891',
      accent: '#2e7de9',
      accentHover: '#1f64c7',
    },
  },
];

export const DEFAULT_DARK_THEME: ThemeId = 'github-dark';
export const DEFAULT_LIGHT_THEME: ThemeId = 'solarized-light';
export const THEME_STORAGE_KEY = 'wandos_theme';
export const LAST_DARK_KEY = 'wandos_theme_last_dark';
export const LAST_LIGHT_KEY = 'wandos_theme_last_light';

export function getThemeById(id?: string | null): ThemeDefinition {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbStr([r, g, b]: [number, number, number]): string {
  return `${r} ${g} ${b}`;
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function buildAccentRamp(accentHex: string, hoverHex: string, mode: ThemeMode): Record<string, string> {
  const base = hexToRgbTuple(accentHex);
  const hover = hexToRgbTuple(hoverHex);
  const white: [number, number, number] = [255, 255, 255];
  const deepInk: [number, number, number] = mode === 'dark' ? [12, 16, 28] : [20, 28, 46];
  return {
    50: rgbStr(mixRgb(base, white, 0.90)),
    100: rgbStr(mixRgb(base, white, 0.78)),
    200: rgbStr(mixRgb(base, white, 0.58)),
    300: rgbStr(mixRgb(base, white, 0.36)),
    400: rgbStr(mixRgb(base, white, 0.16)),
    500: rgbStr(base),
    600: rgbStr(hover),
    700: rgbStr(mixRgb(hover, deepInk, 0.22)),
    800: rgbStr(mixRgb(hover, deepInk, 0.42)),
    900: rgbStr(mixRgb(hover, deepInk, 0.62)),
    950: rgbStr(mixRgb(hover, deepInk, 0.78)),
  };
}

export function readStoredThemeId(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && THEMES.some((t) => t.id === saved)) {
      return saved as ThemeId;
    }
  } catch {
    // ignore storage failures
  }
  return DEFAULT_DARK_THEME;
}

export function applyThemeToDocument(themeId: ThemeId): ThemeDefinition {
  const theme = getThemeById(themeId);
  const root = document.documentElement;
  const p = theme.palette;

  root.dataset.theme = theme.id;
  root.dataset.mode = theme.mode;
  root.classList.toggle('dark', theme.mode === 'dark');
  root.style.colorScheme = theme.mode;

  const setVar = (name: string, hex: string) => {
    root.style.setProperty(name, rgbStr(hexToRgbTuple(hex)));
  };

  setVar('--th-canvas', p.canvas);
  setVar('--th-chrome', p.chrome);
  setVar('--th-surface', p.surface);
  setVar('--th-elevated', p.elevated);
  setVar('--th-hover', p.hover);
  setVar('--th-border', p.border);
  setVar('--th-border-strong', p.borderStrong);
  setVar('--th-fg', p.fg);
  setVar('--th-fg-secondary', p.fgSecondary);
  setVar('--th-fg-muted', p.fgMuted);
  setVar('--th-fg-subtle', p.fgSubtle);

  const ramp = buildAccentRamp(p.accent, p.accentHover, theme.mode);
  Object.entries(ramp).forEach(([stop, val]) => {
    root.style.setProperty(`--th-accent-${stop}`, val);
  });

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', p.chrome);

  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme.id);
    if (theme.mode === 'dark') {
      localStorage.setItem(LAST_DARK_KEY, theme.id);
    } else {
      localStorage.setItem(LAST_LIGHT_KEY, theme.id);
    }
  } catch {
    // ignore storage errors
  }

  return theme;
}

export function getOppositeModeTheme(currentId: ThemeId): ThemeId {
  const current = getThemeById(currentId);
  const targetMode: ThemeMode = current.mode === 'dark' ? 'light' : 'dark';
  try {
    const key = targetMode === 'dark' ? LAST_DARK_KEY : LAST_LIGHT_KEY;
    const saved = localStorage.getItem(key);
    if (saved && THEMES.some((t) => t.id === saved && t.mode === targetMode)) {
      return saved as ThemeId;
    }
  } catch {
    // ignore
  }
  return targetMode === 'dark' ? DEFAULT_DARK_THEME : DEFAULT_LIGHT_THEME;
}
