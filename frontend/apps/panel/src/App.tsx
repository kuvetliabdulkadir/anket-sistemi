// Panelin sayfa yönlendirmesi. Her yönetim sayfası yetki kontrolünden (Guard) geçer.
// Yönetim yetkisi olmayan kişi ana sayfaya gelince "yetkiniz yok" görür.
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { ApiError } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { AppWindow } from 'lucide-react';
import { BrandLogo, Button, EmptyState, ErrorState, useSayfaBasligi } from '@anket/ui';
import { can, hasManagement, useMe } from './auth';
import { ForgotPasswordPage } from './auth/ForgotPasswordPage';
import { LoginPage } from './auth/LoginPage';
import { SetPasswordPage } from './auth/SetPasswordPage';
import { PasswordChangePage } from './auth/PasswordChangePage';
import { TotpPage } from './auth/TotpPage';
import { TotpSetupPage } from './auth/TotpSetupPage';
import { useSingleTab } from './hooks/useSingleTab';
import { canAutomate } from './dispatches/auto/DispatchTabs';
import { Shell } from './layout/Shell';
import { MENU } from './menu';
import { Guard, NotFound } from './pages/SimplePages';

// Yönetim sayfaları ihtiyaç anında yüklenir; giriş, parola ve 2FA ekranları yukarıda doğrudan gelir.
// Sayfa dosyaları isimli dışa aktarım kullandığı için lazy'ye default olarak verilir.
const DashboardPage = lazy(() => import('./dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const DispatchesPage = lazy(() => import('./dispatches/list/DispatchesPage').then((m) => ({ default: m.DispatchesPage })));
const WizardPage = lazy(() => import('./dispatches/wizard/WizardPage').then((m) => ({ default: m.WizardPage })));
const WaveDetailPage = lazy(() => import('./dispatches/detail/WaveDetailPage').then((m) => ({ default: m.WaveDetailPage })));
const AutoListPage = lazy(() => import('./dispatches/auto/AutoListPage').then((m) => ({ default: m.AutoListPage })));
const RuleDetailPage = lazy(() => import('./dispatches/auto/detail/RuleDetailPage').then((m) => ({ default: m.RuleDetailPage })));
const RuleWizard = lazy(() => import('./dispatches/auto/wizard/RuleWizard').then((m) => ({ default: m.RuleWizard })));
const RecurringPage = lazy(() => import('./dispatches/recurring/RecurringPage').then((m) => ({ default: m.RecurringPage })));
const ActionsPage = lazy(() => import('./actions/ActionsPage').then((m) => ({ default: m.ActionsPage })));
const PublicActionPage = lazy(() => import('./actions/PublicActionPage').then((m) => ({ default: m.PublicActionPage })));
const ReportsPage = lazy(() => import('./reports/list/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const ReportPage = lazy(() => import('./reports/report/ReportPage').then((m) => ({ default: m.ReportPage })));
const PrintReport = lazy(() => import('./reports/report/export/PrintReport').then((m) => ({ default: m.PrintReport })));
const PeoplePage = lazy(() => import('./people/list/PeoplePage').then((m) => ({ default: m.PeoplePage })));
const ImportWizard = lazy(() => import('./people/import/ImportWizard').then((m) => ({ default: m.ImportWizard })));
const DeactivateWizard = lazy(() => import('./people/import/DeactivateWizard').then((m) => ({ default: m.DeactivateWizard })));
const ImportsTab = lazy(() => import('./people/import/ImportsTab').then((m) => ({ default: m.ImportsTab })));
const GroupsPage = lazy(() => import('./people/groups/GroupsPage').then((m) => ({ default: m.GroupsPage })));
const UnitsPage = lazy(() => import('./units/UnitsPage').then((m) => ({ default: m.UnitsPage })));
const UnitImportWizard = lazy(() => import('./units/import/UnitImportWizard').then((m) => ({ default: m.UnitImportWizard })));
const UnitImportsTab = lazy(() => import('./units/import/UnitImportsTab').then((m) => ({ default: m.UnitImportsTab })));
const ManagersPage = lazy(() => import('./managers/list/ManagersPage').then((m) => ({ default: m.ManagersPage })));
const PendingUsersPage = lazy(() => import('./managers/pending/PendingUsersPage').then((m) => ({ default: m.PendingUsersPage })));
const PackagesPage = lazy(() => import('./managers/packages/PackagesPage').then((m) => ({ default: m.PackagesPage })));
const ManagerDetailPage = lazy(() => import('./managers/detail/ManagerDetailPage').then((m) => ({ default: m.ManagerDetailPage })));
const SettingsPage = lazy(() => import('./settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const LogsPage = lazy(() => import('./logs/LogsPage').then((m) => ({ default: m.LogsPage })));
const SurveyDetailPage = lazy(() => import('./surveys/detail/SurveyDetailPage').then((m) => ({ default: m.SurveyDetailPage })));
const SurveysPage = lazy(() => import('./surveys/list/SurveysPage').then((m) => ({ default: m.SurveysPage })));
const SurveyEditorPage = lazy(() => import('./surveys/SurveyEditorPage').then((m) => ({ default: m.SurveyEditorPage })));
const TemplatesPage = lazy(() => import('./templates/TemplatesPage').then((m) => ({ default: m.TemplatesPage })));

export function App() {
  const { t } = useTranslation('panel');
  // Yönlendirmeyi izleyen konum: genel window.location sayfa değişince yeniden çizim tetiklemez.
  const location = useLocation();
  const navigate = useNavigate();
  const { data: me, isLoading, isError, error, refetch } = useMe();
  // Sekme başlığı: "Şirket adı — Anket Yönetimi" (Ayarlar → Genel'den)
  useSayfaBasligi('Anket Yönetimi');
  // Zorunlu olmayan 2FA kurulumunu kullanıcı "sonra" diyerek geçebilir (oturum boyunca).
  const [setupErtelendi, setSetupErtelendi] = useState(false);
  // Tek sekme: oturum açıkken panel aynı tarayıcıda yalnız bir sekmede kullanılır.
  // Panelin kendi açtığı yazdırma görünümü kuralın dışındadır.
  const yardimciSekme = location.pathname.endsWith('/yazdir');
  const tekSekme = useSingleTab(!!me && !yardimciSekme);

  // Girişsiz cihaz-kilitli aksiyon özeti linki (/a/:token) — oturum istemez.
  if (location.pathname.startsWith('/a/')) {
    return (
      <Suspense fallback={<div className="boot-screen" role="status" aria-label={t('loading')}><BrandLogo className="boot-screen__logo" yedek="amblem" /></div>}>
        <Routes>
          <Route path="a/:token" element={<PublicActionPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    );
  }

  // Parola sayfaları oturum İSTEMEZ: kullanıcının ya parolası yok ya da unutmuş.
  // Bu yüzden /api/me beklenmeden, kontrollerden önce açılırlar.
  if (location.pathname.startsWith('/parola/')) {
    return (
      <Routes>
        <Route path="parola/unuttum" element={<ForgotPasswordPage />} />
        <Route path="parola/davet/:token" element={<SetPasswordPage />} />
        <Route path="parola/sifirla/:token" element={<SetPasswordPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  if (isLoading) {
    return (
      <div className="boot-screen" role="status" aria-label={t('loading')}>
        <BrandLogo className="boot-screen__logo" yedek="amblem" />
      </div>
    );
  }
  // 401: oturum yok veya düşmüş → giriş ekranı. (Hata ekranı yalnız gerçek arıza için.)
  if (isError && error instanceof ApiError && error.status === 401) return <LoginPage />;

  if (isError || !me) {
    return (
      <div className="app-fallback">
        <ErrorState
          title={t('error.title')}
          text={t('error.text')}
          action={<Button onClick={() => refetch()}>{t('error.retry')}</Button>}
        />
      </div>
    );
  }

  if (tekSekme.passive) {
    return (
      <div className="app-fallback">
        <EmptyState
          icon={AppWindow}
          title={t('singleTab.title')}
          text={t('singleTab.text')}
          action={<Button onClick={tekSekme.takeOver}>{t('singleTab.use')}</Button>}
        />
      </div>
    );
  }

  // Oturum açıldı ama yarım kalmış durumlar. Sıra önemli: önce girişin tamamlanması,
  // sonra geçici parola, en sonda 2FA kurulumu.
  if (me.needsTotp) return <TotpPage />;
  if (me.mustChangePassword) return <PasswordChangePage forced />;
  // Hassas izni olup 2FA kurmayan kullanıcı o izinleri kullanamaz: kurulum ekranı açılır.
  if (me.totpRequired && !setupErtelendi) {
    return <TotpSetupPage required onCancel={() => setSetupErtelendi(true)} />;
  }

  // Kullanıcı menüsünden 2FA kurulumu (hassas izin şartı olmadan, istediği zaman).
  if (location.pathname === '/iki-adim') {
    if (me.totpEnabled) return <Navigate to="/" replace />;
    return <TotpSetupPage required={false} onCancel={() => navigate('/')} />;
  }

  const surveysItem = MENU.find((m) => m.to === '/anketler')!;
  const dispatchItem = MENU.find((m) => m.to === '/gonderimler')!;
  const reportItem = MENU.find((m) => m.to === '/raporlar')!;
  const actionItem = MENU.find((m) => m.to === '/aksiyonlar')!;
  const peopleItem = MENU.find((m) => m.to === '/kisiler')!;
  const directory = (el: ReactNode) => <Guard me={me} allow={peopleItem.visible}>{el}</Guard>;
  const guarded = (el: ReactNode) => <Guard me={me} allow={surveysItem.visible}>{el}</Guard>;
  const sender = (el: ReactNode) => <Guard me={me} allow={dispatchItem.visible}>{el}</Guard>;

  // Yazdırma görünümü iskelet dışında açılır; yüklenirken açılış ekranı görünür.
  // Panel içindeki sayfaların yüklenme göstergesi Shell'de.
  return (
    <Suspense fallback={<div className="boot-screen" role="status" aria-label={t('loading')}><BrandLogo className="boot-screen__logo" yedek="amblem" /></div>}>
    <Routes>
      {/* PDF baskı görünümü panel iskeleti olmadan açılır */}
      <Route path="raporlar/:id/yazdir" element={<Guard me={me} allow={reportItem.visible}><PrintReport /></Guard>} />
      <Route element={<Shell me={me} />}>
        <Route
          index
          element={<Guard me={me} allow={hasManagement}><DashboardPage me={me} /></Guard>}
        />
        {/* Anketlerim (Adım 4) + oluşturucu (Adım 3) */}
        <Route path="anketler" element={guarded(<SurveysPage />)} />
        <Route path="anketler/yeni" element={guarded(<SurveysPage startNew />)} />
        <Route path="anketler/:id" element={guarded(<SurveyDetailPage />)} />
        <Route path="sablonlar" element={guarded(<TemplatesPage me={me} />)} />
        <Route path="anketler/:id/duzenle" element={guarded(<SurveyEditorPage />)} />
        {/* Gönderimler (Adım 5) */}
        <Route path="gonderimler" element={sender(<DispatchesPage me={me} />)} />
        <Route path="gonderimler/yeni" element={<Guard me={me} allow={(m) => can(m, 'dispatch.send')}><WizardPage me={me} /></Guard>} />
        <Route path="gonderimler/:id" element={sender(<WaveDetailPage />)} />
        {/* Faz 6: tekrarlayan gönderimler (aynı sayfa, :id detay çekmecesi) */}
        <Route path="gonderimler/tekrarlayan" element={<Guard me={me} allow={(m) => can(m, 'dispatch.send')}><RecurringPage me={me} /></Guard>} />
        <Route path="gonderimler/tekrarlayan/:id" element={<Guard me={me} allow={(m) => can(m, 'dispatch.send')}><RecurringPage me={me} /></Guard>} />
        {/* Otomatik gönderimler: yönet + isimli gönderim yetkisi (her zaman isimli, K15-a) */}
        <Route path="gonderimler/otomatik" element={<Guard me={me} allow={canAutomate}><AutoListPage me={me} /></Guard>} />
        <Route path="gonderimler/otomatik/yeni" element={<Guard me={me} allow={canAutomate}><RuleWizard me={me} /></Guard>} />
        <Route path="gonderimler/otomatik/:id" element={<Guard me={me} allow={canAutomate}><RuleDetailPage /></Guard>} />
        <Route path="gonderimler/otomatik/:id/duzenle" element={<Guard me={me} allow={canAutomate}><RuleWizard me={me} /></Guard>} />
        {/* Raporlar (Adım 6) */}
        <Route path="raporlar" element={<Guard me={me} allow={reportItem.visible}><ReportsPage /></Guard>} />
        <Route path="raporlar/:id" element={<Guard me={me} allow={reportItem.visible}><ReportPage /></Guard>} />
        {/* Aksiyonlar (Faz 6): aynı sayfa, :id detay çekmecesini açar (e-posta bağlantısı) */}
        <Route path="aksiyonlar" element={<Guard me={me} allow={actionItem.visible}><ActionsPage me={me} /></Guard>} />
        <Route path="aksiyonlar/:id" element={<Guard me={me} allow={actionItem.visible}><ActionsPage me={me} /></Guard>} />
        {/* Kişiler ve Gruplar (Adım 7) */}
        {/* Kişi listesi people.manage ister; yalnız grup yetkisi olan kullanıcı Gruplar sekmesine düşer */}
        <Route path="kisiler" element={can(me, 'people.manage')
          ? <PeoplePage canImport={can(me, 'people.import')} />
          : directory(<Navigate to="/kisiler/gruplar" replace />)} />
        <Route path="birimler" element={<Guard me={me} allow={MENU.find((m) => m.to === '/birimler')!.visible}><UnitsPage canImport={can(me, 'units.import')} canSeePeople={can(me, 'people.manage')} /></Guard>} />
        <Route path="birimler/ice-aktar" element={<Guard me={me} allow={(m) => can(m, 'units.import')}><UnitImportWizard /></Guard>} />
        <Route path="birimler/ice-aktarmalar" element={<Guard me={me} allow={(m) => can(m, 'units.import')}><UnitImportsTab /></Guard>} />
        <Route path="kisiler/gruplar" element={directory(<GroupsPage />)} />  {/* people.manage | groups.manage */}
        <Route path="kisiler/ice-aktarmalar" element={<Guard me={me} allow={(m) => can(m, 'people.import')}><ImportsTab canImport /></Guard>} />
        <Route path="kisiler/ice-aktar" element={<Guard me={me} allow={(m) => can(m, 'people.import')}><ImportWizard /></Guard>} />
        <Route path="kisiler/pasife-al" element={<Guard me={me} allow={(m) => can(m, 'people.import')}><DeactivateWizard /></Guard>} />
        {/* Yöneticiler ve Yetkiler (Adım 8a, yalnız admin) */}
        <Route path="yoneticiler" element={<Guard me={me} allow={(m) => m.isAdmin}><ManagersPage /></Guard>} />
        <Route path="yoneticiler/bekleyen" element={<Guard me={me} allow={(m) => m.isAdmin}><PendingUsersPage /></Guard>} />
        <Route path="yoneticiler/paketler" element={<Guard me={me} allow={(m) => m.isAdmin}><PackagesPage /></Guard>} />
        <Route path="yoneticiler/:id" element={<Guard me={me} allow={(m) => m.isAdmin}><ManagerDetailPage /></Guard>} />
        {/* Ayarlar (Adım 8b): admin tüm sekmeler; şablon yetkisi olan yalnız Mesaj şablonları */}
        <Route path="ayarlar" element={<Guard me={me} allow={MENU.find((m) => m.to === '/ayarlar')!.visible}><SettingsPage /></Guard>} />
        <Route path="ayarlar/:sekme" element={<Guard me={me} allow={MENU.find((m) => m.to === '/ayarlar')!.visible}><SettingsPage /></Guard>} />
        {/* İşlem Logları (Adım 8c, yalnız admin) + Etkinliğim (herkes, yalnız kendi işlemleri; kullanıcı menüsünden) */}
        <Route path="loglar" element={<Guard me={me} allow={(m) => m.isAdmin}><LogsPage /></Guard>} />
        <Route path="etkinligim" element={<LogsPage mine />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
    </Suspense>
  );
}
