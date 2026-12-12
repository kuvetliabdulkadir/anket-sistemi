// Doldurma ekranından gelen cevapları (editör kimlikleriyle) yayındaki tablolara çeviren saf fonksiyon
// (Faz 3 / 3.9d). Sözleşme: frontend/packages/api/src/types.ts (Answers, OtherTexts); eşleme
// survey-publish.ts ile aynı: soru → questions.settings.id, seçenek → question_options.value,
// matris satırı → matrix_rows.row_key, "Diğer" → '__other'.
//
// Tip başına (resp.answers satırı):
//   single, dropdown, yes_no   seçenek → option_id ("Diğer" ise ayrıca yorum)
//   multi                      seçilen her seçenek → ayrı satır
//   scale5, star, nps, semantic_diff, number → value_num
//   matrix                     her satır → row_id + value_num
//   ranking                    her seçenek → option_id + value_num = sırası (1'den)
//   date                       value_date (YYYY-MM-DD)
//   short_text, long_text      yorum (comment)
//   multi_text                 her alan → ayrı yorum (alan kimliği yorumun "field"ında)
//   repeat_list                her madde → ayrı yorum
// Tanınmayan soru / seçenek / biçimi bozuk değer SESSİZCE atlanır (kötü niyetli gövde raporu bozmasın).

export const DIGER = '__other';
const METIN_SINIRI = 5000;

export interface SoruEslemesi {
  id: string; // survey.questions.id
  type: string;
  options: ReadonlyMap<string, string>; // value → question_options.id
  rows: ReadonlyMap<string, string>; // row_key → matrix_rows.id
}

export interface CevapSatiri {
  questionId: string;
  photos?: string[];
  optionId?: string;
  rowId?: string;
  valueNum?: number;
  valueDate?: string;
  /** Metin: yorum tablosuna gider (şifreli asıl + maskeli hâl). */
  text?: string;
  field?: string; // multi_text alanı
}

const sayi = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 10_000;
const metin = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, METIN_SINIRI) : null;

export function cevapSatirlari(
  answers: Record<string, unknown>,
  other: Record<string, string>,
  sorular: ReadonlyMap<string, SoruEslemesi>, // editör kimliği → eşleme
): CevapSatiri[] {
  const out: CevapSatiri[] = [];
  for (const [kimlik, deger] of Object.entries(answers)) {
    const q = sorular.get(kimlik);
    if (!q || deger === null || deger === undefined) continue;
    const secenek = (v: unknown) => {
      if (typeof v !== 'string') return;
      const optionId = q.options.get(v);
      if (!optionId) return;
      const diger = v === DIGER ? metin(other[kimlik]) : null;
      out.push(
        diger
          ? { questionId: q.id, optionId, text: diger }
          : { questionId: q.id, optionId },
      );
    };

    switch (q.type) {
      case 'photo':
        if (Array.isArray(deger) && deger.length) out.push({ questionId: q.id, photos: deger });
        break;
      case 'single':
      case 'dropdown':
      case 'yes_no':
        secenek(deger);
        break;
      case 'multi':
        if (Array.isArray(deger)) [...new Set(deger)].forEach(secenek);
        break;
      case 'scale5':
      case 'star':
      case 'nps':
      case 'semantic_diff':
      case 'number':
        if (sayi(deger)) out.push({ questionId: q.id, valueNum: deger });
        break;
      case 'matrix':
        if (deger && typeof deger === 'object' && !Array.isArray(deger)) {
          for (const [satir, v] of Object.entries(deger)) {
            const rowId = q.rows.get(satir);
            if (rowId && sayi(v))
              out.push({ questionId: q.id, rowId, valueNum: v });
          }
        }
        break;
      case 'ranking':
        if (Array.isArray(deger)) {
          [...new Set(deger)].forEach((v, i) => {
            const optionId =
              typeof v === 'string' ? q.options.get(v) : undefined;
            if (optionId)
              out.push({ questionId: q.id, optionId, valueNum: i + 1 });
          });
        }
        break;
      case 'date':
        if (
          typeof deger === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(deger) &&
          !Number.isNaN(Date.parse(deger))
        ) {
          out.push({ questionId: q.id, valueDate: deger });
        }
        break;
      case 'short_text':
      case 'long_text': {
        const t = metin(deger);
        if (t) out.push({ questionId: q.id, text: t });
        break;
      }
      case 'multi_text':
        if (deger && typeof deger === 'object' && !Array.isArray(deger)) {
          for (const [alan, v] of Object.entries(deger)) {
            const t = metin(v);
            if (t)
              out.push({ questionId: q.id, text: t, field: alan.slice(0, 64) });
          }
        }
        break;
      case 'repeat_list':
        if (Array.isArray(deger)) {
          for (const v of deger.slice(0, 100)) {
            const t = metin(v);
            if (t) out.push({ questionId: q.id, text: t });
          }
        }
        break;
    }
  }
  return out;
}

/** Doldurma süresi kovası (rapor kalite göstergesi; tam süre saklanmaz). */
export function sureKovasi(baslangic: Date | null, bitis: Date): string | null {
  if (!baslangic) return null;
  const dk = (bitis.getTime() - baslangic.getTime()) / 60_000;
  if (dk < 2) return '<2';
  if (dk < 5) return '2-5';
  if (dk < 10) return '5-10';
  if (dk < 30) return '10-30';
  return '30+';
}
