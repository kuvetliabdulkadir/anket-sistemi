// Ayarlar sahte API'si (tasarım 7.9): genel, SMS, WhatsApp, doldurma ekranı, portal, saklama, olay kaynağı (Excel).
// Yalnız admin. Gizli değerler geri okunmaz. Her kaydetme denetim kaydına önce/sonra farkıyla yazılır.
import { delay, http, HttpResponse } from 'msw';
import type { EventLogRow } from '../../automations';
import type { EventImportResult, EventImportRow, FillScreenSettings, GeneralSettings, RetentionKind, RetentionSettings, SmsBody, UpcomingPurge } from '../../settings';
import { record } from '../data/audit';
import { EVENTS } from '../data/automations';
import { fold, normPhone, normRef } from '../data/normalize';
import { units } from '../data/org';
import { fillScreen, general, portal, retention, SMS_DRIVERS, sms, smsState, whatsapp } from '../data/settings';
import { rules } from './automations';
import { currentUser } from './panel';

const forbidden = () => HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 });
const invalid = (fields: Record<string, string>) => HttpResponse.json({ code: 'VALIDATION', fields }, { status: 422 });
const isAdmin = () => currentUser().isAdmin;
const me = () => ({ userId: currentUser().id, userName: currentUser().name });

/** Önce/sonra farkı (yalnız değişen alanlar); gizli alanlar "••••" yazılır */
function diff(before: object, after: object, hide: string[] = []) {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  const show = (k: string, v: unknown) => (hide.includes(k) ? '••••' : Array.isArray(v) ? v.join(', ') : k === 'logo' ? (v ? 'yüklü' : '—') : String(v ?? '—'));
  return Object.keys(a).filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k])).map((k) => ({ field: k, before: show(k, b[k]), after: show(k, a[k]) }));
}
const log = (tab: string, d: ReturnType<typeof diff>) => d.length && record({ ...me(), category: 'setting', action: 'settingChanged', target: tab, diff: d });

const smsView = () => {
  const { secret: _s, ...rest } = sms;
  return rest;
};
const portalView = () => {
  const { secrets: _s, ...rest } = portal;
  return rest;
};
const urlOk = (s: string) => /^https:\/\/[^\s/]+\.[^\s]+$/.test(s.trim());

export const settingsHandlers = [
  /* ---------- Genel ---------- */

  /* ---------- SMS ---------- */
  http.get('/api/settings/sms/drivers', () => HttpResponse.json(SMS_DRIVERS)),
  http.get('/api/settings/sms', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(smsView()) : forbidden();
  }),
  http.put('/api/settings/sms', async ({ request }) => {
    await delay(400);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as SmsBody;
    const f: Record<string, string> = {};
    if (!SMS_DRIVERS.some((d) => d.id === b.driver)) f.driver = 'required';
    if (b.driver !== 'log' && !urlOk(b.apiUrl)) f.apiUrl = 'https';
    if (b.driver !== 'log' && !b.username.trim()) f.username = 'required';
    if (!/^[A-Za-z0-9 .-]{3,11}$/.test(b.sender)) f.sender = 'format';
    if (!(b.lowBalanceAt >= 0)) f.lowBalanceAt = 'range';
    if (Object.keys(f).length) return invalid(f);
    const before = smsView();
    Object.assign(sms, { driver: b.driver, apiUrl: b.apiUrl.trim(), username: b.username.trim(), sender: b.sender, lowBalanceAt: b.lowBalanceAt });
    if (b.secret.trim()) Object.assign(sms, { secret: b.secret.trim(), secretSet: true, secretLast4: b.secret.trim().slice(-4) });
    log('SMS sağlayıcı', diff({ ...before, secret: '' }, { ...smsView(), secret: b.secret.trim() ? 'yeni' : '' }, ['secret']));
    return HttpResponse.json(smsView());
  }),
  http.get('/api/settings/sms/status', async () => {
    await delay(500);
    if (!isAdmin()) return forbidden();
    const drv = SMS_DRIVERS.find((d) => d.id === sms.driver);
    const ok = sms.secretSet && (sms.driver === 'log' || urlOk(sms.apiUrl));
    return HttpResponse.json({ connected: ok, lastSuccessAt: ok ? smsState.lastSuccessAt : null, balance: ok && drv?.balance ? smsState.balance : null, errorCode: ok ? null : 'AUTH_FAILED' });
  }),
  // Tanıtım: 0555 000 00 00 ile biten numara "operatör reddi" döner
  http.post('/api/settings/sms/test', async ({ request }) => {
    await delay(1200);
    if (!isAdmin()) return forbidden();
    const phone = normPhone(((await request.json()) as { phone: string }).phone);
    if (!phone) return invalid({ phone: 'invalid' });
    record({ ...me(), category: 'setting', action: 'smsTest', target: `•••• ${phone.slice(-4)}` });
    if (phone.endsWith('0000000')) return HttpResponse.json({ ok: false, ms: 900, errorCode: 'OPERATOR_REJECTED' });
    smsState.lastSuccessAt = new Date().toISOString();
    return HttpResponse.json({ ok: true, ms: 1200, errorCode: null });
  }),

  /* ---------- WhatsApp ---------- */
  http.get('/api/settings/whatsapp', () => (isAdmin() ? HttpResponse.json(whatsapp) : forbidden())),
  http.put('/api/settings/whatsapp', async ({ request }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    const { enabled } = (await request.json()) as { enabled: boolean };
    log('WhatsApp', diff(whatsapp, { enabled }));
    whatsapp.enabled = enabled;
    return HttpResponse.json(whatsapp);
  }),

  /* ---------- Doldurma ekranı ---------- */
  http.get('/api/settings/fill', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(fillScreen) : forbidden();
  }),
  http.put('/api/settings/fill', async ({ request }) => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as FillScreenSettings;
    if (!b.welcome.trim() || b.welcome.length > 400) return invalid({ welcome: 'length' });
    if (!b.thanks.trim() || b.thanks.length > 400) return invalid({ thanks: 'length' });
    const before = { ...fillScreen };
    Object.assign(fillScreen, { welcome: b.welcome.trim(), thanks: b.thanks.trim(), logoPosition: b.logoPosition });
    log('Doldurma ekranı', diff(before, fillScreen));
    return HttpResponse.json(fillScreen);
  }),

  /* ---------- Portal ---------- */
  http.get('/api/settings/portal', async () => {
    await delay(250);
    return isAdmin() ? HttpResponse.json(portalView()) : forbidden();
  }),
  http.put('/api/settings/portal', async ({ request }) => {
    await delay(350);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as { enabled: boolean; portalUrl: string; frameAncestors: string[] };
    const list = [...new Set(b.frameAncestors.map((x) => x.trim().replace(/\/$/, '')).filter(Boolean))];
    if (!urlOk(b.portalUrl)) return invalid({ portalUrl: 'https' });
    const bad = list.find((x) => !urlOk(x) || x.includes('*'));
    if (bad || !list.length) return invalid({ frameAncestors: bad ? 'https' : 'required' });
    const before = { enabled: portal.enabled, portalUrl: portal.portalUrl, frameAncestors: portal.frameAncestors };
    Object.assign(portal, { enabled: b.enabled, portalUrl: b.portalUrl.trim().replace(/\/$/, ''), frameAncestors: list });
    log('Portal entegrasyonu', diff(before, { enabled: portal.enabled, portalUrl: portal.portalUrl, frameAncestors: portal.frameAncestors }));
    return HttpResponse.json(portalView());
  }),
  // Yeni anahtar: değer yalnız bu cevapta bir kez döner; eski anahtar "previous" olarak geçerli kalır (en fazla 2 anahtar)
  http.post('/api/settings/portal/rotate', async () => {
    await delay(500);
    if (!isAdmin()) return forbidden();
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const secret = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, '').slice(0, 32);
    const id = `k${Date.now().toString(36)}`;
    portal.keys = [{ id, last4: secret.slice(-4).toUpperCase(), createdAt: new Date().toISOString(), role: 'current' as const },
      ...portal.keys.filter((k) => k.role === 'current').map((k) => ({ ...k, role: 'previous' as const }))];
    portal.secrets = { [id]: secret };
    record({ ...me(), category: 'setting', action: 'portalKeyRotated', target: 'Portal entegrasyonu' });
    return HttpResponse.json({ secret, settings: portalView() });
  }),
  http.post('/api/settings/portal/remove-old', async () => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    portal.keys = portal.keys.filter((k) => k.role === 'current');
    record({ ...me(), category: 'setting', action: 'portalKeyRemoved', target: 'Portal entegrasyonu' });
    return HttpResponse.json(portalView());
  }),

  /* ---------- Saklama ---------- */
  // Silinecekler: süresi 30 gün içinde dolacak kayıtlar (yaşı sabit örnek kayıtlar; süre uzatılırsa listeden düşer)

  /* ---------- Olay kaynağı: Excel ile işlem listesi ---------- */
  // Satırlar olay olarak işlenir ve olay türüne bağlı aktif kuralların günlüğüne düşer (sonraki adım: planlandı)
  http.post('/api/settings/events/import', async ({ request }) => {
    await delay(700);
    if (!isAdmin()) return forbidden();
    const { eventType, rows } = (await request.json()) as { eventType: string; rows: EventImportRow[] };
    const ev = EVENTS.find((e) => e.type === eventType);
    if (!ev) return invalid({ eventType: 'required' });
    const dealers = units.filter((u) => u.type === 'dealer' && u.active);
    const seen = new Set<string>();
    const res: EventImportResult = { accepted: 0, skipped: [], matchedRules: 0 };
    const accepted: { phone: string; name: string; dealer: string; dealerId: string; date: string }[] = [];
    rows.forEach((r, i) => {
      const phone = normPhone(r.phone ?? '');
      const dealer = dealers.find((d) => fold(d.name) === fold(r.dealer ?? '') || normRef(d.code) === normRef(r.dealer ?? ''));
      const date = /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !Number.isNaN(Date.parse(r.date)) ? r.date : null;
      if (!phone) res.skipped.push({ row: i + 2, reason: 'no_phone' });
      else if (!dealer) res.skipped.push({ row: i + 2, reason: 'unknown_dealer' });
      else if (!date) res.skipped.push({ row: i + 2, reason: 'bad_date' });
      else if (seen.has(phone + date)) res.skipped.push({ row: i + 2, reason: 'duplicate' });
      else { seen.add(phone + date); accepted.push({ phone, name: r.name.trim() || '—', dealer: dealer.name, dealerId: dealer.id, date }); }
    });
    res.accepted = accepted.length;
    const active = rules.filter((x) => x.status === 'active' && x.config.eventType === eventType);
    res.matchedRules = active.length;
    active.forEach((rule) => {
      const rows2: EventLogRow[] = accepted
        .filter((a) => !rule.config.units.length || rule.config.units.includes(a.dealerId))
        .map((a, i) => ({ id: `ev-x-${Date.now()}-${i}`, at: new Date(`${a.date}T12:00:00`).toISOString(), eventLabel: ev.label, customer: a.name,
          phoneMasked: `•• ${a.phone.slice(-4)}`, dealer: a.dealer, result: 'planned', skipReason: null, followUp: false }));
      rule.events = [...rows2, ...rule.events].sort((x, y) => y.at.localeCompare(x.at));
    });
    record({ ...me(), category: 'setting', action: 'eventsImported', target: ev.label, meta: { accepted: String(res.accepted), skipped: String(res.skipped.length) } });
    return HttpResponse.json(res);
  }),
];

/**
 * Faz 1'de GERÇEK olan ayar uçları: Genel ve Saklama (backend'de yazıldı).
 * Ayrı grupta duruyorlar ki `VITE_LIVE_GROUPS=settingsCore` ile yalnız bu iki sekme
 * gerçek backend'e gitsin; SMS, WhatsApp, doldurma ekranı, portal, kategoriler ve
 * olay içe aktarma kendi fazlarını beklediği için sahte kalsın.
 */
export const settingsCoreHandlers = [
  http.get('/api/settings/general', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(general) : forbidden();
  }),
  http.put('/api/settings/general', async ({ request }) => {
    await delay(350);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as GeneralSettings;
    const f: Record<string, string> = {};
    if (!b.companyName.trim()) f.companyName = 'required';
    if (!Number.isInteger(b.thresholdFloor) || b.thresholdFloor < 3 || b.thresholdFloor > 10) f.thresholdFloor = 'range';
    if (b.logo && !/^data:image\/(png|svg\+xml);/.test(b.logo)) f.logo = 'type';
    if (Object.keys(f).length) return invalid(f);
    const before = { ...general };
    Object.assign(general, { ...b, companyName: b.companyName.trim(), supportContact: b.supportContact.trim(), language: 'tr' });
    log('Genel', diff(before, general));
    return HttpResponse.json(general);
  }),
  http.get('/api/settings/retention', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(retention) : forbidden();
  }),
  http.put('/api/settings/retention', async ({ request }) => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as RetentionSettings;
    const bad = (Object.keys(retention) as RetentionKind[]).find((k) => !Number.isInteger(b[k]) || b[k] < 1 || b[k] > 10);
    if (bad) return invalid({ [bad]: 'range' });
    const before = { ...retention };
    Object.assign(retention, b);
    log('Saklama süreleri', diff(before, retention));
    return HttpResponse.json(retention);
  }),
  http.get('/api/settings/retention/upcoming', async () => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const SAMPLE: (Omit<UpcomingPurge, 'purgeAt'> & { ageDays: number })[] = [
      { kind: 'surveys', label: 'Yemekhane Memnuniyeti — Kasım 2025', count: 1, ageDays: 352 },
      { kind: 'responses', label: 'Yemekhane Memnuniyeti — Kasım 2025 cevapları', count: 87, ageDays: 352 },
      { kind: 'people', label: 'Pasif kişiler (Kasım 2025’te pasife alınanlar)', count: 12, ageDays: 344 },
      { kind: 'users', label: 'Pasif yönetici: Kemal T.', count: 1, ageDays: 360 },
      { kind: 'audit', label: 'Kasım 2024 işlem logları', count: 4210, ageDays: 712 },
    ];
    const now = Date.now();
    return HttpResponse.json(SAMPLE
      .map(({ ageDays, ...x }) => ({ ...x, purgeAt: new Date(now + (retention[x.kind] * 365 - ageDays) * 86400000).toISOString() }))
      .filter((x) => { const d = (new Date(x.purgeAt).getTime() - now) / 86400000; return d >= 0 && d <= 30; })
      .sort((a, b) => a.purgeAt.localeCompare(b.purgeAt)));
  }),
];
