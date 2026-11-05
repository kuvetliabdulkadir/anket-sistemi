// İşlem Logları için örnek geçmiş (son 120 gün, her gün 3–9 kayıt; tohumlu rastgele, her açılışta aynı).
// Kurallar seed'de de geçerli: cevap içeriği yok, telefon maskeli, anonim ankette kişi bazlı davet olayı yok
// (gönderimler yalnız toplu kayıt: "148 kişi"). Hatırlatma yalnız isimli anketlerde kişi sayısıyla yazılır.
import type { AuditEntry } from './audit';
import { createRandom } from './random';

type Seed = Omit<AuditEntry, 'id' | 'at' | 'ip' | 'device' | 'userId' | 'userName' | 'result'> & { by?: User; result?: AuditEntry['result'] };
interface User { id: string; name: string; ip: string; device: string }

const U: Record<string, User> = {
  admin: { id: 'u-admin', name: 'Abdulkadir K.', ip: '10.0.4.21', device: 'Chrome · Windows' },
  ik: { id: 'u-ik', name: 'Ayşe Kaya', ip: '10.0.4.35', device: 'Edge · Windows' },
  birim: { id: 'u-birim', name: 'Mehmet Ak', ip: '10.0.6.12', device: 'Chrome · Windows' },
  selin: { id: 'u-4', name: 'Selin Doğan', ip: '10.0.4.52', device: 'Chrome · macOS' },
  burak: { id: 'u-5', name: 'Burak Çelik', ip: '85.105.44.17', device: 'Safari · iPhone' },
  murat: { id: 'u-8', name: 'Murat Koç', ip: '10.0.5.9', device: 'Chrome · Windows' },
};
const ANON = ['Çalışan Bağlılık Anketi', 'Yemekhane Memnuniyeti', 'Aylık Nabız — Ekim', 'eNPS — 3. Çeyrek', 'Aylık Nabız — Eylül', 'İş Güvenliği Değerlendirmesi'];
const NAMED = ['İşe Uyum — Yeni Başlayanlar', 'Eğitim Değerlendirmesi — Liderlik', 'Satış Sonrası Memnuniyet'];
const PEOPLE = ['Kemal Yıldız', 'Zeynep Aydın', 'Hasan Şen', 'Fatma Öz', 'Emre Tunç', 'Seda Kılıç', 'Ali Rıza Kaya', 'Nur Erdem'];
const UNITS = ['Üretim Tesisi', 'Merkez Ofis', 'Kapalıçarşı Mağazası', 'Ege Bölgesi Bayileri'];

/** Ağırlıklı örnek işlemler: [ağırlık, üretici] */
function catalog(r: ReturnType<typeof createRandom>): [number, () => Seed][] {
  const anon = () => r.pick(ANON);
  const named = () => r.pick(NAMED);
  const anySurvey = () => (r.next() < 0.7 ? anon() : named());
  const tail = () => String(r.int(1000, 9999));
  return [
    [10, () => ({ by: r.pick([U.admin, U.ik, U.ik, U.birim, U.selin, U.burak, U.murat]), category: 'login', action: 'login', target: 'Portal' })],
    [1, () => ({ by: { id: '', name: 'Bilinmeyen', ip: '193.140.12.8', device: 'curl' }, category: 'login', action: 'loginDenied', target: 'Portal', result: 'denied', meta: { reason: 'İmza geçersiz' } })],
    [3, () => ({ by: U.ik, category: 'survey', action: 'surveyCreated', target: anySurvey() })],
    [3, () => ({ by: U.ik, category: 'survey', action: 'surveyPublished', target: anySurvey(), meta: { version: String(r.int(1, 3)) } })],
    [1, () => ({ by: U.ik, category: 'survey', action: 'surveyArchived', target: anon() })],
    [3, () => ({ by: r.pick([U.ik, U.murat]), category: 'dispatch', action: 'dispatchStarted', target: `${anon()} gönderimi`, meta: { recipients: String(r.int(40, 420)), channel: 'SMS' } })],
    [2, () => ({ by: U.burak, category: 'dispatch', action: 'dispatchStarted', target: `${named()} gönderimi`, meta: { recipients: String(r.int(12, 80)), channel: 'SMS' } })],
    [2, () => ({ by: U.ik, category: 'dispatch', action: 'reminderSent', target: `${named()} gönderimi`, meta: { recipients: String(r.int(5, 40)) } })],
    [9, () => ({ by: r.pick([U.ik, U.ik, U.selin, U.murat]), category: 'reportView', action: 'reportViewed', target: anySurvey() })],
    [1, () => ({ by: U.selin, category: 'reportView', action: 'reportViewed', target: named(), result: 'denied', meta: { reason: 'Rapor paylaşılmamış' } })],
    [3, () => ({ by: r.pick([U.ik, U.selin]), category: 'export', action: 'reportExported', target: anySurvey(), meta: { format: r.pick(['Excel', 'PDF']) } })],
    [1, () => ({ by: U.birim, category: 'export', action: 'peopleExported', target: r.pick(UNITS), meta: { rows: String(r.int(30, 600)) } })],
    [3, () => ({ by: U.birim, category: 'people', action: 'personChanged', target: r.pick(PEOPLE), diff: [{ field: 'phone', before: `•••• ${tail()}`, after: `•••• ${tail()}` }] })],
    [2, () => ({ by: U.birim, category: 'people', action: 'personCreated', target: r.pick(PEOPLE), meta: { unit: r.pick(UNITS) } })],
    [1, () => ({ by: U.birim, category: 'people', action: 'peopleImported', target: 'personel_listesi.xlsx', meta: { added: String(r.int(2, 40)), updated: String(r.int(0, 120)) } })],
    [1, () => ({ by: U.birim, category: 'people', action: 'peopleDeactivated', target: r.pick(UNITS), meta: { count: String(r.int(2, 14)) } })],
    [1, () => ({ by: U.admin, category: 'permission', action: 'permissionsChanged', target: r.pick(['Selin Doğan', 'Murat Koç', 'Elif Arslan']),
      diff: [{ field: 'package', before: 'Yalnız rapor', after: 'Tam yönetici' }] })],
    [1, () => ({ by: U.admin, category: 'setting', action: 'settingChanged', target: 'Genel', diff: [{ field: 'supportContact', before: 'ik@ozbag.example', after: 'ik-destek@ozbag.example' }] })],
    [2, () => ({ by: r.pick([U.ik, U.burak]), category: 'sensitive', action: 'phoneRevealed', target: r.pick(PEOPLE), meta: { phone: `•••• ${tail()}` } })],
    [1, () => ({ by: U.selin, category: 'sensitive', action: 'phoneRevealed', target: r.pick(PEOPLE), result: 'denied', meta: { reason: 'İzin yok' } })],
    [2, () => ({ by: U.ik, category: 'sensitive', action: 'rawCommentOpened', target: anySurvey() })],
    [1, () => ({ by: U.burak, category: 'sensitive', action: 'followupViewed', target: 'Satış sonrası takip kuralı' })],
  ];
}

export function seedAudit(now = Date.now()): AuditEntry[] {
  const r = createRandom(2026_10);
  const list = catalog(r);
  const sum = list.reduce((n, [w]) => n + w, 0);
  const pick = () => {
    let x = r.next() * sum;
    return list.find(([w]) => (x -= w) < 0)![1]();
  };
  const out: AuditEntry[] = [];
  for (let d = 0; d < 120; d += 1) {
    const day = new Date(now - d * 86400000);
    for (let n = r.int(3, 9); n > 0; n -= 1) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), r.int(8, 18), r.int(0, 59), r.int(0, 59)).getTime();
      if (at > now) continue; // bugünün henüz gelmemiş saatleri
      const { by = U.admin, ...e } = pick();
      out.push({ id: `seed-${d}-${n}`, at: new Date(at).toISOString(), userId: by.id, userName: by.name, ip: by.ip, device: by.device, result: 'ok', ...e });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
