// Saklama süreleri sekmesi (tasarım 7.9-8): kayıt türüne göre süre (yıl; en az 1, loglar varsayılan 2) +
// "Silinecekler" listesi: 30 gün içinde kalıcı silinecek kayıtlar. Kişi ve kullanıcılar silinmez, kimliksizleştirilir.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import { settingsApi, type RetentionKind, type RetentionSettings } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { EmptyState, Skeleton } from '@anket/ui';
import { Note } from '../../components/formBits';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';

const KINDS: RetentionKind[] = ['surveys', 'responses', 'people', 'users', 'audit'];
const UPCOMING = ['settings', 'retention', 'upcoming'] as const;
const nf = new Intl.NumberFormat('tr-TR');

function DurationsCard() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const f = useSettingForm<RetentionSettings>({
    queryKey: ['settings', 'retention'], load: settingsApi.retention, save: settingsApi.saveRetention,
    onSaved: () => qc.invalidateQueries({ queryKey: UPCOMING }),
  });
  const d = f.draft;
  const shorter = !!d && !!f.data && KINDS.some((k) => d[k] < f.data![k]);
  return (
    <SettingsCard title={t('set.ret.title')} desc={t('set.ret.desc')} loading={!d} form={f}>
      {d && (
        <>
          <ul className="setret">
            {KINDS.map((k) => (
              <li key={k}>
                <label htmlFor={`ret-${k}`}>
                  <strong>{t(`set.ret.kind.${k}`)}</strong>
                  <span className="muted small">{t(`set.ret.what.${k}`)}</span>
                </label>
                <div className="setnum">
                  <input id={`ret-${k}`} className="ui-input" type="number" min={1} max={10} value={d[k]} aria-invalid={!!f.errors[k]}
                    onChange={(e) => f.set({ [k]: Math.max(1, Math.round(Number(e.target.value) || 1)) } as Partial<RetentionSettings>)} />
                  <span className="muted small">{t('set.ret.years')}</span>
                </div>
              </li>
            ))}
          </ul>
          {shorter && <Note tone="warn">{t('set.ret.shorter')}</Note>}
          <Note>{t('set.ret.how')}</Note>
        </>
      )}
    </SettingsCard>
  );
}

function UpcomingCard() {
  const { t } = useTranslation('admin');
  const q = useQuery({ queryKey: UPCOMING, queryFn: settingsApi.upcomingPurges });
  return (
    <SettingsCard title={t('set.ret.upcoming')} desc={t('set.ret.upcomingDesc')}>
      {q.isLoading ? <Skeleton height={100} /> : !q.data?.length ? (
        <EmptyState icon={CalendarClock} title={t('set.ret.none')} />
      ) : (
        <ul className="setlist">
          {q.data.map((x, i) => (
            <li key={i} className="setlist__row">
              <div className="setlist__main">
                <strong>{x.label}</strong>
                <span className="setlist__meta"><span>{t(`set.ret.kind.${x.kind}`)}</span><span>{t('set.ret.records', { n: nf.format(x.count) })}</span></span>
              </div>
              <span className="setpurge">{t('set.ret.on', { date: formatDate(x.purgeAt, { day: 'numeric', month: 'long' }) })}</span>
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}

export function RetentionTab() {
  return (
    <>
      <DurationsCard />
      <UpcomingCard />
    </>
  );
}
