import { useEffect, useSyncExternalStore } from 'react';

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
export function useTheme(themeMode = 'system') {
  const systemTheme = useSyncExternalStore(
    subscribeToSystemTheme,
    getSystemTheme,
    () => 'light'
  );
  const theme = themeMode === 'system' ? systemTheme : themeMode;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-transition');
    root.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  return { theme };
}
