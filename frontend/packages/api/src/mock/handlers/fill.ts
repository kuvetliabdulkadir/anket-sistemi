// Doldurma uygulamasının sahte API'si. Her "demo-..." token'ı bir senaryoyu gösterir.
// Durum bellekte tutulur; sayfa yenilenince başa döner (tanıtım sürümü).
import { delay, http, HttpResponse } from 'msw';
import type { Answers, FillResolveResponse, OtherTexts } from '../../types';
import { customerSurvey, engagementSurvey } from '../data/fillSurveys';

/** Senaryo listesi: tanıtım senaryo sayfası da bunu kullanır */
export const FILL_SCENARIOS = [
  { token: 'demo-normal', label: 'Normal anket (anonim, 15 soru tipi)' },
  { token: 'demo-devam', label: 'Kaldığı yerden devam' },
  { token: 'demo-musteri', label: 'Müşteri anketi (isimli, iletişim izni)' },
  { token: 'demo-ozet', label: 'Gözden geçirme ekranı açık' },
  { token: 'demo-bolum', label: 'Her bölüm ayrı ekran' },
  { token: 'demo-sure-doldu', label: 'Süresi doldu' },
  { token: 'demo-tamamlandi', label: 'Zaten doldurdunuz' },
  { token: 'demo-gecersiz', label: 'Geçersiz link' },
  { token: 'demo-baska-cihaz', label: 'Başka cihazda açık (kod: 123456)' },
  { token: 'demo-baslamadi', label: 'Henüz başlamadı' },
  { token: 'demo-kapatildi', label: 'Anket kapatıldı' },
  { token: 'demo-baglanti', label: 'Bağlantı sorunu' },
  { token: 'demo-sunucu', label: 'Sunucu hatası' },
] as const;

// Gönderilen anketler (aynı oturumda tekrar açılınca "zaten doldurdunuz")
const completed = new Set<string>(['demo-tamamlandi']);
// Kaydedilen taslaklar
const drafts = new Map<string, { answers: Answers; other: OtherTexts; position: number }>([
  ['demo-devam', { answers: { q1: 4, q2: 8, q3: 'o2' }, other: {}, position: 3 }],
]);
// Devralma yapılmış token'lar
const takenOver = new Set<string>();
// Kullanılmış portal kodları (tek kullanım). Tanıtımda tüm sekmeler görsün diye tarayıcıda tutulur;
// gerçekte bu kontrol sunucudadır. İçinde kişisel bilgi yok, yalnız kod.
const USED_KEY = 'anket-demo-used-codes';
const usedCodes = {
  has(code: string) {
    try {
      return (JSON.parse(localStorage.getItem(USED_KEY) ?? '[]') as string[]).includes(code);
    } catch {
      return false;
    }
  },
  add(code: string) {
    try {
      const list = JSON.parse(localStorage.getItem(USED_KEY) ?? '[]') as string[];
      localStorage.setItem(USED_KEY, JSON.stringify([...list.slice(-50), code]));
    } catch {
      /* yazılamazsa yalnız süre kontrolü kalır */
    }
  },
};
// Kullanılmış tekillik anahtarları (çift gönderim engeli)
const usedKeys = new Set<string>();

const days = (n: number) => new Date(Date.now() + n * 86400000).toISOString();

function resolve(token: string): FillResolveResponse {
  if (completed.has(token)) return { status: 'completed' };
  switch (token) {
    case 'demo-normal':
      return { status: 'ok', survey: engagementSurvey };
    case 'demo-devam':
      return { status: 'ok', survey: engagementSurvey, draft: drafts.get(token) };
    case 'demo-musteri':
      return { status: 'ok', survey: customerSurvey };
    case 'demo-ozet':
      return { status: 'ok', survey: { ...engagementSurvey, showReview: true } };
    case 'demo-bolum':
      return { status: 'ok', survey: { ...engagementSurvey, layout: 'section' } };
    case 'demo-sure-doldu':
      return { status: 'expired', closedAt: days(-2) };
    case 'demo-baska-cihaz':
      return takenOver.has(token)
        ? { status: 'ok', survey: engagementSurvey, draft: drafts.get(token) }
        : { status: 'locked_elsewhere', phoneLast4: '4567' };
    case 'demo-baslamadi':
      return { status: 'not_started', opensAt: days(2) };
    case 'demo-kapatildi':
      return { status: 'closed' };
    default:
      // Portal koduyla gelen geçici token'lar "portal-" ile başlar
      if (token.startsWith('portal-')) return { status: 'ok', survey: engagementSurvey, fromPortal: true };
      return { status: 'invalid' };
  }
}

export const fillHandlers = [
  // Link çözümleme
  http.get('/api/f/:token', async ({ params }) => {
    const token = String(params.token);
    await delay(400); // gerçekçi bekleme
    if (token === 'demo-baglanti') return HttpResponse.error(); // ağ hatası taklidi
    if (token === 'demo-sunucu') return HttpResponse.json({ code: 'SERVER_ERROR' }, { status: 500 });
    return HttpResponse.json(resolve(token));
  }),

  // Portal kodu → doldurma token'ı. Kod 60 sn geçerli ve TEK KULLANIMLIK:
  // ağ sekmesinden veya geçmişten kopyalanan kod ikinci kez çalışmaz.
  http.post('/api/f/exchange', async ({ request }) => {
    const { code } = (await request.json()) as { code: string };
    await delay(300);
    const m = /^pk([a-z0-9]{8})[a-z0-9]{6}$/.exec(code ?? '');
    if (!m) return HttpResponse.json({ code: 'CODE_INVALID' }, { status: 400 });
    if (usedCodes.has(code)) return HttpResponse.json({ code: 'CODE_USED' }, { status: 410 });
    if (Date.now() > parseInt(m[1], 36)) return HttpResponse.json({ code: 'CODE_EXPIRED' }, { status: 410 });
    usedCodes.add(code);
    return HttpResponse.json({ token: `portal-${code}` });
  }),

  // Tek cihaz kilidi
  http.post('/api/f/:token/lease', async () => {
    await delay(150);
    return HttpResponse.json({ leaseId: crypto.randomUUID() });
  }),
  http.post('/api/f/:token/lease/heartbeat', () => new HttpResponse(null, { status: 204 })),

  // Devralma: kod iste / doğrula (tanıtım kodu 123456)
  http.post('/api/f/:token/takeover/request', async () => {
    await delay(500);
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/f/:token/takeover/verify', async ({ params, request }) => {
    const { code } = (await request.json()) as { code: string };
    await delay(400);
    // Portaldan gelen kişide kod istenmez ('portal'); SMS'le gelende tanıtım kodu 123456
    if (code !== '123456' && code !== 'portal') {
      // Gerçek sunucu gibi kalan hakkı da söyler (5 deneme; tanıtımda kilitlenmez)
      return HttpResponse.json({ code: 'TAKEOVER_CODE_WRONG', fields: { remaining: '4' } }, { status: 422 });
    }
    takenOver.add(String(params.token));
    return HttpResponse.json({ leaseId: crypto.randomUUID() });
  }),

  // Taslak kaydet
  http.put('/api/f/:token/draft', async ({ params, request }) => {
    drafts.set(String(params.token), (await request.json()) as never);
    await delay(200);
    return new HttpResponse(null, { status: 204 });
  }),

  // Gönder: aynı anahtar ikinci kez gelirse sessizce başarılı sayılır (çift kayıt yok)
  http.post('/api/f/:token/submit', async ({ params, request }) => {
    const token = String(params.token);
    const key = request.headers.get('Idempotency-Key') ?? '';
    await delay(600);
    if (usedKeys.has(key)) return new HttpResponse(null, { status: 204 });
    if (completed.has(token)) return HttpResponse.json({ code: 'INVITATION_COMPLETED' }, { status: 409 });
    usedKeys.add(key);
    completed.add(token);
    drafts.delete(token);
    return new HttpResponse(null, { status: 204 });
  }),
];
