// Anket daveti / hatırlatma e-postası (çok kanallı 3. adım, 27 Kasım). Saf, testli.
// Düz metin + basit HTML: dışarıdan resim / iz pikseli YOK (mail-text.ts ile aynı kural), logo yerine
// kurum adı başlıkta yazılır. Bütün değerler HTML'de kaçırılır. Şablonla düzenleme 5. adımda.
import { kacir } from '../../mail/lib/mail-text.js';
import { tarihYaz } from './sms-text.js';

export interface DavetPostasiGirdisi {
  tur: 'invite' | 'reminder';
  ad: string;
  anketAdi: string;
  kurum: string;
  link: string;
  sonTarih: Date | null;
  /** abonelikten çık sayfası (4. adım); yoksa satır yazılmaz */
  abonelik?: string;
}

export interface DavetPostasi {
  subject: string;
  text: string;
  html: string;
}

/** Yalnız http(s) bağlantı düğme olur (javascript: vb. asla). */
const guvenliLink = (l: string) => /^https?:\/\//i.test(l);

export function davetPostasi(g: DavetPostasiGirdisi): DavetPostasi {
  const kurum = g.kurum.trim() || 'Anket Sistemi';
  const subject = `${g.tur === 'reminder' ? 'Hatırlatma: ' : ''}${kurum}: ${g.anketAdi}`;
  const giris =
    g.tur === 'reminder'
      ? `"${g.anketAdi}" anketini henüz doldurmadınız. Birkaç dakikanızı ayırmanızı rica ediyoruz.`
      : `${kurum} sizi "${g.anketAdi}" anketine davet ediyor. Görüşleriniz bizim için önemli.`;
  const son = g.sonTarih ? `Son gün: ${tarihYaz(g.sonTarih)}.` : '';
  const not = 'Bu bağlantı size özeldir; lütfen kimseyle paylaşmayın.';

  const cikis = g.abonelik
    ? ['', `Bu tür e-postaları almak istemiyorsanız: ${g.abonelik}`]
    : [];
  const text = [
    `Merhaba ${g.ad},`,
    '',
    giris,
    son,
    '',
    g.link,
    '',
    not,
    ...cikis,
  ]
    .filter((s, i, d) => !(s === '' && d[i - 1] === ''))
    .join('\n');

  const dugme = guvenliLink(g.link)
    ? `<p><a href="${kacir(g.link)}" style="display:inline-block;padding:10px 18px;background:#9a6f45;color:#fff;text-decoration:none;border-radius:6px">Anketi aç</a></p>`
    : `<p>${kacir(g.link)}</p>`;
  const html =
    `<p style="font-weight:600">${kacir(kurum)}</p>` +
    `<p>Merhaba ${kacir(g.ad)},</p><p>${kacir(giris)}</p>` +
    (son ? `<p>${kacir(son)}</p>` : '') +
    dugme +
    `<p style="color:#555">${kacir(not)}</p>` +
    (g.abonelik && guvenliLink(g.abonelik)
      ? `<p style="color:#777;font-size:12px"><a href="${kacir(g.abonelik)}" style="color:#777">Bu tür e-postaları almak istemiyorum</a></p>`
      : '');
  return { subject, text, html };
}
