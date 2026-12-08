import { useEffect, useRef, useSyncExternalStore } from 'react';

const mediaQuery = '(prefers-color-scheme: dark)';

const getSystemTheme = () => (
  typeof window !== 'undefined' && window.matchMedia(mediaQuery).matches ? 'dark' : 'light'
);

const subscribeToSystemTheme = (notify: any) => {
  if (typeof window === 'undefined') return () => {};
  const query = window.matchMedia(mediaQuery);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};

// `themeMode` is the user's choice ('light' | 'dark' | 'system'). The system
// preference is an external browser value, so subscribe to it instead of
// updating React state from an effect.
export function useTheme(themeMode = 'system', { persist = false } = {}) {
  const systemTheme = useSyncExternalStore(
    subscribeToSystemTheme,
    getSystemTheme,
    () => 'light'
  );
  const theme = themeMode === 'system' ? systemTheme : themeMode;

  const applied = useRef(false);
  useEffect(() => {
    const root = document.documentElement;
    // Fade only when the theme changes while the app is open, not on first load.
    if (applied.current) root.classList.add('theme-transition');
    applied.current = true;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme !== 'dark');
  }, [theme]);

  // index.html reads this before first paint.
  useEffect(() => {
    if (!persist) return;
    try { localStorage.setItem('milaboard-theme-mode', themeMode); } catch { /* storage can be blocked */ }
  }, [themeMode, persist]);

  return { theme };
}
