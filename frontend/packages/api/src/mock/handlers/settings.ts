import { surveys as eventSurveys } from './surveyStore';
// Ayarlar sahte API'si (tasarım 7.9): genel, SMS, WhatsApp, doldurma ekranı, saklama, olay kaynağı (Excel).
// Yalnız admin. Gizli değerler geri okunmaz. Her kaydetme denetim kaydına önce/sonra farkıyla yazılır.
import { delay, http, HttpResponse } from 'msw';
import type { EventLogRow, EventType } from '../../automations';
import type { AutoActionSettings, BuiltinMessage, BuiltinMessageBody, ApiKeyBody, ApiKeyItem, PortalBody, PortalSettings, ActionRule, ActionRuleBody, EmailBody, CustomEventType, EventField, EventFieldKind, EventImportReply, EventImportResult, EventImportRow, FillScreenSettings, GeneralSettings, RetentionKind, RetentionSettings, SmsBody, UpcomingPurge } from '../../settings';
import { record } from '../data/audit';
import { allEventTypes, CUSTOM_TYPE_LIMIT, CUSTOM_TYPES } from '../data/automations';
import { fold, normPhone, normRef } from '../data/normalize';
import { units } from '../data/org';
import { email, fillScreen, general, retention, SMS_DRIVERS, sms, smsState, whatsapp } from '../data/settings';
import { rules } from './automations';
import { currentUser } from './panel';

const forbidden = () => HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 });
const invalid = (fields: Record<string, string>) => HttpResponse.json({ code: 'VALIDATION', fields }, { status: 422 });
const isAdmin = () => currentUser().isAdmin;
const me = () => ({ userId: currentUser().id, userName: currentUser().name });

/** Önce/sonra farkı (yalnız değişen alanlar); gizli alanlar "••••" yazılır */
/** data: URL logoyu resim yanıtına çevirir; yoksa 404. */
function logoYaniti(logo: string | null) {
  const m = logo ? /^data:(image\/(?:png|svg\+xml));base64,(.+)$/.exec(logo) : null;
  if (!m) return new HttpResponse(null, { status: 404 });
  const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  return new HttpResponse(bytes, { status: 200, headers: { 'Content-Type': m[1] } });
}

function diff(before: object, after: object, hide: string[] = []) {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  const show = (k: string, v: unknown) => (hide.includes(k) ? '••••' : Array.isArray(v) ? v.join(', ') : k === 'logo' || k === 'logoDark' ? (v ? 'yüklü' : '—') : String(v ?? '—'));
  return Object.keys(a).filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k])).map((k) => ({ field: k, before: show(k, b[k]), after: show(k, a[k]) }));
}
const log = (tab: string, d: ReturnType<typeof diff>) => d.length && record({ ...me(), category: 'setting', action: 'settingChanged', target: tab, diff: d });

/** Yerleşik metinler (bellekte); temel yer tutucular (olay alanı yok) */
const BUILTIN_TUTUCU = ['ad', 'soyad', 'ad_soyad', 'anket_adi', 'son_tarih', 'link', 'birim', 'kurum', 'olay_tarihi', 'bayi_adi', 'islem_tarihi'];
const NOT = 'Bu bağlantı size özeldir; lütfen kimseyle paylaşmayın.';
const BUILTIN: BuiltinMessage[] = [
  { channel: 'sms', kind: 'invite', default: { body: 'Merhaba {ad}, "{anket_adi}" anketine katılımınızı bekliyoruz. Son gün {son_tarih}: {link}' }, custom: null },
  { channel: 'sms', kind: 'reminder', default: { body: 'Merhaba {ad}, "{anket_adi}" anketi {son_tarih} tarihinde kapanıyor: {link}' }, custom: null },
  { channel: 'email', kind: 'invite', default: { subject: '{kurum}: {anket_adi}', body: `Merhaba {ad},

{kurum} sizi "{anket_adi}" anketine davet ediyor. Görüşleriniz bizim için önemli.

Son gün: {son_tarih}.

{link}

${NOT}` }, custom: null },
  { channel: 'email', kind: 'reminder', default: { subject: 'Hatırlatma: {kurum}: {anket_adi}', body: `Merhaba {ad},

"{anket_adi}" anketini henüz doldurmadınız. Birkaç dakikanızı ayırmanızı rica ediyoruz.

Son gün: {son_tarih}.

{link}

${NOT}` }, custom: null },
];

const smsView = () => {
  const { secret: _s, ...rest } = sms;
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

  /* ---------- E-posta (sunucu: email-settings.service.ts) ---------- */
  http.get('/api/settings/email', () => {
    if (!isAdmin()) return forbidden();
    const { secret: _s, ...v } = email;
    return HttpResponse.json(v);
  }),
  http.put('/api/settings/email', async ({ request }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as EmailBody;
    const smtp = b.driver === 'smtp';
    const f: Record<string, string> = {};
    if (!['smtp', 'log'].includes(b.driver)) f.driver = 'required';
    if (smtp) {
      if (!/^[A-Za-z0-9.-]{1,253}$/.test(b.host.trim())) f.host = 'required';
      if (!Number.isInteger(b.port) || b.port < 1 || b.port > 65535) f.port = 'range';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.from.trim())) f.from = 'email';
      if (b.username.trim() && !email.secretSet && !b.secret.trim()) f.secret = 'required';
    }
    if (b.fromName.length > 60) f.fromName = 'length';
    if (Object.keys(f).length) return invalid(f);
    const once = { ...email };
    Object.assign(email, b, {
      secret: b.secret.trim() || email.secret,
      secretSet: smtp && !!b.username.trim(),
      secretLast4: b.secret.trim().length >= 8 ? b.secret.trim().slice(-4) : email.secretLast4,
    });
    log('E-posta', diff(once, email, ['secret']));
    const { secret: _s, ...v } = email;
    return HttpResponse.json(v);
  }),
  http.post('/api/settings/email/test', async ({ request }) => {
    await delay(600);
    if (!isAdmin()) return forbidden();
    const { to } = (await request.json()) as { to: string };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) return invalid({ to: 'email' });
    return HttpResponse.json({ ok: true, ms: 800, errorCode: null });
  }),

  /* ---------- WhatsApp ---------- */
  http.get('/api/settings/whatsapp', () => (isAdmin() ? HttpResponse.json(whatsapp) : forbidden())),
  // Sunucu kuralları (whatsapp-settings.service.ts): phoneNumberId yoksa yalnız aç/kapa; ilk kayıtta anahtar zorunlu
  http.put('/api/settings/whatsapp', async ({ request }) => {
    await delay(250);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as { enabled: boolean; phoneNumberId?: string; apiVersion?: string; wabaId?: string; token?: string; appSecret?: string };
    const once = { ...whatsapp };
    if (b.phoneNumberId !== undefined) {
      const f: Record<string, string> = {};
      if (!/^\d{5,20}$/.test(b.phoneNumberId.trim())) f.phoneNumberId = 'format';
      if (b.apiVersion && !/^v\d{1,2}\.\d$/.test(b.apiVersion.trim())) f.apiVersion = 'format';
      if (b.wabaId && !/^\d{5,20}$/.test(b.wabaId.trim())) f.wabaId = 'format';
      if (!whatsapp.tokenSet && !b.token?.trim()) f.secret = 'required';
      if (b.appSecret?.trim() && !/^[A-Za-z0-9]{16,128}$/.test(b.appSecret.trim())) f.appSecret = 'format';
      if (Object.keys(f).length) return invalid(f);
      Object.assign(whatsapp, {
        connected: true,
        phoneNumberId: b.phoneNumberId.trim(),
        apiVersion: b.apiVersion?.trim() || 'v25.0',
        wabaId: b.wabaId?.trim() ?? '',
        tokenSet: true,
        tokenLast4: b.token?.trim() ? b.token.trim().slice(-4) : whatsapp.tokenLast4,
      });
      // Webhook: doğrulama kodu bir kez üretilir, uygulama anahtarı yalnız son 4 hane
      const w = whatsapp.webhook ?? {
        url: `${location.origin}/api/webhook/whatsapp`,
        verifyToken: 'ornek-dogrulama-kodu-1234567890ab',
        appSecretSet: false,
        appSecretLast4: null,
        lastWebhookAt: null,
      };
      if (b.appSecret?.trim()) Object.assign(w, { appSecretSet: true, appSecretLast4: b.appSecret.trim().slice(-4) });
      whatsapp.webhook = w;
    } else if (b.appSecret?.trim()) {
      return invalid({ appSecret: 'noAccount' });
    }
    whatsapp.enabled = b.enabled;
    log('WhatsApp', diff(once, whatsapp));
    return HttpResponse.json(whatsapp);
  }),
  http.post('/api/settings/whatsapp/test', async () => {
    await delay(500);
    if (!isAdmin()) return forbidden();
    if (!whatsapp.connected) return HttpResponse.json({ ok: false, errorCode: 'NOT_CONFIGURED' });
    whatsapp.lastSuccessAt = new Date().toISOString();
    whatsapp.lastErrorCode = null;
    return HttpResponse.json({ ok: true, phone: '+1 555 0100', name: 'Özbağ (tanıtım)', quality: 'GREEN', errorCode: null });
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

  /* ---------- Saklama ---------- */
  // Silinecekler: süresi 30 gün içinde dolacak kayıtlar (yaşı sabit örnek kayıtlar; süre uzatılırsa listeden düşer)

];

/**
 * Olay kaynağı: Excel ile işlem listesi (Faz 3 / 3.11'de gerçek). Ayrı grupta duruyor ki
 * `VITE_LIVE_GROUPS=eventImport` ile yalnız bu uç gerçek backend'e gitsin.
 * Satırlar olay olarak işlenir ve olay türüne bağlı aktif kuralların günlüğüne düşer.
 */
export const eventImportHandlers = [
  http.post('/api/settings/events/import', async ({ request }) => {
    await delay(700);
    if (!isAdmin()) return forbidden();
    const { eventType, rows, historyOnly, confirmNewTypes, dealerDecisions = {}, newDealerParentId, newDealerTypeId } = (await request.json()) as {
      eventType?: string; rows: EventImportRow[]; historyOnly?: boolean; confirmNewTypes?: boolean;
      dealerDecisions?: Record<string, string>; newDealerParentId?: string; newDealerTypeId?: string;
    };
    const def = eventType ? allEventTypes().find((e) => e.type === eventType) : undefined;
    if (eventType && !def) return invalid({ eventType: 'required' });
    // Satırdaki tür adı (küçük harf, tr, boşluk sadeleşmiş) hazır/özel türlerle eşleşir; eşleşmeyenler yeni sayılır.
    const known = (name: string) => allEventTypes().find((e) => fold(e.label) === fold(name));
    const newNames = new Map<string, string>(); // fold → ilk yazılış
    rows.forEach((r) => { const n = (r.type ?? '').trim(); if (n && !known(n) && !newNames.has(fold(n))) newNames.set(fold(n), n.replace(/\s+/g, ' ')); });
    // Bulunamayan bayi: karar yoksa önce sorulur (öneri: adın ilk sözcüğü bir bayi adında geçiyorsa)
    const dealers = units.filter((u) => u.type === 'dealer' && u.active);
    const findDealer = (n: string) => dealers.find((d) => fold(d.name) === fold(n) || normRef(d.code) === normRef(n));
    const decision = (n: string) => Object.entries(dealerDecisions).find(([k]) => fold(k) === fold(n))?.[1];
    const unknown = new Map<string, { name: string; rows: number; suggestion: { id: string; name: string } | null }>();
    rows.forEach((r) => {
      const n = (r.dealer ?? '').trim();
      if (!n || findDealer(n) || decision(n)) return;
      const u = unknown.get(fold(n));
      if (u) u.rows += 1;
      else {
        const first = fold(n).split(' ')[0];
        const sug = first.length >= 3 ? dealers.find((d) => fold(d.name).includes(first)) : undefined;
        unknown.set(fold(n), { name: n, rows: 1, suggestion: sug ? { id: sug.id, name: sug.name } : null });
      }
    });
    if ((newNames.size && !confirmNewTypes) || unknown.size)
      return HttpResponse.json<EventImportReply>({ needsConfirm: true, newTypes: confirmNewTypes ? [] : [...newNames.values()], unknownDealers: [...unknown.values()] });
    const wantsNew = rows.some((r) => (r.dealer ?? '').trim() && decision(r.dealer) === 'new');
    if (wantsNew && !newDealerParentId) return invalid({ dealerParent: 'required' });
    if (wantsNew && !newDealerTypeId) return invalid({ dealerType: 'required' });
    if (CUSTOM_TYPES.length + newNames.size > CUSTOM_TYPE_LIMIT) return invalid({ types: 'limit' });
    newNames.forEach((label) => CUSTOM_TYPES.push({ id: `cet-${Date.now()}-${CUSTOM_TYPES.length}`, code: `custom_${CUSTOM_TYPES.length + 1}`, label, eventCount: 0 }));
    const opened = new Set<string>();
    const seen = new Set<string>();
    const res: EventImportResult = { accepted: 0, skipped: [], matchedRules: 0 };
    const accepted: { ev: EventType; phone: string; name: string; dealer: string; dealerId: string; date: string }[] = [];
    rows.forEach((r, i) => {
      const phone = normPhone(r.phone ?? '');
      const karar = decision(r.dealer ?? '');
      const dealer = findDealer(r.dealer ?? '') ?? (karar && karar !== 'new' && karar !== 'skip' ? dealers.find((d) => d.id === karar) : undefined)
        ?? (karar === 'new' ? { id: '', name: r.dealer.trim() } : undefined);
      if (karar === 'new' && dealer) opened.add(fold(dealer.name));
      const date = /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !Number.isNaN(Date.parse(r.date)) ? r.date : null;
      // Bayi yazılmışsa tanınmalı; hiç yazılmamışsa satır yine kabul edilir (internet satışı).
      const bayiYazili = !!(r.dealer ?? '').trim();
      const ev = (r.type ?? '').trim() ? known(r.type!) : def;
      if (!ev) res.skipped.push({ row: i + 2, reason: 'no_type' });
      else if (!phone) res.skipped.push({ row: i + 2, reason: 'no_phone' });
      else if (bayiYazili && !dealer) res.skipped.push({ row: i + 2, reason: 'unknown_dealer' });
      else if (!date) res.skipped.push({ row: i + 2, reason: 'bad_date' });
      else if (seen.has(phone + date)) res.skipped.push({ row: i + 2, reason: 'duplicate' });
      else {
        const item = imports.get(ev.type) ?? { count: 0, lastAt: '', fields: new Set<string>() };
        item.lastAt = new Date().toISOString();
        item.count++;
        Object.keys(r.attributes ?? {}).forEach(field => item.fields.add(field));
        archive.delete(ev.type);
        imports.set(ev.type, item);
        seen.add(phone + date); accepted.push({ ev, phone, name: r.name.trim() || '—', dealer: dealer?.name ?? '—', dealerId: dealer?.id ?? '', date }); }
    });
    res.accepted = accepted.length;
    res.newDealers = opened.size; // sahte API'de birim ağacına eklenmez; yalnız sayılır
    accepted.forEach((a) => { const c = CUSTOM_TYPES.find((x) => x.code === a.ev.type); if (c) c.eventCount += 1; });
    // Geçmiş yükleme (K17): olaylar sayılır ama kurala uygulanmaz
    const active = historyOnly ? [] : rules.filter((x) => x.status === 'active' && accepted.some((a) => a.ev.type === x.config.eventType));
    res.matchedRules = active.length;
    active.forEach((rule) => {
      const rows2: EventLogRow[] = accepted
        .filter((a) => a.ev.type === rule.config.eventType && (!rule.config.units.length || rule.config.units.includes(a.dealerId)))
        .map((a, i) => ({ id: `ev-x-${Date.now()}-${i}`, at: new Date(`${a.date}T12:00:00`).toISOString(), eventLabel: a.ev.label, customer: a.name,
          phoneMasked: `•• ${a.phone.slice(-4)}`, dealer: a.dealer, result: 'planned', skipReason: null, followUp: false }));
      rule.events = [...rows2, ...rule.events].sort((x, y) => y.at.localeCompare(x.at));
    });
    record({ ...me(), category: 'setting', action: 'eventsImported', target: def?.label ?? 'Excel', meta: { accepted: String(res.accepted), skipped: String(res.skipped.length) } });
    return HttpResponse.json(res);
  }),
];

/** Özel işlem türleri: listele, yeniden adlandır, sil (kullanımdaysa 409) */
const archive = new Map<string, boolean>();
const imports = new Map<string, { count: number; lastAt: string; fields: Set<string> }>();
imports.set('sale_completed', { count: 2, lastAt: new Date(Date.now() - 45 * 86400000).toISOString(), fields: new Set() });
const typeView = (c: (typeof CUSTOM_TYPES)[number]): CustomEventType => ({
  id: c.id, code: c.code, label: c.label, eventCount: c.eventCount, ruleCount: rules.filter((x) => x.config.eventType === c.code).length,
});
export const eventTypeHandlers = [
  http.patch('/api/settings/event-types/:code/archive', async ({ params, request }) => {
    if (!isAdmin()) return forbidden();
    archive.set(String(params.code), (await request.json() as { archived: boolean }).archived);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get('/api/settings/event-types/overview', () => isAdmin() ? HttpResponse.json(
    allEventTypes().filter(c => imports.has(c.type)).map(c => ({
      archived: archive.get(c.type) ?? Date.parse(imports.get(c.type)!.lastAt) < Date.now() - 30 * 86400000,
      code: c.type, label: c.label, ...imports.get(c.type), fields: [...imports.get(c.type)!.fields],
      rules: rules.filter(r => r.ownerId === 'u-admin' && r.config.eventType === c.type).map(r => ({ id: r.id, own: true, name: r.config.name, title: eventSurveys.find(s => s.id === r.config.surveyId)?.title, status: r.status,
        pauseReason: r.status === 'paused' ? r.pause?.reason ?? null : null, pausedAt: r.status === 'paused' ? r.pause?.at ?? null : null,
        pausedBy: r.status === 'paused' ? r.pause?.by ?? null : null })),
    })),
  ) : forbidden()),
  http.get('/api/settings/event-types', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(CUSTOM_TYPES.map(typeView)) : forbidden();
  }),
  http.patch('/api/settings/event-types/:id', async ({ params, request }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const c = CUSTOM_TYPES.find((x) => x.id === params.id);
    if (!c) return HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
    const { label } = (await request.json()) as { label: string };
    if (!label?.trim()) return invalid({ label: 'required' });
    if (allEventTypes().some((e) => e.type !== c.code && fold(e.label) === fold(label))) return HttpResponse.json({ code: 'CONFLICT' }, { status: 409 });
    c.label = label.trim().replace(/\s+/g, ' ');
    return HttpResponse.json(typeView(c));
  }),
  http.delete('/api/settings/event-types/:id', async ({ params }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const i = CUSTOM_TYPES.findIndex((x) => x.id === params.id);
    if (i < 0) return HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
    if (typeView(CUSTOM_TYPES[i]).ruleCount || CUSTOM_TYPES[i].eventCount) return HttpResponse.json({ code: 'CONFLICT' }, { status: 409 });
    CUSTOM_TYPES.splice(i, 1);
    return new HttpResponse(null, { status: 204 });
  }),
];

/** Portal bağlantısı (sahte): gizli değerler yalnız son 4 hane görünür */
let PORTAL: PortalSettings = { configured: false, driver: 'sandbox', baseUrl: null, createPath: '/tickets', statusPath: '/tickets/{id}', authKind: 'none',
  authHeader: null, secretSet: false, secretLast4: null, webhookSecretSet: false, webhookLast4: null, webhookUrl: null, enabled: false, pollEnabled: true,
  closedStatuses: ['closed', 'done', 'resolved', 'kapandi', 'kapali', 'cozuldu'] };
export const portalHandlers = [
  http.get('/api/settings/portal', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(PORTAL) : forbidden();
  }),
  http.put('/api/settings/portal', async ({ request }) => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as PortalBody;
    if (b.driver === 'http' && !/^https?:\/\//i.test(b.baseUrl ?? '')) return invalid({ baseUrl: 'invalid' });
    if (b.driver === 'http' && !b.statusPath.includes('{id}')) return invalid({ statusPath: 'invalid' });
    if (b.driver === 'http' && b.authKind !== 'none' && !b.secret && !PORTAL.secretSet) return invalid({ secret: 'required' });
    if (b.closedStatuses && (b.closedStatuses.length < 1 || b.closedStatuses.length > 20)) return invalid({ closedStatuses: 'invalid' });
    const yeniAnahtar = b.rotateWebhookSecret || !PORTAL.webhookSecretSet ? `mock${Date.now().toString(36)}` : null;
    PORTAL = { ...PORTAL, configured: true, driver: b.driver, baseUrl: b.baseUrl, createPath: b.createPath, statusPath: b.statusPath, authKind: b.authKind,
      authHeader: b.authHeader, enabled: b.enabled, pollEnabled: b.pollEnabled, closedStatuses: b.closedStatuses ?? PORTAL.closedStatuses, webhookUrl: 'https://anket.example/api/webhook/portal/1',
      ...(b.secret ? { secretSet: true, secretLast4: b.secret.length >= 8 ? b.secret.slice(-4) : null } : {}),
      ...(yeniAnahtar ? { webhookSecretSet: true, webhookLast4: yeniAnahtar.slice(-4) } : {}) };
    return HttpResponse.json({ ...PORTAL, webhookSecret: yeniAnahtar });
  }),
  http.post('/api/settings/portal/sandbox/:actionId/close', async () => {
    await delay(200);
    return isAdmin() ? new HttpResponse(null, { status: 204 }) : forbidden();
  }),
];

/** Aksiyon kuralları: ad çakışması 409, son yönlendirme satırı varsayılan olmalı (422 default) */
const ACTION_RULES: ActionRule[] = [];
export const actionRuleHandlers = [
  http.get('/api/settings/action-rules', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(ACTION_RULES) : forbidden();
  }),
  http.post('/api/settings/action-rules', async ({ request }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as ActionRuleBody;
    if (!b.name?.trim()) return invalid({ name: 'required' });
    if (!b.routes?.length || b.routes[b.routes.length - 1].match.kind !== 'default') return invalid({ default: 'invalid' });
    if (ACTION_RULES.some((r) => fold(r.name) === fold(b.name))) return HttpResponse.json({ code: 'CONFLICT' }, { status: 409 });
    const r: ActionRule = { ...b, name: b.name.trim(), id: `ar-${Date.now()}` };
    ACTION_RULES.push(r);
    return HttpResponse.json(r);
  }),
  http.put('/api/settings/action-rules/:id', async ({ params, request }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const i = ACTION_RULES.findIndex((x) => x.id === params.id);
    if (i < 0) return HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
    const b = (await request.json()) as ActionRuleBody;
    if (!b.name?.trim()) return invalid({ name: 'required' });
    if (!b.routes?.length || b.routes[b.routes.length - 1].match.kind !== 'default') return invalid({ default: 'invalid' });
    if (ACTION_RULES.some((r) => r.id !== params.id && fold(r.name) === fold(b.name))) return HttpResponse.json({ code: 'CONFLICT' }, { status: 409 });
    ACTION_RULES[i] = { ...b, name: b.name.trim(), id: ACTION_RULES[i].id };
    return HttpResponse.json(ACTION_RULES[i]);
  }),
  http.delete('/api/settings/action-rules/:id', async ({ params }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const i = ACTION_RULES.findIndex((x) => x.id === params.id);
    if (i < 0) return HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
    ACTION_RULES.splice(i, 1);
    return new HttpResponse(null, { status: 204 });
  }),
];

/** Olay alanları (kayıt defteri): en çok 30, ad çakışması 409, seçimli alanda en az 2 seçenek */
const EVENT_FIELDS: EventField[] = [];
export const eventFieldHandlers = [
  http.get('/api/settings/event-fields', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(EVENT_FIELDS) : forbidden();
  }),
  http.post('/api/settings/event-fields', async ({ request }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as { label?: string; kind?: EventFieldKind; choices?: string[]; inMessages?: boolean };
    const label = (b.label ?? '').trim().replace(/\s+/g, ' ');
    if (!label) return invalid({ label: 'required' });
    if (!b.kind || !['text', 'number', 'date', 'choice'].includes(b.kind)) return invalid({ kind: 'invalid' });
    const choices = b.kind === 'choice' ? [...new Set((b.choices ?? []).map((x) => x.trim()).filter(Boolean))] : [];
    if (b.kind === 'choice' && choices.length < 2) return invalid({ choices: 'invalid' });
    if (EVENT_FIELDS.length >= 30) return invalid({ fields: 'limit' });
    if (EVENT_FIELDS.some((f) => fold(f.label) === fold(label))) return HttpResponse.json({ code: 'CONFLICT' }, { status: 409 });
    const f: EventField = { id: `ef-${Date.now()}`, code: `f_${String(EVENT_FIELDS.length + 1).padStart(10, '0')}`, label, kind: b.kind, choices, eventCount: 0, inMessages: false };
    EVENT_FIELDS.push(f);
    return HttpResponse.json(f);
  }),
  http.patch('/api/settings/event-fields/:id', async ({ params, request }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const f = EVENT_FIELDS.find((x) => x.id === params.id);
    if (!f) return HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
    const b = (await request.json()) as { label?: string; choices?: string[]; inMessages?: boolean };
    const label = (b.label ?? f.label).trim().replace(/\s+/g, ' ');
    if (!label) return invalid({ label: 'required' });
    if (EVENT_FIELDS.some((x) => x.id !== f.id && fold(x.label) === fold(label))) return HttpResponse.json({ code: 'CONFLICT' }, { status: 409 });
    if (f.kind === 'choice' && b.choices) {
      const choices = [...new Set(b.choices.map((x) => x.trim()).filter(Boolean))];
      if (choices.length < 2) return invalid({ choices: 'invalid' });
      f.choices = choices;
    }
    f.label = label;
    if (typeof b.inMessages === 'boolean') f.inMessages = b.inMessages;
    return HttpResponse.json(f);
  }),
  http.delete('/api/settings/event-fields/:id', async ({ params }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const i = EVENT_FIELDS.findIndex((x) => x.id === params.id);
    if (i < 0) return HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
    EVENT_FIELDS.splice(i, 1);
    return new HttpResponse(null, { status: 204 });
  }),
  // Mesaj yer tutucuları: sabit örnekler; olay alanları yalnız inMessages açık olanlar
  http.get('/api/settings/placeholders', async () => {
    await delay(100);
    const base = [
      ['ad', 'Ayşe'], ['soyad', 'Yılmaz'], ['ad_soyad', 'Ayşe Yılmaz'], ['anket_adi', 'Müşteri memnuniyeti anketi'],
      ['son_tarih', '25.12.2026'], ['link', 'https://anket.example/a/ornek'], ['birim', 'Kadıköy Şube'],
      ['kurum', 'Örnek Kurum'], ['olay_tarihi', '20.12.2026'],
    ].map(([key, sample]) => ({ key, sample }));
    const ornek = { date: '20.12.2026', number: '1250', choice: 'Seçenek', text: 'Örnek metin' };
    return HttpResponse.json({
      base,
      eventFields: EVENT_FIELDS.filter((f) => f.inMessages).map((f) => ({ code: f.code, label: f.label, sample: ornek[f.kind] })),
    });
  }),
  // Yerleşik davet / hatırlatma metinleri (bellekte): varsayılan kodda, düzenleme custom'da
  http.get('/api/settings/builtin-messages', async () => {
    await delay(100);
    return HttpResponse.json(BUILTIN);
  }),
  http.put('/api/settings/builtin-messages/:channel/:kind', async ({ params, request }) => {
    await delay(150);
    const m = BUILTIN.find((x) => x.channel === params.channel && x.kind === params.kind);
    if (!m) return HttpResponse.json({ code: 'BUILTIN_MESSAGE_NOT_FOUND' }, { status: 404 });
    const b = (await request.json()) as BuiltinMessageBody;
    const body = (b.body ?? '').trim();
    const subject = (b.subject ?? '').trim();
    if (!body) return invalid({ body: 'required' });
    const bad = [...body.matchAll(/\{([a-z0-9_]+)\}/g)].map((x) => x[1]!).find((x) => !BUILTIN_TUTUCU.includes(x));
    if (bad) return invalid({ body: `unknownPlaceholder:${bad}` });
    if (m.channel === 'email') {
      if (!subject) return invalid({ subject: 'required' });
      if (subject.includes('{link}')) return invalid({ subject: 'unknownPlaceholder:link' });
    }
    if (m.kind === 'invite' && !body.includes('{link}')) return invalid({ body: 'linkRequired' });
    m.custom = m.channel === 'email' ? { subject, body } : { body };
    return HttpResponse.json(m);
  }),
  http.delete('/api/settings/builtin-messages/:channel/:kind', async ({ params }) => {
    await delay(100);
    const m = BUILTIN.find((x) => x.channel === params.channel && x.kind === params.kind);
    if (!m) return HttpResponse.json({ code: 'BUILTIN_MESSAGE_NOT_FOUND' }, { status: 404 });
    m.custom = null;
    return new HttpResponse(null, { status: 204 });
  }),
];

/**
 * Faz 1'de GERÇEK olan ayar uçları: Genel ve Saklama (backend'de yazıldı).
 * Ayrı grupta duruyorlar ki `VITE_LIVE_GROUPS=settingsCore` ile yalnız bu iki sekme
 * gerçek backend'e gitsin; SMS, WhatsApp, doldurma ekranı, kategoriler ve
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
    if (!Number.isInteger(b.thresholdFloor) || b.thresholdFloor < 5 || b.thresholdFloor > 1000) f.thresholdFloor = 'range';
    if (b.photoMaxPerQuestion !== undefined && (!Number.isInteger(b.photoMaxPerQuestion) || b.photoMaxPerQuestion < 1 || b.photoMaxPerQuestion > 10)) f.photoMaxPerQuestion = 'range';
    if (b.logo && !/^data:image\/(png|svg\+xml);/.test(b.logo)) f.logo = 'type';
    if (b.logoDark && !/^data:image\/(png|svg\+xml);/.test(b.logoDark)) f.logoDark = 'type';
    if (Object.keys(f).length) return invalid(f);
    const before = { ...general };
    Object.assign(general, { ...b, companyName: b.companyName.trim(), supportContact: b.supportContact.trim(), language: 'tr' });
    log('Genel', diff(before, general));
    return HttpResponse.json(general);
  }),
  // Girişsiz marka ucu: şirket adı ve logo (Ayarlar → Genel)
  http.get('/api/branding', () =>
    HttpResponse.json({ companyName: general.companyName, hasLogo: !!general.logo, hasLogoDark: !!general.logoDark }),
  ),
  http.get('/api/branding/logo', () => logoYaniti(general.logo)),
  http.get('/api/branding/logo-dark', () => logoYaniti(general.logoDark)),
  // Kişi rolleri (çoklu rol): sistem rolleri
  http.get('/api/person-roles', () =>
    HttpResponse.json([
      { id: 'r-emp', code: 'employee', name: 'Çalışan', isSystem: true, sort: 1, status: 'active', personCount: 120 },
      { id: 'r-cust', code: 'customer', name: 'Müşteri', isSystem: true, sort: 2, status: 'active', personCount: 45 },
      { id: 'r-stk', code: 'stakeholder', name: 'Paydaş', isSystem: true, sort: 3, status: 'active', personCount: 12 },
    ]),
  ),
  http.get('/api/settings/retention', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json(retention) : forbidden();
  }),
  http.put('/api/settings/retention', async ({ request }) => {
    await delay(300);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as RetentionSettings;
    // Gün: 30–3650; loglar, kişiler, kullanıcılar en az 365 (sunucuyla aynı)
    const yil = (k: RetentionKind) => k === 'audit' || k === 'people' || k === 'users';
    const bad = (Object.keys(retention) as RetentionKind[]).find((k) => b[k] !== 0 && (!Number.isInteger(b[k]) || b[k] < (yil(k) ? 365 : 30) || b[k] > 3650));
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
      .filter((x) => retention[x.kind] !== 0)
      .map(({ ageDays, ...x }) => ({ ...x, purgeAt: new Date(now + (retention[x.kind] - ageDays) * 86400000).toISOString() }))
      .filter((x) => { const d = (new Date(x.purgeAt).getTime() - now) / 86400000; return d >= 0 && d <= 30; })
      .sort((a, b) => a.purgeAt.localeCompare(b.purgeAt)));
  }),
];

/** Dış API anahtarları: anahtar yalnız oluşturma yanıtında döner (sahte: sabit önekli) */
const API_KEYS: ApiKeyItem[] = [];
export const apiKeyHandlers = [
  http.get('/api/settings/api-keys', async () => {
    await delay(200);
    return isAdmin() ? HttpResponse.json({ items: [...API_KEYS].reverse() }) : forbidden();
  }),
  http.post('/api/settings/api-keys', async ({ request }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as ApiKeyBody;
    if (!b.name?.trim()) return invalid({ name: 'required' });
    if (!b.scopes?.length) return invalid({ scopes: 'invalid' });
    const key = `ank_${Math.random().toString(36).slice(2).padEnd(43, 'x')}`;
    const it: ApiKeyItem = { id: `ak-${Date.now()}`, name: b.name.trim(), prefix: key.slice(0, 8), scopes: b.scopes, createdAt: new Date().toISOString(), expiresAt: b.expiresAt ?? null, revokedAt: null, lastUsedAt: null };
    API_KEYS.push(it);
    return HttpResponse.json({ id: it.id, key, name: it.name, prefix: it.prefix, scopes: it.scopes });
  }),
  http.delete('/api/settings/api-keys/:id', async ({ params }) => {
    await delay(200);
    if (!isAdmin()) return forbidden();
    const it = API_KEYS.find((x) => x.id === params.id && !x.revokedAt);
    if (!it) return HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
    it.revokedAt = new Date().toISOString();
    return new HttpResponse(null, { status: 204 });
  }),
];

/** Kuralsız otomatik aksiyon ayarı (varsayılan kapalı, eşik 6, en az 10 cevap) */
let AUTO_ACTIONS: AutoActionSettings = { enabled: false, threshold: 6, minN: 10 };
export const autoActionHandlers = [
  http.get('/api/settings/auto-actions', async () => {
    await delay(150);
    return isAdmin() ? HttpResponse.json(AUTO_ACTIONS) : forbidden();
  }),
  http.put('/api/settings/auto-actions', async ({ request }) => {
    await delay(150);
    if (!isAdmin()) return forbidden();
    const b = (await request.json()) as AutoActionSettings;
    if (!(b.threshold >= 0 && b.threshold <= 10)) return invalid({ threshold: 'invalid' });
    if (!Number.isInteger(b.minN) || b.minN < 5) return invalid({ minN: 'invalid' });
    AUTO_ACTIONS = { enabled: b.enabled === true, threshold: b.threshold, minN: b.minN };
    return HttpResponse.json(AUTO_ACTIONS);
  }),
];
