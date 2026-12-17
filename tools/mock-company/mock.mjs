// Sahte şirket sunucusu: bağımlılık yok (Node 24). Yalnız geliştirme/test içindir.
// Alan adları mapping.json'da; gerçek sözleşme gelince orası ve bu dosya güncellenir, çekirdek koda dokunulmaz.
//
// Kullanım (kendi terminalinde):
//   node tools/mock-company/mock.mjs send-events        # ÇİP → biz (push): API anahtarlı olay gönderir
//   node tools/mock-company/mock.mjs serve              # sahte portal + ÇİP kişi/birim listesi (cip.mjs)
//   curl -X POST localhost:4010/_close/<dış kimlik>     # talebi kapat → imzalı webhook gider
//   curl -X POST localhost:4010/_cip/hire               # ÇİP'e yeni çalışan ekle (diğerleri cip.mjs başında)
//
// Ortam değişkenleri:
//   API_BASE=http://localhost:3000/api   API_KEY=ank_...   (send-events)
//   COUNT=5  DUP=1 (aynı kayıt tekrar)  BAD=1 (hatalı satırlar ekle)  EVENT_TYPE=...  DEALER=<kayıtlı bayi adı>
//   SIGN_SECRET=whsec_...  → olaylar X-Signature ile imzalanır (Ayarlar → Olay kaynağı → imza anahtarı)
//   EVERY=300              → send-events durmaz, her 300 sn'de bir gönderir (tanıtım için canlı akış)
//   SENARYO=kuvetli        → Kuvetli Ticaret ağacındaki mağaza/alım noktası/tüccar/online mağazalara olay
//   MY_PHONE=05xx...       → ilk satırın (ve serve'de ilk çalışanın) telefonu; gerçek SMS yalnız buna gitsin
//   CANLI=1                → API_BASE https canlı adres olabilir (bilerek canlıya gönderim)
//   CIP_KEY=...  DATA_FILE=/yol/cip.json   (serve: kişi/birim uçlarının anahtarı ve kalıcı veri dosyası)
//   PORT=4010  WEBHOOK_URL=http://localhost:3000/api/webhook/portal/<bağlantı id>  WEBHOOK_SECRET=...
//   DROP_ONCE=1   → portal talebi kaydeder ama ilk yanıtı düşürür (zaman aşımı senaryosu)
//   DEDUP=0       → portal aynı reference'ı tekilleştirmez (çift talebi görmek için)
import { createServer } from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cipKur } from './cip.mjs';

const map = JSON.parse(readFileSync(new URL('./mapping.json', import.meta.url), 'utf8'));
const env = process.env;

// Yalnız bu makineye istek atılır: yanlışlıkla canlı adres verilirse gerçek sisteme veri gitmesin.
// CANLI=1: bilerek canlı adrese gönderim (yalnız https)
function yerel(adres, ad) {
  const u = new URL(adres);
  if (env.CANLI === '1' && u.protocol === 'https:') return adres;
  const h = u.hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(h)) throw new Error(`${ad} yalnız localhost olabilir (verilen: ${h})`);
  return adres;
}

// ---------- ÇİP → biz (push) ----------
async function sendEvents() {
  if (!env.API_KEY) throw new Error('API_KEY gerekli (Ayarlar → API anahtarı, kapsam events:write)');
  const base = yerel(env.API_BASE ?? 'http://localhost:3000/api', 'API_BASE');
  const n = Number(env.COUNT ?? 5);
  const bugun = new Date().toISOString().slice(0, 10);
  const satir = (i) => ({
    [map.event.phone]: `905550${String(100000 + i).slice(-6)}`,
    [map.event.name]: `Deneme Kişi ${i}`,
    [map.event.dealer]: env.DEALER ?? 'Deneme Bayi', // DB'de olan bir bayi adı verilmeli (yoksa unknown_dealer)
    [map.event.date]: bugun,
    ...(env.EVENT_TYPE ? { [map.event.type]: env.EVENT_TYPE } : {}),
  });
  // Aralıklı gönderimde her turda farklı numaralar: aynı olay "tekrar" sayılmasın
  const tur = env.EVERY ? Math.floor(Date.now() / 1000) % 100000 : 0;
  const rows = env.SENARYO === 'kuvetli'
    ? kuvetliSatirlari(n, tur, bugun)
    : Array.from({ length: n }, (_, i) => satir(tur * 10 + i + 1));
  if (env.DUP) rows.push(rows[0]); // yinelenen kayıt
  if (env.BAD) rows.push({ [map.event.phone]: 'abc', [map.event.date]: 'dün' }, { [map.event.name]: 'telefonsuz' });
  // Kuvetli senaryosunda türler satırda; yeni tür adları (Fındık alımı…) onaysız açılsın
  const body = JSON.stringify(env.SENARYO === 'kuvetli' ? { rows, confirmNewTypes: true } : { eventType: env.EVENT_TYPE, rows });
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${env.API_KEY}` };
  // İmza: ham gövdenin HMAC-SHA256'sı (anket sistemi aynı baytlar üzerinden doğrular)
  if (env.SIGN_SECRET) headers['x-signature'] = 'sha256=' + createHmac('sha256', env.SIGN_SECRET).update(body).digest('hex');
  const r = await fetch(`${base}/external/events`, { method: 'POST', headers, body });
  console.log(new Date().toLocaleTimeString('tr-TR'), r.status, await r.text());
}

// Kuvetli Ticaret: mağaza → satış, alım noktası/tüccar → fındık alımı, online mağaza → online sipariş
const AGAC = JSON.parse(readFileSync(new URL('./kuvetli-birimler.json', import.meta.url), 'utf8'));
const NOKTALAR = AGAC.rows.filter((r) => ['Bayi', 'Mağaza', 'Alım-Satış Noktası', 'Tüccar'].includes(r.type));
const MUSTERI = ['Ayşe', 'Mehmet', 'Fatma', 'Ahmet', 'Zeynep', 'Mustafa', 'Elif', 'Ali', 'Hatice', 'Osman', 'Gül', 'Recep'];
const SOY = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Aydın', 'Karadeniz', 'Fındıkçı', 'Öztürk', 'Arslan'];
function olayTuru(r) {
  if (r.code.startsWith('KT-ETC')) return 'Online sipariş teslim edildi';
  if (r.type === 'Alım-Satış Noktası' || r.type === 'Tüccar') return 'Fındık alımı';
  return 'Satış tamamlandı';
}
function kuvetliSatirlari(n, tur, bugun) {
  return Array.from({ length: n }, (_, i) => {
    const k = tur * 10 + i + 1;
    const nokta = NOKTALAR[(k * 7) % NOKTALAR.length];
    return {
      [map.event.phone]: i === 0 && env.MY_PHONE ? env.MY_PHONE : `0555901${String(k).padStart(4, '0').slice(-4)}`,
      [map.event.name]: `${MUSTERI[k % MUSTERI.length]} ${SOY[(k * 3) % SOY.length]}`,
      [map.event.dealer]: nokta.name,
      [map.event.date]: bugun,
      [map.event.type]: olayTuru(nokta),
    };
  });
}

async function sendEventsLoop() {
  const saniye = Number(env.EVERY);
  if (!env.EVERY) return sendEvents();
  if (!(saniye >= 10)) throw new Error('EVERY en az 10 (saniye) olmalı');
  for (;;) {
    await sendEvents().catch((e) => console.error('gönderilemedi:', e.message));
    await new Promise((ok) => setTimeout(ok, saniye * 1000));
  }
}

// ---------- sahte portal ----------
const talepler = new Map(); // dış kimlik → {reference, status, body}
const referanslar = new Map(); // reference → dış kimlik
const kayit = []; // gelen istekler (hata ayıklama)
let dusurulen = new Set();

const oku = (req) =>
  new Promise((ok) => {
    const p = [];
    req.on('data', (c) => p.push(c));
    req.on('end', () => ok(Buffer.concat(p).toString('utf8')));
  });
const json = (res, kod, v) => {
  res.writeHead(kod, { 'content-type': 'application/json' });
  res.end(JSON.stringify(v));
};

async function webhookGonder(id) {
  if (!env.WEBHOOK_URL || !env.WEBHOOK_SECRET) return 'WEBHOOK_URL/WEBHOOK_SECRET yok, gönderilmedi';
  const govde = JSON.stringify({ [map.portal.webhookId]: id, [map.portal.status]: 'closed' });
  const imza = createHmac('sha256', env.WEBHOOK_SECRET).update(govde).digest('hex');
  const r = await fetch(yerel(env.WEBHOOK_URL, 'WEBHOOK_URL'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', [map.portal.signatureHeader]: `sha256=${imza}` },
    body: govde,
  });
  return `${r.status} ${await r.text()}`;
}

function serve() {
  const port = Number(env.PORT ?? 4010);
  const cip = cipKur(env);
  createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const govde = req.method === 'POST' ? await oku(req) : '';
    kayit.push({ at: new Date().toISOString(), m: req.method, p: url.pathname });
    if (cip(req, url, (kod, v) => json(res, kod, v))) return;

    if (req.method === 'POST' && url.pathname === map.portal.createPath) {
      const t = JSON.parse(govde || '{}');
      const ref = t[map.portal.reference];
      let id = env.DEDUP === '0' ? undefined : referanslar.get(ref);
      if (!id) {
        id = `MOCK-${randomUUID().slice(0, 8)}`;
        talepler.set(id, { reference: ref, status: 'open', body: t });
        referanslar.set(ref, id);
      }
      // Talep kaydedildi ama yanıt kaybolur: istemci zaman aşımı görür, sonra tekrar dener
      if (env.DROP_ONCE && !dusurulen.has(ref)) {
        dusurulen.add(ref);
        return req.socket.destroy();
      }
      return json(res, 200, { id });
    }
    const durum = url.pathname.match(/^\/tickets\/([^/]+)$/);
    if (req.method === 'GET' && durum) {
      const t = talepler.get(durum[1]);
      return t ? json(res, 200, { status: t.status }) : json(res, 404, { error: 'yok' });
    }
    const kapat = url.pathname.match(/^\/_close\/([^/]+)$/);
    if (req.method === 'POST' && kapat) {
      const t = talepler.get(kapat[1]);
      if (!t) return json(res, 404, { error: 'yok' });
      t.status = 'closed';
      return json(res, 200, { webhook: await webhookGonder(kapat[1]) });
    }
    if (url.pathname === '/_state') {
      return json(res, 200, { talepler: Object.fromEntries(talepler), toplam: talepler.size, kayit: kayit.slice(-50) });
    }
    json(res, 404, { error: 'bilinmeyen uç' });
  // HOST: canlıda API yerel adrese (127.x) istek atmaz; sunucunun kendi IP'si verilir, dışarıyı ufw keser
  }).listen(port, env.HOST || '127.0.0.1', () =>
    console.log(
      `Sahte portal + ÇİP ${env.HOST || '127.0.0.1'}:${port}  (DROP_ONCE=${env.DROP_ONCE ?? 0}, DEDUP=${env.DEDUP ?? 1}, CIP_KEY=${env.CIP_KEY ? 'var' : 'YOK — /cip uçları 401 döner'})`,
    ),
  );
}

const komut = process.argv[2];
if (komut === 'send-events') await sendEventsLoop();
else if (komut === 'serve') serve();
else console.log('Komut: send-events | serve');
