// Yalnız tanıtım: şirket portalı taklidi. Panelimiz aşağıda portalın içine gömülü (iframe) açılır.
// Gerçek portalı şirketin ekibi yapar; bu sayfa yalnız "nasıl görüneceğini" göstermek için.
import { useTranslation } from '@anket/i18n';

export function DemoPortal() {
  const { t } = useTranslation('panel');
  return (
    <div className="demo-portal">
      <header className="demo-portal__bar">
        <strong>Özbağ Portal</strong>
        <nav>
          <span>{t('demo.portalOther')}</span>
          <span>{t('demo.portalOther2')}</span>
          <span className="is-active">{t('demo.portalMenu')}</span>
        </nav>
      </header>
      <p className="demo-portal__hint">{t('demo.portalHint')}</p>
      {/* Panel portalın içinde: kimlik gerçekte portaldan HMAC ile gelir */}
      <iframe className="demo-portal__frame" src="/bekleyen" title={t('demo.portalMenu')} />
    </div>
  );
}
