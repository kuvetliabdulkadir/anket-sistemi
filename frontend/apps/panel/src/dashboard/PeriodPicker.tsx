// Dönem seçici: Son 30 gün / Bu çeyrek / Bu yıl / Özel aralık.
// Özel aralık seçilince son 30 gün dolu gelir ve hemen uygulanır; tarih değişince geçerliyse yine hemen
// adrese yazılır (Uygula düğmesi yok). Görünen değer her zaman adresteki dönemden türetilir (geri/ileri uyumu).
import { Select } from '../components/Select';
import { useEffect, useState } from 'react';
import type { DashPeriod } from '@anket/api';
import { useTranslation } from '@anket/i18n';

const GUN = 86400000;
/** Sunucudaki sınırla aynı (dashboard-query.dto.ts) */
export const EN_UZUN_GUN = 3 * 366;
const gun = (d: Date) => d.toLocaleDateString('sv-SE'); // yerel gün, YYYY-AA-GG
const today = () => gun(new Date());
const fark = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / GUN;

export function PeriodPicker({ value, onChange }: { value: DashPeriod; onChange: (p: DashPeriod) => void }) {
  const { t } = useTranslation('panel');
  const custom = value.kind === 'custom';
  const [from, setFrom] = useState(custom ? value.from : '');
  const [to, setTo] = useState(custom ? value.to : today());

  // Adres değişince (geri/ileri, başka sekmeden) kutular da ona uysun. Bağımlılık düz metin:
  // dönem nesnesi her çizimde yeniden üretildiği için nesneye bağlanırsa yarım kalan taslak silinirdi.
  const vFrom = custom ? value.from : '';
  const vTo = custom ? value.to : '';
  useEffect(() => {
    if (vFrom && vTo) {
      setFrom(vFrom);
      setTo(vTo);
    }
  }, [vFrom, vTo]);

  const ters = !!from && !!to && from > to;
  const uzun = !ters && !!from && !!to && fark(from, to) > EN_UZUN_GUN;

  /** Taslak geçerliyse hemen uygular. */
  function dene(f: string, tt: string) {
    setFrom(f);
    setTo(tt);
    if (f && tt && f <= tt && fark(f, tt) <= EN_UZUN_GUN) onChange({ kind: 'custom', from: f, to: tt });
  }

  return (
    <div className="period">
      <Select
        className="ui-input period__select"
        aria-label={t('dash.period.label')}
        value={value.kind}
        onChange={(e) => {
          const k = e.target.value as DashPeriod['kind'];
          if (k !== 'custom') return onChange({ kind: k });
          // İlk açılışta son 30 gün dolu gelsin; boş kutu ve basılmayan düğme yüzünden "çalışmıyor" görünüyordu
          dene(from || gun(new Date(Date.now() - 30 * GUN)), to || today());
        }}
      >
        <option value="30d">{t('dash.period.30d')}</option>
        <option value="quarter">{t('dash.period.quarter')}</option>
        <option value="year">{t('dash.period.year')}</option>
        <option value="custom">{t('dash.period.custom')}</option>
      </Select>
      {custom && (
        <div className="period__range">
          <input className="ui-input" type="date" aria-label={t('dash.period.from')} max={today()} value={from} onChange={(e) => dene(e.target.value, to)} />
          <span aria-hidden="true">–</span>
          <input className="ui-input" type="date" aria-label={t('dash.period.to')} max={today()} value={to} onChange={(e) => dene(from, e.target.value)} />
          {(ters || uzun) && <span className="period__error" role="alert">{t(ters ? 'dash.period.invalid' : 'dash.period.tooLong')}</span>}
        </div>
      )}
    </div>
  );
}
