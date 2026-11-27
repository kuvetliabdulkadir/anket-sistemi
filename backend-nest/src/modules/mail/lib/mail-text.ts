// E-posta metinleri (Faz 5 / 5.7). Saf, testli. Düz metin + basit HTML (biçim dışarıdan yüklenmez:
// görsel / iz pikseli yok). Değerler HTML'de kaçırılır.

export type PostaTuru = 'invite' | 'reset' | 'test';

/** HTML kaçırma (anket davet postası da kullanır). */
export const kacir = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

const SAAT = (son: Date, simdi: Date) =>
  Math.max(1, Math.round((son.getTime() - simdi.getTime()) / 3_600_000));

export interface PostaMetni {
  subject: string;
  text: string;
  html: string;
}

/** Parola bağlantısı e-postası (davet ya da sıfırlama). */
export function parolaPostasi(
  tur: 'invite' | 'reset',
  v: { ad: string; kurum: string; link: string; son: Date },
  simdi = new Date(),
): PostaMetni {
  const saat = SAAT(v.son, simdi);
  const kurum = v.kurum || 'Anket Sistemi';
  const subject =
    tur === 'invite'
      ? `${kurum}: Anket Sistemi'ne davet edildiniz`
      : `${kurum}: parola sıfırlama`;
  const giris =
    tur === 'invite'
      ? `${kurum} sizi Anket Sistemi yönetim paneline davet etti. Parolanızı belirlemek için aşağıdaki bağlantıyı açın.`
      : 'Parolanızı sıfırlamak için aşağıdaki bağlantıyı açın. Bu isteği siz yapmadıysanız e-postayı yok sayın; parolanız değişmez.';
  const not = `Bağlantı ${saat} saat geçerlidir ve yalnız bir kez kullanılabilir. Kimseyle paylaşmayın.`;
  const text = `Merhaba ${v.ad},\n\n${giris}\n\n${v.link}\n\n${not}\n`;
  const html =
    `<p>Merhaba ${kacir(v.ad)},</p><p>${kacir(giris)}</p>` +
    `<p><a href="${kacir(v.link)}">${tur === 'invite' ? 'Parolamı belirle' : 'Parolamı sıfırla'}</a></p>` +
    `<p style="color:#555">${kacir(not)}</p>`;
  return { subject, text, html };
}

/** Ayarlar → E-posta test postası. */
export function testPostasi(kurum: string): PostaMetni {
  const k = kurum || 'Anket Sistemi';
  const text = `${k} Anket Sistemi e-posta ayarları çalışıyor. Bu bir deneme e-postasıdır.`;
  return {
    subject: `${k}: deneme e-postası`,
    text,
    html: `<p>${kacir(text)}</p>`,
  };
}
