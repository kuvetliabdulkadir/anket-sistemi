// Aksiyon e-postaları (Faz 6 / 6.4, plan K9). Saf, testli. Düz metin + basit HTML; değerler kaçırılır.
// İçerik yalnız iş bilgisidir (başlık, son tarih, bağlantı); not ve açıklama metni postaya girmez.

import { kacir, type PostaMetni } from '../../mail/lib/mail-text.js';

/** 2026-12-31 → 31.12.2026 */
export const trTarih = (g: string) => g.split('-').reverse().join('.');

/** Panel bağlantısı: /aksiyonlar/:id */
export const aksiyonLinki = (panelUrl: string, id: string) =>
  `${panelUrl.replace(/\/+$/, '')}/aksiyonlar/${id}`;

/** Girişsiz cihaz-kilitli aksiyon özeti bağlantısı: /a/:token */
export const paylasimLinki = (panelUrl: string, token: string) =>
  `${panelUrl.replace(/\/+$/, '')}/a/${token}`;

/** Panel bağlantısı: /raporlar/:anketId (girişli; erişim panelde denetlenir) */
export const raporLinki = (panelUrl: string, surveyId: string) =>
  `${panelUrl.replace(/\/+$/, '')}/raporlar/${surveyId}`;

/** Başka cihazdan açılan aksiyon linki için 6 haneli doğrulama kodu postası. */
export function dogrulamaKoduPostasi(v: {
  ad: string;
  kurum: string;
  baslik: string;
  kod: string;
}): PostaMetni {
  const kurum = v.kurum || 'Anket Sistemi';
  return {
    subject: `${kurum}: aksiyon doğrulama kodunuz`,
    text:
      `Merhaba ${v.ad},\n\n"${v.baslik}" aksiyonunu yeni bir cihazda açmak için doğrulama kodunuz: ${v.kod}\n` +
      `Kod 10 dakika geçerlidir. Bu isteği siz yapmadıysanız dikkate almayın.\n`,
    html:
      `<p>Merhaba ${kacir(v.ad)},</p>` +
      `<p>"${kacir(v.baslik)}" aksiyonunu yeni bir cihazda açmak için doğrulama kodunuz:</p>` +
      `<p style="font-size:24px;font-weight:700;letter-spacing:4px">${kacir(v.kod)}</p>` +
      `<p>Kod 10 dakika geçerlidir. Bu isteği siz yapmadıysanız dikkate almayın.</p>`,
  };
}

/** Sorumluya atama postası. */
export function atamaPostasi(v: {
  ad: string;
  kurum: string;
  atayan: string;
  baslik: string;
  sonTarih: string | null;
  link: string;
}): PostaMetni {
  const kurum = v.kurum || 'Anket Sistemi';
  const son = v.sonTarih ? ` Son tarih: ${trTarih(v.sonTarih)}.` : '';
  const giris = `${v.atayan} size bir aksiyon atadı: "${v.baslik}".${son}`;
  return {
    subject: `${kurum}: size yeni bir aksiyon atandı`,
    text: `Merhaba ${v.ad},\n\n${giris}\n\n${v.link}\n`,
    html:
      `<p>Merhaba ${kacir(v.ad)},</p><p>${kacir(giris)}</p>` +
      `<p><a href="${kacir(v.link)}">Aksiyonu aç</a></p>`,
  };
}

/** Günlük gecikme özeti: sorumlunun gecikmiş bütün işleri tek postada. */
export function gecikmePostasi(v: {
  ad: string;
  kurum: string;
  isler: { baslik: string; sonTarih: string; link: string }[];
}): PostaMetni {
  const kurum = v.kurum || 'Anket Sistemi';
  const n = v.isler.length;
  const giris =
    n === 1
      ? 'Son tarihi geçmiş bir aksiyonunuz var:'
      : `Son tarihi geçmiş ${n} aksiyonunuz var:`;
  const satir = (x: (typeof v.isler)[number]) =>
    `- ${x.baslik} (son tarih ${trTarih(x.sonTarih)})\n  ${x.link}`;
  return {
    subject:
      n === 1
        ? `${kurum}: gecikmiş aksiyon`
        : `${kurum}: ${n} gecikmiş aksiyon`,
    text: `Merhaba ${v.ad},\n\n${giris}\n\n${v.isler.map(satir).join('\n')}\n`,
    html:
      `<p>Merhaba ${kacir(v.ad)},</p><p>${kacir(giris)}</p><ul>` +
      v.isler
        .map(
          (x) =>
            `<li><a href="${kacir(x.link)}">${kacir(x.baslik)}</a> — son tarih ${trTarih(x.sonTarih)}</li>`,
        )
        .join('') +
      '</ul>',
  };
}

/** Son güne 2 gün kala hatırlatma (sorumlu başına tek posta, yaklaşan bütün işler). */
export function hatirlatmaPostasi(v: {
  ad: string;
  kurum: string;
  isler: { baslik: string; sonTarih: string; link: string }[];
}): PostaMetni {
  const kurum = v.kurum || 'Anket Sistemi';
  const n = v.isler.length;
  const giris =
    n === 1
      ? 'Son tarihi yaklaşan bir aksiyonunuz var:'
      : `Son tarihi yaklaşan ${n} aksiyonunuz var:`;
  const satir = (x: (typeof v.isler)[number]) =>
    `- ${x.baslik} (son tarih ${trTarih(x.sonTarih)})\n  ${x.link}`;
  return {
    subject:
      n === 1
        ? `${kurum}: aksiyonun son tarihi yaklaşıyor`
        : `${kurum}: ${n} aksiyonun son tarihi yaklaşıyor`,
    text: `Merhaba ${v.ad},\n\n${giris}\n\n${v.isler.map(satir).join('\n')}\n`,
    html:
      `<p>Merhaba ${kacir(v.ad)},</p><p>${kacir(giris)}</p><ul>` +
      v.isler
        .map(
          (x) =>
            `<li><a href="${kacir(x.link)}">${kacir(x.baslik)}</a> — son tarih ${trTarih(x.sonTarih)}</li>`,
        )
        .join('') +
      '</ul>',
  };
}

/** Gecikme postası saati: İstanbul'da 09:00 ve sonrası (gece yarısı posta gitmesin). */
export function postaSaatiMi(simdi: Date): boolean {
  const saat = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Istanbul',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(simdi),
  );
  return saat >= 9;
}
