// Gönderim detayının eylemleri: Durdur (onaylı), Süreyi uzat, Şimdi hatırlat (yalnız isimli), Düzenle ve Planı iptal et
// (ikisi de planlıyı taslağa çevirip sihirbazı açar; Düzenle bunu açıkça söyler).
// Hangi eylemin görüneceği duruma göre belirlenir; sunucu da aynı kuralları uygular (yanlış durumda 409).
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, wavesApi, type WaveDetail } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { ConfirmDialog, ExtendDialog } from '../../surveys/list/ActionDialogs';
import { qk } from '../../surveys/queries';
import { useToast } from '../../toast';
import { wqk } from '../queries';

type Dialog = 'stop' | 'extend' | 'remind' | 'cancel' | 'edit' | null;

export function useWaveActions(w: WaveDetail | undefined) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<Dialog>(null);

  const done = (msg: string) => {
    toast(msg);
    setDialog(null);
    qc.invalidateQueries({ queryKey: wqk.all });
    qc.invalidateQueries({ queryKey: qk.surveys });
  };
  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'REMIND_TOO_SOON') toast(t('wave.toast.remindTooSoon', { minutes: e.fields?.minutes ?? '' }));
    else toast(e instanceof ApiError && e.code === 'WAVE_STATE' ? t('wave.toast.stateError') : t('surveys.toast.error'));
    setDialog(null);
    qc.invalidateQueries({ queryKey: wqk.all });
  };

  const stop = useMutation({ mutationFn: () => wavesApi.stop(w!.id), onSuccess: () => done(t('wave.toast.stopped')), onError: fail });
  const extend = useMutation({ mutationFn: ({ endAt, notify }: { endAt: string; notify: boolean }) => wavesApi.extend(w!.id, endAt, notify), onSuccess: () => done(t('wave.toast.extended')), onError: fail });
  const remind = useMutation({ mutationFn: () => wavesApi.remindNow(w!.id), onSuccess: ({ sent }) => done(t('wave.toast.reminded', { count: sent })), onError: fail });
  const cancel = useMutation({
    mutationFn: () => wavesApi.cancel(w!.id),
    onSuccess: () => {
      done(t('wave.toast.canceled'));
      navigate(`/gonderimler/yeni?taslak=${w!.id}`); // iptal edilen plan taslağa döner, sihirbazda düzenlenir
    },
    onError: fail,
  });

  const open = !!w?.endAt && Date.parse(w.endAt) > Date.now();
  const running = !!w && (w.status === 'sending' || w.status === 'completed') && open;
  const can = {
    stop: running,
    extend: running,
    remind: running && w?.privacy === 'named',
    cancel: w?.status === 'scheduled',
    edit: w?.status === 'scheduled',
  };

  const dialogs = w && (
    <>
      <ConfirmDialog open={dialog === 'stop'} title={t('wave.confirm.stopTitle')} text={t('wave.confirm.stopText')} okLabel={t('wave.actions.stop')}
        danger busy={stop.isPending} onOk={() => stop.mutate()} onClose={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'remind'} title={t('wave.confirm.remindTitle')} text={t('wave.confirm.remindText')} okLabel={t('wave.actions.remind')}
        busy={remind.isPending} onOk={() => remind.mutate()} onClose={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'cancel'} title={t('wave.confirm.cancelTitle')} text={t('wave.confirm.cancelText')} okLabel={t('wave.actions.cancel')}
        danger busy={cancel.isPending} onOk={() => cancel.mutate()} onClose={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'edit'} title={t('wave.confirm.editTitle')} text={t('wave.confirm.editText')} okLabel={t('wave.confirm.editOk')}
        busy={cancel.isPending} onOk={() => cancel.mutate()} onClose={() => setDialog(null)} />
      <ExtendDialog open={dialog === 'extend'} current={w.endAt} busy={extend.isPending} canNotify={w.privacy === 'named'} onOk={(iso, notify) => extend.mutate({ endAt: iso, notify })} onClose={() => setDialog(null)} />
    </>
  );

  return { can, open: setDialog, dialogs };
}
