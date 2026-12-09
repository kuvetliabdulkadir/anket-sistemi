// Sahte API'yi tarayıcıda başlatır (tanıtım sürümü ve geliştirme için).
// Uçlar gruplara ayrıldı: bir grup "canlı" işaretlenirse o grubun sahte cevapları
// hiç kurulmaz, istek gerçek backend'e gider. Böylece faz 2-6 boyunca her uç grubu
// tek tek gerçeğe geçirilip sınanabilir, geri kalan ekranlar tanıtımda çalışmaya devam eder.
import { recurrenceHandlers } from './handlers/recurrences';
import { actionHandlers } from './handlers/actions';
import { setupWorker } from 'msw/browser';
import type { RequestHandler } from 'msw';
import { dashboardHandlers } from './handlers/dashboard';
import { fillHandlers } from './handlers/fill';
import { panelExtraHandlers, panelHandlers } from './handlers/panel';
import { surveyListHandlers } from './handlers/surveyList';
import { surveyCategoryHandlers, surveyHandlers } from './handlers/surveys';
import { templateHandlers } from './handlers/templates';
import { waveHandlers } from './handlers/waves';
import { wizardHandlers } from './handlers/wizard';
import { automationHandlers } from './handlers/automations';
import { reportExportHandlers } from './handlers/reportExports';
import { reportHandlers } from './handlers/reports';
import { reportRespondentHandlers } from './handlers/reportRespondents';
import { peopleHandlers } from './handlers/people';
import { unitHandlers } from './handlers/units';
import { groupHandlers } from './handlers/groups';
import { importHandlers } from './handlers/imports';
import { unitImportHandlers } from './handlers/unitImports';
import { managerHandlers } from './handlers/managers';
import { autoActionHandlers, apiKeyHandlers, portalHandlers, actionRuleHandlers, eventFieldHandlers, eventImportHandlers, eventTypeHandlers, settingsCoreHandlers, settingsHandlers } from './handlers/settings';
import { categoryAdminHandlers, messageTemplateHandlers, reportTagHandlers } from './handlers/settingsLists';
import { auditHandlers } from './handlers/audit';
import { eventSourceHandlers, peopleSourceHandlers } from './handlers/integrations';

export { FILL_SCENARIOS } from './handlers/fill';
export { units } from './data/org';
export { people } from './data/people';

// Uç grupları. Sıra önemli: /surveys/search, /waves/wizard gibi sabit adresler
// /surveys/:id, /waves/:id kalıplarından ÖNCE eşleşmeli.
// Not: /api/auth/* (giriş, 2FA, parola) hiç sahtelenmedi; o uçlar her zaman gerçek backend'e gider.
const GROUPS: Array<[string, RequestHandler[]]> = [
  ['fill', fillHandlers], // anket doldurma: /api/f/*
  ['me', panelHandlers], // oturum sahibi: /api/me, çıkış
  ['meExtras', panelExtraHandlers], // bildirimler (backend'de yok)
  ['categories', [...surveyCategoryHandlers, ...categoryAdminHandlers]], // anket kategorileri: seçici + Ayarlar (Faz 2'de gerçek)
  ['surveys', [...surveyListHandlers, ...surveyHandlers]], // anketler + soru bankası + /meta/survey (Faz 2'de gerçek)
  ['templates', templateHandlers], // Faz 2 / 2.9'da gerçek
  ['dashboard', dashboardHandlers],
  ['waves', [...wizardHandlers, ...waveHandlers]], // gönderim sihirbazı + dalgalar
  ['recurrences', recurrenceHandlers], // Faz 6: tekrarlayan gönderim (sunucuda gerçek)
  ['automations', automationHandlers],
  ['actions', actionHandlers], // Faz 6: aksiyon takibi (sunucuda gerçek)
  ['reports', [...reportExportHandlers, ...reportRespondentHandlers, ...reportHandlers]],
  ['people', peopleHandlers],
  ['units', unitHandlers],
  ['groups', groupHandlers],
  ['imports', importHandlers],
  ['unitImports', unitImportHandlers], // /api/imports/units/* — kişi aktarmadan ayrı grup, tek tek canlıya alınabilsin
  ['managers', managerHandlers], // yöneticiler + izin kataloğu + rol paketleri
  // Faz 1'de gerçek olan iki sekme (Genel, Saklama) ayrı grupta: tek tek canlıya alınabilsin.
  ['settingsCore', settingsCoreHandlers],
  ['messageTemplates', messageTemplateHandlers], // Ayarlar > Mesaj şablonları (Faz 1'de gerçek)
  ['reportTags', reportTagHandlers], // Ayarlar > Rapor etiketleri (Faz 2 / 2.10'da gerçek)
  ['settings', settingsHandlers],
  ['eventImport', eventImportHandlers], // Ayarlar > Olay içe aktarma (Faz 3 / 3.11'de gerçek)
  ['eventTypes', eventTypeHandlers], // Ayarlar > İşlem türleri
  ['eventFields', eventFieldHandlers], // Ayarlar > Olay alanları
  ['actionRules', actionRuleHandlers], // Ayarlar > Aksiyon kuralları
  ['portal', portalHandlers], // Ayarlar > Portal bağlantısı
  ['autoActions', autoActionHandlers], // Ayarlar > Otomatik aksiyon
  ['apiKeys', apiKeyHandlers], // Ayarlar > Dış API anahtarları
  ['peopleSource', peopleSourceHandlers], // Ayarlar > Kişi kaynağı
  ['eventSource', eventSourceHandlers], // Ayarlar > Olay kaynağı
  ['audit', auditHandlers],
];

/** Sahtelenebilen uç gruplarının adları (ortam değişkenine yazılabilecek değerler). */
export const MOCK_GROUPS: readonly string[] = GROUPS.map(([name]) => name);

interface StartOptions {
  /** Sahte cevap verilmeyecek, gerçek backend'e bırakılacak grup adları. */
  liveGroups?: readonly string[];
}

/** Sahte API'yi başlatır. Uygulamanın main.tsx dosyası ekranı çizmeden önce bekler. */
export async function startMockApi(opts: StartOptions = {}) {
  const live = new Set(opts.liveGroups ?? []);

  // Yazım hatası sessizce yutulmasın: olmayan grup adı uyarı verir.
  for (const name of live) {
    if (!MOCK_GROUPS.includes(name)) {
      console.warn(`[anket] Bilinmeyen uç grubu: "${name}". Geçerli adlar: ${MOCK_GROUPS.join(', ')}`);
    }
  }

  const handlers = GROUPS.filter(([name]) => !live.has(name)).flatMap(([, hs]) => hs);
  if (live.size > 0) {
    console.info(`[anket] Gerçek API'ye bırakılan uç grupları: ${[...live].join(', ')}`);
  }

  const worker = setupWorker(...handlers);
  await worker.start({
    onUnhandledRequest: 'bypass', // yazı tipi gibi API dışı istekleri ve canlı uçları karıştırma
    quiet: true,
    // Uygulama alt yolda yayınlanabilir (doldurma: /f/): çalışan dosyası taban adresten yüklenir
    serviceWorker: { url: `${import.meta.env.BASE_URL}mockServiceWorker.js` },
  });
}
