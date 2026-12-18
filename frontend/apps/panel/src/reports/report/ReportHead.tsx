// Rapor başlığı: anket adı, gönderim seçici, Excel / PDF düğmeleri ve bilgi satırı
// ("Anonim · 34/50 katılım · Sonuçlar 30 cevapla güncellendi · sonraki güncelleme 4 yeni cevapta").
// Kilitliyken çıktı düğmeleri kapalıdır ve katılım sayısı yazmaz (K16).
import { Select } from '../../components/Select';
import { FileSpreadsheet, FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ExportFormat, ReportSummary } from '@anket/api';
import { formatUpdatedAt, useTranslation } from '@anket/i18n';
import { Button, PrivacyBadge } from '@anket/ui';
import { StatusBadge } from '../../surveys/StatusBadge';

const nf = new Intl.NumberFormat('tr-TR');

interface Props {
  r: ReportSummary;
  onWave: (id: string | null) => void;
  onExport: (f: ExportFormat) => void;
  /** Anket sahibine "Erişimi yönet" düğmesi */
  access?: ReactNode;
}

function WavePicker({ r, onWave }: Pick<Props, 'r' | 'onWave'>) {
  const { t } = useTranslation('panel');
  if (r.waves.length < 2) return null;
  const off = !r.waves[0].selectable;
  return (
    <label className="rhead__wave">
      <span className="sr-only">{t('reports.wave.label')}</span>
      <Select className="ui-input" value={r.waveId ?? ''} disabled={off} title={off ? t('reports.wave.anonHint') : undefined}
        onChange={(e) => onWave(e.target.value || null)}>
        <option value="">{t('reports.wave.all', { count: r.waves.length })}</option>
        {r.waves.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </Select>
    </label>
  );
}

export function ReportHead({ r, onWave, onExport, access }: Props) {
  const { t } = useTranslation('panel');
  const anon = r.privacy === 'anonymous';
  const offHint = r.locked ? t('reports.export.lockedHint') : !r.canExport ? t('reports.export.noPerm') : undefined;
  const p = r.participation;
  return (
    <>
      <div className="page-head rhead">
        <div className="rhead__main">
          <h1 className="page-title">{r.title}</h1>
          {r.subtitle && <p className="muted">{r.subtitle}</p>}
        </div>
        <div className="rhead__acts">
          <WavePicker r={r} onWave={onWave} />
          {access}
          <Button variant="secondary" icon={FileSpreadsheet} disabled={!r.canExport} title={offHint} onClick={() => onExport('xlsx')}>{t('reports.export.xlsx')}</Button>
          <Button variant="secondary" icon={FileText} disabled={!r.canExport} title={offHint} onClick={() => onExport('pdf')}>{t('reports.export.pdf')}</Button>
        </div>
      </div>
      <p className="rhead__meta">
        <StatusBadge status={r.status} />
        <PrivacyBadge anonymous={anon} label={t(`surveys.filter.${anon ? 'anonymous' : 'named'}`)} />
        {p && <span className="table__num">{t('reports.meta.participation', { completed: nf.format(p.completed), invited: nf.format(p.invited) })}</span>}
        {r.snapshot && (
          <span title={formatUpdatedAt(r.snapshot.at)}>
            {t('reports.meta.snapshot', { count: r.snapshot.count })}
            {r.snapshot.nextIn !== null && <> · {t('reports.meta.next', { count: r.snapshot.nextIn })}</>}
          </span>
        )}
        {r.snapshot && r.snapshot.nextIn === null && (
          <span>{t(r.snapshot.limit === 'wave' ? 'reports.meta.waveNext' : 'reports.meta.scopedNext')}</span>
        )}
        {!anon && p && p.completed > 0 && <span>{t('reports.meta.live')}</span>}
      </p>
      {r.waves.length > 1 && !r.waves[0].selectable && <p className="muted small rhead__hint">{t('reports.wave.anonHint')}</p>}
    </>
  );
}
