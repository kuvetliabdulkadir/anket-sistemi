// Şablon önizleme çekmecesi (tasarım 7.3): bölüm bölüm soru listesi (tip ikonlarıyla),
// "Telefonda önizle" (gerçek doldurma ekranı, 5.4) ve "Bu şablonla başla".
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GitBranch, Smartphone } from 'lucide-react';
import { templatesApi, type TemplateSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, Drawer, ErrorState, Skeleton } from '@anket/ui';
import { PreviewModal } from '../surveys/editor/PreviewModal';
import { TYPE_META } from '../surveys/editor/typeMeta';

interface Props {
  tpl: TemplateSummary | null;
  canUse: boolean;
  onClose: () => void;
  onUse: (tpl: TemplateSummary) => void;
}

export function TemplateDrawer({ tpl, canUse, onClose, onUse }: Props) {
  const { t } = useTranslation('panel');
  const [phone, setPhone] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['templates', 'detail', tpl?.id],
    queryFn: () => templatesApi.get(tpl!.id),
    enabled: !!tpl,
  });
  let n = 0; // soru numarası bölümler boyunca sürer

  return (
    <>
      <Drawer
        open={!!tpl && !phone}
        title={tpl?.name ?? ''}
        onClose={onClose}
        closeLabel={t('common:actions.close')}
        footer={
          <>
            <Button variant="secondary" icon={Smartphone} disabled={!data} onClick={() => setPhone(true)}>
              {t('templates.drawer.phonePreview')}
            </Button>
            {canUse && tpl && <Button onClick={() => onUse(tpl)}>{t('templates.drawer.start')}</Button>}
          </>
        }
      >
        {tpl?.description && <p className="muted tdrawer__desc">{tpl.description}</p>}
        <h3 className="tdrawer__heading">{t('templates.drawer.questions')}</h3>
        {isLoading ? (
          <div className="list-skeleton">{[1, 2, 3, 4].map((i) => <Skeleton key={i} height={44} />)}</div>
        ) : isError || !data ? (
          <ErrorState title={t('templates.drawer.loadError')} action={<Button variant="secondary" onClick={() => refetch()}>{t('error.retry')}</Button>} />
        ) : (
          data.sections.map((sec) => (
            <section key={sec.id} className="tdrawer__section">
              {data.sections.length > 1 && <h4 className="tdrawer__sectitle">{sec.title}</h4>}
              <ol className="tdrawer__list">
                {sec.questions.map((q) => {
                  const Icon = TYPE_META[q.type].icon;
                  n += 1;
                  return (
                    <li key={q.id} className="tdrawer__q">
                      <span className="tdrawer__num">{n}</span>
                      <span className="tdrawer__icon" title={t(`qtype.${q.type}`)}>
                        <Icon size={16} aria-hidden="true" />
                        <span className="sr-only">{t(`qtype.${q.type}`)}</span>
                      </span>
                      <span className="tdrawer__text">
                        {q.text}
                        <span className="tdrawer__tags">
                          {q.required && <Badge>{t('templates.drawer.required')}</Badge>}
                          {q.logic && <Badge tone="info"><GitBranch size={12} aria-hidden="true" />{t('templates.drawer.logic')}</Badge>}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))
        )}
      </Drawer>

      {phone && data && (
        <PreviewModal
          open
          content={{
            title: data.name, subtitle: '', categoryId: data.categoryId,
            welcomeText: data.welcomeText, thankYouText: data.thankYouText, settings: data.settings, sections: data.sections,
          }}
          onClose={() => setPhone(false)}
        />
      )}
    </>
  );
}
