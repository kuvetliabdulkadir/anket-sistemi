// Doldurma akışının yöneticisi. Ekranlar: yükleniyor → giriş → sorular → (özet) → teşekkür,
// ya da durum/hata ekranı. Taslak kaydı, tek cihaz kilidi, otomatik geçiş ve gönderim burada.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ListChecks, WifiOff, Clock } from 'lucide-react';
import {
  ApiError, newIdempotencyKey,
  type AnswerValue, type Answers, type FillResolveResponse, type OtherTexts, type Question,
} from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { BrandLogo } from '@anket/ui';
import { PhotoToken, QuestionCard, getTypeDef, validateQuestion, type ValidationError } from '@anket/survey-renderer';
import { HelpSheet } from '../components/HelpSheet';
import { Layout } from '../components/Layout';
import { IntroScreen } from '../screens/IntroScreen';
import { ReviewScreen } from '../screens/ReviewScreen';
import { StatusScreen, type StatusKind } from '../screens/StatusScreen';
import { TakeoverSheet } from '../screens/TakeoverSheet';
import { ThanksScreen, UncertainScreen } from '../screens/ThanksScreen';
import { httpBackend, type FillBackend } from './backend';
import { CONSENT_ID, buildItems, buildPages, pickVisibleAnswers, visibleItems } from './pages';

type Phase = 'loading' | 'status' | 'intro' | 'questions' | 'review' | 'thanks' | 'uncertain';
type SaveState = 'idle' | 'saving' | 'saved' | 'offline';

const AUTO_ADVANCE_MS = 400; // seçimden sonra sıradaki soruya geçmeden önce bekleme
const HEARTBEAT_MS = 30_000; // tek cihaz kilidini yenileme aralığı
const DRAFT_DEBOUNCE_MS = 1000; // taslak kaydı için bekleme
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "Bölüm 1 · Ad"; ad boşsa ya da otomatik numarayla aynıysa ("Bölüm 1") bir kez yazılır */
function sectionLabel(auto: string, title?: string) {
  const name = title?.trim();
  if (!name || name.toLocaleLowerCase('tr') === auto.toLocaleLowerCase('tr')) return auto;
  return `${auto} · ${name}`;
}

/** Sunucu durum kodunu ekrandaki duruma çevirir */
/** Sunucu hata kodu → durum ekranı (anket açıkken süresi dolabilir ya da başka sekmede gönderilmiş olabilir). */
const KOD_EKRAN: Record<string, StatusKind> = {
  INVITATION_COMPLETED: 'completed',
  INVITATION_EXPIRED: 'expired',
  LINK_INVALID: 'invalid',
  LOCKED_ELSEWHERE: 'locked_elsewhere',
  LEASE_LOST: 'moved',
  RATE_LIMITED: 'too_many',
};

function statusFromError(e: unknown): StatusKind {
  if (!(e instanceof ApiError)) return 'server';
  if (e.status === 0) return 'network';
  return KOD_EKRAN[e.code] ?? 'server';
}

interface Props {
  token: string;
  /** Sunucu işlemleri; verilmezse gerçek API. Önizleme sahte sürüm verir. */
  backend?: FillBackend;
  /** Cevaplar değişince (önizlemede panel görünür/gizli soruları gösterir) */
  onAnswersChange?: (answers: Answers) => void;
}

export function FillFlow({ token, backend, onAnswersChange }: Props) {
  const { t } = useTranslation('fill');
  // Aynı akış boyunca aynı arka uç (her çizimde yeniden kurulmasın)
  const api = useMemo(() => backend ?? httpBackend(token), [backend, token]);

  /* ---------- Durum ---------- */
  const [uploads,setUploads] = useState(0);
  const [phase, setPhase] = useState<Phase>('loading');
  const [status, setStatus] = useState<StatusKind>('invalid');
  const [res, setRes] = useState<FillResolveResponse | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [other, setOther] = useState<OtherTexts>({});
  const [position, setPosition] = useState(0); // kaçıncı sayfa
  const [errors, setErrors] = useState<Record<string, ValidationError>>({});
  const [fromReview, setFromReview] = useState(false); // özetten düzenlemeye gelindi mi
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [takeoverOpen, setTakeoverOpen] = useState(false);
  const [closingSoon, setClosingSoon] = useState(false);

  // Zamanlayıcılar ve "en güncel değer" için referanslar
  const answersRef = useRef(answers);
  const otherRef = useRef(other);
  answersRef.current = answers;
  otherRef.current = other;
  const leaseRef = useRef<string | null>(null);
  const idemKeyRef = useRef<string | null>(null); // aynı gönderim tekrar edilirse aynı anahtar
  const autoTimer = useRef<number | undefined>(undefined);
  const dirty = useRef(false); // kaydedilmemiş değişiklik var mı
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const lastProgress = useRef({ pos: -1, pct: 0 });

  const survey = res?.survey;

  /* ---------- Sayfalar ---------- */
  // Müşteri anketinde sona eklenen "iletişime geçelim mi?" sorusu
  const consentQ = useMemo<Question | null>(
    () =>
      survey?.contactConsent
        ? {
            id: CONSENT_ID, type: 'yes_no', required: false,
            text: t('consent.text'), description: t('consent.description'),
            options: [{ id: 'yes', label: t('consent.yes') }, { id: 'no', label: t('consent.no') }],
          }
        : null,
    [survey, t],
  );
  const items = useMemo(() => (survey ? buildItems(survey, consentQ) : []), [survey, consentQ]);
  const visible = useMemo(() => visibleItems(items, answers, survey?.showNumbers ?? true), [items, answers, survey]);
  const pages = useMemo(() => buildPages(visible, survey?.layout ?? 'question'), [visible, survey]);
  const pos = Math.min(position, Math.max(0, pages.length - 1));
  const page = pages[pos] ?? [];
  const isLast = pos === pages.length - 1;

  /* ---------- 1) Linki çöz ---------- */
  const load = useCallback(async () => {
    setPhase('loading');
    try {
      // 10 sn'de cevap gelmezse "bağlantı kurulamadı"
      const r = await Promise.race([
        api.resolve(),
        sleep(10_000).then(() => { throw new ApiError(0, 'NETWORK_ERROR'); }),
      ]);
      setRes(r);
      // Logo konumu (Ayarlar → Doldurma ekranı): sayfa köküne yazılır, fill.css uygular
      document.documentElement.dataset.logo = r.logoPosition ?? 'left';
      if (r.status === 'ok' && r.survey) {
        if (r.draft) {
          setAnswers(r.draft.answers);
          setOther(r.draft.other);
          setPosition(r.draft.position);
        }
        setPhase('intro');
      } else {
        setStatus(r.status as StatusKind);
        setPhase('status');
      }
    } catch (e) {
      setStatus(statusFromError(e));
      setPhase('status');
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  /* ---------- 2) Başla: linki bu cihaza bağla, sonra tek cihaz kilidini al ---------- */
  // Bağ GET'te değil burada kurulur: e-posta tarayıcıları linki kişiden önce açsa da bağlayamaz
  async function start() {
    setStarting(true);
    try {
      const acik = await api.open();
      if (acik.status !== 'ok') {
        setStatus(acik.status as StatusKind);
        setPhase('status');
        return;
      }
      const { leaseId } = await api.acquireLease();
      leaseRef.current = leaseId;
      setPhase('questions');
      history.replaceState({ pos }, '', `#s${pos + 1}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setStatus('locked_elsewhere');
      else setStatus(statusFromError(e));
      setPhase('status');
    } finally {
      setStarting(false);
    }
  }

  function restart() {
    setAnswers({});
    onAnswersChange?.({});
    setOther({});
    setPosition(0);
    setErrors({});
    dirty.current = true;
    if (res) setRes({ ...res, draft: undefined });
  }

  /* ---------- Kilidi 30 sn'de bir yenile; başkası devraldıysa "taşındı" ---------- */
  useEffect(() => {
    if (phase !== 'questions' && phase !== 'review') return;
    const id = window.setInterval(async () => {
      if (!leaseRef.current) return;
      try {
        await api.heartbeat(leaseRef.current);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          setStatus('moved');
          setPhase('status');
        }
      }
    }, HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [phase, api]);

  /* ---------- Taslak kaydı: değişiklikten 1 sn sonra (saat bilgisi gösterilmez) ---------- */
  const saveDraft = useCallback(async () => {
    if (!dirty.current) return;
    setSaveState('saving');
    try {
      await api.saveDraft({ answers: answersRef.current, other: otherRef.current, position });
      dirty.current = false;
      setSaveState('saved');
    } catch {
      setSaveState('offline'); // bağlantı gelince tekrar denenir
    }
  }, [api, position]);

  useEffect(() => {
    if (phase !== 'questions' && phase !== 'review') return;
    if (!dirty.current) return;
    const id = setTimeout(saveDraft, DRAFT_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [answers, other, position, phase, saveDraft]);

  // Bağlantı gidip gelince bant göster / kaydı tekrar dene
  useEffect(() => {
    const off = () => setSaveState('offline');
    const on = () => {
      setSaveState('idle');
      saveDraft();
    };
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, [saveDraft]);

  /* ---------- Son 10 dakika uyarısı ---------- */
  useEffect(() => {
    if (!survey) return;
    const check = () => {
      const left = new Date(survey.deadline).getTime() - Date.now();
      setClosingSoon(left > 0 && left < 10 * 60_000);
    };
    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, [survey]);

  /* ---------- Tarayıcının geri tuşu = uygulamadaki "Geri" ---------- */
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (phase !== 'questions') return;
      const p = (e.state as { pos?: number } | null)?.pos;
      if (p == null) setPhase('intro');
      else setPosition(p);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [phase]);

  // Sayfa değişince başa kaydır ve odağı ilk soruya taşı (ekran okuyucu için)
  useEffect(() => {
    if (phase !== 'questions') return;
    window.scrollTo({ top: 0 });
    const first = page[0] && cardRefs.current.get(page[0].q.id);
    first?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, phase]);

  /* ---------- Doğrulama ---------- */
  function validateItems(list: typeof visible) {
    const found: Record<string, ValidationError> = {};
    list.forEach(({ q }) => {
      const err = validateQuestion(q, answersRef.current[q.id] ?? null, otherRef.current[q.id] ?? '');
      if (err) found[q.id] = err;
    });
    return found;
  }

  function showErrors(found: Record<string, ValidationError>) {
    setErrors(found);
    const firstId = Object.keys(found)[0];
    const el = firstId && cardRefs.current.get(firstId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus({ preventScroll: true });
    }
  }

  /* ---------- İleri / Geri ---------- */
  function goTo(newPos: number) {
    setPosition(newPos);
    history.pushState({ pos: newPos }, '', `#s${newPos + 1}`);
    saveDraft();
  }

  function goNext() {
    if (uploads > 0) return;
    clearTimeout(autoTimer.current);
    const found = validateItems(page);
    if (Object.keys(found).length) return showErrors(found);
    if (fromReview) {
      setFromReview(false);
      setPhase('review');
      return;
    }
    if (isLast) {
      if (survey?.showReview) setPhase('review');
      else submit();
      return;
    }
    goTo(pos + 1);
  }
  // Otomatik geçiş zamanlayıcısı her zaman en güncel goNext'i çağırsın
  const nextRef = useRef(goNext);
  nextRef.current = goNext;

  function goBack() {
    clearTimeout(autoTimer.current);
    if (pos === 0) setPhase('intro');
    else goTo(pos - 1);
  }

  /* ---------- Cevap değişti ---------- */
  function onAnswer(q: Question, value: AnswerValue, opts?: { commit?: boolean }) {
    const next = { ...answersRef.current, [q.id]: value };
    answersRef.current = next;
    setAnswers(next);
    onAnswersChange?.(next);
    dirty.current = true;
    setErrors((prev) => {
      if (!prev[q.id]) return prev;
      const { [q.id]: _removed, ...rest } = prev;
      return rest;
    });

    // Otomatik geçiş: yalnız kesin seçimde (dokunma/Enter), tek cevaplı tiplerde, son sayfada değil
    clearTimeout(autoTimer.current);
    const def = getTypeDef(q.type);
    if (!opts?.commit || !survey?.autoAdvance || !def?.autoAdvance(q, value)) return;
    if (survey.layout === 'question') {
      const newPages = buildPages(visibleItems(items, next, survey.showNumbers), 'question');
      const lastNow = pos >= newPages.length - 1;
      if (lastNow || fromReview) return;
      autoTimer.current = window.setTimeout(() => nextRef.current(), AUTO_ADVANCE_MS);
    } else {
      // Bölüm düzeninde sayfa değişmez, sıradaki soruya kayılır
      const idx = page.findIndex((it) => it.q.id === q.id);
      const nextItem = page[idx + 1];
      if (nextItem) {
        autoTimer.current = window.setTimeout(() => {
          cardRefs.current.get(nextItem.q.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, AUTO_ADVANCE_MS);
      }
    }
  }

  function onOther(q: Question, text: string) {
    const next = { ...otherRef.current, [q.id]: text };
    otherRef.current = next;
    setOther(next);
    dirty.current = true;
  }

  /* ---------- Gönder ---------- */
  async function submit() {
    // Tüm görünür sorular yeniden kontrol edilir; hata varsa o sayfaya dönülür
    const found = validateItems(visible);
    if (Object.keys(found).length) {
      const firstId = Object.keys(found)[0];
      const pageIdx = pages.findIndex((p) => p.some((it) => it.q.id === firstId));
      setPhase('questions');
      setPosition(Math.max(0, pageIdx));
      setTimeout(() => showErrors(found), 50);
      return;
    }

    setSubmitting(true);
    setSubmitError(false);
    dirty.current = false; // bekleyen taslak kaydı gönderimle yarışmasın (cevaplar zaten gönderimde)
    idemKeyRef.current ??= newIdempotencyKey();
    const body = pickVisibleAnswers(visible, answersRef.current, otherRef.current);

    // Bağlantı hatasında aynı anahtarla 3 kez dene (çift kayıt oluşmaz)
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await api.submit(body, idemKeyRef.current);
        leaseRef.current = null;
        history.replaceState(null, '', location.pathname); // adresteki #s.. izini temizle
        setSubmitting(false);
        setPhase('thanks');
        return;
      } catch (e) {
        if (e instanceof ApiError && e.status !== 0) {
          setSubmitting(false);
          if (e.code === 'INVITATION_COMPLETED') { setStatus('completed'); setPhase('status'); }
          else if (e.code === 'INVITATION_EXPIRED') { setStatus('expired'); setPhase('status'); }
          else setSubmitError(true);
          return;
        }
        if (attempt < 3) await sleep(1000 * attempt);
      }
    }
    // Hiç cevap alınamadı: gönderim ulaştı mı belli değil
    setSubmitting(false);
    setPhase('uncertain');
  }

  /** Belirsiz durumda kontrol: tamamlanmışsa teşekkür, değilse aynı anahtarla tekrar gönder */
  async function checkUncertain() {
    setSubmitting(true);
    try {
      const r = await api.resolve();
      if (r.status === 'completed') {
        setSubmitting(false);
        setPhase('thanks');
      } else {
        await submit();
      }
    } catch {
      setSubmitting(false);
    }
  }

  /** Özetteki "Düzenle": ilgili soruya git */
  function editFromReview(qid: string) {
    const idx = pages.findIndex((p) => p.some((it) => it.q.id === qid));
    setPosition(Math.max(0, idx));
    setFromReview(true);
    setPhase('questions');
  }

  /* ---------- Ekranlar ---------- */
  const help = <HelpSheet open={helpOpen} onClose={() => setHelpOpen(false)} privacy={survey?.privacy} threshold={survey?.threshold} support={res?.supportContact} />;

  if (phase === 'loading') {
    return (
      <div className="fill-page loading" role="status" aria-label={t('loading')}>
        <BrandLogo className="loading__logo" yedek="amblem" />
      </div>
    );
  }

  if (phase === 'status') {
    return (
      <>
        <StatusScreen
          kind={status}
          date={status === 'not_started' ? res?.opensAt : res?.closedAt}
          onRetry={load}
          onContinueHere={() => setTakeoverOpen(true)}
        />
        <TakeoverSheet
          open={takeoverOpen}
          token={token}
          phoneLast4={res?.phoneLast4}
          onClose={() => setTakeoverOpen(false)}
          onDone={() => {
            setTakeoverOpen(false);
            load();
          }}
        />
      </>
    );
  }

  if (!survey) return null;

  if (phase === 'intro') {
    return (
      <>
        <IntroScreen
          survey={survey}
          questionCount={visible.length}
          hasDraft={!!res?.draft}
          starting={starting}
          onStart={start}
          onRestart={restart}
          onHelp={() => setHelpOpen(true)}
        />
        {help}
      </>
    );
  }

  if (phase === 'thanks') return <ThanksScreen privacy={survey.privacy} text={survey.thankYouText} />;
  if (phase === 'uncertain') return <UncertainScreen checking={submitting} onCheck={checkUncertain} />;

  if (phase === 'review') {
    return (
      <>
        <ReviewScreen
          surveyTitle={survey.title}
          items={visible}
          answers={answers}
          other={other}
          submitting={submitting}
          submitError={submitError}
          onEdit={editFromReview}
          onSubmit={submit}
          onHelp={() => setHelpOpen(true)}
        />
        {help}
      </>
    );
  }

  /* --- Soru ekranı --- */
  // İlerleme: koşullu sorular toplamı değiştirse de aynı sayfada çubuk geri gitmez
  let pct = pages.length ? ((pos + 1) / pages.length) * 100 : 0;
  if (lastProgress.current.pos === pos && pct < lastProgress.current.pct) pct = lastProgress.current.pct;
  lastProgress.current = { pos, pct };

  const sectionNo = (page[0]?.sectionIndex ?? 0) + 1;
  const lastLabel = survey.showReview ? t('question.goReview') : t('question.submit');

  return (
    <>
      <Layout
        onHelp={() => setHelpOpen(true)}
        top={
          <>
            {survey.showProgress && (
              <div className="progress">
                <div className="progress__track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
                  <div className="progress__fill" style={{ width: `${pct}%` }} />
                </div>
                <span className="progress__text">{t('question.progress', { current: pos + 1, total: pages.length })}</span>
              </div>
            )}
            {saveState === 'offline' && (
              <div className="band band--warning" role="status"><WifiOff size={18} aria-hidden="true" />{t('question.offline')}</div>
            )}
            {closingSoon && (
              <div className="band band--warning" role="status"><Clock size={18} aria-hidden="true" />{t('question.closingSoon')}</div>
            )}
          </>
        }
        footer={
          <div className="footer-stack">
            {isLast && !fromReview && submitError && <p className="sr-error" role="alert">{t('question.submitFailed')}</p>}
            <div className="nav-row">
              <button type="button" className="btn btn--secondary btn--lg" onClick={goBack} disabled={submitting || uploads > 0}>
                <ArrowLeft size={18} aria-hidden="true" />
                {t('actions.back', { ns: 'common' })}
              </button>
              <button type="button" className="btn btn--primary btn--lg" onClick={goNext} disabled={submitting || uploads > 0}>
                {fromReview ? t('review.backToReview') : isLast ? (submitting ? t('question.submitting') : lastLabel) : t('actions.next', { ns: 'common' })}
                {!isLast && !fromReview && <ArrowRight size={18} aria-hidden="true" />}
                {fromReview && <ListChecks size={18} aria-hidden="true" />}
              </button>
            </div>
            {isLast && !fromReview && !survey.showReview && <p className="footer-note">{t('question.submitNote')}</p>}
          </div>
        }
      >
        <p className="section-label">{sectionLabel(t('question.section', { number: sectionNo }), page[0]?.sectionTitle)}</p>
        <PhotoToken.Provider value={{token: backend ? null : token, pending: change=>setUploads(n=>n+change)}}>
        <div className="cards">
          {page.map(({ q, number }) => (
            <QuestionCard
              key={q.id}
              ref={(el) => {
                if (el) cardRefs.current.set(q.id, el);
                else cardRefs.current.delete(q.id);
              }}
              question={q}
              number={number}
              value={answers[q.id] ?? null}
              other={other[q.id] ?? ''}
              privacy={survey.privacy}
              error={errors[q.id] ?? null}
              onChange={(v, o) => onAnswer(q, v, o)}
              onOtherChange={(text) => onOther(q, text)}
            />
          ))}
        </div>
        </PhotoToken.Provider>
        {/* Kayıt durumu: saat yazmaz (anonimlik) */}
        <p className="save-state" aria-live="polite">
          {saveState === 'saving' ? t('question.saving') : saveState === 'saved' ? t('question.saved') : ''}
        </p>
      </Layout>
      {help}
    </>
  );
}
