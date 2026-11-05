// Eğilim grafiğinin yardımcıları: dönem etiketleri ve tasarım renklerinin (CSS değişkenleri) okunması.
// Recharts renkleri SVG özniteliği olarak yazar; var(--x) her tarayıcıda çalışmadığı için gerçek değer okunur.
import { useEffect, useState } from 'react';
import type { TrendUnit } from '@anket/api';
import { formatDate } from '@anket/i18n';

/** Eksen etiketi: haftada "13 Eki" (hafta başlangıcı), ayda "Eki" */
export function axisLabel(iso: string, unit: TrendUnit): string {
  return unit === 'week' ? formatDate(iso, { day: 'numeric', month: 'short' }) : formatDate(iso, { month: 'short' });
}

/** Uzun etiket (ipucu ve tablo): "13 Eki – 19 Eki" / "Ekim 2026" */
export function longLabel(iso: string, unit: TrendUnit): string {
  if (unit === 'month') return formatDate(iso, { month: 'long', year: 'numeric' });
  const end = new Date(Date.parse(iso) + 6 * 86400000).toISOString();
  const short = { day: 'numeric', month: 'short' } as const;
  return `${formatDate(iso, short)} – ${formatDate(end, short)}`;
}

export interface ChartColors {
  line: string;
  bar: string;
  grid: string;
  text: string;
  surface: string;
  warning: string;
  track: string; // yığılı sütunda "kalan" (gönderilip tamamlanmayan) segmentin soluk rengi
}

/** Tasarım tokenlarının o anki değerlerini okur */
function readChartColors(): ChartColors {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    line: v('--chart-1', '#d6b092'),
    bar: v('--chart-2', '#6b9bd1'),
    grid: v('--border', '#2e3445'),
    text: v('--text-2', '#a3a9b8'),
    surface: v('--card', '#222736'),
    warning: v('--warning', '#e0a458'),
    track: v('--field', '#2c303d'),
  };
}

/** Grafik renkleri; tema (data-theme) değişince canlı güncellenir */
export function useChartColors(): ChartColors {
  const [colors, setColors] = useState<ChartColors>(readChartColors);
  useEffect(() => {
    const obs = new MutationObserver(() => setColors(readChartColors()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  return colors;
}
