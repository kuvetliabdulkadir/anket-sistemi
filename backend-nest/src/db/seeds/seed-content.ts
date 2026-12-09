// Hazır içerik yükleme: JSON dosyasındaki şablonları ve soru bankası sorularını kuruma ekler.
//
// Kullanım (backend-nest klasöründe):
//   npm run seed:content -- --file icerik/hazir-icerik.json          → yalnız ne ekleneceğini gösterir
//   npm run seed:content -- --file icerik/hazir-icerik.json --apply  → veritabanına yazar
//
// Kurallar:
//   - Önce dosyanın tamamı denetlenir (sunucunun taslak ve yayın kuralları); tek hata varsa hiçbir şey yazılmaz.
//   - Aynı adlı kurumsal şablon ya da aynı tip+metinli kurumsal soru varsa atlanır; komut tekrar çalıştırılabilir.
//   - Şablonlar herkese açık (is_corporate), sorular kurumsal (is_approved) eklenir. Sahibi ilk etkin süper yönetici.
//   - Hepsi tek transaction: yarıda kalırsa hiçbiri yazılmaz. Canlıda da çalışır (yalnız --apply ile yazar).
//
// Dosya biçimi (kısaltmalar): seçenek ve satırlar düz metin listesi olabilir, kimlikler (s1, q1, o1) otomatik verilir;
// "required" yazılmazsa açık uçlu sorularda false, diğerlerinde true; scale5 etiketleri varsayılan.
import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { squash } from '../../common/text/text.js';
import {
  bosBelge,
  type SurveyDoc,
} from '../../modules/surveys/lib/survey-doc.js';
import {
  sorunlar,
  yapiHatasi,
} from '../../modules/surveys/lib/survey-validate.js';
import { cmdKacisiniCoz } from './cli-arg.js';

type Soru = Record<string, unknown>;
interface SablonGirdi {
  name: string;
  description?: string;
  privacy: 'anonymous' | 'named';
  sections: { title: string; questions: Soru[] }[];
}
interface BankaGirdi {
  tags?: string[];
  question: Soru;
}

const OLCEK = { left: 'Hiç katılmıyorum', right: 'Tamamen katılıyorum' };
const ACIK_UCLU = new Set(['long_text', 'short_text', 'multi_text']);

/** Düz metin listesini {id,label} listesine çevirir; zaten nesneyse dokunmaz. */
const etiketler = (v: unknown, onek: string) =>
  Array.isArray(v)
    ? v.map((x, i) =>
        typeof x === 'string' ? { id: `${onek}${i + 1}`, label: x } : x,
      )
    : v;

/** Kısaltmaları açar: kimlik, zorunluluk, seçenekler, ölçek etiketleri. */
function soruAc(q: Soru, id: string): Soru {
  const tip = String(q.type);
  const out: Soru = { ...q, id, text: squash(String(q.text ?? '')) };
  out.required =
    typeof q.required === 'boolean' ? q.required : !ACIK_UCLU.has(tip);
  if (q.options !== undefined) out.options = etiketler(q.options, 'o');
  if (q.rows !== undefined) out.rows = etiketler(q.rows, 'r');
  if (tip === 'scale5' && !q.scaleLabels) out.scaleLabels = OLCEK;
  if (tip === 'long_text' && q.maxLength === undefined) out.maxLength = 1000;
  return out;
}

/** Yayını engelleyen sorunlar (taslak yapısı + yayın kuralları); boşsa belge temiz. */
function belgeHatalari(doc: SurveyDoc): string[] {
  const yapi = yapiHatasi(doc.sections);
  if (yapi) return [yapi];
  return sorunlar(doc, { thresholdFloor: 1, thresholdMax: 1000 })
    .filter((s) => s.level === 'error')
    .map((s) => `${s.code}${s.number ? ` (soru ${s.number})` : ''}`);
}

function sablonBelgesi(t: SablonGirdi): SurveyDoc {
  let n = 0;
  const temel = bosBelge();
  return {
    ...temel,
    settings: { ...temel.settings, privacy: t.privacy },
    sections: (t.sections ?? []).map((s, i) => ({
      id: `s${i + 1}`,
      title: s.title,
      questions: (s.questions ?? []).map((q) => soruAc(q, `q${++n}`)),
    })),
  } as SurveyDoc;
}

function argOku(ad: string): string | null {
  const i = process.argv.indexOf(ad);
  return i >= 0 && process.argv[i + 1]
    ? cmdKacisiniCoz(process.argv[i + 1])
    : null;
}

async function main(): Promise<void> {
  const dosya = argOku('--file');
  const uygula = process.argv.includes('--apply');
  if (!dosya)
    throw new Error(
      'Kullanım: npm run seed:content -- --file icerik/hazir-icerik.json [--apply]',
    );

  const veri = JSON.parse(readFileSync(dosya, 'utf8')) as {
    templates?: SablonGirdi[];
    library?: BankaGirdi[];
  };
  const sablonlar = veri.templates ?? [];
  const banka = veri.library ?? [];

  // 1) Denetim: hepsi temiz değilse dur
  const hatalar: string[] = [];
  const belgeler = sablonlar.map((t) => {
    if (!t.name?.trim()) hatalar.push('Adı boş şablon var');
    if (t.privacy !== 'anonymous' && t.privacy !== 'named')
      hatalar.push(`${t.name}: privacy anonymous ya da named olmalı`);
    const doc = sablonBelgesi(t);
    for (const h of belgeHatalari(doc))
      hatalar.push(`Şablon "${t.name}": ${h}`);
    return doc;
  });
  const sorular = banka.map((b, i) => {
    const q = soruAc(b.question ?? {}, 'q1');
    const doc = {
      ...bosBelge(),
      settings: { ...bosBelge().settings, privacy: 'named' },
      sections: [{ id: 's1', title: 'Banka', questions: [q] }],
    } as SurveyDoc;
    for (const h of belgeHatalari(doc))
      hatalar.push(`Soru ${i + 1} "${String(q.text)}": ${h}`);
    return { q, tags: (b.tags ?? []).map((x) => x.trim()).filter(Boolean) };
  });
  if (hatalar.length)
    throw new Error(
      `Dosyada ${hatalar.length} hata var, hiçbir şey yazılmadı:\n  ${hatalar.join('\n  ')}`,
    );

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = await pool.connect();
  try {
    const kurum = (
      await db.query('SELECT id FROM sys.tenants ORDER BY id LIMIT 1')
    ).rows[0]?.id as string | undefined;
    if (!kurum)
      throw new Error('Kurum yok: önce npm run seed:admin çalıştırılmalı.');
    const sahip = (
      await db.query(
        `SELECT id FROM iam.users WHERE tenant_id = $1 AND is_super_admin AND status = 'active' ORDER BY id LIMIT 1`,
        [kurum],
      )
    ).rows[0]?.id as string | undefined;
    if (!sahip) throw new Error('Kurumda etkin süper yönetici yok.');

    await db.query('BEGIN');
    let sEk = 0;
    let sAtla = 0;
    for (const [i, t] of sablonlar.entries()) {
      const var_ = await db.query(
        'SELECT 1 FROM survey.templates WHERE tenant_id = $1 AND is_corporate AND lower(name) = lower($2)',
        [kurum, t.name.trim()],
      );
      if (var_.rowCount) {
        sAtla++;
        console.log(`  şablon atlandı (var): ${t.name}`);
        continue;
      }
      await db.query(
        `INSERT INTO survey.templates (tenant_id, name, purpose, suggested_mode, definition, created_by, is_corporate)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, true)`,
        [
          kurum,
          t.name.trim(),
          t.description ?? null,
          t.privacy,
          JSON.stringify(belgeler[i]),
          sahip,
        ],
      );
      sEk++;
      console.log(`  şablon eklenecek: ${t.name}`);
    }

    let qEk = 0;
    let qAtla = 0;
    const gorulen = new Set<string>();
    for (const { q, tags } of sorular) {
      const anahtar = `${String(q.type)}|${String(q.text)}`;
      const var_ = await db.query(
        `SELECT 1 FROM survey.library_items
          WHERE (tenant_id IS NULL OR (tenant_id = $1 AND is_approved)) AND type::text = $2 AND text = $3`,
        [kurum, q.type, q.text],
      );
      if (var_.rowCount || gorulen.has(anahtar)) {
        qAtla++;
        continue;
      }
      gorulen.add(anahtar);
      await db.query(
        `INSERT INTO survey.library_items (tenant_id, type, text, payload, tags, is_approved, created_by)
         VALUES ($1, $2::survey.question_type, $3, $4::jsonb, $5, true, $6)`,
        [kurum, q.type, q.text, JSON.stringify(q), tags, sahip],
      );
      qEk++;
    }
    console.log(
      `  soru bankası: ${qEk} eklenecek, ${qAtla} atlandı (zaten var)`,
    );

    if (uygula) {
      await db.query('COMMIT');
      console.log(
        `Yazıldı: ${sEk} şablon (${sAtla} atlandı), ${qEk} soru (${qAtla} atlandı).`,
      );
    } else {
      await db.query('ROLLBACK');
      console.log(
        `Deneme: ${sEk} şablon ve ${qEk} soru eklenecekti; hiçbir şey yazılmadı. Yazmak için --apply ekleyin.`,
      );
    }
  } catch (e) {
    await db.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    db.release();
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
