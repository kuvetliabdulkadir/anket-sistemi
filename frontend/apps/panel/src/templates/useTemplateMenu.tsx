// Şablon kartı ⋯ menüsü: Bilgileri düzenle, Sil, (admin) Kurumsal yap.
// Kim ne görür: kendi şablonunda düzenle/sil (şablon kaydetme yetkisiyle); admin ayrıca kurumsal şablonları
// düzenleyip silebilir ve kişisel şablonunu kurumsal yapabilir. Asıl kontrol sunucuda.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, Pencil, Trash2 } from 'lucide-react';
import { ApiError, templatesApi, type Me, type TemplateSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { can } from '../auth';
import { useToast } from '../toast';
import type { MenuItem } from '../surveys/editor/Menu';
import { qk } from '../surveys/queries';
import { ConfirmDialog } from '../surveys/list/ActionDialogs';
import { EditTemplateModal } from './EditTemplateModal';

type Dialog = { kind: 'edit' | 'delete' | 'promote'; tpl: TemplateSummary } | null;

export function useTemplateMenu(me: Me) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<Dialog>(null);

  const run = useMutation({
    mutationFn: async (d: NonNullable<Dialog>) => {
      if (d.kind === 'delete') await templatesApi.remove(d.tpl.id);
      else await templatesApi.promote(d.tpl.id);
      return d.kind;
    },
    onSuccess: (kind) => {
      setDialog(null);
      toast(t(kind === 'delete' ? 'templates.toast.deleted' : 'templates.toast.promoted'));
      qc.invalidateQueries({ queryKey: qk.templates });
    },
    onError: (err) => {
      setDialog(null);
      toast(t(err instanceof ApiError && err.code === 'TEMPLATE_EXISTS' ? 'templates.toast.exists' : 'templates.toast.error'));
      qc.invalidateQueries({ queryKey: qk.templates });
    },
  });

  function itemsFor(tpl: TemplateSummary): MenuItem[] {
    const mine = tpl.scope === 'mine';
    const canEdit = (mine && can(me, 'template.save')) || (!mine && me.isAdmin);
    if (!canEdit) return [];
    return [
      { label: t('templates.edit'), icon: Pencil, onSelect: () => setDialog({ kind: 'edit', tpl }) },
      ...(mine && me.isAdmin ? [{ label: t('templates.promote'), icon: Building2, onSelect: () => setDialog({ kind: 'promote', tpl }) }] : []),
      { label: t('templates.delete'), icon: Trash2, danger: true, onSelect: () => setDialog({ kind: 'delete', tpl }) },
    ];
  }

  const confirm = dialog && dialog.kind !== 'edit' ? dialog : null;
  const dialogs = (
    <>
      <EditTemplateModal
        tpl={dialog?.kind === 'edit' ? dialog.tpl : null}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          toast(t('templates.toast.saved'));
        }}
      />
      <ConfirmDialog
        open={!!confirm}
        title={confirm ? t(`templates.confirm.${confirm.kind}Title`) : ''}
        text={confirm ? t(`templates.confirm.${confirm.kind}Text`, { name: confirm.tpl.name }) : ''}
        okLabel={confirm ? t(`templates.confirm.${confirm.kind}Ok`) : ''}
        danger={confirm?.kind === 'delete'}
        busy={run.isPending}
        onOk={() => confirm && run.mutate(confirm)}
        onClose={() => !run.isPending && setDialog(null)}
      />
    </>
  );

  return { itemsFor, dialogs };
}
