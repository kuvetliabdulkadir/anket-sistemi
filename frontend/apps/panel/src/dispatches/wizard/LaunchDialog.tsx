// Başlatma onayı: "148 kişiye SMS gönderilecek. Devam?" → gönderim sıraya alınır → gönderim detayına gider.
// Metin bilerek "gönderildi" demez: sıraya almak mesajların iletildiği anlamına gelmez (tasarım 7.4.2).
// Aynı onay iki kez gitmesin diye pencere her açılışta tek bir tekillik anahtarı kullanır.
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, newIdempotencyKey, wizardApi, type AudiencePreview, type WizardMeta } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Button, Modal } from '@anket/ui';
import { Note } from '../../components/formBits';
import { useToast } from '../../toast';
import { qk } from '../../surveys/queries';
import { wqk } from '../queries';
import { fromLocalInput, repeatOf, toBody, type WizardState } from './state';

interface Props {
  open: boolean;
  s: WizardState;
  meta: WizardMeta;
  preview: AudiencePreview;
  draftId?: string;
  /** Gönderim oluştu: sihirbaz çıkışta taslak yazmasın */
  onLaunched?: () => void;
  onClose: () => void;
}

const KNOWN = ['AUDIENCE_BELOW_THRESHOLD', 'AUDIENCE_EMPTY', 'SURVEY_NOT_PUBLISHED', 'VALIDATION', 'FORBIDDEN'];

export function LaunchDialog({ open, s, meta, preview, draftId, onLaunched, onClose }: Props) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const key = useRef(newIdempotencyKey());
  const reach = preview.total - preview.unreachable;
  const later = s.startMode === 'later';

  const create = useMutation({
    mutationFn: () => wizardApi.create(toBody(s, draftId), key.current),
    onSuccess: ({ id, skipped, recurrenceId }) => {
      onLaunched?.();
      qc.invalidateQueries({ queryKey: wqk.all });
      qc.invalidateQueries({ queryKey: qk.surveys });
      qc.invalidateQueries({ queryKey: ['recurrences'] });
      if (recurrenceId) {
        // Tekrarlama (Faz 6): tanım ekranına; ilk dönem hemen başladıysa o da kuyrukta
        toast(t('wizard.toast.recurring'));
        navigate(`/gonderimler/tekrarlayan/${recurrenceId}`, { replace: true });
        return;
      }
      toast(later ? t('wizard.toast.scheduled') : t('wizard.toast.queued'));
      if (skipped > 0) toast(t('wizard.toast.partial', { count: skipped }));
      navigate(`/gonderimler/${id}`, { replace: true });
    },
  });

  // Her yeni açılışta yeni anahtar ve temiz hata
  useEffect(() => {
    if (open) {
      key.current = newIdempotencyKey();
      create.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const code = create.error instanceof ApiError ? create.error.code : null;
  const channels = s.channels.map((c) => t(`waves.channel.${c}`)).join(', ');

  return (
    <Modal
      open={open}
      title={later ? t('wizard.confirm.titleLater') : t('wizard.confirm.title')}
      onClose={onClose}
      closeLabel={t('common:actions.close')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={create.isPending}>{t('common:actions.cancel')}</Button>
          <Button loading={create.isPending} onClick={() => create.mutate()}>{later ? t('wizard.schedule') : t('wizard.start')}</Button>
        </>
      }
    >
      <p>
        {later
          ? t('wizard.confirm.textLater', { count: reach, channels, date: formatDateTime(fromLocalInput(s.startAt)) })
          : t('wizard.confirm.text', { count: reach, channels })}
      </p>
      {/* Faz 6: tekrar açıksa her dönemde kitle yeniden belirlenir */}
      {repeatOf(s).on && (
        <Note>{t('wizard.confirm.repeat', { cadence: t(`rec.cadence.${repeatOf(s).cadence}`, { count: repeatOf(s).everyWeeks }) })}</Note>
      )}
      {preview.unreachable > 0 && <p className="muted small">{t('wizard.confirm.skipped', { count: preview.unreachable })}</p>}
      {s.privacy === 'anonymous' && <p className="muted small">{t('wizard.sch.privacyLock')}</p>}
      {create.isError && (
        <Note tone="error">{t(`wizard.apiErr.${code && KNOWN.includes(code) ? code : 'other'}`, { min: meta.surveys.find((x) => x.id === s.surveyId)?.threshold })}</Note>
      )}
    </Modal>
  );
}
