// Panelin sahte API'si: tanıtım rolleri, bildirimler.
// Rol, tanıtım rol değiştiricisiyle seçilir.
import { delay, http, HttpResponse } from 'msw';
import type { Me, Notification } from '../../panel';

/** Sahte API'nin kullanıcı kalıpları: ekranlar farklı yetkilerle denensin diye. */
type MockRole = 'admin' | 'ik' | 'birim' | 'calisan';
import { effectivePerms, managers, packageNameOf } from '../data/managers';

/** Tanıtım rolleri: admin/ik/birim yönetici deposundaki kişilerdir (yetkileri Yöneticiler ekranından değişir) */
const ROLE_USER: Record<Exclude<MockRole, 'calisan'>, string> = { admin: 'u-admin', ik: 'u-ik', birim: 'u-birim' };
/** Tanıtımda oturum ve 2FA akışları yok: bu alanlar hep "sorun yok" değerinde. */
const OTURUM_DURUMU = { totpEnabled: false, mustChangePassword: false, totpRequired: false, needsTotp: false } as const;

const CALISAN: Me = { id: 'u-calisan', name: 'Ali Veli', packageName: null, isAdmin: false, permissions: [], ...OTURUM_DURUMU };

function roleUser(r: MockRole): Me {
  const m = r === 'calisan' ? undefined : managers.find((x) => x.id === ROLE_USER[r]);
  if (!m) return CALISAN;
  const active = m.status === 'active';
  return { id: m.id, name: m.name, packageName: active ? packageNameOf(m) : null, isAdmin: active && m.isAdmin, permissions: effectivePerms(m), ...OTURUM_DURUMU };
}

const hoursAgo = (n: number) => new Date(Date.now() - n * 3600000).toISOString();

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
    return HttpResponse.json(roleUser(role));
  }),

  http.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 })),
];

// Bildirimler: backend'de HENÜZ YOK, ayrı grup ('meExtras').
// 'me' canlıya alınınca bunlar sahte kalmalı; yoksa istek gerçek backend'e gidip 404 alır.
export const panelExtraHandlers = [
  http.get('/api/notifications', async () => {
    await delay(200);
    return HttpResponse.json(NOTIFS[role]);
  }),
  http.post('/api/notifications/:id/read', ({ params }) => {
    const n = NOTIFS[role].find((x) => x.id === params.id);
    if (n) n.read = true;
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/notifications/read-all', () => {
    NOTIFS[role].forEach((n) => { n.read = true; });
    return new HttpResponse(null, { status: 204 });
  }),
];
