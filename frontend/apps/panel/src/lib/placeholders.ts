// Mesaj değişkenleri (yer tutucular): listeyi sunucudan alır, çip listesi, tanınmayan değişken denetimi,
// örnek değerle doldurma ve imlece ekleme. Örnekler sabittir; gerçek kişi verisi kullanılmaz.
import { useQuery } from '@tanstack/react-query';
import { placeholdersApi, type PlaceholderList } from '@anket/api';

export const PLACEHOLDERS_KEY = ['settings', 'placeholders'] as const;

/** Sunucuya ulaşılamazsa (ya da yetki yoksa) kullanılan temel liste */
const FALLBACK: PlaceholderList = {
  base: [
    ['ad', 'Ayşe'], ['soyad', 'Yılmaz'], ['ad_soyad', 'Ayşe Yılmaz'], ['anket_adi', 'Müşteri memnuniyeti anketi'],
    ['son_tarih', '25.12.2026'], ['link', 'https://anket.example/a/ornek'], ['birim', 'Kadıköy Şube'],
    ['kurum', 'Örnek Kurum'], ['olay_tarihi', '20.12.2026'],
  ].map(([key, sample]) => ({ key, sample })),
  eventFields: [],
};

/** Eski adlar sunucuda takma ad: metinde geçerli sayılır */
const LEGACY: Record<string, string> = { bayi_adi: 'birim', islem_tarihi: 'olay_tarihi' };

export interface PlaceholderChip {
  token: string; // metne eklenen: {ad} / {f_…}
  label: string; // çipte görünen: {ad} / alan adı
  sample: string; // ipucu: örnek değer
}

export function usePlaceholders() {
  const q = useQuery({ queryKey: PLACEHOLDERS_KEY, queryFn: placeholdersApi.list, staleTime: 60_000, retry: false });
  const list = q.data ?? FALLBACK;
  const loaded = !!q.data;

  /** events: olay alanları ve {olay_tarihi} sunulsun mu (elle gönderimde olay yok) */
  const chips = (events: boolean): PlaceholderChip[] => [
    ...list.base.filter((b) => events || b.key !== 'olay_tarihi').map((b) => ({ token: `{${b.key}}`, label: `{${b.key}}`, sample: b.sample })),
    ...(events ? list.eventFields.map((f) => ({ token: `{${f.code}}`, label: f.label, sample: f.sample })) : []),
  ];

  /** Anahtar tanınıyor mu; liste gelmediyse olay alanı kodları (f_…) sunucuya bırakılır */
  const isKnown = (key: string) =>
    list.base.some((b) => b.key === key) || key in LEGACY || list.eventFields.some((f) => f.code === key) || (!loaded && key.startsWith('f_'));

  return { list, chips, isKnown };
}

export type KnownFn = (key: string) => boolean;

/** Metindeki tanınmayan değişkenler ({{1}} gibi çift parantez sayılmaz), sırayla ve tekil */
export function unknownVars(text: string, isKnown: KnownFn): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<!\{)\{([^{}\s]+)\}(?!\})/g)) {
    if (!isKnown(m[1]) && !out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

/** Alan hatası kodu: 'unknownPlaceholder:{xyz}' (ad parçası çeviriye gider) */
export const braced = (names: string[]) => names.map((n) => `{${n}}`).join(', ');
export const unknownError = (names: string[]) => `unknownPlaceholder:${braced(names)}`;

/** 'kod:ad' biçimindeki hatayı kod + ad olarak ayırır; sunucunun parantezsiz adı {ad} yazılır */
export function splitError(e: string): [code: string, name: string | undefined] {
  const i = e.indexOf(':');
  if (i < 0) return [e, undefined];
  const ad = e.slice(i + 1);
  return [e.slice(0, i), ad.startsWith('{') ? ad : `{${ad}}`];
}

/** Değişkenleri örnek değerlerle doldurur; override ile (ör. gerçek anket adı) üstüne yazılır, tanımsızlar olduğu gibi kalır */
export function fillPlaceholders(text: string, list: PlaceholderList, override: Record<string, string> = {}): string {
  const map: Record<string, string> = {};
  for (const b of list.base) map[b.key] = b.sample;
  for (const f of list.eventFields) map[f.code] = f.sample;
  for (const [old, now] of Object.entries(LEGACY)) map[old] = map[now] ?? '';
  Object.assign(map, override);
  return text.replace(/(?<!\{)\{([^{}\s]+)\}(?!\})/g, (m, k: string) => map[k] ?? m);
}

/** Değişkeni imlecin olduğu yere ekler, imleci arkasına taşır (şablon çekmecesi ve sihirbaz ortak) */
export function insertAtCursor(el: HTMLTextAreaElement | null, text: string, token: string, apply: (next: string) => void) {
  const s = el?.selectionStart ?? text.length;
  const e = el?.selectionEnd ?? s;
  apply(text.slice(0, s) + token + text.slice(e));
  requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(s + token.length, s + token.length); });
}
