// Yerleşik metin düzenleyici (çekmece): e-postada konu + gövde, SMS'te gövde. Yalnız temel değişkenler (olay alanı yok).
// Önizleme örnek değerlerle; SMS'te sayaç. Davette {link} zorunlu; tanınmayan değişken kaydı engeller.
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { ApiError, builtinMessagesApi, type BuiltinMessage } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Drawer, Field, useSirketAdi } from '@anket/ui';
import { Note } from '../../components/formBits';
import { braced, fillPlaceholders, insertAtCursor, splitError, unknownVars, usePlaceholders } from '../../lib/placeholders';
import { SAMPLE_LINK, smsInfo } from '../../lib/sms';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';

export const BUILTIN_KEY = ['settings', 'builtin-messages'] as const;

interface Props {
  item: BuiltinMessage | null; // null = kapalı
  onClose: () => void;
}

export function BuiltinDrawer({ item, onClose }: Props) {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const sirket = useSirketAdi();
  const area = useRef<HTMLTextAreaElement>(null);
  const ph = usePlaceholders();
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState(false);
  const eposta = item?.channel === 'email';
  const start = item ? (item.custom ?? item.default) : null;

  useEffect(() => {
    if (item) { setSubject(start?.subject ?? ''); setBody(start?.body ?? ''); setErrors({}); }
  }, [item]);
  const dirty = !!start && (body !== start.body || (eposta && subject !== (start.subject ?? '')));

  const save = useMutation({
    mutationFn: () => builtinMessagesApi.save(item!.channel, item!.kind, eposta ? { subject, body } : { body }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: BUILTIN_KEY }); toast(t('set.bim.toast.saved')); onClose(); },
    onError: (e) => setErrors(e instanceof ApiError && e.fields ? e.fields : { form: 'save' }),
  });

  const set = (fn: () => void) => { fn(); setErrors({}); };
  const close = () => (dirty ? setAsk(true) : onClose());
  const bilinmeyen = unknownVars(body + ' ' + (eposta ? subject : ''), ph.isKnown);
  const linkEksik = item?.kind === 'invite' && body.trim() !== '' && !body.includes('{link}');
  const fill = (s: string) => fillPlaceholders(s, ph.list, { link: SAMPLE_LINK });
  const filled = fill(body);
  const info = smsInfo(filled);
  const err = (k: 'body' | 'subject') => {
    if (!errors[k]) return undefined;
    const [kod, ad] = splitError(errors[k]);
    return t(`set.bim.err.${k}.${kod}`, { name: ad });
  };
  const bodyErr = err('body') ?? (bilinmeyen.length ? t('set.bim.err.body.unknownPlaceholder', { name: braced(bilinmeyen) }) : linkEksik ? t('set.bim.err.body.linkRequired') : undefined);
  const title = item ? t(`set.bim.name.${item.channel}.${item.kind}`) : '';

  return (
    <>
      <Drawer open={!!item} title={t('set.bim.editTitle', { name: title })} onClose={close} closeLabel={t('set.cancel')} width={720}
        footer={<><Button variant="secondary" onClick={close} disabled={save.isPending}>{t('set.cancel')}</Button>
          <Button loading={save.isPending} disabled={!dirty || !body.trim() || (eposta && !subject.trim()) || linkEksik || bilinmeyen.length > 0} onClick={() => save.mutate()}>{t('set.save')}</Button></>}>
        <div className="tpled">
          <div className="pform tpled__form">
            {eposta && (
              <Field label={t('set.bim.subject')} htmlFor="bm-sub" error={err('subject')}>
                <input id="bm-sub" className="ui-input" value={subject} maxLength={200} onChange={(e) => set(() => setSubject(e.target.value))} />
              </Field>
            )}
            <Field label={t('set.bim.body')} htmlFor="bm-body" error={bodyErr}>
              <textarea id="bm-body" ref={area} className="ui-input tpled__text" rows={eposta ? 9 : 5} maxLength={eposta ? 4000 : 1000} value={body} onChange={(e) => set(() => setBody(e.target.value))} />
            </Field>
            <div className="tpled__vars" role="group" aria-label={t('set.tpl.vars')}>
              <span className="muted small">{t('set.tpl.vars')}:</span>
              {ph.chips(false).map((v) => (
                <button key={v.token} type="button" className={'tpled__chip' + (v.token === '{link}' ? ' is-req' : '')} title={v.sample}
                  onClick={() => insertAtCursor(area.current, body, v.token, (b) => set(() => setBody(b)))}>
                  <Plus size={12} aria-hidden="true" />{v.label}
                </button>
              ))}
            </div>
            {!eposta && (
              <p className="tpled__count" aria-live="polite">
                <span className="table__num">{t('set.tpl.count', { chars: info.chars, sms: info.segments, enc: info.unicode ? 'Unicode' : 'GSM' })}</span>
              </p>
            )}
            {(body + subject).includes('{son_tarih}') && <Note tone="info">{t('set.bim.dueHint')}</Note>}
            {errors.form && <Note tone="error">{t('set.err.save')}</Note>}
          </div>
          <div className="tpled__phone" aria-label={t('set.tpl.preview')}>
            {eposta ? (
              <div className="mailprev">
                <p className="mailprev__subject">{fill(subject) || t('set.bim.subject')}</p>
                {filled.trim() ? <p className="mailprev__body">{filled}</p> : <p className="muted small">{t('set.tpl.previewEmpty')}</p>}
                <span className="mailprev__btn" aria-hidden="true">{t('set.tpl.emailButton')}</span>
              </div>
            ) : (
              <div className="phone">
                <div className="phone__bar">{sirket || 'SMS'}</div>
                <div className="phone__screen">
                  {filled.trim() ? <p className="phone__bubble">{filled}</p> : <p className="muted small">{t('set.tpl.previewEmpty')}</p>}
                </div>
              </div>
            )}
            <p className="muted small">{t('set.tpl.previewNote')}</p>
          </div>
        </div>
      </Drawer>
      <ConfirmDialog open={ask} title={t('set.leave.title')} text={t('set.leave.text')} okLabel={t('set.leave.ok')} danger busy={false}
        onClose={() => setAsk(false)} onOk={() => { setAsk(false); onClose(); }} />
    </>
  );
}
