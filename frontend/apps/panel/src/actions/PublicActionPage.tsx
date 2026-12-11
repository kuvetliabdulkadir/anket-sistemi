// Girişsiz, ilk tıklamada cihaza kilitlenen aksiyon özet ve müdahale sayfası (/a/:token).
// Sorumlu sadece kendine atanan bu tek aksiyonu görür, durumunu günceller ve not ekleyebilir.
import { useEffect, useId, useState } from 'react';
import { useParams } from 'react-router';
import { CheckCircle2, Pause, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import {
  ApiError,
  publicActionsApi,
  type ActionState,
  type PublicActionData,
} from '@anket/api';
import { formatDate, formatDateTime, useTranslation, type TFunction } from '@anket/i18n';
import { BrandLogo, Button, ErrorState, Field, Skeleton } from '@anket/ui';
import { Note } from '../components/formBits';
import { DueDate, PriorityText, StateBadge, scoreText } from './cells';
import { ResponseSummaryCard } from './ResponseSummaryCard';
import './actions.css';

const GECIS: Record<ActionState, { to: ActionState; icon: typeof Play; key: string }[]> = {
  planned: [
    { to: 'in_progress', icon: Play, key: 'start' },
    { to: 'blocked', icon: Pause, key: 'block' },
    { to: 'done', icon: CheckCircle2, key: 'complete' },
  ],
  in_progress: [
    { to: 'blocked', icon: Pause, key: 'block' },
    { to: 'done', icon: CheckCircle2, key: 'complete' },
  ],
  blocked: [
    { to: 'in_progress', icon: Play, key: 'resume' },
    { to: 'done', icon: CheckCircle2, key: 'complete' },
  ],
  done: [{ to: 'in_progress', icon: RotateCcw, key: 'reopen' }],
  cancelled: [],
};

function rateLimitMessage(ex: unknown, t: TFunction): string | null {
  if (!(ex instanceof ApiError) || (ex.status !== 429 && ex.code !== 'RATE_LIMITED')) return null;
  const raw = Number(ex.fields?.retryAfter);
  if (Number.isFinite(raw) && raw > 0) {
    return t('auth.errors.RATE_LIMITED', { minutes: Math.max(1, Math.ceil(raw / 60)) });
  }
  return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.';
}

export function PublicActionPage() {
  const { token = '' } = useParams();
  const { t } = useTranslation('panel');
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [action, setAction] = useState<PublicActionData | null>(null);
  const [otpInfo, setOtpInfo] = useState<{ maskedEmail: string; actionTitle: string } | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const otpId = useId();
  const noteId = useId();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setNotFound(false);
    setErr(null);
    publicActionsApi
      .open(token)
      .then((res) => {
        if (!alive) return;
        if (res.status === 'ok') {
          setAction(res.action);
          setOtpInfo(null);
        } else {
          setOtpInfo({ maskedEmail: res.maskedEmail, actionTitle: res.actionTitle });
          setAction(null);
        }
      })
      .catch((e) => {
        if (!alive) return;
        const rateLimit = rateLimitMessage(e, t);
        if (rateLimit) setErr(rateLimit);
        else if (e instanceof ApiError && e.status === 404) setNotFound(true);
        else setErr('Aksiyon yüklenemedi. Lütfen tekrar deneyin.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token]);

  async function requestOtp() {
    setBusy('otp-req');
    setErr(null);
    try {
      const r = await publicActionsApi.requestOtp(token);
      setOtpSent(true);
      setNotice(
        r.cooldown
          ? `Kod az önce ${r.maskedEmail} adresine gönderildi. Lütfen gelen kutunuzu kontrol edin.`
          : `6 haneli doğrulama kodu ${r.maskedEmail} adresine gönderildi.`,
      );
    } catch (ex) {
      setErr(rateLimitMessage(ex, t) ?? 'Doğrulama kodu gönderilemedi. Lütfen tekrar deneyin.');
    } finally {
      setBusy(null);
    }
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy('otp-ver');
    setErr(null);
    try {
      const r = await publicActionsApi.verifyOtp(token, otpCode);
      setAction(r.action);
      setOtpInfo(null);
      setNotice(null);
    } catch (ex) {
      const rateLimit = rateLimitMessage(ex, t);
      if (rateLimit) {
        setErr(rateLimit);
      } else {
        const code = ex instanceof ApiError ? ex.code : '';
        if (code === 'OTP_EXPIRED') setErr('Doğrulama kodunun süresi doldu. Yeni kod isteyin.');
        else if (code === 'OTP_LOCKED') setErr('Çok fazla hatalı deneme yapıldı. Yeni kod isteyin.');
        else setErr('Doğrulama kodu hatalı.');
      }
    } finally {
      setBusy(null);
    }
  }

  async function changeState(to: ActionState) {
    setBusy(`st:${to}`);
    setErr(null);
    try {
      const updated = await publicActionsApi.setState(token, to);
      setAction(updated);
      setNotice('Aksiyon durumu güncellendi.');
    } catch (ex) {
      setErr(rateLimitMessage(ex, t) ?? 'Durum güncellenemedi.');
    } finally {
      setBusy(null);
    }
  }

  async function submitNote(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    setBusy('note');
    setErr(null);
    try {
      const updated = await publicActionsApi.addNote(token, note.trim());
      setAction(updated);
      setNote('');
      setNotice('Not eklendi.');
    } catch (ex) {
      setErr(rateLimitMessage(ex, t) ?? 'Not eklenemedi.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="actpub">
      <div className="actpub__card">
        <header className="actpub__brand">
          <BrandLogo yedek="amblem" />
          <span className="muted small">Aksiyon Takibi</span>
        </header>

        {loading ? (
          <Skeleton height={280} />
        ) : notFound ? (
          <ErrorState
            title="Bağlantı geçersiz veya süresi dolmuş"
            text="Bu aksiyon bağlantısı geçersiz, süresi dolmuş ya da aksiyon başka bir sorumluya atanmış olabilir."
          />
        ) : otpInfo ? (
          <section className="actpub__otp">
            <div className="actpub__otphead">
              <ShieldCheck size={24} />
              <h2>Cihaz doğrulaması gerekiyor</h2>
            </div>
            <p className="muted">
              <strong>{otpInfo.actionTitle}</strong> aksiyonu daha önce başka bir cihazda açıldığı için güvenlik gereği e-posta doğrulaması gerekiyor.
            </p>
            {notice && <Note tone="info">{notice}</Note>}
            {err && <Note tone="warn">{err}</Note>}
            {!otpSent ? (
              <Button loading={busy === 'otp-req'} onClick={requestOtp}>
                {otpInfo.maskedEmail} adresine kod gönder
              </Button>
            ) : (
              <form className="actpub__otpform" onSubmit={verifyOtp}>
                <Field label="6 haneli doğrulama kodu" htmlFor={otpId}>
                  <input
                    id={otpId}
                    className="ui-input"
                    inputMode="numeric"
                    maxLength={8}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    autoFocus
                  />
                </Field>
                <div className="actd__acts">
                  <Button type="submit" loading={busy === 'otp-ver'} disabled={otpCode.trim().length < 6}>
                    Doğrula ve aç
                  </Button>
                  <Button type="button" variant="ghost" loading={busy === 'otp-req'} onClick={requestOtp}>
                    Yeni kod gönder
                  </Button>
                </div>
              </form>
            )}
          </section>
        ) : action ? (
          <div className="actd">
            <h1 className="actpub__title">{action.title}</h1>
            <div className="actd__badges">
              <StateBadge state={action.state} />
              <PriorityText p={action.priority} />
              {action.overdue && <span className="actdue is-late">{t('act.overdue')}</span>}
            </div>

            {notice && <Note tone="info">{notice}</Note>}
            {err && <Note tone="warn">{err}</Note>}

            <dl className="actd__facts">
              <div><dt>{t('act.col.owner')}</dt><dd>{action.ownerName}</dd></div>
              <div><dt>{t('act.col.unit')}</dt><dd>{action.unitName ?? t('act.companyWide')}</dd></div>
              <div><dt>{t('act.col.due')}</dt><dd><DueDate dueOn={action.dueOn} overdue={action.overdue} /></dd></div>
              {action.surveyTitle && (
                <div>
                  <dt>{t('act.f.survey')}</dt>
                  <dd>{action.surveyTitle}{action.waveName ? ` · ${action.waveName}` : ''}</dd>
                </div>
              )}
              <div><dt>{t('act.f.created')}</dt><dd>{formatDate(action.createdAt)}</dd></div>
              {action.doneAt && <div><dt>{t('act.f.doneAt')}</dt><dd>{formatDate(action.doneAt)}</dd></div>}
            </dl>

            {action.questionText && (
              <div className="actd__scores">
                <div className="actscore">
                  <span className="muted small">İlgili soru</span>
                  <strong>{action.questionText}</strong>
                </div>
                {action.baseline && (
                  <div className="actscore">
                    <span className="muted small">Başlangıç puanı</span>
                    <strong className="table__num">{scoreText(action.baseline)}</strong>
                  </div>
                )}
              </div>
            )}

            {action.responseSummary && <ResponseSummaryCard s={action.responseSummary} />}

            {action.description && <p className="actd__desc">{action.description}</p>}

            {action.canChangeState && GECIS[action.state].length > 0 && (
              <div className="actd__acts">
                {GECIS[action.state].map((g) => (
                  <Button
                    key={g.to}
                    variant={g.to === 'done' ? 'primary' : 'secondary'}
                    icon={g.icon}
                    loading={busy === `st:${g.to}`}
                    disabled={!!busy}
                    onClick={() => changeState(g.to)}
                  >
                    {t(`act.do.${g.key}`)}
                  </Button>
                ))}
              </div>
            )}

            {action.canAddNote && (
              <form className="actd__note" onSubmit={submitNote}>
                <Field label={t('act.addNote')} htmlFor={noteId} hint={t('act.f.descriptionHint')}>
                  <textarea
                    id={noteId}
                    className="ui-input"
                    rows={3}
                    maxLength={2000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </Field>
                <Button type="submit" variant="secondary" loading={busy === 'note'} disabled={!note.trim() || !!busy}>
                  {t('act.saveNote')}
                </Button>
              </form>
            )}

            {action.updates.length > 0 && (
              <section>
                <h3 className="actd__h">{t('act.log')}</h3>
                <ul className="actlog">
                  {action.updates.map((u) => (
                    <li key={u.id} className="actlog__item">
                      <div className="actlog__head">
                        <strong>{u.author}</strong>
                        <span className="muted small">{formatDateTime(u.at)}</span>
                      </div>
                      {u.note && <p className="actlog__note">{u.note}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <ErrorState title="Hata" text={err ?? 'Aksiyon yüklenemedi.'} />
        )}
      </div>
    </main>
  );
}
