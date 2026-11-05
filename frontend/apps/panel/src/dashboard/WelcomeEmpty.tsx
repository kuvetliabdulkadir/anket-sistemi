// Hiç anket yokken Genel Bakış.
//   Oluşturma yetkisi olan: "İlk anketinizi oluşturun" + Şablondan başla / Boş anket + 3 adımlık rehber.
//   Oluşturma yetkisi olmayan (yalnız izleyen/yönetici): rehber yok, yalnız nötr bir "Henüz anket yok" durumu.
import { Link } from 'react-router';
import { BarChart3, ClipboardList, FileText, Send } from 'lucide-react';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState } from '@anket/ui';

const STEPS = [
  { key: 's1', icon: ClipboardList },
  { key: 's2', icon: Send },
  { key: 's3', icon: BarChart3 },
] as const;

export function WelcomeEmpty({ canCreate }: { canCreate: boolean }) {
  const { t } = useTranslation('panel');
  // Anket oluşturamayan rol için oluşturma rehberi anlamsız; nötr boş durum göster.
  if (!canCreate) {
    return <EmptyState icon={FileText} title={t('dash.empty.viewTitle')} text={t('dash.empty.viewText')} />;
  }
  return (
    <section className="ui-card welcome">
      <h2 className="welcome__title">{t('dash.empty.title')}</h2>
      <p className="muted">{t('dash.empty.text')}</p>
      <div className="welcome__actions">
        <Link to="/sablonlar"><Button>{t('dash.empty.fromTemplate')}</Button></Link>
        <Link to="/anketler/yeni"><Button variant="secondary">{t('dash.empty.blank')}</Button></Link>
      </div>
      <ol className="welcome__steps">
        {STEPS.map(({ key, icon: Icon }, i) => (
          <li key={key} className="welcome__step">
            <span className="welcome__num" aria-hidden="true">{i + 1}</span>
            <Icon size={20} aria-hidden="true" />
            <strong>{t(`dash.empty.${key}`)}</strong>
            <span className="muted">{t(`dash.empty.${key}Text`)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
