import { useEffect } from 'react';
import { usePreferences } from './preferences.ts';
import { useThemeState } from './themeState.ts';

const KEY = 'cvf.theme';

function remembered(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** The theme to paint: "system" follows the device. */
export function resolveTheme(choice: string | null | undefined, prefersDark: boolean): 'light' | 'dark' {
  if (choice === 'light' || choice === 'dark') return choice;
  return prefersDark ? 'dark' : 'light';
}

/**
 * Paints the chosen theme on the page. The last choice is also kept in this browser so the next visit
 * starts in the right theme before the server's answer arrives.
 */
export function ThemeApplier() {
  const choice = usePreferences().theme;
  useEffect(() => {
    const effective = choice ?? remembered() ?? 'system';
    const query = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    const apply = () => {
      const resolved = resolveTheme(effective, query?.matches ?? false);
      document.documentElement.dataset.theme = resolved;
      useThemeState.setState({ effective: resolved });
    };
    apply();
    if (choice) {
      try {
        window.localStorage.setItem(KEY, choice);
      } catch {
        // not remembered locally; the server copy still applies
      }
    }
    query?.addEventListener?.('change', apply);
    return () => query?.removeEventListener?.('change', apply);
  }, [choice]);
  return null;
}
