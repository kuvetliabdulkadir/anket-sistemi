// "Grafiği PNG indir": soru sonucunu açık zeminli bir PNG'ye çizer (sunum ve e-postaya eklemek için).
// Ekrandaki HTML grafikten değil, aynı tablo verisinden (tableOf) çizilir; böylece her soru tipi tek kodla çıkar.
import type { ResultTable } from '../reports/report/questions/tableOf';

const W = 960;
const PAD = 32;
const INK = '#1f2430';
const MUTED = '#5b6170';
const TRACK = '#eceef2';
const BAR = '#4f7fb8';
const STACK5 = ['#d9534f', '#e0a458', '#9aa0ad', '#8ccba8', '#4caf7d'];
const STACK7 = ['#d9534f', '#dd7c53', '#e0a458', '#9aa0ad', '#a6d6bb', '#8ccba8', '#4caf7d'];

/** Metni verilen genişliğe sığacak satırlara böler */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > width && line) {
      out.push(line);
      line = w;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

const fit = (ctx: CanvasRenderingContext2D, s: string, width: number) => {
  if (ctx.measureText(s).width <= width) return s;
  let x = s;
  while (x.length > 1 && ctx.measureText(`${x}…`).width > width) x = x.slice(0, -1);
  return `${x}…`;
};

export function downloadChartPng(title: string, sub: string, table: ResultTable, fileName: string) {
  const rows = table.stack ? table.stack.rows : table.bars;
  const rowH = 34;
  const canvas = document.createElement('canvas');
  const probe = canvas.getContext('2d')!;
  probe.font = '600 20px system-ui, sans-serif';
  const titleLines = wrap(probe, title, W - PAD * 2);
  const legendH = table.stack ? 36 : 0;
  const H = PAD + titleLines.length * 28 + 28 + rows.length * rowH + legendH + PAD;
  const scale = 2; // keskin görüntü
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  let y = PAD;
  ctx.fillStyle = INK;
  ctx.font = '600 20px system-ui, sans-serif';
  titleLines.forEach((l) => { ctx.fillText(l, PAD, y + 20); y += 28; });
  ctx.fillStyle = MUTED;
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText(sub, PAD, y + 14);
  y += 28;

  const labelW = 260;
  const valueW = 80;
  const barX = PAD + labelW + 12;
  const barW = W - PAD * 2 - labelW - valueW - 24;
  ctx.font = '14px system-ui, sans-serif';

  if (table.stack) {
    const colors = table.stack.labels.length === 7 ? STACK7 : STACK5;
    table.stack.rows.forEach((r) => {
      const total = r.counts.reduce((a, b) => a + b, 0) || 1;
      ctx.fillStyle = INK;
      ctx.fillText(fit(ctx, r.label, labelW), PAD, y + 18);
      let x = barX;
      r.counts.forEach((n, i) => {
        const w = (n / total) * (barW + valueW);
        ctx.fillStyle = colors[i];
        ctx.fillRect(x, y + 6, w, 16);
        if (w > 34) {
          ctx.fillStyle = '#ffffff';
          ctx.fillText(`%${Math.round((n / total) * 100)}`, x + 6, y + 19);
        }
        x += w;
      });
      y += rowH;
    });
    let lx = PAD;
    table.stack.labels.forEach((l, i) => {
      ctx.fillStyle = colors[i];
      ctx.fillRect(lx, y + 10, 12, 12);
      ctx.fillStyle = MUTED;
      ctx.fillText(l, lx + 18, y + 21);
      lx += ctx.measureText(l).width + 40;
    });
  } else {
    table.bars.forEach((b) => {
      ctx.fillStyle = INK;
      ctx.fillText(fit(ctx, b.label, labelW), PAD, y + 18);
      ctx.fillStyle = TRACK;
      ctx.fillRect(barX, y + 8, barW, 12);
      ctx.fillStyle = BAR;
      ctx.fillRect(barX, y + 8, (Math.max(0, b.value) / (b.max || 1)) * barW, 12);
      ctx.fillStyle = INK;
      ctx.fillText(b.text, barX + barW + 12, y + 18);
      y += rowH;
    });
  }

  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = fileName;
  a.click();
}
