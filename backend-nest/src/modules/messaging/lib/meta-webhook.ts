// Meta (WhatsApp) webhook yardımcıları: imza doğrulama ve gövdeden işimize yarayan parçalar.
// Belge: developers.facebook.com/docs/graph-api/webhooks/getting-started
//
// İmza: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(ham gövde, uygulama anahtarı) (hex).
// Ham gövde üzerinden hesaplanır: JSON yeniden yazılırsa (boşluk, sıra) imza tutmaz.
import { createHmac, timingSafeEqual } from 'node:crypto';

export function imzaGecerli(
  ham: Buffer,
  baslik: string | undefined,
  anahtar: string,
): boolean {
  if (!baslik?.startsWith('sha256=')) return false;
  const gelen = Buffer.from(baslik.slice(7), 'hex');
  const beklenen = createHmac('sha256', anahtar).update(ham).digest();
  return gelen.length === beklenen.length && timingSafeEqual(gelen, beklenen);
}

/** Mesaj durumu bildirimi (statuses[]). */
export interface MetaDurum {
  wamid: string;
  durum: 'sent' | 'delivered' | 'read' | 'failed';
  /** Meta'nın saniye cinsinden zaman damgası → Date */
  zaman: Date;
  /** failed ise ilk hata kodu */
  hataKodu: number | null;
}

/** Kişinin yazdığı mesaj (messages[]): yalnız gönderen ve metin; metin saklanmaz. */
export interface MetaGelen {
  /** gönderen numara, "+" olmadan (ör. 905551112233) */
  from: string;
  metin: string;
}

/** Bir numaraya ait bildirimler (entry[].changes[].value). */
export interface MetaParca {
  phoneNumberId: string;
  durumlar: MetaDurum[];
  gelenler: MetaGelen[];
}

const DURUMLAR = new Set(['sent', 'delivered', 'read', 'failed']);

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null;
const dizi = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Gövdeden yalnız "messages" alanındaki durum ve gelen mesajları çıkarır; tanımadığı her şeyi
 * sessizce atlar (Meta yeni alan ekleyebilir). Numara kimliği yoksa parça atılır.
 */
export function parcalar(govde: unknown): MetaParca[] {
  const g = obj(govde);
  if (!g || g.object !== 'whatsapp_business_account') return [];
  const sonuc: MetaParca[] = [];
  for (const e of dizi(g.entry)) {
    for (const c of dizi(obj(e)?.changes)) {
      const ch = obj(c);
      if (ch?.field !== 'messages') continue;
      const v = obj(ch.value);
      const pid = obj(v?.metadata)?.phone_number_id;
      if (typeof pid !== 'string' || !pid) continue;
      const durumlar: MetaDurum[] = [];
      for (const s of dizi(v?.statuses)) {
        const d = obj(s);
        const zaman = Number(d?.timestamp);
        if (
          typeof d?.id !== 'string' ||
          !DURUMLAR.has(String(d.status)) ||
          !Number.isFinite(zaman)
        )
          continue;
        const kod = Number(obj(dizi(d.errors)[0])?.code);
        durumlar.push({
          wamid: d.id,
          durum: d.status as MetaDurum['durum'],
          zaman: new Date(zaman * 1000),
          hataKodu: Number.isFinite(kod) ? kod : null,
        });
      }
      const gelenler: MetaGelen[] = [];
      for (const m of dizi(v?.messages)) {
        const x = obj(m);
        if (typeof x?.from !== 'string') continue;
        // Düğmeli cevap da olabilir: metin ya da düğme yazısı
        const metin = obj(x.text)?.body ?? obj(x.button)?.text;
        gelenler.push({
          from: x.from,
          metin: typeof metin === 'string' ? metin : '',
        });
      }
      sonuc.push({ phoneNumberId: pid, durumlar, gelenler });
    }
  }
  return sonuc;
}

// Kişinin "artık gönderme" isteği. Büyük/küçük harf, baştaki/sondaki boşluk ve nokta/ünlem fark etmez.
const DUR_KELIMELERI = new Set(['DUR', 'İPTAL', 'IPTAL', 'STOP']);

/** Gelen metin bir durdurma isteği mi? */
export function durIstegi(metin: string): boolean {
  const t = metin
    .trim()
    .replace(/[.!]+$/, '')
    .trim()
    .toLocaleUpperCase('tr-TR');
  return DUR_KELIMELERI.has(t);
}
