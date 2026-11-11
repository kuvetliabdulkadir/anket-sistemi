// Tanıtım senaryo sayfası (tasarım 11.2): her bağlantı doldurma ekranının bir durumunu açar.
// Gerçek sürümde görünmez (VITE_API_MODE=live ya da VITE_DEMO=false).
import { ChevronRight } from 'lucide-react';
import { FILL_SCENARIOS, makePortalCode } from '@anket/api/mock';
import { useTranslation } from '@anket/i18n';
import { Layout } from './components/Layout';

export function DemoPage() {
  const { t } = useTranslation('fill');
  return (
    <Layout>
      <span className="demo-badge">{t('demoBadge', { ns: 'common' })}</span>
      <h1 className="intro__title">{t('demo.title')}</h1>
      <p className="intro__subtitle">{t('demo.text')}</p>
      <nav className="demo-list">
        {FILL_SCENARIOS.map((s) => (
          <a key={s.token} className="demo-link" href={`/${s.token}`}>
            <span>{s.label}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </a>
        ))}
        {/* Portal kodu 60 sn geçerli; bu yüzden tıklama anında üretilir */}
        <a className="demo-link" href="/p/" onClick={(e) => { e.preventDefault(); location.href = `/p/${makePortalCode(60_000)}`; }}>
          <span>{t('demo.portalCode')}</span>
          <ChevronRight size={18} aria-hidden="true" />
        </a>
      </nav>
    </Layout>
  );
}
