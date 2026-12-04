// Yayın planı (Faz 2 / Adım 2.5). Saf dosya: veritabanı yok.
//
// K1: taslak tek belge; yayında belge normal tablolara açılır. Raporlar (Faz 4) soruları,
// seçenekleri ve mantık kurallarını bu tablolardan okur; doldurma ekranı ise değişmez anlık
// görüntüyü (versions.definition) kullanır. İkisi aynı belgeden, aynı anda üretilir.
//
// Eşlemeler (sözleşme → tablo):
//   soru.id (editörün kimliği)  → questions.settings.id  (sürümler arası aynı soruyu bulmak için)
//   sıra                        → questions.key = Q1, Q2 … (hesaplanan metriklerde kullanılır)
//   description                 → help_text
//   reportTag                   → dimension
//   options[].id                → question_options.value (raporda sabit kod)
//   allowOther                  → ek seçenek satırı, is_other = true, value '__other'
//   rows[].id                   → matrix_rows.row_key
//   logic {match, rules}        → logic_rules.condition (JSONLogic; değişken = bakılan sorunun key'i)
import { createHash } from 'node:crypto';

/** Normal tablolara açılan alanlar; geri kalanı questions.settings'e gider. */
const ACILAN = new Set(['type', 'text', 'description', 'required', 'options', 'rows', 'reverse', 'reportTag', 'logic', 'allowOther']);
export const DIGER_DEGERI = '__other';

interface DocSoru {
  id: string;
  type: string;
  text: string;
  description?: string;
  required?: boolean;
  options?: { id: string; label: string }[];
  rows?: { id: string; label: string }[];
  allowOther?: boolean;
  reverse?: boolean;
  reportTag?: string;
  logic?: { match: 'all' | 'any'; rules: { questionId: string; op: string; values?: (string | number)[] }[] };
  [alan: string]: unknown;
}

export interface PlanSoru {
  clientId: string;
  bolum: number; // bolumler dizisindeki sıra
  key: string;
  type: string;
  text: string;
  helpText: string | null;
  required: boolean;
  settings: Record<string, unknown>;
  dimension: string | null;
  reverse: boolean;
  sort: number;
  secenekler: { value: string; label: string; sort: number; isOther: boolean }[];
  satirlar: { rowKey: string; label: string; sort: number }[];
  kosul: unknown | null; // JSONLogic
}

export interface YayinPlani {
  bolumler: { title: string; sort: number }[];
  sorular: PlanSoru[];
}

/** Seçeneksiz Evet/Hayır (ör. eski şablon tohumu) için varsayılan; doldurma 'yes'/'no' gönderir. */
export const EVET_HAYIR = [{ id: 'yes', label: 'Evet' }, { id: 'no', label: 'Hayır' }];

/** Belgeyi tablo satırlarına çevirir. Belge yapiHatasi'ndan geçmiş olmalı. */

export function yayinPlani(sections: unknown[]): YayinPlani {
  const bolumler: YayinPlani['bolumler'] = [];
  const sorular: PlanSoru[] = [];
  const keyOf = new Map<string, string>(); // editör kimliği → Q-key

  for (const [bi, ham] of sections.entries()) {
    const s = ham as { title: string; questions: DocSoru[] };
    bolumler.push({ title: s.title, sort: bi + 1 });
    for (const q of s.questions) {
      const key = `Q${sorular.length + 1}`;
      keyOf.set(q.id, key);
      const settings: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(q)) if (!ACILAN.has(k)) settings[k] = v;

      // Seçeneksiz Evet/Hayır (ör. eski şablon tohumu): doldurma 'yes'/'no' gönderir, seçenek satırı olmazsa cevap atlanır
      const ham = q.type === 'yes_no' && !q.options?.length ? EVET_HAYIR : (q.options ?? []);
      const secenekler = ham.map((o, i) => ({ value: o.id, label: o.label, sort: i + 1, isOther: false }));
      if (q.allowOther) {
        secenekler.push({ value: DIGER_DEGERI, label: 'Diğer', sort: secenekler.length + 1, isOther: true });
      }

      sorular.push({
        clientId: q.id,
        bolum: bi,
        key,
        type: q.type,
        text: q.text,
        helpText: q.description?.trim() ? q.description : null,
        required: q.required === true,
        settings,
        dimension: q.reportTag?.trim() ? q.reportTag.trim() : null,
        reverse: q.reverse === true,
        sort: sorular.length + 1,
        secenekler,
        satirlar: (q.rows ?? []).map((r, i) => ({ rowKey: r.id, label: r.label, sort: i + 1 })),
        // Kural yalnız ÖNCEKİ sorulara bakabilir (sorunlar() bunu yayından önce denetler),
        // bu yüzden bakılan sorunun key'i bu noktada hep bellidir.
        kosul: q.logic?.rules.length ? jsonLogic(q.logic, keyOf) : null,
      });
    }
  }
  return { bolumler, sorular };
}

/** {match, rules} → JSONLogic. Değişken adı bakılan sorunun key'i (Q3). */
export function jsonLogic(
  logic: NonNullable<DocSoru['logic']>,
  keyOf: Map<string, string>,
): Record<string, unknown> {
  const parca = logic.rules.map((r) => {
    const v = { var: keyOf.get(r.questionId) ?? r.questionId };
    const vals = r.values ?? [];
    switch (r.op) {
      case 'in':
        return { in: [v, vals] };
      case 'not_in':
        return { '!': { in: [v, vals] } };
      case 'gt':
        return { '>': [v, Number(vals[0])] };
      case 'lt':
        return { '<': [v, Number(vals[0])] };
      default: // answered
        return { '!!': v };
    }
  });
  return { [logic.match === 'all' ? 'and' : 'or']: parca };
}

/**
 * Anahtarları sıralı JSON. Postgres jsonb anahtar sırasını kendi düzenine çevirir; özeti
 * (definition_hash) sonradan doğrulayabilmek için sıradan bağımsız biçimden hesaplanır.
 */
export function kanonikJson(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(kanonikJson).join(',')}]`;
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${kanonikJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(x);
}

/** Yayın anlık görüntüsünün özeti (sha256). Doldurma ekranı aynı belgeyi aldığını bununla kanıtlar. */
export const belgeOzeti = (doc: unknown): Buffer => createHash('sha256').update(kanonikJson(doc)).digest();
