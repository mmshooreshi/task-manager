import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  ThemeDefinition,
  ThemeId,
  ThemeMode,
  applyThemeToDocument,
  getOppositeModeTheme,
  getThemeById,
  readStoredThemeId,
} from '../lib/themes';

interface ThemeContextValue {
  themeId: ThemeId;
  theme: ThemeDefinition;
  mode: ThemeMode;
  setTheme: (id: ThemeId) => void;
  toggleLightDark: () => ThemeDefinition;
}

const Ctx = createContext<ThemeContextValue | null>(null);

// Apply stored theme immediately at module load so first paint has zero flicker.
const INITIAL_THEME = readStoredThemeId();
applyThemeToDocument(INITIAL_THEME);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeId, setThemeId] = useState<ThemeId>(INITIAL_THEME);

  useEffect(() => {
    applyThemeToDocument(themeId);
  }, [themeId]);

  const setTheme = useCallback((id: ThemeId) => {
    applyThemeToDocument(id);
    setThemeId(id);
  }, []);

  const toggleLightDark = useCallback(() => {
    const nextId = getOppositeModeTheme(themeId);
    const nextTheme = applyThemeToDocument(nextId);
    setThemeId(nextId);
    return nextTheme;
  }, [themeId]);

  const theme = getThemeById(themeId);

  return (
    <Ctx.Provider value={{ themeId, theme, mode: theme.mode, setTheme, toggleLightDark }}>
      {children}
    </Ctx.Provider>
  );
};

export function useTheme() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTheme outside ThemeProvider');
  return ctx;
}
