// Anket detayı → Genel sekmesi: özet kartı (durum, gizlilik, eşik, katılım, tarihler) ve sürümler listesi.
// Kilit kuralı burada da geçerli: eşik altındaki anonim ankette katılım sayısı yok (K16).
import type { ReactNode } from 'react';
import { Eye } from 'lucide-react';
import type { SurveyDetail } from '@anket/api';
import { formatDate, formatDateTime, useTranslation } from '@anket/i18n';
import { Badge, Button, PrivacyBadge } from '@anket/ui';
import { useCategories } from '../queries';
import { Deadline, Participation, StatusWithHint } from '../list/cells';
import { ReportAccessCard } from '../reportAccess/ReportAccessCard';

export function GeneralTab({ s, onPreview }: { s: SurveyDetail; onPreview: () => void }) {
  const { t } = useTranslation('panel');
  const { data: cats = [] } = useCategories();
  const cat = cats.find((c) => c.id === s.categoryId);
  const dash = <span className="muted">{t('surveyDetail.none')}</span>;

  const rows: [string, ReactNode][] = [
    [t('surveyDetail.status'), <StatusWithHint s={s} />],
    [t('surveyDetail.privacy'), <PrivacyBadge anonymous={s.privacy === 'anonymous'} label={t(`surveys.filter.${s.privacy === 'anonymous' ? 'anonymous' : 'named'}`)} />],
    [
      t('surveyDetail.threshold'),
      s.privacy === 'anonymous' ? t('surveyDetail.thresholdValue', { count: s.threshold }) : t('surveyDetail.thresholdNamed'),
    ],
    [t('surveyDetail.participation'), <Participation s={s} />],
    [t('surveyDetail.questions'), s.questionCount],
    [
      t('surveyDetail.category'),
      cat ? <span className="table__sub"><span className="cat-dot" style={{ background: cat.color }} aria-hidden="true" />{cat.name}</span> : t('surveyDetail.noCategory'),
    ],
    [t('surveyDetail.created'), formatDate(s.createdAt)],
    [t('surveyDetail.published'), s.publishedAt ? formatDate(s.publishedAt) : dash],
    s.status === 'scheduled'
      ? [t('surveyDetail.scheduled'), s.scheduledAt ? formatDateTime(s.scheduledAt) : dash]
      : [t('surveyDetail.deadline'), <Deadline s={s} />],
  ];

  return (
    <div className="detail-grid">
      <section className="ui-card detail-card" aria-labelledby="dg-summary">
        <div className="detail-card__head">
          <h2 id="dg-summary" className="detail-card__title">{t('surveyDetail.summary')}</h2>
          <Button variant="secondary" size="sm" icon={Eye} onClick={onPreview}>{t('surveys.actions.preview')}</Button>
        </div>
        {s.subtitle && <p className="muted detail-card__sub">{s.subtitle}</p>}
        <dl className="kv">
          {rows.map(([k, v]) => (
            <div key={k} className="kv__row">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="ui-card detail-card" aria-labelledby="dg-versions">
        <h2 id="dg-versions" className="detail-card__title">{t('surveyDetail.versions')}</h2>
        <ol className="versions">
          {s.versions.map((v) => (
            <li key={v.version} className="versions__row">
              <strong>{t('surveys.version', { n: v.version })}</strong>
              {v.publishedAt ? (
                <span className="muted">{t('surveyDetail.versionPublished', { date: formatDate(v.publishedAt) })}</span>
              ) : (
                <Badge>{t('surveyDetail.versionDraft')}</Badge>
              )}
            </li>
          ))}
        </ol>
      </section>

      <ReportAccessCard surveyId={s.id} status={s.status} />
    </div>
  );
}
