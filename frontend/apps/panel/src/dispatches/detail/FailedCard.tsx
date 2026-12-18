// Başarısız mesajlar: kişi, kanal (SMS/WhatsApp'ta telefonun son 4 hanesi), neden; "Numarayı düzelt" (kişi kartı) / "Yeniden gönder".
// Liste canlı: kişinin adresi / izni sonradan düzeltildiyse "Bilgi güncellendi" görünür; yeniden gönderim
// kişinin GÜNCEL bilgisiyle uygun kanaldan gider. Gönderilemeyen satırda düğme kapalı, sebebi ipucunda.
// Adreste #basarisiz varsa sayfa buraya kayar (Genel Bakış'tan gelir).
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { wavesApi } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button } from '@anket/ui';
import { useMe } from '../../auth';
import { DashCard } from '../../dashboard/DashCard';
import { useToast } from '../../toast';
import { wqk } from '../queries';


export function FailedCard({ waveId, failed }: { waveId: string; failed: number }) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const admin = useMe().data?.isAdmin;
  const ref = useRef<HTMLDivElement>(null);
  const { data = [], isLoading, isError, refetch } = useQuery({ queryKey: [...wqk.failed(waveId), failed], queryFn: () => wavesApi.failed(waveId), staleTime: 0, refetchOnWindowFocus: true });
  const rows = data.filter((r) => !r.retried);
  const emailOnly = rows.length > 0 && rows.every((r) => r.channel === 'email');
  const retryable = rows.filter((r) => r.block === null).map((r) => r.personId);

  const retry = useMutation({
    mutationFn: (ids: string[]) => wavesApi.retryFailed(waveId, ids),
    onSuccess: ({ queued }) => {
      toast(queued > 0 ? t('wave.failed.queued', { count: queued }) : t('wave.failed.none'));
      qc.invalidateQueries({ queryKey: wqk.all });
    },
    onError: () => toast(t('surveys.toast.error')),
  });

  useEffect(() => {
    if (location.hash === '#basarisiz' && !isLoading) ref.current?.scrollIntoView({ block: 'start' });
  }, [isLoading]);

  if (failed === 0 && rows.length === 0) return null;

  return (
    <div ref={ref} id="basarisiz">
      <DashCard
        title={t('wave.failed.title', { count: rows.length })}
        loading={isLoading}
        error={isError}
        onRetry={refetch}
        action={retryable.length > 1 ? <Button size="sm" variant="secondary" loading={retry.isPending} onClick={() => retry.mutate(retryable)}>{t('wave.failed.retryAll')}</Button> : undefined}
      >
        <div className="table-wrap">
          <table className="table table--compact">
            <thead>
              <tr>
                <th scope="col">{t('wave.failed.person')}</th>
                <th scope="col">{t(emailOnly ? 'waves.channel.email' : 'wave.failed.phone')}</th>
                <th scope="col">{t('wave.failed.reason')}</th>
                <th scope="col"><span className="sr-only">{t('wave.failed.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.personId}>
                  <td>{r.name}</td>
                  <td className="table__num">
                    {!emailOnly && t(`waves.channel.${r.channel}`)}
                    {r.channel === 'email' ? (emailOnly ? r.email ?? '—' : r.email && ` · ${r.email}`)
                      : r.phoneLast4 && ` •• ${r.phoneLast4}`}
                  </td>
                  <td className="muted">
                    <div>{t(`wave.reason.${r.reason}`)}</div>
                    {r.fixed && <div className="table__sub" title={t('wave.failed.fixedHint')}><Badge tone="success">{t('wave.failed.fixed')}</Badge></div>}
                    {r.block && r.block !== 'closed' && <div className="table__sub">{t(`wave.failed.block.${r.block}`)}</div>}
                    {r.emailSkipped && <div className="table__sub">{t(`wave.emailSkipped.${r.emailSkipped}`)}</div>}
                  </td>
                  <td className="table__actions">
                    <div className="row-actions">
                      {admin && r.channel === 'email' && ['smtp_auth_failed', 'smtp_connection_failed', 'channel_off', 'smtp_rejected'].includes(r.reason) ? (
                        <Link className="link-btn" to="/ayarlar/e-posta">{t('wave.failed.emailSettings')}</Link>
                      ) : (
                        <Link className="link-btn" to={`/kisiler?kisi=${r.personId}`}>{t(r.reason === 'invalid_email' || r.reason === 'no_email' ? 'wave.failed.fixEmail'
                        : r.reason === 'invalid_number' || r.reason === 'no_phone' ? 'wave.failed.fix' : 'wave.failed.viewPerson')}</Link>
                      )}
                      {r.block !== 'closed' && (
                        <Button size="sm" variant="ghost" disabled={retry.isPending || r.block !== null} onClick={() => retry.mutate([r.personId])}>{t('wave.failed.retry')}</Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DashCard>
    </div>
  );
}
