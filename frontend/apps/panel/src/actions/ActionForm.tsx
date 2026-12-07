// Aksiyon açma / düzenleme çekmecesi (Faz 6). Aksiyonlar ekranından elle ya da rapordan (soru / birim
// bilgisi dolu gelir) açılır. Sorumlu ve takipçi listesi seçilen birime göre sunucudan gelir: yalnız o
// birimi görebilen, aksiyon izni olan etkin yöneticiler (asıl denetim sunucuda).
// Not alanı uyarısı: açıklamaya kişisel veri yazılmaz (anonim ankette kimlik ele verebilir).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import './actions.css';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import {
  ApiError,
  actionsApi,
  reportsApi,
  type ActionBody,
  type ActionDetail,
  type ActionPriority,
} from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Drawer, Field } from '@anket/ui';
import { Note } from '../components/formBits';
import { SearchSelect } from '../components/SearchSelect';
import { Select } from '../components/Select';
import { UnitSelect } from '../components/UnitSelect';
import { useUnitTree } from '../people/queries';
import { useToast } from '../toast';
import { aqk, useAssignees } from './queries';
import { DateInput } from '../components/DateInput';

/** Bugün (Europe/Istanbul) YYYY-MM-DD: son tarih bundan önce seçilemez (sunucu da denetler). */
const bugunIstanbul = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Rapordan açılınca dolu gelen bağlam (düzenlemede değişmez). */
export interface ActionPrefill {
  title?: string;
  surveyId?: string;
  surveyTitle?: string;
  waveId?: string | null;
  questionLineageId?: string | null;
  questionText?: string | null;
  unitId?: string | null;
}

interface Props {
  open: boolean;
  /** düzenlenen aksiyon; yoksa yeni */
  action?: ActionDetail | null;
  prefill?: ActionPrefill;
  onClose: () => void;
}

interface Taslak {
  title: string;
  description: string;
  unitId: string;
  ownerId: string;
  priority: ActionPriority;
  dueOn: string;
  followUpWaveId: string;
  followerIds: string[];
}

const ONCELIK: ActionPriority[] = ['low', 'medium', 'high'];

export function ActionForm({ open, action, prefill, onClose }: Props) {
  const { t } = useTranslation('panel');
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const units = useUnitTree().data?.units ?? [];
  const yeni = !action;

  const ilk = (): Taslak => ({
    title: action?.title ?? prefill?.title ?? '',
    description: action?.description ?? '',
    unitId: action?.unit?.id ?? prefill?.unitId ?? '',
    ownerId: action?.owner.id ?? '',
    priority: action?.priority ?? 'medium',
    dueOn: action?.dueOn ?? '',
    followUpWaveId: action?.followUpWave?.id ?? '',
    followerIds: action?.followers.map((f) => f.id) ?? [],
  });
  const [d, setD] = useState<Taslak>(ilk);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setD(ilk());
      setErrors({});
      setFailed(false);
    }
  }, [open, action?.id]);

  const set = (p: Partial<Taslak>) => {
    setD((x) => ({ ...x, ...p }));
    setErrors((e) => {
      const n = { ...e };
      Object.keys(p).forEach((k) => delete n[k]);
      return n;
    });
  };

  // Sorumlu / takipçi adayları birime bağlı; birim değişince seçili kişi listede yoksa düşer
  const aday = useAssignees(d.unitId || null, open);
  const adaylar = aday.data ?? [];
  useEffect(() => {
    if (!aday.data) return;
    const var_ = new Set(aday.data.map((a) => a.id));
    if (d.ownerId && !var_.has(d.ownerId)) set({ ownerId: '' });
    if (d.followerIds.some((f) => !var_.has(f))) set({ followerIds: d.followerIds.filter((f) => var_.has(f)) });
  }, [aday.data]);

  // Takip gönderimi: aynı anketin gönderimleri (rapor özetinden; erişim yoksa alan gizli)
  const surveyId = action?.survey?.id ?? prefill?.surveyId ?? null;
  const ozet = useQuery({
    queryKey: ['reports', 'summary', surveyId, null],
    queryFn: () => reportsApi.summary(surveyId!),
    enabled: open && !!surveyId,
    retry: false,
  });
  const kendiGonderimi = action?.wave?.id ?? prefill?.waveId ?? null;
  const takipSecenek = (ozet.data?.waves ?? []).filter((w) => w.id !== kendiGonderimi && !w.id.startsWith('kural-'));

  const ownerOptions = useMemo(() => adaylar.map((a) => ({ value: a.id, label: a.name })), [adaylar]);
  const followerOptions = ownerOptions.filter((o) => o.value !== d.ownerId && !d.followerIds.includes(o.value));
  const err = (k: string) => (errors[k] ? t(`act.err.${k}.${errors[k]}`, { defaultValue: t('act.err.generic') }) : undefined);
  const eksik = !d.title.trim() || !d.ownerId;
  // Düzenlemede kayıtlı geçmiş tarih seçili kalabilsin
  const bugun = bugunIstanbul();
  const enAz = action?.dueOn && action.dueOn < bugun ? action.dueOn : bugun;

  async function kaydet() {
    setBusy(true);
    setFailed(false);
    const govde: ActionBody = {
      title: d.title,
      description: d.description.trim() || null,
      ownerId: d.ownerId,
      unitId: d.unitId || null,
      priority: d.priority,
      dueOn: d.dueOn || null,
      followUpWaveId: d.followUpWaveId || null,
      ...(yeni
        ? {
            surveyId: prefill?.surveyId ?? null,
            waveId: prefill?.waveId ?? null,
            questionLineageId: prefill?.questionLineageId ?? null,
            followerIds: d.followerIds,
          }
        : {}),
    };
    try {
      const r = yeni ? await actionsApi.create(govde) : await actionsApi.update(action!.id, govde);
      // Düzenlemede takipçiler ayrı uçla (değiştiyse)
      if (!yeni && JSON.stringify([...d.followerIds].sort()) !== JSON.stringify(action!.followers.map((f) => f.id).sort())) {
        await actionsApi.setFollowers(action!.id, d.followerIds);
      }
      await qc.invalidateQueries({ queryKey: aqk.all });
      if (yeni) {
        toast(t('act.toast.created'), { label: t('act.open'), onClick: () => navigate(`/aksiyonlar/${r.id}`) });
      } else toast(t('act.toast.saved'));
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const ad = (id: string) => adaylar.find((a) => a.id === id)?.name ?? action?.followers.find((f) => f.id === id)?.name ?? id;

  return (
    <Drawer
      open={open}
      width={560}
      title={t(yeni ? 'act.newTitle' : 'act.editTitle')}
      onClose={onClose}
      closeLabel={t('actions.close', { ns: 'common' })}
      footer={
        <>
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>{t('actions.cancel', { ns: 'common' })}</Button>
          <Button loading={busy} disabled={eksik} onClick={kaydet}>{t(yeni ? 'act.create' : 'actions.save', { ns: yeni ? 'panel' : 'common' })}</Button>
        </>
      }
    >
      <div className="pform">
        {(prefill?.surveyTitle || action?.survey) && (
          <Note tone="info">
            {t('act.context', { survey: action?.survey?.title ?? prefill?.surveyTitle ?? '' })}
            {prefill?.questionText ? ` · ${prefill.questionText}` : ''}
          </Note>
        )}
        <Field label={t('act.f.title')} htmlFor="ac-title" error={err('title')}>
          <input id="ac-title" className="ui-input" value={d.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label={t('act.f.description')} htmlFor="ac-desc" hint={t('act.f.descriptionHint')} error={err('description')}>
          <textarea id="ac-desc" className="ui-input" rows={4} maxLength={4000} value={d.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <Field label={t('act.f.unit')} htmlFor="ac-unit" hint={t('act.f.unitHint')} error={err('unitId')}>
          <UnitSelect id="ac-unit" units={units} value={d.unitId} empty={t('act.companyWide')} onChange={(v) => set({ unitId: v })} />
        </Field>
        <div className="pform__row">
          <Field label={t('act.f.owner')} htmlFor="ac-owner" error={err('ownerId')}>
            <SearchSelect
              id="ac-owner"
              value={d.ownerId}
              options={ownerOptions}
              emptyLabel={t('act.f.ownerPick')}
              noMatch={t('act.f.noMatch')}
              onChange={(v) => set({ ownerId: v, followerIds: d.followerIds.filter((f) => f !== v) })}
            />
          </Field>
          <Field label={t('act.f.priority')} htmlFor="ac-prio">
            <Select id="ac-prio" className="ui-input" value={d.priority} onChange={(e) => set({ priority: e.target.value as ActionPriority })}>
              {ONCELIK.map((p) => <option key={p} value={p}>{t(`act.priority.${p}`)}</option>)}
            </Select>
          </Field>
        </div>
        <div className="pform__row">
          <Field label={t('act.f.due')} htmlFor="ac-due" error={err('dueOn')}>
            <DateInput id="ac-due" value={d.dueOn} min={enAz} onChange={(e) => set({ dueOn: e.target.value })} />
          </Field>
          {surveyId && ozet.data && (
            <Field label={t('act.f.followUp')} htmlFor="ac-fu" hint={t('act.f.followUpHint')} error={err('followUpWaveId')}>
              <Select id="ac-fu" className="ui-input" value={d.followUpWaveId} onChange={(e) => set({ followUpWaveId: e.target.value })}>
                <option value="">{t('act.f.followUpNone')}</option>
                {takipSecenek.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </Field>
          )}
        </div>
        <Field label={t('act.f.followers')} htmlFor="ac-fol" hint={t('act.f.followersHint')} error={err('followerIds')}>
          <div className="actfol">
            {d.followerIds.length > 0 && (
              <ul className="actfol__list">
                {d.followerIds.map((id) => (
                  <li key={id} className="actfol__chip">
                    {ad(id)}
                    <button type="button" className="icon-btn" aria-label={t('act.f.removeFollower', { name: ad(id) })} onClick={() => set({ followerIds: d.followerIds.filter((x) => x !== id) })}>
                      <X size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {d.followerIds.length < 20 && (
              <SearchSelect
                id="ac-fol"
                value=""
                options={followerOptions}
                emptyLabel={t('act.f.addFollower')}
                noMatch={t('act.f.noMatch')}
                onChange={(v) => v && set({ followerIds: [...d.followerIds, v] })}
              />
            )}
          </div>
        </Field>
        {failed && <Note tone="error">{t('act.err.save')}</Note>}
      </div>
    </Drawer>
  );
}
