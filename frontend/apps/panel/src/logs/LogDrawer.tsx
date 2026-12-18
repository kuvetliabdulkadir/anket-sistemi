// Log ayrıntısı (çekmece): tüm meta veri + ayar/yetki değişikliklerinde iki sütunlu fark (önce --error, sonra --success).
// Düzenleme veya silme eylemi yoktur; altta gizlilik kuralı hatırlatılır.
import { useQuery } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { auditApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Drawer, ErrorState, Skeleton } from '@anket/ui';
import { importSummary, logMeta, logTarget } from './logDisplay';
import { logTime, ResultBadge } from './LogTable';

export function LogDrawer({ id, showIp, onClose }: { id: string | null; showIp: boolean; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const d = (k: string) => t(`log.drawer.${k}`);
  const q = useQuery({ queryKey: ['audit', 'item', id], queryFn: () => auditApi.get(id!), enabled: !!id });
  const r = q.data;
  const summary = r && importSummary(r, t);

  return (
    <Drawer open={!!id} width={560} title={d('title')} onClose={onClose} closeLabel={d('close')}
      footer={<Button variant="secondary" onClick={onClose}>{d('close')}</Button>}>
      {q.isLoading ? <Skeleton height={260} /> : q.isError || !r ? (
        <ErrorState title={t('log.loadError')} action={<Button variant="secondary" onClick={() => q.refetch()}>{t('log.retry')}</Button>} />
      ) : (
        <div className="logdet">
          <div className="logdet__head">
            <h3 className="logdet__action">
              {r.category === 'sensitive' && <Lock size={16} aria-label={t('log.sensitiveTag')} />}
              {t(`audit.action.${r.action}`, { defaultValue: r.action })}
            </h3>
            <ResultBadge result={r.result} />
          </div>
          {summary && <p className="logdet__summary">{summary}</p>}
          <dl className="logkv">
            <div><dt>{d('when')}</dt><dd>{logTime(r.at)}</dd></div>
            <div><dt>{d('user')}</dt><dd>{r.userName || d('unknownUser')}</dd></div>
            <div><dt>{d('category')}</dt><dd>{t(`audit.category.${r.category}`)}</dd></div>
            <div><dt>{d('target')}</dt><dd>{logTarget(r.target, t)}</dd></div>
            {showIp && <div><dt>{d('ip')}</dt><dd className="table__num">{r.ip || d('notRecorded')}</dd></div>}
            {showIp && <div><dt>{d('device')}</dt><dd>{r.device || d('notRecorded')}</dd></div>}
            {logMeta(r, t).map(({ key, label, value }) => (
              <div key={key}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>

          {!!r.diff?.length && (
            <section className="logdiff" aria-label={d('diff')}>
              <h4 className="logdet__sub">{d('diff')}</h4>
              <table className="logdiff__table">
                <thead><tr><th scope="col">{d('field')}</th><th scope="col">{d('before')}</th><th scope="col">{d('after')}</th></tr></thead>
                <tbody>
                  {r.diff.map((x) => (
                    <tr key={x.field}>
                      <th scope="row">{t(`audit.field.${x.field}`, { defaultValue: x.field })}</th>
                      <td><span className="logdiff__del">{x.before}</span></td>
                      <td><span className="logdiff__add">{x.after}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          <p className="muted small logdet__privacy">{d('privacy')}</p>
        </div>
      )}
    </Drawer>
  );
}
