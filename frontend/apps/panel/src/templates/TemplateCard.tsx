// Şablon kartı (tasarım 7.3): kategori renk şeridi, ad, 2 satır açıklama,
// "12 soru · ~5 dk · Anonim önerilir", altta Önizle + Kullan; yetkiliyse ⋯ menüsü.
import type { Category, TemplateSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button } from '@anket/ui';
import { Menu, type MenuItem } from '../surveys/editor/Menu';

interface Props {
  tpl: TemplateSummary;
  cat?: Category;
  canUse: boolean;
  menu: MenuItem[]; // boşsa ⋯ gösterilmez
  onPreview: () => void;
  onUse: () => void;
}

export function TemplateCard({ tpl, cat, canUse, menu, onPreview, onUse }: Props) {
  const { t } = useTranslation('panel');
  return (
    <li className="tcard">
      <span className={`tcard__stripe ${cat ? '' : 'tcard__stripe--none'}`} style={cat ? { background: cat.color } : undefined} aria-hidden="true" />
      <div className="tcard__head">
        <h3 className="tcard__title">{tpl.name}</h3>
        {tpl.owned && <Badge tone={tpl.scope === 'corporate' ? 'info' : undefined}>{t(`templates.visibility.${tpl.scope}`)}</Badge>}
        {menu.length > 0 && <Menu label={t('templates.menu', { name: tpl.name })} items={menu} backLabel={t('surveys.actions.back')} />}
      </div>
      {cat && (
        <span className="table__sub">
          <span className="cat-dot" style={{ background: cat.color }} aria-hidden="true" />
          {cat.name}
        </span>
      )}
      <p className="tcard__desc">{tpl.description}</p>
      <p className="tcard__meta">
        {t('templates.meta', { count: tpl.questionCount, minutes: tpl.estimatedMinutes })}
        {' · '}
        {t(`templates.suggest.${tpl.suggestedPrivacy}`)}
      </p>
      <div className="tcard__foot">
        <Button variant="secondary" size="sm" aria-label={t('templates.previewOf', { name: tpl.name })} onClick={onPreview}>
          {t('templates.preview')}
        </Button>
        {canUse && (
          <Button size="sm" aria-label={t('templates.useOf', { name: tpl.name })} onClick={onUse}>{t('templates.use')}</Button>
        )}
      </div>
    </li>
  );
}
