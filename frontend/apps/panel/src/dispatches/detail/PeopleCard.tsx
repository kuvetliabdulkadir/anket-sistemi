// Kişi listeleri:
// - İsimli gönderim: katılımcı listesi (kişi, birim, teslim, katılım: Doldurdu / Doldurmadı / Süresi doldu) + süzgeç + Excel.
// - Anonim gönderim: katılımcı listesi YOK, yerine bilgi kartı (K6, K11). Teslim listesi (mesaj iletildi mi)
//   anonimde de vardır ama doldurma sütunu yoktur — bu bilgi doldurma bilgisi değildir.
import { Select } from '../../components/Select';
import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { wavesApi, type Recipient, type WaveDetail } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, type Tone } from '@anket/ui';
import { DashCard } from '../../dashboard/DashCard';
import { downloadXlsx } from '../../lib/xlsx';
import { wqk } from '../queries';

const DELIVERY_TONE: Record<Recipient['delivery'], Tone> = { queued: 'neutral', sent: 'info', delivered: 'success', failed: 'error' };
const STATE_TONE: Record<Recipient['state'], Tone> = { completed: 'success', pending: 'neutral', expired: 'warning' };
type Filter = 'all' | Recipient['state'];

function DeliveryBadge({ d }: { d: Recipient['delivery'] }) {
  const { t } = useTranslation('panel');
  return <Badge tone={DELIVERY_TONE[d]}>{t(`wave.delivery.${d}`)}</Badge>;
}

export function PeopleCard({ w }: { w: WaveDetail }) {
  const { t } = useTranslation('panel');
  const named = w.privacy === 'named';
  const [filter, setFilter] = useState<Filter>('all');
  const [showDeliveries, setShowDeliveries] = useState(false);
  // Gönderiliyor iken teslim değiştiği için anahtar teslim sayısını içerir
  const stamp = `${w.delivery.delivered}-${w.delivery.failed}`;
  const recipients = useQuery({ queryKey: [...wqk.recipients(w.id), stamp], queryFn: () => wavesApi.recipients(w.id), enabled: named });
  const deliveries = useQuery({ queryKey: [...wqk.deliveries(w.id), stamp], queryFn: () => wavesApi.deliveries(w.id), enabled: !named && showDeliveries });

  if (!named) {
    return (
      <DashCard title={t('wave.people.title')}>
        <p className="wave-anon"><ShieldCheck size={18} aria-hidden="true" />{t('wave.people.anonInfo')}</p>
        <Button variant="secondary" size="sm" onClick={() => setShowDeliveries((v) => !v)} aria-expanded={showDeliveries}>
          {showDeliveries ? t('wave.people.hideDeliveries') : t('wave.people.showDeliveries')}
        </Button>
        {showDeliveries && (
          <div className="table-wrap wave-list">
            <table className="table table--compact">
              <thead><tr><th scope="col">{t('wave.people.person')}</th><th scope="col">{t('wave.people.unit')}</th><th scope="col">{t('wave.people.delivery')}</th></tr></thead>
              <tbody>
                {(deliveries.data ?? []).map((r) => (
                  <tr key={r.personId}><td>{r.name}</td><td className="muted">{r.unit}</td><td><DeliveryBadge d={r.delivery} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DashCard>
    );
  }

  const rows = (recipients.data ?? []).filter((r) => filter === 'all' || r.state === filter);
  const exportList = () =>
    downloadXlsx(
      t('wave.people.file'),
      [
        [t('wave.people.person'), t('wave.people.unit'), t('wave.people.delivery'), t('wave.people.state')],
        ...rows.map((r) => [r.name, r.unit, t(`wave.delivery.${r.delivery}`), t(`wave.state.${r.state}`)]),
      ],
      t('wave.people.file'),
    );

  return (
    <DashCard
      title={t('wave.people.titleNamed', { count: recipients.data?.length ?? w.recipients })}
      loading={recipients.isLoading}
      error={recipients.isError}
      onRetry={recipients.refetch}
      action={
        <div className="wave-people__tools">
          <Select className="ui-input" aria-label={t('wave.people.filter')} value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="all">{t('wave.people.filterAll')}</option>
            <option value="completed">{t('wave.state.completed')}</option>
            <option value="pending">{t('wave.state.pending')}</option>
            <option value="expired">{t('wave.state.expired')}</option>
          </Select>
          <Button size="sm" variant="secondary" onClick={exportList} disabled={!rows.length}>{t('wave.people.excel')}</Button>
        </div>
      }
    >
      <div className="table-wrap wave-list">
        <table className="table table--compact">
          <thead>
            <tr>
              <th scope="col">{t('wave.people.person')}</th>
              <th scope="col">{t('wave.people.unit')}</th>
              <th scope="col">{t('wave.people.delivery')}</th>
              <th scope="col">{t('wave.people.state')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.personId}>
                <td>{r.name}</td>
                <td className="muted">{r.unit}</td>
                <td><DeliveryBadge d={r.delivery} /></td>
                <td><Badge tone={STATE_TONE[r.state]}>{t(`wave.state.${r.state}`)}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="muted dcard__empty wave-empty">{t('wave.people.empty')}</p>}
      </div>
    </DashCard>
  );
}
