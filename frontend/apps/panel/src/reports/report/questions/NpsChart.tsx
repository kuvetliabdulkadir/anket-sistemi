// NPS sonucu: skor göstergesi (−100…+100), Kötüleyen / Pasif / Destekleyen yüzdeleri ve 0–10 dağılımı.
// Gruplar renk + yazıyla ayrılır (yalnız renge bağlı değil).
import type { QuestionData } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Columns } from '../charts/Columns';

type Nps = Extract<QuestionData, { kind: 'nps' }>;
const GROUP_COLOR = { detractors: 'var(--error)', passives: 'var(--text-3)', promoters: 'var(--success)' };
const groupOf = (v: number) => (v <= 6 ? 'detractors' : v <= 8 ? 'passives' : 'promoters');

export function NpsChart({ d }: { d: Nps }) {
  const { t } = useTranslation('panel');
  const pos = ((d.score + 100) / 200) * 100;
  const groups = ['detractors', 'passives', 'promoters'] as const;
  return (
    <div className="npsr">
      <div className="npsr__head">
        <span className="npsr__score table__num">{d.score > 0 ? `+${d.score}` : d.score}</span>
        <div className="npsr__gauge" aria-hidden="true">
          <span className="npsr__track"><span className="npsr__mark" style={{ left: `${pos}%` }} /></span>
          <span className="npsr__ends"><span>−100</span><span>0</span><span>+100</span></span>
        </div>
      </div>
      <ul className="npsr__groups">
        {groups.map((g) => (
          <li key={g}>
            <span className="stack__dot" style={{ background: GROUP_COLOR[g] }} aria-hidden="true" />
            {t(`reports.q.nps.${g}`)} <strong className="table__num">%{d[g]}</strong>
            <span className="muted small">{t(`reports.q.nps.${g}Range`)}</span>
          </li>
        ))}
      </ul>
      <Columns label={t('reports.q.nps.dist')} items={d.dist.map((n, i) => ({ id: String(i), label: String(i), value: n, color: GROUP_COLOR[groupOf(i)] }))} />
    </div>
  );
}
