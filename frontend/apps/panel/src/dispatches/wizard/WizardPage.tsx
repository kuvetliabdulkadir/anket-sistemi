// Gönderim sihirbazı (tasarım 7.4.2, "/gonderimler/yeni?anket=…" veya "?taslak=…"):
// ① Anket ② Hedef kitle ③ Kanal ④ Zamanlama ⑤ Özet. Sağda canlı seçim özeti.
// Yarıda bırakma: değişiklik varken uygulama içinde başka sayfaya geçilirse gönderim kendiliğinden
// taslak olarak kaydedilir (27 Kasım; tarayıcı uyarısı kullanılmaz). Başlatınca/planlayınca kaydedilmez.
//
// Dosya haritası (dispatches/wizard/):
//   WizardPage.tsx      bu sayfa: durum, adım geçişi, taslak kaydı, başlatma onayı
//   state.ts            sihirbaz durumu, adım doğrulamaları, engeller, sunucu gövdesi
//   Stepper.tsx         adım göstergesi        SummaryPanel.tsx  seçim özeti
//   StepSurvey / StepAudience (+ audience/) / StepChannel (+ SmsComposer) / StepSchedule / StepReview
//   UnreachableModal.tsx  ulaşılamayacak kişiler listesi    LaunchDialog.tsx  başlatma onayı
//   wizard.css
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { wizardApi, type Me } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, ErrorState, Skeleton } from '@anket/ui';
import { useDebounced } from '../../hooks/useDebounced';
import { usePlaceholders } from '../../lib/placeholders';
import { useToast } from '../../toast';
import { useAudiencePreview, useScope, useWizardMeta, wqk } from '../queries';
import { LaunchDialog } from './LaunchDialog';
import { PhoneDialog } from './PhoneDialog';
import { applySurvey, audienceEmpty, blockers, initialState, kanalDurumlari, kullanilabilir, STEPS, stepErrors, type WizardState } from './state';
import { StepAudience } from './StepAudience';
import { StepChannel } from './StepChannel';
import { Stepper } from './Stepper';
import { StepReview } from './StepReview';
import { StepSchedule } from './StepSchedule';
import { StepSurvey } from './StepSurvey';
import { SummaryPanel } from './SummaryPanel';
import '../../surveys/list/list.css';
import '../dispatches.css';
import './wizard.css';

export function WizardPage({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const navigate = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const draftId = sp.get('taslak') ?? undefined;
  const meta = useWizardMeta();
  const ph = usePlaceholders();
  const scope = useScope();
  const draft = useQuery({ queryKey: ['wizard', 'draft', draftId], queryFn: () => wizardApi.getDraft(draftId!), enabled: !!draftId, retry: false });

  const [s, setS] = useState<WizardState | null>(null);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [launchOpen, setLaunchOpen] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false); // test SMS'i için telefon yoksa (K3)
  const qc = useQueryClient();

  // Açılış: taslaktan veya ?anket= ile gelen anketle başla (bir kez)
  useEffect(() => {
    if (s || !meta.data || (draftId && !draft.data && !draft.isError)) return;
    // Varsayılan ve taslaktan gelen kanallar kullanıcının kullanabildikleriyle sınırlı (yetki + sağlayıcı)
    const durum = kanalDurumlari(meta.data, me);
    const base = initialState(meta.data, durum);
    const stored = draft.data?.state as Partial<WizardState> | undefined;
    const sv = meta.data.surveys.find((x) => x.id === (stored?.surveyId ?? sp.get('anket')));
    const init = stored
      ? { ...base, ...stored, channels: kullanilabilir(stored.channels ?? base.channels, durum), ack: false }
      : sv ? applySurvey(base, sv) : base;
    setS(init);
    kayitli.current = JSON.stringify(init);
    if (stored?.surveyId) setReached(STEPS.length - 1);
  }, [meta.data, draft.data, draft.isError]); // eslint-disable-line react-hooks/exhaustive-deps

  // Çıkışta kendiliğinden taslak: son durum ref'te tutulur, sayfa kapanınca (unmount) bakılır
  const kayitli = useRef<string | null>(null); // en son kaydedilen / açılıştaki durum
  const bitti = useRef(false); // başlatıldı / planlandı: taslak yazılmaz
  const son = useRef({ s, draftId });
  son.current = { s, draftId };
  useEffect(() => () => {
    const { s: d, draftId: id } = son.current;
    if (bitti.current || !d?.surveyId || JSON.stringify(d) === kayitli.current) return;
    wizardApi.saveDraft(d, id).then(
      () => { toast(t('wizard.toast.autoSaved')); void qc.invalidateQueries({ queryKey: wqk.all }); },
      () => undefined, // sessiz: kullanıcı zaten sayfadan çıktı
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const spec = useDebounced(s?.audience, 300);
  const channels = s?.channels ?? [];
  const pv = useAudiencePreview(spec!, channels, !!spec && !audienceEmpty(spec));

  const save = useMutation({
    mutationFn: () => wizardApi.saveDraft(s, draftId),
    onSuccess: ({ id }) => {
      kayitli.current = JSON.stringify(s);
      toast(t('wizard.toast.draftSaved'));
      if (id !== draftId) setSp({ taslak: id }, { replace: true });
    },
    onError: () => toast(t('surveys.toast.error')),
  });
  // Test: kendi telefonuna tek SMS (sonuçlara karışmaz)
  const test = useMutation({
    mutationFn: () => wizardApi.sendTest({ surveyId: s!.surveyId!, smsText: s!.smsText }),
    onSuccess: () => toast(t('wizard.toast.testSent', { last4: meta.data?.myPhoneLast4 ?? '' })),
    onError: () => toast(t('surveys.toast.error')),
  });

  if (meta.isError || draft.isError) {
    return <ErrorState title={t('wizard.loadError')} action={<Button variant="secondary" onClick={() => navigate('/gonderimler')}>{t('wizard.backToList')}</Button>} />;
  }
  if (!meta.data || !s) return <div className="list-skeleton"><Skeleton height={40} /><Skeleton height={360} /></div>;

  const m = meta.data;
  const durum = kanalDurumlari(m, me);
  const key = STEPS[step];
  const preview = spec && !audienceEmpty(spec) ? pv.data : undefined;
  const errors = stepErrors(key, s, m, preview, ph.isKnown, durum);
  const sv = m.surveys.find((x) => x.id === s.surveyId);
  const last = step === STEPS.length - 1;
  const blocked = blockers(s, m, preview).length > 0 || pv.isFetching || !preview || (s.privacy === 'anonymous' && !s.ack);

  // Hatalı ilk adım (son adım hariç). Başlıktan ileri atlarken ve Başlat/Planla'da bakılır (28 Kasım):
  // önceden yalnız "İleri" o anki adımı denetliyordu; taslaktan açılınca ya da başlığa tıklayınca
  // boş adımlar atlanıp gönderim başlatılabiliyordu.
  const hataliAdim = (kadar: number) =>
    STEPS.slice(0, kadar).findIndex((k) => Object.keys(stepErrors(k, s!, m, preview, ph.isKnown, durum)).length > 0);

  function go(i: number) {
    if (i > step) {
      const j = hataliAdim(i);
      if (j >= 0 && j < i) {
        setStep(j);
        setShowErrors(true);
        window.scrollTo({ top: 0 });
        return;
      }
    }
    setStep(i);
    setShowErrors(false);
    window.scrollTo({ top: 0 });
  }

  /** Başlat/Planla: önce önceki adımlar; eksik varsa o adıma götürür, hatalar görünür. */
  function baslat() {
    const j = hataliAdim(STEPS.length - 1);
    if (j >= 0) {
      setStep(j);
      setShowErrors(true);
      window.scrollTo({ top: 0 });
      return;
    }
    setLaunchOpen(true);
  }

  function next() {
    if (Object.keys(errors).length) {
      setShowErrors(true);
      // Devam hatalıysa ilk hatalı alana kayar
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>('.wz-main .is-invalid input, .wz-main .is-invalid select, .wz-main .is-invalid textarea, .wz-main .form-error');
        el?.scrollIntoView({ block: 'center' });
        el?.focus?.();
      });
      return;
    }
    go(step + 1);
    setReached((r) => Math.max(r, step + 1));
  }

  const shown = showErrors ? errors : {};
  const steps = [
    <StepSurvey key="survey" s={s} meta={m} errors={shown} onChange={setS} />,
    <StepAudience key="aud" s={s} scope={scope.data} error={shown.audience} isAdmin={me.isAdmin} onChange={setS} />,
    <StepChannel key="ch" s={s} meta={m} me={me} preview={preview} errors={shown} onChange={setS} />,
    <StepSchedule key="sch" s={s} meta={m} errors={shown} onChange={setS} />,
    <StepReview key="rev" s={s} meta={m} preview={preview} onEdit={go} onChange={setS} />,
  ];

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">
          {t('waves.new')}
          {sv && <span className="wz-title__survey"> — {sv.title} ({t('surveys.version', { n: sv.version })})</span>}
        </h1>
      </div>
      <Stepper labels={STEPS.map((k) => t(`wizard.step.${k}`))} current={step} reached={reached} onGo={go} />

      <div className="wz-layout">
        <div className="wz-main">{steps[step]}</div>
        <SummaryPanel s={s} meta={m} preview={preview} loading={pv.isFetching} />
      </div>

      <footer className="wz-foot">
        {step > 0 && <Button variant="ghost" onClick={() => go(step - 1)}>{t('common:actions.back')}</Button>}
        <span className="spacer" />
        <Button variant="secondary" loading={save.isPending} disabled={!s.surveyId} onClick={() => save.mutate()}>{t('wizard.saveDraft')}</Button>
        {last && s.channels.includes('sms') && (
          <Button variant="secondary" loading={test.isPending} onClick={() => (meta.data?.myPhoneLast4 ? test.mutate() : setPhoneOpen(true))}>{t('wizard.test')}</Button>
        )}
        {last ? (
          <Button disabled={blocked} onClick={baslat}>
            {s.startMode === 'later' ? t('wizard.schedule') : t('wizard.start')}
          </Button>
        ) : (
          <Button onClick={next}>{t('wizard.next')}</Button>
        )}
      </footer>

      <PhoneDialog
        open={phoneOpen}
        onClose={() => setPhoneOpen(false)}
        onSaved={async () => {
          setPhoneOpen(false);
          await qc.invalidateQueries({ queryKey: wqk.wizard }); // son 4 hane yenilensin
          test.mutate();
        }}
      />
      {preview && <LaunchDialog open={launchOpen} s={s} meta={m} preview={preview} draftId={draftId} onLaunched={() => { bitti.current = true; }} onClose={() => setLaunchOpen(false)} />}
    </>
  );
}
