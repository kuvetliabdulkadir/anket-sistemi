// Mesaj şablonu düzenleyici (çekmece, tasarım 7.9-4): ad, tür, kanal, kurumsal mı, metin + değişken çipleri (imlece eklenir),
// canlı telefon önizlemesi (örnek değerlerle), karakter sayacı + SMS sayısı + Türkçe karakter bilgisi, "sadeleştir" önerisi.
// Davet/hatırlatmada {link}, devralmada {kod} yoksa kaydedilemez. Kaydedilmemiş değişiklikle kapatırken onay sorulur.
import { Select } from '../../components/Select';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { ApiError, messageTemplatesApi, type MessageTemplateBody, type MessageTemplateFull, type TemplateKind } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Drawer, Field, Switch } from '@anket/ui';
import { Note } from '../../components/formBits';
import { smsInfo } from '../../lib/sms';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { hasTurkish, required, sample, simplify, VARS } from './smsText';

const KINDS: TemplateKind[] = ['invite', 'reminder', 'takeover'];
const EMPTY: MessageTemplateBody = { name: '', kind: 'invite', channel: 'sms', text: '', corporate: true };

interface Props {
  open: boolean;
  tpl: MessageTemplateFull | null; // null = yeni
  whatsapp: boolean;
  onClose: () => void;
}

export function TemplateDrawer({ open, tpl, whatsapp, onClose }: Props) {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const area = useRef<HTMLTextAreaElement>(null);
  const [b, setB] = useState<MessageTemplateBody>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState(false);
  const start = tpl ? { name: tpl.name, kind: tpl.kind, channel: tpl.channel, text: tpl.text, corporate: tpl.corporate } : EMPTY;

  useEffect(() => { if (open) { setB(start); setErrors({}); } }, [open, tpl]);
  const dirty = JSON.stringify(b) !== JSON.stringify(start);

  const save = useMutation({
    mutationFn: () => (tpl ? messageTemplatesApi.update(tpl.id, b) : messageTemplatesApi.create(b)),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['settings', 'templates'] });
      qc.invalidateQueries({ queryKey: ['wizard'] });
      toast(t(tpl ? 'set.tpl.toast.saved' : 'set.tpl.toast.created', { name: r.name }));
      onClose();
    },
    onError: (e) => setErrors(e instanceof ApiError && e.fields ? e.fields : e instanceof ApiError && e.code === 'TEMPLATE_DEFAULT' ? { kind: 'default' } : { form: 'save' }),
  });

  const set = (p: Partial<MessageTemplateBody>) => { setB((x) => ({ ...x, ...p })); setErrors({}); };
  /** Değişkeni imlecin olduğu yere ekler, imleci arkasına taşır */
  function insert(v: string) {
    const el = area.current;
    const s = el?.selectionStart ?? b.text.length;
    const e = el?.selectionEnd ?? b.text.length;
    set({ text: b.text.slice(0, s) + v + b.text.slice(e) });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(s + v.length, s + v.length); });
  }
  const close = () => (dirty ? setAsk(true) : onClose());

  const need = required(b.kind);
  const missing = b.text.trim() !== '' && !b.text.includes(need);
  const filled = sample(b.text);
  const info = smsInfo(filled);
  const err = (k: string) => (errors[k] ? t(`set.tpl.err.${k}.${errors[k]}`) : undefined);

  return (
    <>
      <Drawer open={open} title={t(tpl ? 'set.tpl.editTitle' : 'set.tpl.newTitle')} onClose={close} closeLabel={t('set.cancel')} width={720}
        footer={<><Button variant="secondary" onClick={close} disabled={save.isPending}>{t('set.cancel')}</Button>
          <Button loading={save.isPending} disabled={!dirty || !b.name.trim() || !b.text.trim() || missing} onClick={() => save.mutate()}>{t('set.save')}</Button></>}>
        <div className="tpled">
          <div className="pform tpled__form">
            <Field label={t('set.tpl.name')} htmlFor="tp-name" error={err('name')}>
              <input id="tp-name" className="ui-input" value={b.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <div className="pform__row">
              <Field label={t('set.tpl.kind')} htmlFor="tp-kind" error={err('kind')}>
                <Select id="tp-kind" className="ui-input" value={b.kind} disabled={!!tpl?.isDefault} onChange={(e) => set({ kind: e.target.value as TemplateKind })}>
                  {KINDS.map((k) => <option key={k} value={k}>{t(`set.tpl.kindName.${k}`)}</option>)}
                </Select>
              </Field>
              <Field label={t('set.tpl.channel')} htmlFor="tp-ch" hint={whatsapp ? undefined : t('set.tpl.waOff')}>
                <Select id="tp-ch" className="ui-input" value={b.channel} onChange={(e) => set({ channel: e.target.value as 'sms' | 'whatsapp' })}>
                  <option value="sms">SMS</option>
                  <option value="whatsapp" disabled={!whatsapp}>WhatsApp</option>
                </Select>
              </Field>
            </div>
            <Switch checked={b.corporate} onChange={(v) => set({ corporate: v })} label={t('set.tpl.corporate')} hint={t('set.tpl.corporateHint')} />
            <Field label={t('set.tpl.text')} htmlFor="tp-text" error={err('text') ?? (missing ? t(`set.tpl.err.text.${b.kind === 'takeover' ? 'noCode' : 'noLink'}`) : undefined)}>
              <textarea id="tp-text" ref={area} className="ui-input tpled__text" rows={5} value={b.text} onChange={(e) => set({ text: e.target.value })} />
            </Field>
            <div className="tpled__vars" role="group" aria-label={t('set.tpl.vars')}>
              <span className="muted small">{t('set.tpl.vars')}:</span>
              {VARS[b.kind].map((v) => (
                <button key={v} type="button" className={'tpled__chip' + (v === need ? ' is-req' : '')} onClick={() => insert(v)}>
                  <Plus size={12} aria-hidden="true" />{v}
                </button>
              ))}
            </div>
            <p className="tpled__count" aria-live="polite">
              <span className="table__num">{t('set.tpl.count', { chars: info.chars, sms: info.segments })}</span>
              {/* Metinde Türkçe karakter yoksa bile ad/anket adı gibi değerler Türkçe karakter getirebilir */}
              {info.unicode && <span className="muted small">{t(hasTurkish(b.text) ? 'set.tpl.unicode' : 'set.tpl.unicodeVars')}</span>}
            </p>
            {hasTurkish(b.text) && (
              <Note tone="info">
                {t('set.tpl.simplifyNote')} <button type="button" className="link-btn" onClick={() => set({ text: simplify(b.text) })}>{t('set.tpl.simplify')}</button>
              </Note>
            )}
            {errors.form && <Note tone="error">{t('set.err.save')}</Note>}
          </div>
          <div className="tpled__phone" aria-label={t('set.tpl.preview')}>
            <div className="phone">
              <div className="phone__bar">{b.channel === 'sms' ? 'OZBAG' : 'WhatsApp'}</div>
              <div className="phone__screen">
                {filled.trim() ? <p className="phone__bubble">{filled}</p> : <p className="muted small">{t('set.tpl.previewEmpty')}</p>}
              </div>
            </div>
            <p className="muted small">{t('set.tpl.previewNote')}</p>
          </div>
        </div>
      </Drawer>
      <ConfirmDialog open={ask} title={t('set.leave.title')} text={t('set.leave.text')} okLabel={t('set.leave.ok')} danger busy={false}
        onClose={() => setAsk(false)} onOk={() => { setAsk(false); onClose(); }} />
    </>
  );
}
