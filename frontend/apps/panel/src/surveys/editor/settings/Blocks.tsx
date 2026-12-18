// Sağ paneldeki tipe özel ayar blokları (tasarım 5.1 tablo). Hangi tipte hangileri çıkacağı TYPE_META[tip].settings'te.
import { Select } from '../../../components/Select';
import { Plus, X } from 'lucide-react';
import type { PrivacyMode, Question, UploadKind } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Field, Switch } from '@anket/ui';
import { choiceOptions, uid, type SettingBlock } from '../typeMeta';
import { Group, Note, NumField, TextField } from './controls';
import { SortableList } from './SortableList';
import { DateInput } from '../../../components/DateInput';
import { useSurveyMeta } from '../../queries';

export function Block({ block, q, privacy, onChange, readOnly }: { block: SettingBlock; q: Question; privacy: PrivacyMode; onChange: (p: Partial<Question>) => void; readOnly: boolean }) {
  const { t } = useTranslation('panel');
  const photoMax = useSurveyMeta().data?.photoMax ?? 10; // Ayarlar → Genel
  switch (block) {
    case 'options':
      return (
        <Group title={t('editor.s.options')}>
          <SortableList items={q.options ?? []} onChange={(options) => onChange({ options })} readOnly={readOnly} itemLabel="option" />
        </Group>
      );
    case 'rows':
      return (
        <Group title={t('editor.s.rows')}>
          <SortableList items={q.rows ?? []} onChange={(rows) => onChange({ rows })} readOnly={readOnly} itemLabel="row" />
        </Group>
      );
    case 'other':
      return <Switch checked={!!q.allowOther} onChange={(allowOther) => onChange({ allowOther })} label={t('editor.s.allowOther')} disabled={readOnly} />;
    case 'shuffle':
      return (
        <Switch
          checked={!!q.shuffle}
          onChange={(shuffle) => onChange({ shuffle })}
          label={t(q.type === 'matrix' ? 'editor.s.shuffleRows' : 'editor.s.shuffle')}
          disabled={readOnly}
        />
      );
    case 'selectRange':
      return (
        <div className="ed-pair">
          <NumField label={t('editor.s.minSelect')} value={q.minSelect} min={1} max={(q.options ?? []).length} onChange={(minSelect) => onChange({ minSelect })} />
          <NumField label={t('editor.s.maxSelect')} value={q.maxSelect} min={1} max={(q.options ?? []).length} onChange={(maxSelect) => onChange({ maxSelect })} />
        </div>
      );
    case 'yesNoLabels': {
      const opts = choiceOptions(q); // seçeneksizse varsayılan yes/no üzerinden yazılır
      const set = (i: number, label: string) => onChange({ options: opts.map((o, k) => (k === i ? { ...o, label } : o)) });
      return (
        <div className="ed-pair">
          <TextField label={t('editor.s.yesLabel')} value={opts[0]?.label ?? ''} onChange={(v) => set(0, v)} />
          <TextField label={t('editor.s.noLabel')} value={opts[1]?.label ?? ''} onChange={(v) => set(1, v)} />
        </div>
      );
    }
    case 'scaleLabels': {
      const sl = q.scaleLabels ?? { left: '', right: '' };
      const sem = q.type === 'semantic_diff';
      return (
        <div className="ed-pair">
          <TextField label={t(sem ? 'editor.s.leftWord' : 'editor.s.leftLabel')} value={sl.left} onChange={(left) => onChange({ scaleLabels: { ...sl, left } })} />
          <TextField label={t(sem ? 'editor.s.rightWord' : 'editor.s.rightLabel')} value={sl.right} onChange={(right) => onChange({ scaleLabels: { ...sl, right } })} />
        </div>
      );
    }
    case 'valueLabels':
    case 'columns': {
      const labels = q.valueLabels ?? [];
      return (
        <Group title={t(block === 'columns' ? 'editor.s.columns' : 'editor.s.valueLabels')} hint={block === 'valueLabels' && q.type === 'scale5' ? t('editor.s.valueLabelsHint') : undefined}>
          {labels.map((l, i) => (
            <div key={i} className="ed-valrow">
              <span className="ed-valrow__n">{i + 1}</span>
              <input
                className="ui-input"
                value={l}
                maxLength={60}
                aria-label={t('editor.s.valueN', { n: i + 1 })}
                onChange={(e) => onChange({ valueLabels: labels.map((x, k) => (k === i ? e.target.value : x)) })}
              />
            </div>
          ))}
        </Group>
      );
    }
    case 'reverse':
      return <Switch checked={!!q.reverse} onChange={(reverse) => onChange({ reverse })} label={t('editor.s.reverse')} hint={t('editor.s.reverseHint')} disabled={readOnly} />;
    case 'npsNote':
      return <Note>{t('editor.s.npsNote')}</Note>;
    case 'points':
      return (
        <Field label={t('editor.s.points')}>
          <div className="seg">
            {([5, 7] as const).map((p) => (
              <button key={p} type="button" className={'seg__btn' + (q.points === p ? ' is-active' : '')} aria-pressed={q.points === p} onClick={() => onChange({ points: p })}>
                {p}
              </button>
            ))}
          </div>
        </Field>
      );
    case 'rankTop':
      return (
        <NumField
          label={t('editor.s.rankTop')}
          hint={t('editor.s.rankTopHint')}
          value={q.rankTop}
          min={1}
          max={(q.options ?? []).length}
          onChange={(rankTop) => onChange({ rankTop })}
        />
      );
    case 'maxLength':
      return <NumField label={t('editor.s.maxLength')} value={q.maxLength} min={1} max={5000} onChange={(maxLength) => onChange({ maxLength })} />;
    case 'format':
      return (
        <>
          <Field label={t('editor.s.format')} htmlFor="s-format">
            <Select id="s-format" className="ui-input" value={q.format ?? 'free'} onChange={(e) => onChange({ format: e.target.value as Question['format'] })}>
              {(['free', 'email', 'phone'] as const).map((f) => <option key={f} value={f}>{t(`editor.s.formatOpt.${f}`)}</option>)}
            </Select>
          </Field>
          {privacy === 'anonymous' && q.format && q.format !== 'free' && <Note warn>{t('issue.ANON_CONTACT_FORMAT')}</Note>}
        </>
      );
    case 'fields': {
      const fields = q.fields ?? [];
      return (
        <Group title={t('editor.s.fields')}>
          {fields.map((f, i) => (
            <div key={f.id} className="ed-fieldrow">
              <input
                className="ui-input"
                value={f.label}
                maxLength={80}
                aria-label={t('editor.s.fieldN', { n: i + 1 })}
                onChange={(e) => onChange({ fields: fields.map((x) => (x.id === f.id ? { ...x, label: e.target.value } : x)) })}
              />
              <label className="ed-check">
                <input type="checkbox" checked={f.required} onChange={(e) => onChange({ fields: fields.map((x) => (x.id === f.id ? { ...x, required: e.target.checked } : x)) })} />
                {t('editor.s.fieldRequired')}
              </label>
              <button type="button" className="icon-btn icon-btn--sm" aria-label={t('editor.s.removeField', { n: i + 1 })} disabled={fields.length <= 1} onClick={() => onChange({ fields: fields.filter((x) => x.id !== f.id) })}>
                <X size={14} />
              </button>
            </div>
          ))}
          <button type="button" className="link-btn" onClick={() => onChange({ fields: [...fields, { id: uid('f'), label: '', required: false }] })}>
            <Plus size={14} />{t('editor.s.addField')}
          </button>
        </Group>
      );
    }
    case 'listRange':
      // Fotoğraf: kabul edilen türler (Fotoğraf / Belge, en az biri) + tür başına 1 ile Ayarlar → Genel'deki sınır arası;
      // gizlilik uyarısı yalnız anonim ankette
      if (q.type === 'photo') {
        const accept: UploadKind[] = q.accept?.length ? q.accept : ['photo'];
        const toggle = (kind: 'photo' | 'document', on: boolean) => {
          const next = (['photo', 'document'] as const).filter((k) => (k === kind ? on : accept.includes(k)));
          if (next.length) onChange({ accept: next });
        };
        return (
          <>
            <Group title={t('editor.s.accept')} hint={t('editor.s.acceptHint')}>
              {(['photo', 'document'] as const).map((k) => (
                <label key={k} className="ed-check">
                  <input type="checkbox" checked={accept.includes(k)} disabled={readOnly || (accept.length === 1 && accept.includes(k))}
                    onChange={(e) => toggle(k, e.target.checked)} />
                  {t(`editor.s.accept_${k}`)}
                </label>
              ))}
            </Group>
            {/* Her tür kendi sınırıyla; yalnız seçili türün sayısı görünür. Sınır sonradan düştüyse mevcut değer de listede kalır. */}
            {(['photo', 'document'] as const).filter((k) => accept.includes(k)).map((k) => {
              const alan = k === 'photo' ? 'maxItems' : 'maxDocs';
              const deger = q[alan] ?? 3;
              return (
                <Field key={k} label={t(`gallery.max_${k}`)} htmlFor={`s-max-${k}`} error={deger > photoMax ? t('issue.PHOTO_MAX') : undefined}>
                  <Select id={`s-max-${k}`} className="ui-input" value={deger} onChange={(e) => onChange({ [alan]: Number(e.target.value) })}>
                    {Array.from({ length: Math.max(photoMax, deger) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </Select>
                </Field>
              );
            })}
            {privacy === 'anonymous' && <Note warn>{t('gallery.privacy')}</Note>}
          </>
        );
      }
      return (
        <div className="ed-pair">
          <NumField label={t('editor.s.minItems')} value={q.minItems} min={0} max={q.maxItems ?? 50} onChange={(minItems) => onChange({ minItems })} />
          <NumField label={t('editor.s.maxItems')} value={q.maxItems} min={Math.max(1, q.minItems ?? 1)} max={50} onChange={(maxItems) => onChange({ maxItems })} />
        </div>
      );
    case 'numberRange':
      return (
        <>
          <div className="ed-pair">
            <NumField label={t('editor.s.min')} value={q.min} onChange={(min) => onChange({ min })} />
            <NumField label={t('editor.s.max')} value={q.max} onChange={(max) => onChange({ max })} />
          </div>
          <Switch checked={!!q.decimals} onChange={(decimals) => onChange({ decimals })} label={t('editor.s.decimals')} disabled={readOnly} />
          <TextField label={t('editor.s.unit')} value={q.unit ?? ''} placeholder={t('editor.s.unitPlaceholder')} onChange={(v) => onChange({ unit: v || undefined })} />
        </>
      );
    case 'dateRange':
      return (
        <>
        <Field label={t('editor.s.dateLimit')} htmlFor="s-datelimit">
          <Select id="s-datelimit" className="ui-input" value={q.dateLimit ?? 'free'} disabled={readOnly}
            onChange={(e) => onChange({ dateLimit: e.target.value === 'free' ? undefined : (e.target.value as Question['dateLimit']) })}>
            {(['free', 'past', 'future'] as const).map((o) => <option key={o} value={o}>{t(`editor.s.dateLimitOpt.${o}`)}</option>)}
          </Select>
        </Field>
        <div className="ed-pair">
          <Field label={t('editor.s.minDate')}>
            <DateInput allowHistorical value={q.minDate ?? ''} onChange={(e) => onChange({ minDate: e.target.value || undefined })} />
          </Field>
          <Field label={t('editor.s.maxDate')}>
            <DateInput allowHistorical value={q.maxDate ?? ''} onChange={(e) => onChange({ maxDate: e.target.value || undefined })} />
          </Field>
        </div>
        </>
      );
  }
}
