// İşlem Logları sahte API'si: liste (süzgeç + sayfa), tek kayıt, Excel için dışa aktarma (kendisi de loglanır).
// Admin olmayan her zaman yalnız kendi kayıtlarını alır (Etkinliğim); IP/cihaz yalnız admine döner.
// Saklama süresi (Ayarlar > Saklama, "loglar") öncesi kayıt tutulmaz: keptSince ile bildirilir.
import { delay, http, HttpResponse } from 'msw';
import type { AuditCategory, AuditDetail, AuditList, AuditRow } from '../../audit';
import { audit, record, type AuditEntry } from '../data/audit';
import { trLower } from '../data/normalize';
import { retention } from '../data/settings';
import { currentUser } from './panel';

const PAGE = 50;
const LIMIT = 10000; // tek sorguda en çok bu kadar kayıt (tasarım: "İlk 10.000 kayıt gösteriliyor")
const isAdmin = () => currentUser().isAdmin;

/** Kaydı yapan: o anki kullanıcı (diğer sahte uçlar record({ ...actor(), … }) ile kullanır) */
export const actor = () => ({ userId: currentUser().id, userName: currentUser().name });

/** Rapor açılışı: aynı kişi aynı raporu 10 dakika içinde yeniden açarsa tekrar yazılmaz (dalga değiştirme, yenileme) */
export function recordView(target: string) {
  const { userId } = actor();
  const last = audit.find((a) => a.userId === userId && a.action === 'reportViewed' && a.target === target);
  if (last && Date.now() - Date.parse(last.at) < 600000) return;
  record({ ...actor(), category: 'reportView', action: 'reportViewed', target });
}

/** Saklama kuralına göre tutulan en eski gün (YYYY-AA-GG) */
function keptSince() {
  if (retention.audit === 0) return null;
  const d = new Date();
  d.setDate(d.getDate() - retention.audit);
  return d.toISOString().slice(0, 10);
}

/** Yerel gün sınırı: "2026-10-24" → o günün başı (end=true ise sonu) */
const dayMs = (s: string, end = false) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d + (end ? 1 : 0)).getTime() - (end ? 1 : 0);
};

function filter(sp: URLSearchParams): AuditEntry[] {
  const mine = sp.get('mine') === '1' || !isAdmin();
  const from = sp.get('from');
  const to = sp.get('to');
  const user = sp.get('userId');
  const cat = sp.get('category') as AuditCategory | null;
  const res = sp.get('result');
  const q = trLower(sp.get('q') ?? '').trim();
  const since = keptSince();
  const kept = since === null ? -Infinity : dayMs(since);
  return audit.filter((a) => {
    const at = Date.parse(a.at);
    return at >= kept
      && (!mine || a.userId === currentUser().id)
      && (!from || at >= dayMs(from))
      && (!to || at <= dayMs(to, true))
      && (mine || !user || a.userId === user)
      && (!cat || a.category === cat)
      && (!res || a.result === res)
      && (!q || trLower(a.target).includes(q) || trLower(a.userName).includes(q));
  });
}

/** Admin olmayana IP/cihaz gönderilmez */
function row(a: AuditEntry): AuditRow {
  const { diff, meta: _m, ip, device, ...rest } = a;
  return { ...rest, ...(isAdmin() ? { ip, device } : {}), hasDiff: !!diff?.length };
}
const detail = (a: AuditEntry): AuditDetail => ({ ...row(a), diff: a.diff, meta: a.meta });

export const auditHandlers = [
  http.get('/api/audit', async ({ request }) => {
    await delay(350);
    const sp = new URL(request.url).searchParams;
    const all = filter(sp);
    const capped = all.slice(0, LIMIT);
    const page = Math.max(1, Number(sp.get('page') ?? 1));
    const users = isAdmin() ? [...new Map(audit.filter((a) => a.userId).map((a) => [a.userId, a.userName])).entries()]
      .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'tr')) : [];
    const body: AuditList = {
      items: capped.slice((page - 1) * PAGE, page * PAGE).map(row), total: capped.length, pageSize: PAGE,
      truncated: all.length > LIMIT, limit: LIMIT, keptSince: keptSince(), showIp: isAdmin(), users,
    };
    return HttpResponse.json(body);
  }),

  // Excel'e aktar: süzgeç özeti ile loglanır (kaydın kendisi listede en üstte görünür)
  http.post('/api/audit/export', async ({ request }) => {
    await delay(500);
    const sp = new URL(request.url).searchParams;
    const items = filter(sp).slice(0, LIMIT).map(detail);
    const range = `${sp.get('from') ?? '…'} – ${sp.get('to') ?? '…'}`;
    record({ userId: currentUser().id, userName: currentUser().name, category: 'export', action: 'auditExported',
      target: sp.get('mine') === '1' || !isAdmin() ? 'Etkinliğim' : 'İşlem logları', meta: { rows: String(items.length), range } });
    return HttpResponse.json({ items });
  }),

  http.get('/api/audit/:id', async ({ params }) => {
    await delay(150);
    const a = audit.find((x) => x.id === params.id);
    if (!a || (!isAdmin() && a.userId !== currentUser().id)) return HttpResponse.json({ code: 'AUDIT_NOT_FOUND' }, { status: 404 });
    return HttpResponse.json(detail(a));
  }),
];
