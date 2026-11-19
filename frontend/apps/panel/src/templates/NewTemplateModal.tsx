// Şablonlar → "Anketten şablon": kendi anketlerinden birini seç → "Şablon olarak kaydet" penceresi.
// Şablon her zaman bir anketten oluşur (sunucu: POST /templates { surveyId }); kaydetme penceresi
// editör ve Anketlerim ile ortak (SaveTemplateModal).
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ClipboardList } from 'lucide-react';
import type { SurveySummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, EmptyState, Modal, Skeleton } from '@anket/ui';
import { SaveTemplateModal } from '../surveys/editor/SaveTemplateModal';
import { useCategories, useMySurveys } from '../surveys/queries';
import { StatusBadge } from '../surveys/StatusBadge';

export function NewTemplateModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const { data, isLoading } = useMySurveys();
  const { data: cats = [] } = useCategories();
  const [picked, setPicked] = useState<SurveySummary | null>(null);

  const close = () => {
    setPicked(null);
    onClose();
  };

  return (
    <>
      <Modal open={open && !picked} title={t('templates.newTitle')} onClose={close} closeLabel={t('common:actions.close')} width={560}>
        {isLoading ? (
          <Skeleton height={120} />
        ) : !data?.length ? (
          // Henüz anketi yok: önce anket oluşturmaya yönlendir
          <EmptyState
            icon={ClipboardList}
            title={t('templates.newNoSurvey')}
            action={<Button onClick={() => navigate('/anketler')}>{t('templates.goSurveys')}</Button>}
          />
        ) : (
          <>
            <p className="muted step-note">{t('templates.newNote')}</p>
            <ul className="pick-list">
              {data.map((s) => (
                <li key={s.id}>
                  <button type="button" className="pick-row" onClick={() => setPicked(s)}>
                    {/* Kategori şeridi: satırın sol boşluğunu da o verir (Yeni anket → Kopyala ile aynı görünüm) */}
                    <span
                      className="pick-row__stripe"
                      style={{ background: cats.find((c) => c.id === s.categoryId)?.color }}
                      aria-hidden="true"
                    />
                    <span className="pick-row__main">
                      <span className="pick-row__title">{s.title}</span>
                      <span className="pick-row__meta">
                        <StatusBadge status={s.status} />
                        {t('newSurvey.questionCount', { count: s.questionCount })}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Modal>
      <SaveTemplateModal
        open={!!picked}
        surveyId={picked?.id ?? ''}
        defaultName={picked?.title ?? ''}
        defaultCategory={picked?.categoryId ?? null}
        ensureSaved={async () => true}
        onClose={() => setPicked(null)}
        onDone={() => {
          setPicked(null);
          onDone();
        }}
      />
    </>
  );
}
