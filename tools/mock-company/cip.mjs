// Sahte ÇİP: kişi ve birim listesi veren uçlar (anket sistemi bunları Ayarlar → Kişi kaynağı'ndan çeker).
// Veri sabit tohumla üretilir (her açılışta aynı şirket). DATA_FILE verilirse değişiklikler o dosyada
// saklanır, sunucu yeniden başlayınca kaldığı yerden devam eder.
//
// Uçlar (CIP_KEY ile: Authorization: Bearer <CIP_KEY>):
//   GET /cip/units    → [{ kod, ad, ustKod, tur }]
//   GET /cip/people   → { items: [{ sicilNo, ad, soyad, cepTelefonu, eposta, birim: { kod, ad }, tur }] }
// Tanıtım için durum değiştiren uçlar (anahtarsız; sunucu yalnız 127.0.0.1'de dinler):
//   POST /_cip/hire                  rastgele yeni çalışan ekler
//   POST /_cip/leave/<sicilNo>       çalışanı listeden çıkarır (işten ayrıldı)
//   POST /_cip/move/<sicilNo>?birim=KT-MGZ-GRS-02   birimini değiştirir
//   POST /_cip/rename/<sicilNo>?ad=Ayşe     adını değiştirir
//   POST /_cip/reset                 tohumdaki ilk hâline döner
//   GET  /_cip/state                 özet
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';

const ADLAR = ['Ayşe', 'Mehmet', 'Fatma', 'Ahmet', 'Zeynep', 'Mustafa', 'Elif', 'Ali', 'Emine', 'Hüseyin', 'Merve', 'Murat',
  'Esra', 'İbrahim', 'Büşra', 'Hasan', 'Selin', 'Emre', 'Derya', 'Burak'];
const SOYADLAR = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Yıldız', 'Aydın', 'Öztürk', 'Arslan', 'Doğan', 'Kılıç',
  'Aslan', 'Çetin', 'Kara', 'Koç', 'Kurt', 'Özdemir', 'Şimşek'];

// Birimler: Kuvetli Ticaret örnek ağacı (kuvetli-birimler.json; dış API ile gönderilenle aynı kodlar)
const AGAC = JSON.parse(readFileSync(new URL('./kuvetli-birimler.json', import.meta.url), 'utf8'));
const BIRIMLER = AGAC.rows.map((r) => ({ kod: r.code, ad: r.name, ustKod: r.parentCode ?? '', tur: r.type ?? AGAC.defaultType }));
// Tür başına çalışan sayısı: her birimde gerçekçi bir kadro
const KADRO = { Departman: 3, 'Bölge': 1, Bayi: 2, 'Mağaza': 2, 'Alım-Satış Noktası': 2, 'Tüccar': 1, Tesis: 4 };
const CALISILAN = BIRIMLER.flatMap((b) => Array(KADRO[b.tur] ?? 1).fill(b.kod));

/** Basit sabit tohumlu rastgele (her açılışta aynı liste). */
function tohum(n) {
  let x = n;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
}

// birim verilmezse rastgele (yeni işe alım); MY_PHONE verilirse 1. kişinin telefonu o olur (gerçek SMS denemesi)
function kisi(i, r, birim = CALISILAN[Math.floor(r() * CALISILAN.length)], telefon) {
  const ad = ADLAR[Math.floor(r() * ADLAR.length)];
  const soyad = SOYADLAR[Math.floor(r() * SOYADLAR.length)];
  const eposta = `${ad}.${soyad}${i}`.toLocaleLowerCase('tr').replace(/[çğıöşü]/g, (c) => 'cgiosu'['çğıöşü'.indexOf(c)]);
  return {
    sicilNo: `P${String(1000 + i)}`,
    ad,
    soyad,
    // 0555 900 00 00'dan başlayan sahte numaralar
    cepTelefonu: telefon || `0555900${String(i).padStart(4, '0')}`,
    eposta: `${eposta}@ornek-sirket.test`,
    birim: { kod: birim, ad: BIRIMLER.find((b) => b.kod === birim).ad },
    tur: 'employee',
  };
}

function ilkHal(env = {}) {
  const r = tohum(42);
  // Her birime kadrosu kadar kişi (sırayla); toplam ~CALISILAN.length
  const people = CALISILAN.map((kod, i) => kisi(i + 1, r, kod, i === 0 ? env.MY_PHONE : undefined));
  return { units: BIRIMLER.map((b) => ({ ...b })), people, sonraki: people.length + 1 };
}

export function cipKur(env) {
  const dosya = env.DATA_FILE;
  let veri = dosya && existsSync(dosya) ? JSON.parse(readFileSync(dosya, 'utf8')) : ilkHal(env);
  const kaydet = () => dosya && writeFileSync(dosya, JSON.stringify(veri, null, 2));
  const anahtarTamam = (req) => {
    if (!env.CIP_KEY) return false;
    const a = Buffer.from(req.headers.authorization ?? '');
    const b = Buffer.from(`Bearer ${env.CIP_KEY}`);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  /** İsteği karşıladıysa true döner. */
  return function cipIstek(req, url, json) {
    const p = url.pathname;
    if (p === '/cip/units' || p === '/cip/people') {
      if (!anahtarTamam(req)) return json(401, { error: 'anahtar geçersiz (CIP_KEY)' }), true;
      return json(200, p === '/cip/units' ? veri.units : { items: veri.people }), true;
    }
    if (p === '/_cip/state') {
      return json(200, { birim: veri.units.length, kisi: veri.people.length, sonSicil: veri.people.at(-1)?.sicilNo }), true;
    }
    if (req.method !== 'POST' || !p.startsWith('/_cip/')) return false;

    const [, , islem, sicil] = p.split('/');
    const k = sicil ? veri.people.find((x) => x.sicilNo === decodeURIComponent(sicil)) : null;
    if (islem === 'reset') veri = ilkHal(env);
    else if (islem === 'hire') {
      const yeni = kisi(veri.sonraki, tohum(Date.now() % 100000));
      veri.sonraki += 1;
      veri.people.push(yeni);
      kaydet();
      return json(200, { eklendi: yeni }), true;
    } else if (!k) return json(404, { error: 'sicil bulunamadı' }), true;
    else if (islem === 'leave') veri.people = veri.people.filter((x) => x !== k);
    else if (islem === 'move') {
      const b = veri.units.find((x) => x.kod === url.searchParams.get('birim'));
      if (!b) return json(400, { error: 'birim kodu yok', birimler: veri.units.map((x) => x.kod) }), true;
      k.birim = { kod: b.kod, ad: b.ad };
    } else if (islem === 'rename') {
      const ad = url.searchParams.get('ad');
      if (!ad) return json(400, { error: '?ad= gerekli' }), true;
      k.ad = ad;
    } else return json(404, { error: 'bilinmeyen işlem' }), true;
    kaydet();
    return json(200, { tamam: islem, kisi: k ?? null, toplam: veri.people.length }), true;
  };
}
