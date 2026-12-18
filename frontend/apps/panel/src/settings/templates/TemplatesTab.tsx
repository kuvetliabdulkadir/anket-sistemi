// Mesaj şablonları sekmesi (tasarım 7.9-4): ad, tür (Davet / Hatırlatma / Devralma kodu), kanal, kurumsal mı, son düzenleme.
// Her tür için bir varsayılan şablon; varsayılan silinemez, önce varsayılandan çıkarılır. Gönderim sihirbazı bu listeden okur.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareText, Pencil, Plus, Star, StarOff, Trash2 } from 'lucide-react';
import { ApiError, messageTemplatesApi, settingsApi, type MessageTemplateFull } from '@anket/api';
import { formatUpdatedAt, useTranslation } from '@anket/i18n';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '@anket/ui';
import { useMe } from '../../auth';
import { Menu, type MenuItem } from '../../surveys/editor/Menu';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { SettingsCard } from '../SettingsCard';
import { TemplateDrawer } from './TemplateDrawer';
import { BuiltinMessages } from './BuiltinMessages';

const KEY = ['settings', 'templates'] as const;
const ORDER = { invite: 0, reminder: 1, takeover: 2 };

export function TemplatesTab() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const me = useMe().data;
  const q = useQuery({ queryKey: KEY, queryFn: messageTemplatesApi.list });
  // WhatsApp kanalı açık mı: yalnız süper admin okuyabilir; diğerlerinde bilinmiyor (null) — kanal yine seçilebilir
  // Ayrı anahtar: WhatsApp sekmesinin form kaydı (token alanlı) ile aynı önbelleği paylaşmasın;
  // WhatsApp kaydedilince ['settings','whatsapp'] önekiyle bu da yenilenir.
  const waQ = useQuery({ queryKey: ['settings', 'whatsapp', 'summary'], queryFn: settingsApi.whatsapp, enabled: !!me?.isAdmin });
  const wa = me?.isAdmin ? (waQ.data?.enabled ?? null) : null;
  const [edit, setEdit] = useState<{ tpl: MessageTemplateFull | null } | null>(null);
  const [del, setDel] = useState<MessageTemplateFull | null>(null);

  const act = useMutation({
    mutationFn: ({ kind, id }: { kind: 'default' | 'clear' | 'delete'; id: string }) =>
      kind === 'default' ? messageTemplatesApi.setDefault(id) : kind === 'clear' ? messageTemplatesApi.clearDefault(id) : messageTemplatesApi.remove(id),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: KEY });
      qc.invalidateQueries({ queryKey: ['wizard'] });
      toast(t(v.kind === 'default' ? 'set.tpl.toast.default' : v.kind === 'clear' ? 'set.tpl.toast.cleared' : 'set.tpl.toast.deleted'));
      setDel(null);
    },
    onError: (e) => { toast(t(e instanceof ApiError && e.code === 'TEMPLATE_DEFAULT' ? 'set.tpl.err.isDefault' : 'set.err.save')); setDel(null); },
  });

  const menu = (x: MessageTemplateFull): MenuItem[] => [
    { label: t('set.tpl.edit'), icon: Pencil, onSelect: () => setEdit({ tpl: x }) },
    // Varsayılan olanda tersi gösterilir: yoksa tek şablonlu kurumda kayıt ne silinebilir ne de serbest bırakılabilirdi.
    x.isDefault
      ? { label: t('set.tpl.clearDefault'), icon: StarOff, onSelect: () => act.mutate({ kind: 'clear', id: x.id }) }
      : { label: t('set.tpl.makeDefault'), icon: Star, onSelect: () => act.mutate({ kind: 'default', id: x.id }) },
    { label: t('set.tpl.delete'), icon: Trash2, danger: true, disabled: x.isDefault, hint: x.isDefault ? t('set.tpl.defaultHint') : undefined, onSelect: () => setDel(x) },
  ];
  const list = [...(q.data ?? [])].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name, 'tr'));

  return (
    <>
      <SettingsCard title={t('set.tpl.title')} desc={t('set.tpl.desc')}
        aside={<Button icon={Plus} size="sm" onClick={() => setEdit({ tpl: null })}>{t('set.tpl.new')}</Button>}>
        {q.isLoading ? <Skeleton height={180} /> : q.isError ? (
          <ErrorState title={t('set.err.load')} action={<Button variant="secondary" onClick={() => q.refetch()}>{t('set.retry')}</Button>} />
        ) : !list.length ? (
          <EmptyState icon={MessageSquareText} title={t('set.tpl.empty')} />
        ) : (
          <ul className="setlist">
            {list.map((x) => (
              <li key={x.id} className="setlist__row">
                <div className="setlist__main">
                  <button type="button" className="table__link link-btn" onClick={() => setEdit({ tpl: x })}>{x.name}</button>
                  <p className="setlist__text">{x.text}</p>
                  <span className="setlist__meta">
                    <Badge>{t(`set.tpl.kindName.${x.kind}`)}</Badge>
                    <span>{x.channel === 'sms' ? 'SMS' : x.channel === 'whatsapp' ? 'WhatsApp' : t('set.tpl.email')}</span>
                    {x.channel === 'whatsapp' && <span className="muted small">· {t(`set.tpl.waState.${x.waApproval ?? 'pending'}`)}</span>}
                    <span>{t(x.corporate ? 'set.tpl.corporateShort' : 'set.tpl.personal')}</span>
                    <span>{t('set.tpl.updated', { when: formatUpdatedAt(x.updatedAt), by: x.updatedBy })}</span>
                  </span>
                </div>
                {x.isDefault && <Badge tone="primary"><Star size={12} aria-hidden="true" /> {t('set.tpl.default')}</Badge>}
                <Menu label={t('set.tpl.menu', { name: x.name })} items={menu(x)} backLabel={t('mgr.back')} />
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
      <BuiltinMessages />
      <TemplateDrawer open={!!edit} tpl={edit?.tpl ?? null} whatsapp={wa} onClose={() => setEdit(null)} />
      <ConfirmDialog open={!!del} title={t('set.tpl.deleteTitle')} text={t('set.tpl.deleteText', { name: del?.name ?? '' })} okLabel={t('set.tpl.delete')} danger
        busy={act.isPending} onClose={() => setDel(null)} onOk={() => del && act.mutate({ kind: 'delete', id: del.id })} />
    </>
  );
}
