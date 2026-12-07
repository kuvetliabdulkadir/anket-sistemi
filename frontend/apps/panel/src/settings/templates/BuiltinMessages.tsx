// "Yerleşik metinler" kartı: koddaki davet / hatırlatma metinleri (SMS ve e-posta). Kurumun varsayılan şablonu
// yoksa bunlar kullanılır. Her satır: durum, Düzenle, düzenlenmişse "Varsayılana dön".
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { builtinMessagesApi, type BuiltinMessage } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, ErrorState, Skeleton } from '@anket/ui';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { SettingsCard } from '../SettingsCard';
import { BUILTIN_KEY, BuiltinDrawer } from './BuiltinDrawer';

export function BuiltinMessages() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: BUILTIN_KEY, queryFn: builtinMessagesApi.list });
  const [edit, setEdit] = useState<BuiltinMessage | null>(null);
  const [reset, setReset] = useState<BuiltinMessage | null>(null);
  const ad = (m: BuiltinMessage) => t(`set.bim.name.${m.channel}.${m.kind}`);

  const back = useMutation({
    mutationFn: (m: BuiltinMessage) => builtinMessagesApi.reset(m.channel, m.kind),
    onSuccess: () => { qc.invalidateQueries({ queryKey: BUILTIN_KEY }); toast(t('set.bim.toast.reset')); setReset(null); },
    onError: () => { toast(t('set.err.save')); setReset(null); },
  });

  return (
    <>
      <SettingsCard title={t('set.bim.title')} desc={t('set.bim.desc')}>
        {q.isLoading ? <Skeleton height={120} /> : q.isError ? (
          <ErrorState title={t('set.err.load')} action={<Button variant="secondary" onClick={() => q.refetch()}>{t('set.retry')}</Button>} />
        ) : (
          <ul className="setlist" data-testid="builtin-list">
            {(q.data ?? []).map((m) => (
              <li key={`${m.channel}-${m.kind}`} className="setlist__row">
                <div className="setlist__main">
                  <strong>{ad(m)}</strong>
                  <p className="setlist__text">{(m.custom ?? m.default).body}</p>
                </div>
                <Badge tone={m.custom ? 'primary' : undefined}>{t(m.custom ? 'set.bim.stateCustom' : 'set.bim.stateDefault')}</Badge>
                <Button variant="secondary" size="sm" onClick={() => setEdit(m)}>{t('set.bim.edit')}</Button>
                {m.custom && <Button variant="ghost" size="sm" onClick={() => setReset(m)}>{t('set.bim.reset')}</Button>}
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
      <BuiltinDrawer item={edit} onClose={() => setEdit(null)} />
      <ConfirmDialog open={!!reset} title={t('set.bim.resetTitle')} text={t('set.bim.resetText', { name: reset ? ad(reset) : '' })} okLabel={t('set.bim.reset')} danger
        busy={back.isPending} onClose={() => setReset(null)} onOk={() => reset && back.mutate(reset)} />
    </>
  );
}
