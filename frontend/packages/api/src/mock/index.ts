// Sahte API'yi tarayıcıda başlatır (yalnız tanıtım sürümünde).
// Gerçek backend bağlanınca uygulamalar bunu çağırmayı bırakır; ekranlar değişmez.
import { setupWorker } from 'msw/browser';
import { dashboardHandlers } from './handlers/dashboard';
import { fillHandlers } from './handlers/fill';
import { panelHandlers } from './handlers/panel';
import { surveyListHandlers } from './handlers/surveyList';
import { surveyHandlers } from './handlers/surveys';
import { templateHandlers } from './handlers/templates';
import { waveHandlers } from './handlers/waves';
import { wizardHandlers } from './handlers/wizard';
import { automationHandlers } from './handlers/automations';
import { reportExportHandlers } from './handlers/reportExports';
import { reportHandlers } from './handlers/reports';
import { peopleHandlers } from './handlers/people';
import { unitHandlers } from './handlers/units';
import { groupHandlers } from './handlers/groups';
import { importHandlers } from './handlers/imports';
import { managerHandlers } from './handlers/managers';
import { settingsHandlers } from './handlers/settings';
import { settingsListHandlers } from './handlers/settingsLists';
import { auditHandlers } from './handlers/audit';

export { FILL_SCENARIOS } from './handlers/fill';
export { makePortalCode } from './handlers/panel';
export { units } from './data/org';
export { people } from './data/people';

// Sıra önemli: /surveys/search, /waves/wizard gibi sabit adresler /surveys/:id, /waves/:id kalıplarından ÖNCE eşleşmeli
const worker = setupWorker(...fillHandlers, ...panelHandlers, ...surveyListHandlers, ...surveyHandlers, ...templateHandlers, ...dashboardHandlers, ...wizardHandlers, ...waveHandlers, ...automationHandlers, ...reportExportHandlers, ...reportHandlers, ...peopleHandlers, ...unitHandlers, ...groupHandlers, ...importHandlers, ...managerHandlers, ...settingsHandlers, ...settingsListHandlers, ...auditHandlers);

/** Sahte API'yi başlatır. Uygulamanın main.tsx dosyası ekranı çizmeden önce bekler. */
export async function startMockApi() {
  await worker.start({
    onUnhandledRequest: 'bypass', // yazı tipi gibi API dışı istekleri karıştırma
    quiet: true,
  });
}
