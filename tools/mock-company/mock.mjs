// Sahte şirket sunucusu: bağımlılık yok (Node 24). Yalnız geliştirme/test içindir.
// Alan adları mapping.json'da; gerçek sözleşme gelince orası ve bu dosya güncellenir, çekirdek koda dokunulmaz.
//
// Kullanım (kendi terminalinde):
//   node tools/mock-company/mock.mjs send-events        # ÇİP → biz (push): API anahtarlı olay gönderir
//   node tools/mock-company/mock.mjs serve              # sahte portal + (ileride) ÇİP çekme ucu
//   curl -X POST localhost:4010/_close/<dış kimlik>     # talebi kapat → imzalı webhook gider
//
// Ortam değişkenleri:
//   API_BASE=http://localhost:3000/api   API_KEY=ank_...   (send-events)
//   COUNT=5  DUP=1 (aynı kayıt tekrar)  BAD=1 (hatalı satırlar ekle)  EVENT_TYPE=...  DEALER=<kayıtlı bayi adı>
//   PORT=4010  WEBHOOK_URL=http://localhost:3000/api/webhook/portal/<bağlantı id>  WEBHOOK_SECRET=...
//   DROP_ONCE=1   → portal talebi kaydeder ama ilk yanıtı düşürür (zaman aşımı senaryosu)
//   DEDUP=0       → portal aynı reference'ı tekilleştirmez (çift talebi görmek için)
import { createServer } from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const map = JSON.parse(readFileSync(new URL('./mapping.json', import.meta.url), 'utf8'));
const env = process.env;

// Yalnız bu makineye istek atılır: yanlışlıkla canlı adres verilirse gerçek sisteme veri gitmesin.
function yerel(adres, ad) {
  const h = new URL(adres).hostname;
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
  const rows = Array.from({ length: n }, (_, i) => satir(i + 1));
  if (env.DUP) rows.push(rows[0]); // yinelenen kayıt
  if (env.BAD) rows.push({ [map.event.phone]: 'abc', [map.event.date]: 'dün' }, { [map.event.name]: 'telefonsuz' });
  const r = await fetch(`${base}/external/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.API_KEY}` },
    body: JSON.stringify({ eventType: env.EVENT_TYPE, rows }),
  });
  console.log(r.status, await r.text());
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
  createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const govde = req.method === 'POST' ? await oku(req) : '';
    kayit.push({ at: new Date().toISOString(), m: req.method, p: url.pathname });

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
  }).listen(port, '127.0.0.1', () => console.log(`Sahte portal :${port}  (DROP_ONCE=${env.DROP_ONCE ?? 0}, DEDUP=${env.DEDUP ?? 1})`));
}

const komut = process.argv[2];
if (komut === 'send-events') await sendEvents();
else if (komut === 'serve') serve();
else console.log('Komut: send-events | serve');
