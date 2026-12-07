// Deneme şablonları tohumu (yalnız GELİŞTİRME ve deneme ortamı için).
//
// Neden gerekiyor: Şablonlar ekranı boş veritabanında boş görünüyor; "Kullan", önizleme ve
// "Şablondan başla" akışlarını denemek için herkese açık şablon gerekiyor (kullanıcı isteği 19 Kasım).
// Bunlar ÜRÜNÜN hazır şablonları DEĞİL: hazır sistem şablonları en sona bırakıldı.
//
// Kullanım: npm run seed:templates   → kurumun eksik şablonlarını ekler (aynı adlı varsa atlar)
//
// Kurum: diğer tohumlar gibi ilk kurum. Sahibi kurumun ilk etkin süper yöneticisi; hepsi herkese açık.
// Her belge eklenmeden önce sunucunun yapı denetiminden geçer (survey-validate).
// Canlı sunucuda çalıştırılmaz: NODE_ENV=production ise reddeder.
import { Pool } from 'pg';
import { bosBelge, type SurveyDoc } from '../../modules/surveys/lib/survey-doc.js';
import { yapiHatasi } from '../../modules/surveys/lib/survey-validate.js';

/** Kısaltmalar: seçenek listesi ve soru üreticileri. */
const sec = (...etiketler: string[]) => etiketler.map((label, i) => ({ id: `o${i + 1}`, label }));
const OLCEK = { left: 'Hiç katılmıyorum', right: 'Tamamen katılıyorum' };
const EVET_HAYIR = [{ id: 'yes', label: 'Evet' }, { id: 'no', label: 'Hayır' }];
const olcek = (id: string, text: string, reportTag?: string) =>
  ({ id, type: 'scale5', text, required: true, scaleLabels: OLCEK, ...(reportTag ? { reportTag } : {}) });
const acik = (id: string, text: string) => ({ id, type: 'long_text', text, required: false, maxLength: 1000 });

interface Tohum {
  name: string;
  description: string;
  privacy: 'anonymous' | 'named';
  sections: { id: string; title: string; questions: Record<string, unknown>[] }[];
}

const TOHUMLAR: Tohum[] = [
  {
    name: 'Çalışan Bağlılık Anketi',
    description: 'Genel memnuniyet, yönetici ilişkisi ve çalışma ortamı. Yılda bir ya da iki kez önerilir.',
    privacy: 'anonymous',
    sections: [
      {
        id: 's1',
        title: 'Genel',
        questions: [
          olcek('q1', 'Bu kurumda çalışmaktan gurur duyuyorum.', 'Bağlılık'),
          olcek('q2', 'Bir yıl sonra da burada çalışıyor olmayı isterim.', 'Bağlılık'),
          olcek('q3', 'Yaptığım işin kuruma katkısını görebiliyorum.', 'Anlam'),
        ],
      },
      {
        id: 's2',
        title: 'Yönetici ve ortam',
        questions: [
          {
            id: 'q4',
            type: 'matrix',
            text: 'Aşağıdaki ifadelere ne ölçüde katılıyorsunuz?',
            required: true,
            rows: sec('Yöneticim bana zamanında geri bildirim verir', 'Ekibimde fikirlerimi rahatça söyleyebilirim', 'İşimi yapmak için gereken araçlara sahibim'),
            options: sec('Katılmıyorum', 'Kararsızım', 'Katılıyorum'),
          },
          { id: 'q5', type: 'nps', text: 'Bu kurumu çalışmak için bir arkadaşınıza ne olasılıkla önerirsiniz?', required: true },
          acik('q6', 'Kurumda neyin değişmesini isterdiniz?'),
        ],
      },
    ],
  },
  {
    name: 'Aylık Nabız',
    description: 'Her ay tekrarlanan 3 soruluk kısa anket; eğilimi izlemek için.',
    privacy: 'anonymous',
    sections: [
      {
        id: 's1',
        title: 'Bu ay',
        questions: [
          olcek('q1', 'Bu ay işimden genel olarak memnunum.', 'Memnuniyet'),
          {
            id: 'q2',
            type: 'single',
            text: 'Bu ayki iş yükünüzü nasıl tanımlarsınız?',
            required: true,
            options: sec('Az', 'Dengeli', 'Yoğun', 'Çok yoğun'),
          },
          acik('q3', 'Eklemek istediğiniz bir şey var mı?'),
        ],
      },
    ],
  },
  {
    name: 'eNPS',
    description: 'Çalışan tavsiye skoru ve kısa nedeni. Çeyrek dönemlerde önerilir.',
    privacy: 'anonymous',
    sections: [
      {
        id: 's1',
        title: 'Tavsiye',
        questions: [
          { id: 'q1', type: 'nps', text: 'Bu kurumu çalışmak için bir arkadaşınıza ne olasılıkla önerirsiniz?', required: true },
          acik('q2', 'Puanınızın en önemli nedeni nedir?'),
        ],
      },
    ],
  },
  {
    name: 'Eğitim Değerlendirme',
    description: 'Eğitim sonrası katılımcı geri bildirimi: içerik, eğitmen ve uygulanabilirlik.',
    privacy: 'named',
    sections: [
      {
        id: 's1',
        title: 'Eğitim',
        questions: [
          { id: 'q1', type: 'star', text: 'Eğitimi genel olarak nasıl puanlarsınız?', required: true },
          olcek('q2', 'Eğitmen konuyu anlaşılır biçimde anlattı.', 'Eğitmen'),
          olcek('q3', 'Öğrendiklerimi işimde kullanabilirim.', 'Uygulanabilirlik'),
          { id: 'q4', type: 'yes_no', text: 'Bu eğitimi bir çalışma arkadaşınıza önerir misiniz?', required: true, options: EVET_HAYIR },
          acik('q5', 'Eğitimin daha iyi olması için önerileriniz'),
        ],
      },
    ],
  },
  {
    name: 'İş Sağlığı ve Güvenliği Algısı',
    description: 'Çalışanların iş güvenliği uygulamalarını nasıl gördüğü; saha ve ofis için.',
    privacy: 'anonymous',
    sections: [
      {
        id: 's1',
        title: 'Güvenlik',
        questions: [
          olcek('q1', 'Çalıştığım alanda kendimi güvende hissediyorum.', 'Güvenlik algısı'),
          olcek('q2', 'Güvenlik kurallarına uymayan bir durumu çekinmeden bildirebilirim.', 'Bildirim kültürü'),
          { id: 'q3', type: 'yes_no', text: 'Son 6 ayda iş güvenliği eğitimi aldınız mı?', required: true, options: EVET_HAYIR },
          {
            id: 'q4',
            type: 'multi',
            text: 'En çok hangi konularda iyileştirme gerekiyor?',
            required: false,
            options: sec('Kişisel koruyucu donanım', 'Makine güvenliği', 'Ergonomi', 'Acil durum tatbikatı', 'Uyarı levhaları'),
            maxSelect: 3,
          },
          acik('q5', 'Gördüğünüz bir risk varsa kısaca yazınız'),
        ],
      },
    ],
  },
  {
    name: 'Müşteri Memnuniyeti',
    description: 'Hizmet sonrası müşteri geri bildirimi: memnuniyet, tavsiye ve öneriler.',
    privacy: 'named',
    sections: [
      {
        id: 's1',
        title: 'Deneyiminiz',
        questions: [
          { id: 'q1', type: 'star', text: 'Aldığınız hizmetten ne kadar memnunsunuz?', required: true },
          {
            id: 'q2',
            type: 'single',
            text: 'Talebiniz ne kadar sürede çözüldü?',
            required: true,
            options: sec('Aynı gün', '1–3 gün', '1 haftadan uzun', 'Henüz çözülmedi'),
          },
          { id: 'q3', type: 'nps', text: 'Bizi bir tanıdığınıza ne olasılıkla önerirsiniz?', required: true },
          acik('q4', 'Hizmetimizi nasıl iyileştirebiliriz?'),
        ],
      },
    ],
  },
];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') throw new Error('Deneme tohumu canlı sunucuda çalıştırılmaz.');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const kurum = (await pool.query('SELECT id FROM sys.tenants ORDER BY id LIMIT 1')).rows[0]?.id as string | undefined;
    if (!kurum) throw new Error('Kurum yok: önce npm run seed:admin çalıştırılmalı.');
    const sahip = (
      await pool.query(
        `SELECT id FROM iam.users WHERE tenant_id = $1 AND is_super_admin AND status = 'active' ORDER BY id LIMIT 1`,
        [kurum],
      )
    ).rows[0]?.id as string | undefined;
    if (!sahip) throw new Error('Kurumda etkin süper yönetici yok.');

    let eklenen = 0;
    for (const t of TOHUMLAR) {
      const bozuk = yapiHatasi(t.sections);
      if (bozuk) throw new Error(`${t.name}: belge bozuk (${bozuk})`);
      const var_ = await pool.query(
        'SELECT 1 FROM survey.templates WHERE tenant_id = $1 AND is_corporate AND lower(name) = lower($2)',
        [kurum, t.name],
      );
      if (var_.rowCount) {
        console.log(`  atlandı (var): ${t.name}`);
        continue;
      }
      const temel = bosBelge();
      const doc: SurveyDoc = { ...temel, settings: { ...temel.settings, privacy: t.privacy }, sections: t.sections };
      await pool.query(
        `INSERT INTO survey.templates (tenant_id, name, purpose, suggested_mode, definition, created_by, is_corporate)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, true)`,
        [kurum, t.name, t.description, t.privacy, JSON.stringify(doc), sahip],
      );
      eklenen += 1;
      console.log(`  eklendi: ${t.name}`);
    }
    console.log(`Şablon tohumu bitti: ${eklenen} yeni şablon.`);
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
