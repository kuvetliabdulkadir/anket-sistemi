// Şablon kartı ⋯ menüsü: Bilgileri düzenle, Herkese aç / Gizle, Sil.
// Kim ne görür (19 Kasım kararı): sahibi düzenler, herkese açar, gizler, siler (şablon kaydetme yetkisiyle).
// Süper yönetici başkasının herkese açık şablonunu yalnız gizleyip silebilir. Asıl kontrol sunucuda.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { EyeOff, Globe, Pencil, Trash2 } from 'lucide-react';
import { ApiError, templatesApi, type Me, type TemplateSummary } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { can } from '../auth';
import { useToast } from '../toast';
import type { MenuItem } from '../surveys/editor/Menu';
import { qk } from '../surveys/queries';
import { ConfirmDialog } from '../surveys/list/ActionDialogs';
import { EditTemplateModal } from './EditTemplateModal';

type Dialog = { kind: 'edit' | 'delete' | 'promote' | 'makePrivate'; tpl: TemplateSummary } | null;

export function useTemplateMenu(me: Me) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<Dialog>(null);

  const run = useMutation({
    mutationFn: async (d: NonNullable<Dialog>) => {
      if (d.kind === 'delete') await templatesApi.remove(d.tpl.id);
      else if (d.kind === 'makePrivate') await templatesApi.makePrivate(d.tpl.id);
      else await templatesApi.promote(d.tpl.id);
      return d.kind;
    },
    onSuccess: (kind) => {
      setDialog(null);
      toast(t(`templates.toast.${kind}`));
      qc.invalidateQueries({ queryKey: qk.templates });
    },
    onError: (err) => {
      setDialog(null);
      toast(t(err instanceof ApiError && err.code === 'TEMPLATE_EXISTS' ? 'templates.toast.exists' : 'templates.toast.error'));
      qc.invalidateQueries({ queryKey: qk.templates });
    },
  });

  function itemsFor(tpl: TemplateSummary): MenuItem[] {
    const isPublic = tpl.scope === 'corporate';
    const owner = tpl.owned && can(me, 'template.save');
    const moderator = !tpl.owned && isPublic && me.isAdmin; // başkasının herkese açık şablonu
    if (!owner && !moderator) return [];
    const item = (kind: NonNullable<Dialog>['kind'], icon: MenuItem['icon'], danger = false): MenuItem => ({
      label: t(`templates.${kind}`), icon, danger, onSelect: () => setDialog({ kind, tpl }),
    });
    return [
      ...(owner ? [item('edit', Pencil)] : []),
      ...(owner && !isPublic ? [item('promote', Globe)] : []),
      ...(isPublic ? [item('makePrivate', EyeOff)] : []),
      item('delete', Trash2, true),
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
