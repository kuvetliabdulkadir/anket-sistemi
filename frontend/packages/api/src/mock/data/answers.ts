// Tek bir sorunun hayali cevabını üretir (rapor tanıtımı). Tohumlu: her açılışta aynı sonuç çıkar.
// "mood" (0–1) anketin genel havası, "lean" (−0,5…+0,5) kişinin bulunduğu birimin farkıdır;
// böylece kırılımlarda birimler arasında gerçekçi farklar oluşur.
import type { AnswerValue, Question } from '../../types';
import { CUSTOMER_COMMENTS, EMPLOYEE_COMMENTS, OTHER_TEXTS, SHORT_WORDS, SUGGESTIONS } from './commentPool';
import type { createRandom } from './random';

type Rnd = ReturnType<typeof createRandom>;

export interface GenContext {
  r: Rnd;
  mood: number;
  lean: number;
  customer: boolean;
  day: string; // cevap günü (tarih sorusu için)
}

/** Standart normal dağılım (Box-Muller) */
const normal = (r: Rnd) => Math.sqrt(-2 * Math.log(r.next() || 1e-9)) * Math.cos(2 * Math.PI * r.next());
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Sorunun kendi ağırlığı: kimliğinden türetilir (her soru biraz farklı dağılsın) */
function qBias(q: Question): number {
  let h = 0;
  for (const ch of q.id + q.text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return ((h % 1000) / 1000 - 0.5) * 0.9;
}

/** 1..points arası ölçek cevabı */
function likert(c: GenContext, q: Question, points = 5, extra = 0): number {
  const mid = (points + 1) / 2;
  const mean = mid + (c.mood - 0.5) * (points - 1) * 0.9 + (qBias(q) + c.lean + extra) * (points / 5);
  const v = Math.round(mean + normal(c.r) * (points / 5) * 0.95);
  return clamp(q.reverse ? points + 1 - v : v, 1, points);
}

/** Seçenek ağırlıkları: soruya göre sabit */
function weights(q: Question, n: number): number[] {
  const b = qBias(q);
  return Array.from({ length: n }, (_, i) => 0.4 + Math.abs(Math.sin((i + 1) * (2.3 + b))) * 1.2);
}

function weighted(c: GenContext, w: number[]): number {
  let x = c.r.next() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i += 1) {
    x -= w[i];
    if (x <= 0) return i;
  }
  return w.length - 1;
}

/** Cevap + varsa "Diğer" metni. null = boş geçti. */
export function answerFor(q: Question, c: GenContext): { value: AnswerValue; other?: string } {
  const { r } = c;
  // Zorunlu olmayan kapalı uçlu sorular bazen boş geçilir
  if (!q.required && !['short_text', 'long_text', 'multi_text', 'repeat_list'].includes(q.type) && r.next() < 0.12) return { value: null };
  const opts = q.options ?? [];
  switch (q.type) {
    case 'photo': return { value: null };
    case 'scale5':
    case 'star':
      return { value: likert(c, q) };
    case 'semantic_diff':
      return { value: likert(c, q, q.points ?? 5) };
    case 'nps':
      return { value: clamp(Math.round(4.2 + c.mood * 5.2 + (qBias(q) + c.lean) * 2.5 + normal(r) * 2.1), 0, 10) };
    case 'single':
    case 'dropdown':
      return { value: opts[weighted(c, weights(q, opts.length))].id };
    case 'yes_no':
      return { value: r.next() < 0.45 + c.mood * 0.3 ? opts[0].id : opts[1].id };
    case 'multi': {
      const w = weights(q, opts.length);
      const max = q.maxSelect ?? opts.length;
      const picked = opts.filter((_, i) => r.next() < w[i] / 3.2).slice(0, max).map((o) => o.id);
      if (!picked.length) picked.push(opts[weighted(c, w)].id);
      if (q.allowOther && picked.length < max && r.next() < 0.1) return { value: [...picked, 'other'], other: r.pick(OTHER_TEXTS) };
      return { value: picked };
    }
    case 'ranking': {
      const w = weights(q, opts.length);
      return { value: opts.map((o, i) => ({ id: o.id, k: w[i] * (0.5 + r.next()) })).sort((a, b) => b.k - a.k).map((x) => x.id) };
    }
    case 'matrix': {
      const out: Record<string, number> = {};
      (q.rows ?? []).forEach((row, i) => { out[row.id] = likert(c, q, 5, (i - 1) * 0.25); });
      return { value: out };
    }
    case 'number': {
      const lo = q.min ?? 0;
      const hi = q.max ?? 100;
      const v = clamp(Math.round(lo + (hi - lo) * 0.17 + normal(r) * (hi - lo) * 0.08), lo, hi);
      return { value: v };
    }
    case 'date': {
      const back = Math.round(Math.abs(normal(r)) * 110 + 5);
      return { value: new Date(Date.parse(c.day) - back * 86400000).toISOString().slice(0, 10) };
    }
    case 'short_text':
      return { value: r.next() < 0.55 ? r.pick(SHORT_WORDS) : null };
    case 'multi_text': {
      if (r.next() > 0.4) return { value: null };
      const out: Record<string, string> = {};
      (q.fields ?? []).forEach((f, i) => { if (i === 0 || r.next() < 0.5) out[f.id] = r.pick(SUGGESTIONS); });
      return { value: out };
    }
    case 'long_text':
      return { value: r.next() < 0.45 ? r.pick(c.customer ? CUSTOMER_COMMENTS : EMPLOYEE_COMMENTS) : null };
    case 'repeat_list': {
      // Bazı katılımcılar boş geçer; yazanlar 1..maxItems arası madde yazar
      if (r.next() > 0.5) return { value: null };
      const max = q.maxItems ?? 5;
      const count = 1 + Math.floor(r.next() * Math.max(1, Math.min(max, 3)));
      const items: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const s = r.pick(SUGGESTIONS);
        if (!items.includes(s)) items.push(s);
      }
      return { value: items };
    }
  }
}
