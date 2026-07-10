import { useEffect, useState } from 'react';

// Theme state: `themeMode` is the user's choice ('light' | 'dark' | 'system'),
// `theme` is the resolved value actually applied ('light' | 'dark').
// The resolved theme toggles the `dark` class on <html>, which drives both
// the --mila-* CSS variables and Tailwind's dark: variants.
export function useTheme() {
  const [themeMode, setThemeMode] = useState(() => localStorage.getItem('theme_mode') || 'system');

  const [theme, setTheme] = useState(() => {
    if (themeMode === 'system') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return themeMode;
  });

  useEffect(() => {
    if (themeMode === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      setTheme(mq.matches ? 'dark' : 'light');
      const handler = (e) => setTheme(e.matches ? 'dark' : 'light');
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    } else {
      setTheme(themeMode);
    }
  }, [themeMode]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-transition');
    root.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('theme_mode', themeMode);
  }, [theme, themeMode]);

  return { theme, setTheme, themeMode, setThemeMode };
}
