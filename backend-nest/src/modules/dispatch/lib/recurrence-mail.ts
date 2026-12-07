// Tekrarlayan gönderim bildirim metinleri (zil + e-posta). Saf, testli. Değerler HTML'de kaçırılır.
import type { PostaMetni } from '../../mail/lib/mail-text.js';

const kacir = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

/** Atlama / duraklatma sebebi → Türkçe cümle parçası (panel rec.skip metinleriyle uyumlu). */
export function sebepMetni(kod: string): string {
  if (kod === 'AUDIENCE_BELOW_THRESHOLD')
    return 'kitle gizlilik eşiğinin altındaydı';
  if (kod === 'AUDIENCE_EMPTY') return 'ulaşılabilir kimse yoktu';
  if (kod.startsWith('VALIDATION'))
    return 'gönderim ayarı geçersiz (ör. kanal kapalı)';
  if (kod === 'missed') return 'sunucu o sırada kapalıydı, dönem süresi geçti';
  if (kod === 'permission')
    return 'tanımlayanın yetkisi ya da hesabı artık yetmiyor';
  if (kod === 'survey')
    return 'anket silindi, arşivlendi ya da yayında değil';
  return `beklenmeyen sebep (${kod})`;
}

/** Panel bağlantısı: /gonderimler/tekrarlayan/:id */
export const tekrarLinki = (panelUrl: string, id: string) =>
  `${panelUrl.replace(/\/+$/, '')}/gonderimler/tekrarlayan/${id}`;

/** Tanımlayana: dönem atlandı. */
export function atlamaPostasi(v: {
  ad: string;
  tanim: string;
  no: number;
  sebep: string;
  link: string;
}): PostaMetni {
  const govde = `"${v.tanim}" tekrarlayan gönderiminin ${v.no}. dönemi açılmadı: ${v.sebep}. Tekrarlama sürüyor; sıradaki dönem zamanı gelince yeniden denenecek.`;
  return {
    subject: `Tekrarlayan gönderimde dönem atlandı — ${v.tanim}`,
    text: `Merhaba ${v.ad},\n\n${govde}\n\n${v.link}\n`,
    html:
      `<p>Merhaba ${kacir(v.ad)},</p><p>${kacir(govde)}</p>` +
      `<p><a href="${kacir(v.link)}">Tekrarlayan gönderimi aç</a></p>`,
  };
}

/** Tanımlayana: tanım duraklatıldı. */
export function duraklatmaPostasi(v: {
  ad: string;
  tanim: string;
  sebep: string;
  link: string;
}): PostaMetni {
  const govde = `"${v.tanim}" tekrarlayan gönderimi duraklatıldı: ${v.sebep}. Sürdürmek için panelden tanımı açıp sebebi giderin ve "Sürdür" deyin.`;
  return {
    subject: `Tekrarlayan gönderim duraklatıldı — ${v.tanim}`,
    text: `Merhaba ${v.ad},\n\n${govde}\n\n${v.link}\n`,
    html:
      `<p>Merhaba ${kacir(v.ad)},</p><p>${kacir(govde)}</p>` +
      `<p><a href="${kacir(v.link)}">Tekrarlayan gönderimi aç</a></p>`,
  };
}
