// Tekil aksiyon cevap özeti kartı: sorumlu hem panelde hem girişsiz linkte yalnız bu cevabı görür.
import type { ActionResponseSummary } from '@anket/api';
import { formatDateTime } from '@anket/i18n';

export function ResponseSummaryCard({ s }: { s: ActionResponseSummary }) {
  const consentLabel =
    s.contactConsent === 'yes'
      ? 'İletişim istiyor (Evet)'
      : s.contactConsent === 'no'
        ? 'İletişim istemiyor (Hayır — aramayın)'
        : 'İletişim tercihi sorulmadı';
  const consentClass =
    s.contactConsent === 'yes'
      ? 'actresp__consent is-yes'
      : s.contactConsent === 'no'
        ? 'actresp__consent is-no'
        : 'actresp__consent';

  return (
    <section className="actresp" aria-label="Müşteri cevap özeti">
      <div className="actresp__head">
        <div>
          <strong className="actresp__name">{s.respondentName}</strong>
          <span className="muted small"> · {formatDateTime(s.submittedAt)}</span>
        </div>
        <span className={consentClass}>{consentLabel}</span>
      </div>

      {s.contactConsent === 'yes' && (s.phone || s.email) && (
        <div className="actresp__contact">
          {s.phone && (
            <span>
              Telefon: <a href={`tel:${s.phone}`}>{s.phone}</a>
            </span>
          )}
          {s.email && (
            <span>
              E-posta: <a href={`mailto:${s.email}`}>{s.email}</a>
            </span>
          )}
        </div>
      )}

      {s.scores.length > 0 && (
        <div className="actresp__block">
          <h4 className="actresp__sub">Verilen puanlar</h4>
          <ul className="actresp__scores">
            {s.scores.map((sc, i) => (
              <li key={i} className={sc.score10 < 6 ? 'actresp__score is-low' : 'actresp__score'}>
                <span className="actresp__q">{sc.question}</span>
                <strong className="actresp__val">
                  {sc.raw}/{sc.max}
                  {sc.reverse ? ' (ters)' : ''}
                </strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      {s.comments.length > 0 && (
        <div className="actresp__block">
          <h4 className="actresp__sub">Yorumlar</h4>
          <ul className="actresp__comments">
            {s.comments.map((c, i) => (
              <li key={i} className="actresp__comment">
                <div className="muted small">{c.question}</div>
                <p className="actresp__text">{c.text}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
