// Panelin sahte API'si: tanıtım rolleri, Bekleyen Anketlerim, bildirimler.
// Rol, tanıtım rol değiştiricisiyle seçilir (gerçekte portal HMAC'ten gelir).
import { delay, http, HttpResponse } from 'msw';
import type { Me, Notification, PendingSurvey } from '../../panel';

/** Sahte API'nin kullanıcı kalıpları: ekranlar farklı yetkilerle denensin diye. */
type MockRole = 'admin' | 'ik' | 'birim' | 'calisan';
import { effectivePerms, managers, packageNameOf } from '../data/managers';

/** Tanıtım rolleri: admin/ik/birim yönetici deposundaki kişilerdir (yetkileri Yöneticiler ekranından değişir) */
const ROLE_USER: Record<Exclude<MockRole, 'calisan'>, string> = { admin: 'u-admin', ik: 'u-ik', birim: 'u-birim' };
/** Tanıtımda oturum ve 2FA akışları yok: bu alanlar hep "sorun yok" değerinde. */
const OTURUM_DURUMU = { totpEnabled: false, mustChangePassword: false, totpRequired: false, needsTotp: false } as const;

const CALISAN: Omit<Me, 'pendingCount'> = { id: 'u-calisan', name: 'Ali Veli', packageName: null, isAdmin: false, permissions: [], ...OTURUM_DURUMU };

function roleUser(r: MockRole): Omit<Me, 'pendingCount'> {
  const m = r === 'calisan' ? undefined : managers.find((x) => x.id === ROLE_USER[r]);
  if (!m) return CALISAN;
  const active = m.status === 'active';
  return { id: m.id, name: m.name, packageName: active ? packageNameOf(m) : null, isAdmin: active && m.isAdmin, permissions: effectivePerms(m), ...OTURUM_DURUMU };
}

const days = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const hoursAgo = (n: number) => new Date(Date.now() - n * 3600000).toISOString();

/** Her rolün bekleyen anketleri (son günü en yakın üstte gösterilir) */
const PENDING: Record<MockRole, PendingSurvey[]> = {
  calisan: [
    { inviteId: 'inv-1', title: 'Çalışan Bağlılık Anketi', description: 'Yılın son çeyreği için kısa anket.', privacy: 'anonymous', deadline: days(3), estimatedMinutes: 5, inProgress: true },
    { inviteId: 'inv-2', title: 'Yemekhane Memnuniyeti', privacy: 'anonymous', deadline: new Date(new Date().setHours(23, 59, 0, 0)).toISOString(), estimatedMinutes: 2, inProgress: false },
  ],
  birim: [
    { inviteId: 'inv-3', title: 'Çalışan Bağlılık Anketi', description: 'Yılın son çeyreği için kısa anket.', privacy: 'anonymous', deadline: days(3), estimatedMinutes: 5, inProgress: false },
  ],
  ik: [
    { inviteId: 'inv-4', title: 'İş Güvenliği Değerlendirmesi', privacy: 'anonymous', deadline: days(9), estimatedMinutes: 4, inProgress: false },
  ],
  admin: [],
};

const NOTIFS: Record<MockRole, Notification[]> = {
  admin: [
    { id: 'n1', kind: 'pending_user', text: '2 kullanıcı yetki bekliyor.', createdAt: hoursAgo(1), read: false, href: '/yoneticiler/bekleyen' },
    { id: 'n2', kind: 'sms_low', text: 'SMS bakiyesi azaldı (1.250 SMS kaldı).', createdAt: hoursAgo(20), read: false, href: '/ayarlar/sms' },
  ],
  ik: [
    { id: 'n3', kind: 'dispatch_done', text: 'Gönderim tamamlandı: Bağlılık Anketi — 142/148 iletildi.', createdAt: hoursAgo(2), read: false, href: '/gonderimler' },
    { id: 'n4', kind: 'results_open', text: 'Sonuçlar açıldı: Yemekhane Anketi.', createdAt: hoursAgo(5), read: false, href: '/raporlar' },
    { id: 'n5', kind: 'export_ready', text: 'Excel çıktınız hazır.', createdAt: hoursAgo(30), read: true, href: '/raporlar' },
  ],
  birim: [],
  calisan: [],
};

/** Tanıtım portal kodu: "pk" + bitiş zamanı (36'lık) + rastgele 6 karakter */
export function makePortalCode(ttlMs: number) {
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return 'pk' + (Date.now() + ttlMs).toString(36) + rand;
}

let role: MockRole = 'ik';

/** Diğer sahte işleyiciler için: şu anki tanıtım kişisi (anket sahipliği buna göre) */
export function currentUser() {
  return roleUser(role);
}

/** Şu anki tanıtım kişisine bildirim ekler (ör. "Excel çıktınız hazır") */
export function notify(n: Pick<Notification, 'kind' | 'text' | 'href'>) {
  NOTIFS[role].unshift({ ...n, id: crypto.randomUUID(), createdAt: new Date().toISOString(), read: false });
}

export const panelHandlers = [

  // Kendi telefonu: tanıtımda yalnız son 4 hane döner (sihirbaz meta'sı sabit '0042' gösterir)
  http.put('/api/me/phone', async ({ request }) => {
    const { phone } = (await request.json()) as { phone: string | null };
    const rakam = (phone ?? '').replace(/\D/g, '');
    if (phone && rakam.length < 10) return HttpResponse.json({ code: 'VALIDATION', fields: { phone: 'invalid' } }, { status: 422 });
    return HttpResponse.json({ phoneLast4: rakam ? rakam.slice(-4) : null });
  }),

  http.get('/api/me', async () => {
    await delay(250);
    return HttpResponse.json({ ...roleUser(role), pendingCount: PENDING[role].length } satisfies Me);
  }),

  http.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 })),
];

// Bekleyen Anketlerim ve bildirimler: backend'de HENÜZ YOK, ayrı grup ('meExtras').
// 'me' canlıya alınınca bunlar sahte kalmalı; yoksa istek gerçek backend'e gidip 404 alır.
export const panelExtraHandlers = [
  http.get('/api/me/pending-surveys', async () => {
    await delay(400);
    const list = [...PENDING[role]].sort((a, b) => a.deadline.localeCompare(b.deadline));
    return HttpResponse.json(list);
  }),

  // Tıklama saati hiçbir yere yazılmaz; yalnız 60 sn'lik tek kullanımlık kod üretilir.
  // Tanıtımda panel ve doldurma ayrı sahte API'ler olduğu için bitiş zamanı kodun içine yazılır;
  // gerçekte kod sunucuda tutulur ve içinde hiçbir bilgi olmaz.
  http.post('/api/me/pending-surveys/:id/launch', async () => {
    await delay(200);
    return HttpResponse.json({ code: makePortalCode(60_000) });
  }),

  http.get('/api/notifications', async () => {
    await delay(200);
    return HttpResponse.json(NOTIFS[role]);
  }),
  http.post('/api/notifications/read-all', () => {
    NOTIFS[role].forEach((n) => { n.read = true; });
    return new HttpResponse(null, { status: 204 });
  }),
];
