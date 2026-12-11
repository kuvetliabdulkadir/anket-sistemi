// Birim aktarma ③ Önizleme: sayaç kartları (Geçerli · Uyarılı · Hatalı · Değişmeyecek · Tekrar),
// sekmeli tablo (Satır no · Birim · Durum · Ayrıntı) ve hatalı satırları indirme.
//
// Kişi ekranındaki "olası tekrar kararı" burada yok: aynı kod ya da aynı (üst, ad) iki satırda
// geçiyorsa hangisinin doğru olduğu bilinemez, o satırlar yazılmadan atlanır.
import { useState } from 'react';
import { FileDown } from 'lucide-react';
import type { UnitImportPreview, UnitRowResult } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Badge, Button, type Tone } from '@anket/ui';
import { Note } from '../../components/formBits';
import { downloadXlsx } from '../../lib/xlsx';

type Tab = 'all' | 'error' | 'warning' | 'duplicate';
const TONE: Record<UnitRowResult['status'], Tone> = { new: 'success', update: 'info', unchanged: 'neutral', error: 'error', duplicate: 'warning' };
const LIMIT = 200;

export function UnitStepPreview({ p, skippedRows }: { p: UnitImportPreview; skippedRows: number }) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`units.imp.pre.${k}`, o ?? {});
  const [tab, setTab] = useState<Tab>(p.counts.error ? 'error' : 'all');
  const isWarn = (r: UnitRowResult) => (r.status === 'new' || r.status === 'update') && r.warnings.length > 0;
  const rows = p.rows.filter((r) => tab === 'all' || (tab === 'warning' ? isWarn(r) : r.status === tab));
  const cards: [string, number, string][] = [
    ['valid', p.counts.valid, 'is-ok'], ['warning', p.counts.warning, 'is-warn'], ['error', p.counts.error, 'is-err'],
    ['unchanged', p.counts.unchanged, ''], ['duplicate', p.counts.duplicate, 'is-warn'], ['skippedRows', skippedRows, ''],
  ];

  return (
    <div className="imp-step">
      {p.previousUpload && <Note tone="warn">{f('previous', { at: formatDateTime(p.previousUpload) })}</Note>}
      <ul className="imp-counts">
        {cards.map(([k, n, cls]) => <li key={k} className={cls}><strong className="table__num">{n.toLocaleString('tr-TR')}</strong><span>{f(`count.${k}`)}</span></li>)}
      </ul>

      <div className="imp-tabs">
        <div className="stabs" role="tablist" aria-label={f('tabs')}>
          {(['all', 'error', 'warning', 'duplicate'] as Tab[]).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={'stabs__tab' + (tab === k ? ' is-active' : '')} onClick={() => setTab(k)}>
              {f(`tab.${k}`)}
            </button>
          ))}
        </div>
        {p.counts.error > 0 && (
          <Button variant="ghost" size="sm" icon={FileDown} onClick={() => downloadXlsx('hatali-birim-satirlari', [
            [f('col.row'), f('col.column'), f('col.value'), f('col.error')],
            ...p.rows.filter((r) => r.status === 'error').flatMap((r) => r.errors.map((e) => [r.rowNo, e.column, e.value, e.message])),
          ])}>{f('downloadErrors')}</Button>
        )}
      </div>

      {rows.length === 0 ? <p className="muted">{f('emptyTab')}</p> : (
        <div className="table-wrap">
          <table className="table imp-pre">
            <thead><tr><th scope="col" className="num">{f('col.row')}</th><th scope="col">{f('col.name')}</th><th scope="col">{f('col.status')}</th><th scope="col">{f('col.detail')}</th></tr></thead>
            <tbody>
              {rows.slice(0, LIMIT).map((r) => (
                <tr key={r.rowNo} className={r.status === 'error' ? 'is-err' : undefined}>
                  <td className="num table__num">{r.rowNo}</td>
                  <td>{r.name || '—'}</td>
                  <td><Badge tone={isWarn(r) ? 'warning' : TONE[r.status]}>{f(`status.${r.status}`)}</Badge></td>
                  <td>
                    <ul className="imp-msgs">
                      {r.errors.map((e, i) => <li key={`e${i}`} className="is-err">{e.column}{e.value ? ` '${e.value}'` : ''}: {e.message}</li>)}
                      {r.warnings.map((w, i) => <li key={`w${i}`}>{w}</li>)}
                      {r.status === 'duplicate' && <li>{f('duplicateHint')}</li>}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > LIMIT && <p className="muted small">{f('limited', { count: LIMIT })}</p>}
    </div>
  );
}
