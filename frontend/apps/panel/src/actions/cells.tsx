// Aksiyonların ortak hücreleri: durum rozeti, öncelik, son tarih (gecikmişse uyarı rengi), puan.
import { AlertTriangle } from 'lucide-react';
import type { ActionPriority, ActionScore, ActionState } from '@anket/api';
import { formatDate, useTranslation } from '@anket/i18n';
import { Badge } from '@anket/ui';

type Tone = 'neutral' | 'info' | 'success' | 'primary' | 'warning' | 'error';
const TON: Record<ActionState, Tone> = {
  planned: 'neutral',
  in_progress: 'info',
  blocked: 'warning',
  done: 'success',
  cancelled: 'neutral',
};

export function StateBadge({ state }: { state: ActionState }) {
  const { t } = useTranslation('panel');
  return <Badge tone={TON[state]}>{t(`act.state.${state}`)}</Badge>;
}

export function PriorityText({ p }: { p: ActionPriority }) {
  const { t } = useTranslation('panel');
  return <span className={'actp actp--' + p}>{t(`act.priority.${p}`)}</span>;
}

/** Son tarih; gecikmişse simge + uyarı rengi (gecikme sunucuda İstanbul gününe göre hesaplanır). */
export function DueDate({ dueOn, overdue }: { dueOn: string | null; overdue: boolean }) {
  const { t } = useTranslation('panel');
  if (!dueOn) return <span className="muted">—</span>;
  const tarih = formatDate(dueOn, { day: 'numeric', month: 'short', year: 'numeric' });
  return overdue ? (
    <span className="actdue is-late" title={t('act.overdue')}>
      <AlertTriangle size={14} aria-hidden="true" />
      {tarih}
      <span className="sr-only"> ({t('act.overdue')})</span>
    </span>
  ) : (
    <span className="actdue">{tarih}</span>
  );
}

const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

/** "3,4 (n=48)" ya da NPS "+12 (n=48)". */
export function scoreText(s: ActionScore): string {
  const deger = s.metric === 'nps' ? (s.score > 0 ? `+${nf.format(s.score)}` : nf.format(s.score)) : nf.format(s.score);
  return `${deger} (n=${s.n})`;
}

/** Sonuç − başlangıç farkı: "+0,5" / "−0,3"; ölçüt farklıysa null. */
export function scoreDelta(a: ActionScore | null, b: ActionScore | null): string | null {
  if (!a || !b || a.metric !== b.metric) return null;
  const d = Math.round((b.score - a.score) * 10) / 10;
  return d > 0 ? `+${nf.format(d)}` : d < 0 ? `−${nf.format(Math.abs(d))}` : '0';
}
