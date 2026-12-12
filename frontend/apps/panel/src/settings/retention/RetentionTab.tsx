// Saklama süreleri sekmesi (tasarım 7.9-8): kayıt türüne göre süre (sayı + ay/yıl; sunucu gün tutar,
// ay = 30, yıl = 365 gün; en az 1 ay, en çok 10 yıl; loglar, kişiler ve kullanıcılar en az 1 yıl) +
// "Silinecekler" listesi: 30 gün içinde kalıcı silinecek kayıtlar. Kişi ve kullanıcılar silinmez, kimliksizleştirilir.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { CalendarClock, ChevronRight } from 'lucide-react';
import { settingsApi, type RetentionKind, type RetentionSettings } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { EmptyState, Skeleton } from '@anket/ui';
import { Note } from '../../components/formBits';
import { Select } from '../../components/Select';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';

const KINDS: RetentionKind[] = ['surveys', 'responses', 'people', 'users', 'audit'];
const UPCOMING = ['settings', 'retention', 'upcoming'] as const;
const nf = new Intl.NumberFormat('tr-TR');
/** Satırdan ilgili listeye (pasif süzgeciyle): oradan yeniden etkinleştirilen kayıt silinmez */
const LISTE: Record<string, string> = { people: '/kisiler?durum=pasif', users: '/yoneticiler?durum=inactive' };

type Birim = 'month' | 'year';
const GUN: Record<Birim, number> = { month: 30, year: 365 };
/** Kayıtlı gün → ekrandaki sayı + birim (365'e tam bölünüyorsa yıl, değilse ay). */
const goster = (gun: number): { n: number; birim: Birim } =>
  gun % 365 === 0 ? { n: gun / 365, birim: 'year' } : { n: Math.max(1, Math.round(gun / 30)), birim: 'month' };

/** Sayı + Ay/Yıl; değişince gün olarak bildirir. */
function SureGirisi({ kind, gun, hata, onChange }: { kind: RetentionKind; gun: number; hata: boolean; onChange: (gun: number) => void }) {
  const { t } = useTranslation('admin');
  const { n, birim } = goster(gun);
  const suresiz = gun === 0;
  const enAzGun = kind === 'surveys' || kind === 'responses' ? 30 : 365;
  return (
    <div className="setret__in">
      <div className="setnum">
        {!suresiz && <input id={`ret-${kind}`} className="ui-input" type="number" min={1} max={birim === 'year' ? 10 : 120} value={n} aria-invalid={hata}
          onChange={(e) => onChange(Math.max(1, Math.round(Number(e.target.value) || 1)) * GUN[birim])} />}
        <Select id={suresiz ? `ret-${kind}` : undefined} className="ui-input" value={suresiz ? 'unlimited' : birim} aria-label={t('set.ret.unitLabel', { kind: t(`set.ret.kind.${kind}`) })}
          onChange={(e) => {
            const secim = e.target.value;
            if (secim === 'unlimited') return onChange(0);
            const gunSayisi = GUN[secim as Birim];
            onChange((suresiz ? Math.ceil(enAzGun / gunSayisi) : n) * gunSayisi);
          }}>
          <option value="month">{t('set.ret.unit.month')}</option>
          <option value="year">{t('set.ret.unit.year')}</option>
          <option value="unlimited">{t('set.ret.unit.unlimited')}</option>
        </Select>
      </div>
      {hata && <p className="ui-field__error small">{t(kind === 'audit' ? 'set.ret.rangeAudit' : kind === 'people' || kind === 'users' ? 'set.ret.rangeYear' : 'set.ret.range')}</p>}
    </div>
  );
}

function PhotoCard() {
  const form = useSettingForm({
    queryKey: ['settings', 'photos'], load: settingsApi.photos, save: settingsApi.savePhotos,
    fields: ['quotaMiB', 'retentionDays'],
  });
  const d = form.draft;
  const invalid = !!d && (!Number.isInteger(d.quotaMiB) || d.quotaMiB < 1 || d.quotaMiB > 1048576
    || !Number.isInteger(d.retentionDays) || d.retentionDays < 0 || d.retentionDays > 3650);
  return (
    <SettingsCard title="Anket fotoğrafları" desc="Kota, geçici yüklemeleri ve küçük resimleri de kapsar."
      form={{...form, dirty: form.dirty && !invalid}} loading={!d}>
      {d && <>
        <p>Kullanılan alan {(d.usedBytes / 1048576).toLocaleString('tr-TR', {maximumFractionDigits: 2})} MiB</p>
        <ul className="setret">
          <li><label htmlFor="photo-quota">Kurum kotası (MiB)</label>
            <input id="photo-quota" className="ui-input" type="number" min={1} max={1048576}
              value={d.quotaMiB} onChange={e=>form.set({quotaMiB:Number(e.target.value)})}/></li>
          <li><label htmlFor="photo-days">Gönderim kapanışından sonra saklama (gün)</label>
            <input id="photo-days" className="ui-input" type="number" min={0} max={3650}
              value={d.retentionDays} onChange={e=>form.set({retentionDays:Number(e.target.value)})}/></li>
        </ul>
        {invalid && <Note tone="warn">Kota 1–1.048.576 MiB, süre 0–3.650 gün aralığında tam sayı olmalı.</Note>}
        {d.usedBytes >= d.quotaMiB * 1048576 && <Note tone="warn">Kota dolu. Yeni yüklemeler durur, mevcut fotoğraflar korunur.</Note>}
        <Note tone={d.retentionDays > 0 ? 'warn' : undefined}>0 gün süresiz saklar. Süre mevcut gönderimlere de uygulanır. Süresi dolan fotoğraflar kalıcı olarak silinir.</Note>
      </>}
    </SettingsCard>
  );
}

function DurationsCard() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const f = useSettingForm<RetentionSettings>({
    queryKey: ['settings', 'retention'], load: settingsApi.retention, save: settingsApi.saveRetention,
    onSaved: () => qc.invalidateQueries({ queryKey: UPCOMING }),
  });
  const d = f.draft;
  const shorter = !!d && !!f.data && KINDS.some((k) => d[k] > 0 && (f.data![k] === 0 || d[k] < f.data![k]));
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
                <SureGirisi kind={k} gun={d[k]} hata={!!f.errors[k]} onChange={(gun) => f.set({ [k]: gun } as Partial<RetentionSettings>)} />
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
        <>
          <ul className="setlist">
            {q.data.map((x, i) => (
              <li key={i}>
                <Link className="setlist__row setlist__row--link" to={LISTE[x.kind] ?? '#'}>
                  <div className="setlist__main">
                    <strong>{x.label}</strong>
                    <span className="setlist__meta"><span>{t(`set.ret.kind.${x.kind}`)}</span><span>{t('set.ret.records', { n: nf.format(x.count) })}</span></span>
                  </div>
                  <span className="setpurge">{t('set.ret.on', { date: formatDate(x.purgeAt, { day: 'numeric', month: 'long' }) })}</span>
                  <ChevronRight size={16} aria-hidden="true" className="muted" />
                </Link>
              </li>
            ))}
          </ul>
          <Note>{t('set.ret.keep')}</Note>
        </>
      )}
    </SettingsCard>
  );
}

export function RetentionTab() {
  return (
    <>
      <PhotoCard />
      <DurationsCard />
      <UpcomingCard />
    </>
  );
}
