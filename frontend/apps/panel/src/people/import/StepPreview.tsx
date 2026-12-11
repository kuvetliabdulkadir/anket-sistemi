// İçe aktarma ③ Önizleme ve doğrulama: sayaç kartları (Geçerli · Uyarılı · Hatalı · Değişmeyecek · Olası tekrar),
// sekmeli tablo (Satır no · Ad · Durum · Ayrıntı). Olası tekrar satırlarında karar verilmeden "Devam" açılmaz.
// Aynı dosya daha önce yüklendiyse uyarı; hatalı satırlar düzeltilip tekrar yüklenmek üzere indirilebilir.
import { Select } from '../../components/Select';
import { useState } from 'react';
import { FileDown } from 'lucide-react';
import type { DupDecision, PeopleImportPreview, RowResult } from '@anket/api';
import { formatDateTime, useTranslation } from '@anket/i18n';
import { Badge, Button, type Tone } from '@anket/ui';
import { Note } from '../../components/formBits';
import { downloadXlsx } from '../../lib/xlsx';

type Tab = 'all' | 'error' | 'warning' | 'duplicate';
const TONE: Record<RowResult['status'], Tone> = { new: 'success', update: 'info', unchanged: 'neutral', error: 'error', duplicate: 'warning' };
const LIMIT = 200;

export type Decisions = Record<number, { action: DupDecision; targetId?: string }>;

interface Props {
  p: PeopleImportPreview;
  skippedRows: number; // boş ve toplam satırları
  decisions: Decisions;
  setDecision: (rowNo: number, d: { action: DupDecision; targetId?: string } | null) => void;
}

export function StepPreview({ p, skippedRows, decisions, setDecision }: Props) {
  const { t } = useTranslation('panel');
  const f = (k: string, o?: Record<string, unknown>) => t(`people.imp.pre.${k}`, o ?? {});
  const [tab, setTab] = useState<Tab>(p.counts.duplicate ? 'duplicate' : p.counts.error ? 'error' : 'all');
  const isWarn = (r: RowResult) => (r.status === 'new' || r.status === 'update') && r.warnings.length > 0;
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
          <Button variant="ghost" size="sm" icon={FileDown} onClick={() => downloadXlsx('hatali-satirlar', [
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
                    </ul>
                    {r.status === 'duplicate' && (
                      <label className="imp-dup">
                        <span className="muted small">{f('dupWith', { list: r.candidates.map((c) => `${c.name} (${c.unit}${c.phoneLast4 ? `, •••• ${c.phoneLast4}` : ''})`).join(', ') })}</span>
                        <Select className="ui-input" aria-label={f('decisionFor', { n: r.rowNo })} value={decisions[r.rowNo] ? `${decisions[r.rowNo].action}:${decisions[r.rowNo].targetId ?? ''}` : ''}
                          onChange={(e) => {
                            const [action, targetId] = e.target.value.split(':');
                            setDecision(r.rowNo, action ? { action: action as DupDecision, targetId: targetId || undefined } : null);
                          }}>
                          <option value="">{f('decide')}</option>
                          {r.candidates.map((c) => <option key={c.id} value={`update:${c.id}`}>{f('updateExisting', { name: c.name })}</option>)}
                          <option value="new:">{f('addAsNew')}</option>
                          <option value="skip:">{f('skip')}</option>
                        </Select>
                      </label>
                    )}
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
