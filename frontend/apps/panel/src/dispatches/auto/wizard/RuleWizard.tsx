// Otomatik gönderim kural sihirbazı (tasarım 7.4.4): ① Anket ② Tetikleyici ③ Zamanlama ④ Kurallar ⑤ Kanal ve mesaj ⑥ Özet.
// "/gonderimler/otomatik/yeni" yeni kural, "/gonderimler/otomatik/:id/duzenle" düzenleme. Taslak kaydet / Kuralı etkinleştir.
//
// Dosya haritası (dispatches/auto/):
//   AutoListPage.tsx  liste       DispatchTabs.tsx  Planlı · Otomatik sekmeleri     queries.ts
//   wizard/           bu sihirbaz: RuleWizard, StepsTrigger (①②), StepsTiming (③④), StepsMessage (⑤⑥)
//   detail/           kural detayı: RuleDetailPage, EventLogTab, StatsTab, FollowUpTab
//   auto.css
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, automationsApi, type Channel, type Me, type RuleConfig, type WizardMeta } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, ErrorState, Skeleton } from '@anket/ui';
import { Note } from '../../../components/formBits';
import { useToast } from '../../../toast';
import { useScope, useWizardMeta } from '../../queries';
import { Stepper } from '../../wizard/Stepper';
import { usePlaceholders, type KnownFn } from '../../../lib/placeholders';
import { channelErrors, kanalDurumlari, kullanilabilir, type KanalDurumu } from '../../wizard/state';
import { aqk, useAutoMeta, useRule } from '../queries';
import { StepMessage, StepRuleSummary } from './StepsMessage';
import { StepTiming, StepRules } from './StepsTiming';
import { StepRuleSurvey, StepTrigger } from './StepsTrigger';
import '../../../surveys/list/list.css';
import '../../dispatches.css';
import '../../wizard/wizard.css';
import '../auto.css';

const STEPS = ['survey', 'trigger', 'timing', 'rules', 'message', 'summary'] as const;

/** Eski kayıtlarda yeni kanal alanları olmayabilir: varsayılanla doldurulur */
function withChannelDefaults(c: RuleConfig): RuleConfig {
  return {
    ...c,
    channels: c.channels?.length ? c.channels : ['sms'],
    sendMode: c.sendMode ?? 'sequential',
    smsTemplateId: c.smsTemplateId ?? '',
    waTemplateId: c.waTemplateId ?? null,
    emailTemplateId: c.emailTemplateId ?? null,
    emailSubject: c.emailSubject ?? null,
    emailBody: c.emailBody ?? null,
  };
}

/** Adım hataları (çeviri anahtarı: auto.err.* ; kanal/SMS için wizard.err.*) */
function stepErrors(
  i: number, c: RuleConfig, wm: WizardMeta, isKnown: KnownFn, gunSiniri: number,
  kanal: { durum: Record<Channel, KanalDurumu>; onceki: readonly Channel[] },
): Record<string, string> {
  const e: Record<string, string> = {};
  if (i === 0) {
    if (!c.surveyId) e.surveyId = 'surveyRequired';
    if (!c.name.trim()) e.name = 'nameRequired';
  }
  if (i === 2) {
    // Gecikme: saat 1–72, gün 1–sınır (sunucu da 422 delay: range verir)
    if (c.delay.kind === 'hours' && !(c.delay.hours >= 1 && c.delay.hours <= 72)) e.hours = 'hoursRange';
    if (c.delay.kind === 'days' && !(c.delay.days >= 1 && c.delay.days <= gunSiniri)) e.days = 'daysRange';
  }
  if (i === 3) {
    if (c.frequencyDays !== null && c.frequencyDays < 1) e.frequencyDays = 'min1';
    if (c.recentDays !== null && c.recentDays < 1) e.recentDays = 'min1';
    if (c.linkDays < 1) e.linkDays = 'min1';
    if (c.reminder.enabled && c.reminder.afterDays < 1) e.reminder = 'min1';
  }
  if (i === 4) Object.assign(e, channelErrors(c, wm, isKnown, kanal));
  return e;
}

export function RuleWizard({ me }: { me: Me }) {
  const { t } = useTranslation('panel');
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useAutoMeta();
  const wmeta = useWizardMeta();
  const ph = usePlaceholders();
  const scope = useScope();
  const rule = useRule(id);
  const [c, setC] = useState<RuleConfig | null>(null);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(id ? STEPS.length - 1 : 0);
  const [show, setShow] = useState(false);

  // Başlangıç: düzenlemede kuralın ayarları, yenide sunucunun varsayılanları
  useEffect(() => {
    if (c) return;
    if (id && rule.data) setC(withChannelDefaults(structuredClone(rule.data.config)));
    // Yeni kural kullanılamayan kanalla (ör. SMS yetkisi yok) başlamaz
    if (!id && meta.data && wmeta.data) {
      const yeni = withChannelDefaults(structuredClone(meta.data.defaults));
      setC({ ...yeni, channels: kullanilabilir(yeni.channels, kanalDurumlari(wmeta.data, me)) });
    }
  }, [rule.data, meta.data, wmeta.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: async (activate: boolean) => {
      if (id) {
        await automationsApi.update(id, c!, activate);
        return id;
      }
      return (await automationsApi.create(c!, activate)).id;
    },
    onSuccess: (rid, activate) => {
      qc.invalidateQueries({ queryKey: aqk.all });
      toast(activate ? t('auto.toast.activated') : t('auto.toast.draftSaved'));
      navigate(`/gonderimler/otomatik/${rid}`, { replace: true });
    },
  });

  if (meta.isError || wmeta.isError || rule.isError) {
    return <ErrorState title={t('auto.loadError')} action={<Button variant="secondary" onClick={() => navigate('/gonderimler/otomatik')}>{t('auto.backToList')}</Button>} />;
  }
  if (!c || !meta.data || !wmeta.data) return <div className="list-skeleton"><Skeleton height={40} /><Skeleton height={360} /></div>;

  // Kayıttaki kanallar: mevcut kuralda yetkisiz kanal kalabilir (kaldırılabilir), yenisi eklenemez
  const kanal = { durum: kanalDurumlari(wmeta.data, me), onceki: id && rule.data ? withChannelDefaults(rule.data.config).channels : [] };
  const errors = stepErrors(step, c, wmeta.data, ph.isKnown, meta.data.limits.delayDaysMax, kanal);
  const shown = show ? errors : {};
  const patch = (p: Partial<RuleConfig>) => setC({ ...c, ...p });
  const survey = wmeta.data.surveys.find((s) => s.id === c.surveyId);
  const anonymous = !!survey && survey.privacy !== 'named';
  const last = step === STEPS.length - 1;
  const go = (i: number) => {
    setStep(i);
    setShow(false);
    window.scrollTo({ top: 0 });
  };
  const next = () => {
    if (Object.keys(errors).length) return setShow(true);
    go(step + 1);
    setReached((r) => Math.max(r, step + 1));
  };
  // Etkinleştirmeden önce tüm adımlar geçerli olmalı
  const allValid = STEPS.every((_, i) => Object.keys(stepErrors(i, c, wmeta.data!, ph.isKnown, meta.data!.limits.delayDaysMax, kanal)).length === 0);
  // Etkinleştirmede kuraldaki her kanal kullanılabilir olmalı (sunucu da 403 CHANNEL_NOT_ALLOWED verir)
  const kanalEngeli = c.channels.some((ch) => kanal.durum[ch] !== 'ok');
  const apiErr = save.error instanceof ApiError ? save.error : null;
  // Etkin/duraklatılmış kural düzenlenirken durumu değişmez: yalnız "Kaydet"
  const live = !!id && rule.data?.status !== 'draft';

  const body = [
    <StepRuleSurvey key="s" c={c} errors={shown} onChange={patch} surveys={wmeta.data.surveys} />,
    <StepTrigger key="t" c={c} errors={shown} onChange={patch} meta={meta.data} scope={scope.data} />,
    <StepTiming key="ti" c={c} errors={shown} onChange={patch} meta={meta.data} />,
    <StepRules key="r" c={c} errors={shown} onChange={patch} meta={meta.data} anonymous={anonymous} />,
    <StepMessage key="m" c={c} errors={shown} onChange={patch} surveyTitle={survey?.title ?? ''} meta={wmeta.data} me={me} anonymous={anonymous} />,
    <StepRuleSummary key="su" c={c} meta={meta.data} surveyTitle={survey?.title} anonymous={anonymous} />,
  ][step];

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">{id ? t('auto.editTitle') : t('auto.new')}</h1>
      </div>
      <Stepper ariaLabelKey="wizard.stepsLabelAuto" labels={STEPS.map((k) => t(`auto.step.${k}`))} current={step} reached={reached} onGo={go} />
      <div className="wz-main rw-main">
        {body}
        {save.isError && (
          <Note tone="error">{apiErr?.code === 'VALIDATION' && apiErr.fields?.delay ? t('auto.err.delayServer') : apiErr?.code === 'VALIDATION' ? t('auto.err.server') : apiErr?.code === 'CHANNEL_NOT_ALLOWED' ? t('auto.err.channelNotAllowed') : t('wizard.apiErr.other')}</Note>
        )}
      </div>
      <footer className="wz-foot">
        {step > 0 && <Button variant="ghost" onClick={() => go(step - 1)}>{t('common:actions.back')}</Button>}
        <span className="spacer" />
        {live ? (
          <Button variant={last ? 'primary' : 'secondary'} loading={save.isPending} disabled={!allValid} onClick={() => save.mutate(false)}>{t('auto.saveChanges')}</Button>
        ) : (
          <Button variant="secondary" loading={save.isPending && save.variables === false} disabled={!c.name.trim()} onClick={() => save.mutate(false)}>
            {t('auto.saveDraft')}
          </Button>
        )}
        {!last && <Button onClick={next}>{t('wizard.next')}</Button>}
        {last && !live && (
          <Button loading={save.isPending && save.variables === true} disabled={!allValid || kanalEngeli} onClick={() => save.mutate(true)}>{t('auto.activate')}</Button>
        )}
      </footer>
    </>
  );
}
