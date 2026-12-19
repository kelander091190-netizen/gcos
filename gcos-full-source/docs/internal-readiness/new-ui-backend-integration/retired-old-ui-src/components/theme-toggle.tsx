'use client';

import { useEffect, useState } from 'react';
import { IconSun, IconMoon } from './icons';

type Theme = 'light' | 'dark';
const KEY = 'gcos-theme';

/** Theme switcher. Persists to localStorage; layout inline script avoids FOUC. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const current = (document.documentElement.dataset.theme as Theme) || 'light';
    setTheme(current);
    setMounted(true);
  }, []);

  function toggle() {
    const next: Theme = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* storage unavailable — theme still applies for this session */
    }
  }

  // Avoid hydration mismatch: render a stable placeholder until mounted.
  if (!mounted) {
    return (
      <button className="btn btn-icon" type="button" aria-label="切换主题" disabled>
        <IconSun size={18} />
      </button>
    );
  }

  return (
    <button
      className="btn btn-icon"
      type="button"
      onClick={toggle}
      aria-label={theme === 'light' ? '切换到深色主题' : '切换到浅色主题'}
      title={theme === 'light' ? '深色主题' : '浅色主题'}
    >
      {theme === 'light' ? <IconMoon size={18} /> : <IconSun size={18} />}
    </button>
  );
}
