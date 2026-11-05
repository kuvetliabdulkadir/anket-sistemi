// Tema tercihi: açık / koyu / sistem. Tercih localStorage'da tutulur.
// "sistem" çalışma anında prefers-color-scheme'e göre çözülür; kökteki data-theme
// her zaman açık ya da koyu olarak işaretlenir. index.html'deki satır içi betik ilk
// boyamada aynı mantıkla data-theme'i kurar, böylece tema geçişinde titreme olmaz.
import { useEffect, useState } from 'react';

export type ThemePref = 'light' | 'dark' | 'system';
const KEY = 'anket-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    /* gizli sekmede okunamayabilir */
  }
  return 'system';
}

/** Tercihi çözüp köke uygular (data-theme = "light" | "dark") */
export function applyThemePref(pref: ThemePref): void {
  const resolved = pref === 'system' ? (media().matches ? 'dark' : 'light') : pref;
  document.documentElement.dataset.theme = resolved;
}

let bound = false;
/** Açılışta bir kez: tercihi uygular ve "sistem" seçiliyken OS tema değişimini dinler */
export function initTheme(): void {
  applyThemePref(getThemePref());
  if (bound) return;
  bound = true;
  media().addEventListener('change', () => {
    if (getThemePref() === 'system') applyThemePref('system');
  });
}

/** Tema tercihi için React kancası: [tercih, değiştir] */
export function useThemePref(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(getThemePref);
  useEffect(() => {
    applyThemePref(pref);
  }, [pref]);
  const update = (p: ThemePref) => {
    try {
      localStorage.setItem(KEY, p);
    } catch {
      /* yoksay */
    }
    setPref(p);
  };
  return [pref, update];
}
