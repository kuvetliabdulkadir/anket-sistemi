// Gönderim sihirbazının sahte API'si: açılış bilgileri, kapsam, kişi arama, kitle önizleme, başlatma, taslak, test.
// Sunucu kuralları: yalnız yayınlanmış kendi anketi; anonimde kitle eşikten az olamaz; isimli için yetki gerekir;
// hatırlatma yalnız isimlide (anonimde sunucu yok sayar, K11).
import { addRecurrence } from './recurrences';
import { delay, http, HttpResponse } from 'msw';
import type { AudienceScope, AudienceSpec, WaveBody, WizardMeta } from '../../dispatchWizard';
import type { Channel } from '../../waves';
import { preview, resolve, unreachableReason } from '../data/audience';
import { groups, membersOf } from '../data/groups';
import { units } from '../data/org';
import { people } from '../data/people';
import { messageTemplates, whatsapp } from '../data/settings';
import { foldName } from '../../text';
import { currentUser } from './panel';
import { record } from '../data/audit';
import { actor } from './audit';
import { forbidden, mine, own, touch } from './surveyStore';
import { ownWave, waves } from './waveStore';

/** Sihirbazdaki hazır metinler: Ayarlar → Mesaj şablonları (SMS davet/hatırlatma; kurumsal ya da kendi şablonu, varsayılan önce) */
const templatesFor = (me: string): WizardMeta['templates'] =>
  messageTemplates
    .filter((t) => t.channel === 'sms' && t.kind !== 'takeover' && (t.corporate || t.ownerId === me))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    .map((t) => ({ id: t.id, name: t.name, kind: t.kind as 'invite' | 'reminder', text: t.text }));

/** Kanal başına davet şablonları (sunucuyla aynı): WhatsApp'ta yalnız onaylı, e-postada konulu */
const channelTemplatesFor = (me: string, kanal: 'whatsapp' | 'email'): WizardMeta['waTemplates'] =>
  messageTemplates
    .filter((t) => t.channel === kanal && t.kind === 'invite' && (t.corporate || t.ownerId === me))
    .filter((t) => kanal !== 'whatsapp' || t.waApproval === 'approved')
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    .map((t) => ({ id: t.id, name: t.name, isDefault: t.isDefault, subject: t.subject ?? null, body: t.text }));

const bad = (code: string, status = 422, fields?: Record<string, string>) => HttpResponse.json({ code, fields }, { status });
const canNamed = () => currentUser().isAdmin || currentUser().permissions.includes('dispatch.named');
// Her çağrıda güncel liste (Kişiler ekranında eklenen/değişen kişiler hemen görünsün)
const byId = { get: (id: string) => people.find((p) => p.id === id) };
const dealerBranch = (id: string | null): boolean => !!id && (id === 'u20' || dealerBranch(units.find((u) => u.id === id)?.parentId ?? null));
const sent = new Map<string, { id: string; created: number; skipped: number }>(); // tekillik anahtarı → ilk cevap (çift tıklamada ikinci gönderim olmaz)

export const wizardHandlers = [
  http.get('/api/waves/wizard', async () => {
    await delay(300);
    const meta: WizardMeta = {
      surveys: mine()
        .filter((s) => ['draft', 'scheduled', 'active'].includes(s.status))
        .map((s) => ({
          id: s.id, title: s.title, status: s.status, version: s.version,
          questionCount: s.sections.reduce((n, x) => n + x.questions.length, 0),
          privacy: s.settings.privacy, threshold: s.settings.threshold, defaultDays: s.settings.defaultDays,
          singleDevice: s.settings.singleDevice, takeover: s.settings.takeover,
        })),
      templates: templatesFor(currentUser().id),
      waTemplates: channelTemplatesFor(currentUser().id, 'whatsapp'),
      emailTemplates: channelTemplatesFor(currentUser().id, 'email'),
      // Sahte API'de e-posta hep hazır (sunucuda kurumun SMTP hesabı gerekir)
      features: { whatsapp: whatsapp.enabled, smsProvider: true, email: true },
      builtin: {
        sms: 'Merhaba {ad}, "{anket_adi}" anketine katılımınızı bekliyoruz. Son gün {son_tarih}: {link}',
        email: {
          subject: '{kurum}: {anket_adi}',
          body: 'Merhaba {ad},\n\n{kurum} sizi "{anket_adi}" anketine davet ediyor. Görüşleriniz bizim için önemli.\n\nSon gün: {son_tarih}.\n\n{link}\n\nBu bağlantı size özeldir; lütfen kimseyle paylaşmayın.',
        },
      },
      canNamed: canNamed(),
      myPhoneLast4: '0042',
    };
    return HttpResponse.json(meta);
  }),

  http.get('/api/audience/scope', async () => {
    await delay(300);
    const active = people.filter((p) => p.active);
    const scope: AudienceScope = {
      units: units
        .filter((u) => u.type !== 'company' && u.id !== 'u20')
        .map((u) => ({
          id: u.id, name: u.name,
          parentId: u.parentId === 'u1' || u.parentId === 'u20' ? null : u.parentId,
          kind: u.type === 'region' ? 'region' : u.type === 'dealer' ? 'dealer' : dealerBranch(u.id) ? 'dealer' : 'org',
          people: active.filter((p) => p.unitId === u.id).length,
        })),
      groups: groups.filter((g) => g.active).map((g) => ({ id: g.id, name: g.name, kind: g.kind, members: membersOf(g).length })),
      total: active.length,
      byType: {
        employee: active.filter((p) => p.type === 'employee').length,
        customer: active.filter((p) => p.type === 'customer').length,
        stakeholder: active.filter((p) => p.type === 'stakeholder').length,
      },
    };
    return HttpResponse.json(scope);
  }),

  http.get('/api/audience/people', async ({ request }) => {
    await delay(250);
    const p = new URL(request.url).searchParams;
    const q = foldName(p.get('q') ?? '');
    const type = p.get('type');
    const page = Math.max(1, Number(p.get('page')) || 1);
    const list = people
      .filter((x) => x.active && (!type || x.type === type))
      .filter((x) => !q || foldName(`${x.firstName} ${x.lastName}`).includes(q) || x.externalRef.toLowerCase().includes(q));
    const items = list.slice((page - 1) * 50, page * 50).map((x) => ({
      id: x.id, name: `${x.firstName} ${x.lastName}`, type: x.type,
      unit: units.find((u) => u.id === x.unitId)?.name ?? '', hasPhone: !!x.phone,
    }));
    return HttpResponse.json({ items, total: list.length });
  }),

  http.post('/api/audience/preview', async ({ request }) => {
    const { spec, channels } = (await request.json()) as { spec: AudienceSpec; channels: Channel[] };
    // Büyük seçimde hesap uzun sürebilir (tasarım: özet panelinde dönen ikon)
    await delay(spec.everyone || spec.units.length > 2 ? 900 : 350);
    return HttpResponse.json(preview(spec, channels));
  }),

  http.post('/api/waves', async ({ request }) => {
    const key = request.headers.get('Idempotency-Key') ?? '';
    const prev = sent.get(key);
    if (prev) return HttpResponse.json(prev, { status: 201 });
    const b = (await request.json()) as WaveBody;
    await delay(700);
    const s = own(b.surveyId);
    if (!s) return bad('SURVEY_NOT_FOUND', 404);
    if (!['scheduled', 'active'].includes(s.status)) return bad('SURVEY_NOT_PUBLISHED', 409);
    if (b.privacy === 'named' && !canNamed()) return forbidden();
    if (!b.channels.length) return bad('VALIDATION', 422, { channels: 'required' });
    const start = b.startAt ? Date.parse(b.startAt) : Date.now();
    if (b.startAt && start <= Date.now()) return bad('VALIDATION', 422, { startAt: 'past' });
    if (!b.endAt || Date.parse(b.endAt) <= start) return bad('VALIDATION', 422, { endAt: 'after_start' });

    const { final } = resolve(b.audience);
    if (b.privacy === 'anonymous' && final.length < s.settings.threshold) return bad('AUDIENCE_BELOW_THRESHOLD');
    const reachable = final.filter((id) => !unreachableReason(byId.get(id)!, b.channels));
    if (!reachable.length) return bad('AUDIENCE_EMPTY');

    const now = new Date().toISOString();
    const id = `wave-${crypto.randomUUID().slice(0, 8)}`;
    const later = !!b.startAt;
    waves.push({
      id, ownerId: currentUser().id, surveyId: s.id, name: b.name.trim(), status: later ? 'scheduled' : 'sending',
      privacy: b.privacy, channels: b.channels, recipientIds: reachable,
      // Tanıtım: her 40 kişide bir operatör reddi
      failures: reachable.filter((_, i) => i % 40 === 39).map((personId) => ({ personId, reason: 'operator_rejected' as const, retried: false })),
      completedIds: [], completedCount: 0, startAt: new Date(start).toISOString(), endAt: b.endAt,
      sendingSince: later ? null : Date.now(), stoppedAt: null,
      smsText: b.channels.includes('sms') ? b.smsText : null,
      reminder: b.privacy === 'named' && b.reminder ? { everyDays: b.reminder.everyDays, maxCount: b.reminder.maxCount } : null,
      // İptal edilince taslak sihirbazı bu durumla açar (sunucuyla aynı)
      remindersSent: [], createdAt: now, updatedAt: now, draft: b.wizardState ?? null,
    });
    // Anket: hemen başlarsa aktif olur; planlıysa gönderim zamanı yazılır
    if (later) Object.assign(s, { scheduledAt: s.status === 'scheduled' ? new Date(start).toISOString() : s.scheduledAt });
    else Object.assign(s, { status: 'active', invited: s.invited + reachable.length });
    if (!s.deadline || s.deadline < b.endAt) s.deadline = b.endAt;
    touch(s);
    if (b.draftId) {
      const i = waves.findIndex((w) => w.id === b.draftId && w.status === 'draft' && w.ownerId === currentUser().id);
      if (i >= 0) waves.splice(i, 1);
    }
    // Yalnız gönderim düzeyinde toplu kayıt (anonimde kişi bazlı olay loga yazılmaz)
    record({ ...actor(), category: 'dispatch', action: later ? 'dispatchScheduled' : 'dispatchStarted', target: b.name.trim(),
      meta: { survey: s.title, recipients: String(reachable.length), channel: b.channels.map((c) => (c === 'sms' ? 'SMS' : 'WhatsApp')).join(', ') } });
    // Faz 6: tekrar açıksa tanım da açılır (sunucuda ileri tarihli ilk dönem gönderimi zamanlayıcı açar)
    const recurrenceId = b.recurrence
      ? addRecurrence({
          name: b.name.trim(), survey: { id: s.id, title: s.title }, privacy: b.privacy, body: b.recurrence,
          startAt: new Date(start).toISOString(), endAt: b.endAt,
          firstWave: later ? null : { id, recipients: reachable.length },
        })
      : undefined;
    const res = { id, created: reachable.length, skipped: final.length - reachable.length, recurrenceId };
    sent.set(key, res);
    return HttpResponse.json(res, { status: 201 });
  }),

  http.post('/api/waves/drafts', async ({ request }) => {
    const { id, state } = (await request.json()) as { id?: string; state: { surveyId: string | null; name: string } };
    await delay(400);
    const s = state.surveyId ? own(state.surveyId) : undefined;
    if (!s) return bad('VALIDATION', 422, { surveyId: 'required' });
    const now = new Date().toISOString();
    const w = id ? ownWave(id) : undefined;
    if (w && w.status === 'draft') {
      Object.assign(w, { surveyId: s.id, name: state.name || s.title, draft: state, updatedAt: now });
      return HttpResponse.json({ id: w.id });
    }
    const nid = `wave-draft-${crypto.randomUUID().slice(0, 6)}`;
    waves.push({
      id: nid, ownerId: currentUser().id, surveyId: s.id, name: state.name || s.title, status: 'draft', privacy: s.settings.privacy,
      channels: ['sms'], recipientIds: [], failures: [], completedIds: [], completedCount: 0, startAt: null, endAt: null,
      sendingSince: null, stoppedAt: null, smsText: null, reminder: null, remindersSent: [], createdAt: now, updatedAt: now, draft: state,
    });
    return HttpResponse.json({ id: nid }, { status: 201 });
  }),

  http.get('/api/waves/drafts/:id', async ({ params }) => {
    await delay(250);
    const w = ownWave(String(params.id));
    if (!w || w.status !== 'draft') return bad('WAVE_NOT_FOUND', 404);
    return HttpResponse.json({ id: w.id, state: w.draft ?? { surveyId: w.surveyId, name: w.name } });
  }),

  http.post('/api/waves/test', async ({ request }) => {
    const b = (await request.json()) as { surveyId: string; smsText: string | null };
    await delay(600);
    if (!own(b.surveyId)) return bad('SURVEY_NOT_FOUND', 404);
    if (!b.smsText?.trim()) return bad('VALIDATION', 422, { smsText: 'required' });
    return new HttpResponse(null, { status: 204 });
  }),
];
