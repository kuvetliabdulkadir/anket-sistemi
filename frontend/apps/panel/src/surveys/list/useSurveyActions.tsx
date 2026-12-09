// Anket satırı eylemleri (tasarım 7.2 "Satır eylemleri"): duruma göre ⋯ menüsü öğeleri,
// eylemlerin sunucu çağrıları ve açtıkları pencereler. Liste ve detay sayfası ortak kullanır.
// Henüz yapılmamış ekranlara giden eylemler (rapor, gönderim) tanıtımda bilgi bildirimi gösterir.
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Archive, ArchiveRestore, BarChart3, BellRing, CalendarPlus, Copy, Eye, FileDown, FileText, Lock, Pencil, Send, Square, Trash2, X,
} from 'lucide-react';
import { ApiError, surveyListApi, surveysApi, type DraftContent, type SurveySummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { can, useMe } from '../../auth';
import { useToast } from '../../toast';
import { PreviewModal } from '../editor/PreviewModal';
import type { MenuItem } from '../editor/Menu';
import { SaveTemplateModal } from '../editor/SaveTemplateModal';
import { qk } from '../queries';
import { ConfirmDialog, ExtendDialog } from './ActionDialogs';

type Confirm = 'delete' | 'close' | 'cancel' | 'remind';
type Dialog = { kind: Confirm | 'extend' | 'template'; s: SurveySummary } | null;

export function useSurveyActions() {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: me } = useMe();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [preview, setPreview] = useState<DraftContent | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: qk.surveys });

  // Tek ortak çağrı: başarıda bildirim + liste yenileme, hatada uygun metin
  const run = useMutation({
    mutationFn: (fn: () => Promise<string>) => fn(),
    onSuccess: (msg) => {
      setDialog(null);
      toast(msg);
      refresh(); // liste, sayılar ve detay birlikte yenilenir (hepsi qk.surveys altında)
    },
    onError: (err) => {
      setDialog(null);
      if (err instanceof ApiError && (err.code === 'SURVEY_STATE' || err.code === 'SURVEY_NOT_FOUND')) {
        toast(t('surveys.toast.stateError'));
        refresh();
      } else toast(t('surveys.toast.error'));
    },
  });
  const act = (fn: () => Promise<string>) => run.mutate(fn);

  /** Önizleme için anketin içeriği gerekir (liste satırında yok) */
  async function openPreview(s: SurveySummary) {
    try {
      setPreview(await qc.fetchQuery({ queryKey: qk.survey(s.id), queryFn: () => surveysApi.get(s.id) }));
    } catch {
      toast(t('surveys.toast.error'));
    }
  }

  const duplicate = (s: SurveySummary) =>
    act(async () => {
      await surveyListApi.duplicate(s.id);
      return t('surveys.toast.duplicated', { title: s.title });
    });

  /** Satıra tıklayınca: taslak → editör, diğerleri → anket detayı */
  const open = (s: SurveySummary) => navigate(s.status === 'draft' ? `/anketler/${s.id}/duzenle` : `/anketler/${s.id}`);

  function itemsFor(s: SurveySummary): MenuItem[] {
    const a = (key: string, icon: MenuItem['icon'], onSelect: () => void, extra: Partial<MenuItem> = {}): MenuItem => ({
      label: t(`surveys.actions.${key}`), icon, onSelect, ...extra,
    });
    const toReport = () => navigate(`/raporlar/${s.id}`);
    const report = s.locked ? a('reportLocked', Lock, toReport, { hint: t('surveys.locked') }) : a('report', BarChart3, toReport);
    const copy = a('duplicate', Copy, () => duplicate(s));
    // İzne bağlı satırlar (Yapılacaklar 3.4): izni olmayan görmez, 403 almaz
    const tpl = can(me, 'template.save') ? [a('saveTemplate', FileText, () => setDialog({ kind: 'template', s }))] : [];
    const send = can(me, 'dispatch.send') ? [a('send', Send, () => navigate(`/gonderimler/yeni?anket=${s.id}`))] : [];

    switch (s.status) {
      case 'draft':
        return [
          a('edit', Pencil, () => open(s)),
          a('preview', Eye, () => openPreview(s)),
          ...send,
          copy, ...tpl,
          a('delete', Trash2, () => setDialog({ kind: 'delete', s }), { danger: true }),
        ];
      case 'scheduled':
        // Planlı gönderimi kalmamış anket (iptal edilip silinmiş): yeniden gönderilir ya da silinir
        if (!s.scheduledAt) {
          return [
            a('preview', Eye, () => openPreview(s)),
            ...send,
            copy, ...tpl,
            a('delete', Trash2, () => setDialog({ kind: 'delete', s }), { danger: true }),
          ];
        }
        return [
          a('preview', Eye, () => openPreview(s)),
          a('editDispatch', CalendarPlus, () => navigate(`/gonderimler?anket=${s.id}&durum=planli`)),
          copy,
          a('cancelSchedule', X, () => setDialog({ kind: 'cancel', s }), { danger: true }),
        ];
      case 'active':
        return [
          report,
          a('dispatchDetail', Send, () => navigate(`/gonderimler?anket=${s.id}`)),
          ...(s.privacy === 'named' ? [a('remind', BellRing, () => setDialog({ kind: 'remind', s }))] : []), // K11
          a('extend', CalendarPlus, () => setDialog({ kind: 'extend', s })),
          a('close', Square, () => setDialog({ kind: 'close', s }), { danger: true }),
          copy, ...tpl,
        ];
      case 'finished':
        return [
          report,
          a('excel', FileDown, () => navigate(`/raporlar/${s.id}?disa=excel`), { disabled: s.locked }),
          copy, ...tpl,
          a('archive', Archive, () =>
            act(async () => {
              const r = await surveyListApi.archive([s.id]);
              return t('surveys.toast.archived', { count: r.count });
            }),
          ),
        ];
      case 'archived':
        return [
          report,
          a('unarchive', ArchiveRestore, () =>
            act(async () => {
              await surveyListApi.unarchive(s.id);
              return t('surveys.toast.unarchived');
            }),
          ),
        ];
    }
  }

  /* ---------- Pencereler ---------- */
  const d = dialog;
  const confirmOk: Record<Confirm, () => void> = {
    delete: () => d && act(async () => (await surveyListApi.remove(d.s.id), t(d.s.status === 'draft' ? 'surveys.toast.deleted' : 'surveys.toast.deletedSurvey'))),
    close: () => d && act(async () => (await surveyListApi.close(d.s.id), t('surveys.toast.closed'))),
    cancel: () => d && act(async () => (await surveyListApi.cancelSchedule(d.s.id), t('surveys.toast.canceled'))),
    remind: () =>
      d && act(async () => t('surveys.toast.reminded', { count: (await surveyListApi.remind(d.s.id)).sent })),
  };
  const isConfirm = (k: string | undefined): k is Confirm => !!k && k in confirmOk;
  const close = () => !run.isPending && setDialog(null);

  const dialogs = (
    <>
      <ConfirmDialog
        open={isConfirm(d?.kind)}
        title={isConfirm(d?.kind) ? t(`surveys.confirm.${d!.kind}Title`) : ''}
        text={isConfirm(d?.kind) ? t(`surveys.confirm.${d!.kind}Text`, { title: d!.s.title }) : ''}
        okLabel={isConfirm(d?.kind) ? t(`surveys.confirm.${d!.kind}Ok`) : ''}
        danger={d?.kind === 'delete' || d?.kind === 'close' || d?.kind === 'cancel'}
        busy={run.isPending}
        onOk={() => isConfirm(d?.kind) && confirmOk[d!.kind]()}
        onClose={close}
      />
      <ExtendDialog
        open={d?.kind === 'extend'}
        current={d?.s.deadline ?? null}
        busy={run.isPending}
        canNotify={d?.s.privacy === 'named'}
        onOk={(deadline, notify) => d && act(async () => (await surveyListApi.extend(d.s.id, deadline, notify), t('surveys.toast.extended')))}
        onClose={close}
      />
      <SaveTemplateModal
        open={d?.kind === 'template'}
        surveyId={d?.s.id ?? ''}
        defaultName={d?.s.title ?? ''}
        defaultCategory={d?.s.categoryId ?? null}
        ensureSaved={async () => true}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          toast(t('surveys.toast.templateSaved'));
        }}
      />
      {preview && <PreviewModal open content={preview} onClose={() => setPreview(null)} />}
    </>
  );

  return { itemsFor, open, preview: openPreview, dialogs, menuLabel: (s: SurveySummary) => t('surveys.actions.menu', { title: s.title }) };
}
