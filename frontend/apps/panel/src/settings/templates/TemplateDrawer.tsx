// Mesaj şablonu düzenleyici (çekmece, tasarım 7.9-4): ad, tür, kanal, kurumsal mı, metin + değişken çipleri (imlece eklenir),
// canlı telefon önizlemesi (örnek değerlerle), karakter sayacı + SMS sayısı + Türkçe karakter bilgisi, "sadeleştir" önerisi.
// Davet/hatırlatmada {link}, devralmada {kod} yoksa kaydedilemez. Kaydedilmemiş değişiklikle kapatırken onay sorulur.
// WhatsApp (5.11c): Meta'daki şablon adı + dil girilir; onay durumu Meta'dan okunur ("Yenile"), elle seçilmez.
// WhatsApp'ta metin önizleme içindir (asıl metin Meta'da); SMS sayacı ve sadeleştirme gösterilmez.
// E-posta (çok kanallı 5. adım): konu + gövde; devralma türü yok; altına "Anketi aç" düğmesi ve abonelikten
// çık bağlantısı gönderimde kendiliğinden eklenir.
import { Select } from '../../components/Select';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw } from 'lucide-react';
import { ApiError, messageTemplatesApi, type MessageTemplateBody, type MessageTemplateFull, type TemplateChannel, type TemplateKind } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Badge, Button, Drawer, Field, Switch, useSirketAdi } from '@anket/ui';
import { Note } from '../../components/formBits';
import { insertAtCursor, braced, splitError, unknownVars, usePlaceholders } from '../../lib/placeholders';
import { smsInfo } from '../../lib/sms';
import { ConfirmDialog } from '../../surveys/list/ActionDialogs';
import { useToast } from '../../toast';
import { hasTurkish, required, sample, simplify, TAKEOVER_VARS } from './smsText';

const KINDS: TemplateKind[] = ['invite', 'reminder', 'takeover'];
const EMPTY: MessageTemplateBody = { name: '', kind: 'invite', channel: 'sms', text: '', corporate: true, waTemplateName: '', waLang: 'tr', subject: '' };
const ONAY_TONU = { approved: 'success', pending: 'warning', rejected: 'error', not_found: 'warning' } as const;

/** Gönderilecek gövde: her kanal yalnız kendi alanlarını gönderir */
const govde = (b: MessageTemplateBody): MessageTemplateBody => {
  const { waTemplateName, waLang, subject, ...ortak } = b;
  if (b.channel === 'whatsapp') return { ...ortak, waTemplateName, waLang };
  if (b.channel === 'email') return { ...ortak, subject };
  return ortak;
};

interface Props {
  open: boolean;
  tpl: MessageTemplateFull | null; // null = yeni
  /** Ayarlar'da WhatsApp açık mı; null = bilinmiyor (yalnız süper admin okuyabilir) */
  whatsapp: boolean | null;
  onClose: () => void;
}

export function TemplateDrawer({ open, tpl, whatsapp, onClose }: Props) {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const sirket = useSirketAdi(); // SMS önizlemede gönderen satırı
  const area = useRef<HTMLTextAreaElement>(null);
  const ph = usePlaceholders();
  const [b, setB] = useState<MessageTemplateBody>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState(false);
  const start: MessageTemplateBody = tpl
    ? { name: tpl.name, kind: tpl.kind, channel: tpl.channel, text: tpl.text, corporate: tpl.corporate, waTemplateName: tpl.waTemplateName ?? '', waLang: tpl.waLang ?? 'tr', subject: tpl.subject ?? '' }
    : EMPTY;
  // Onay durumu: kayıttaki ya da "Yenile" sonrası gelen
  const [onay, setOnay] = useState<MessageTemplateFull['waApproval']>(null);

  useEffect(() => { if (open) { setB(start); setErrors({}); setOnay(tpl?.waApproval ?? null); } }, [open, tpl]);
  const dirty = JSON.stringify(b) !== JSON.stringify(start);

  const save = useMutation({
    mutationFn: () => (tpl ? messageTemplatesApi.update(tpl.id, govde(b)) : messageTemplatesApi.create(govde(b))),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['settings', 'templates'] });
      qc.invalidateQueries({ queryKey: ['wizard'] });
      toast(t(tpl ? 'set.tpl.toast.saved' : 'set.tpl.toast.created', { name: r.name }));
      onClose();
    },
    onError: (e) => setErrors(e instanceof ApiError && e.fields ? e.fields : e instanceof ApiError && e.code === 'TEMPLATE_DEFAULT' ? { kind: 'default' } : { form: 'save' }),
  });

  const yenile = useMutation({
    mutationFn: () => messageTemplatesApi.waStatus(tpl!.id),
    onSuccess: (r) => { setOnay(r.waApproval ?? null); qc.invalidateQueries({ queryKey: ['settings', 'templates'] }); },
  });

  const set = (p: Partial<MessageTemplateBody>) => { setB((x) => ({ ...x, ...p })); setErrors({}); };
  const insert = (v: string) => insertAtCursor(area.current, b.text, v, (text) => set({ text }));
  const close = () => (dirty ? setAsk(true) : onClose());

  const need = required(b.kind);
  const missing = b.text.trim() !== '' && !b.text.includes(need);
  const takeover = b.kind === 'takeover';
  const chips = takeover ? TAKEOVER_VARS : ph.chips(true).sort((x, y) => Number(y.token === need) - Number(x.token === need));
  // Tanınmayan değişken kaydı engeller (sunucu da 422 döner)
  const bilinmeyen = unknownVars(b.text + ' ' + (b.channel === 'email' ? b.subject ?? '' : ''), (k) => (takeover ? k === 'kod' || k === 'anket_adi' : ph.isKnown(k)));
  const filled = sample(b.text, b.kind, ph.list);
  const info = smsInfo(filled);
  const wa = b.channel === 'whatsapp';
  const eposta = b.channel === 'email';
  const waEksik = wa && !b.waTemplateName?.trim();
  const konuEksik = eposta && !b.subject?.trim();
  const err = (k: string) => {
    if (!errors[k]) return undefined;
    const [kod, ad] = splitError(errors[k]);
    return t(`set.tpl.err.${k}.${kod}`, { name: ad });
  };

  return (
    <>
      <Drawer open={open} title={t(tpl ? 'set.tpl.editTitle' : 'set.tpl.newTitle')} onClose={close} closeLabel={t('set.cancel')} width={720}
        footer={<><Button variant="secondary" onClick={close} disabled={save.isPending}>{t('set.cancel')}</Button>
          <Button loading={save.isPending} disabled={!dirty || !b.name.trim() || !b.text.trim() || missing || bilinmeyen.length > 0 || waEksik || konuEksik} onClick={() => save.mutate()}>{t('set.save')}</Button></>}>
        <div className="tpled">
          <div className="pform tpled__form">
            <Field label={t('set.tpl.name')} htmlFor="tp-name" error={err('name')}>
              <input id="tp-name" className="ui-input" value={b.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <div className="pform__row">
              <Field label={t('set.tpl.kind')} htmlFor="tp-kind" error={err('kind')}>
                <Select id="tp-kind" className="ui-input" value={b.kind} disabled={!!tpl?.isDefault} onChange={(e) => set({ kind: e.target.value as TemplateKind })}>
                  {KINDS.filter((k) => !(eposta && k === 'takeover')).map((k) => <option key={k} value={k}>{t(`set.tpl.kindName.${k}`)}</option>)}
                </Select>
              </Field>
              {/* WhatsApp her zaman seçilebilir (kapalıyken gönderimde SMS'e düşülür); kapalı olduğu biliniyorsa not */}
              <Field label={t('set.tpl.channel')} htmlFor="tp-ch" hint={wa && whatsapp === false ? t('set.tpl.waOff') : undefined}>
                <Select id="tp-ch" className="ui-input" value={b.channel}
                  onChange={(e) => {
                    const channel = e.target.value as TemplateChannel;
                    // Devralma kodu e-postayla gitmez: türü davete çek
                    set({ channel, ...(channel === 'email' && b.kind === 'takeover' ? { kind: 'invite' as const } : {}) });
                  }}>
                  <option value="sms">SMS</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">{t('set.tpl.email')}</option>
                </Select>
              </Field>
            </div>
            {wa && (
              <>
                <div className="pform__row">
                  <Field label={t('set.tpl.waName')} htmlFor="tp-wan" hint={t('set.tpl.waNameHint')} error={err('waTemplateName')}>
                    <input id="tp-wan" className="ui-input table__num" value={b.waTemplateName ?? ''} maxLength={512} autoComplete="off"
                      onChange={(e) => set({ waTemplateName: e.target.value.toLowerCase().replace(/\s+/g, '_') })} />
                  </Field>
                  <Field label={t('set.tpl.waLang')} htmlFor="tp-wal" hint={t('set.tpl.waLangHint')} error={err('waLang')}>
                    <input id="tp-wal" className="ui-input table__num" value={b.waLang ?? ''} maxLength={10} placeholder="tr" autoComplete="off"
                      onChange={(e) => set({ waLang: e.target.value.trim() })} />
                  </Field>
                </div>
                {tpl && tpl.channel === 'whatsapp' && (
                  <div className="tpled__wa" aria-live="polite">
                    <span className="muted small">{t('set.tpl.waApproval')}:</span>
                    <Badge tone={ONAY_TONU[onay ?? 'pending']}>{t(`set.tpl.waState.${onay ?? 'pending'}`)}</Badge>
                    <Button variant="ghost" size="sm" icon={RefreshCw} loading={yenile.isPending} onClick={() => yenile.mutate()}>{t('set.tpl.waRefresh')}</Button>
                  </div>
                )}
                <Note tone="info">{t('set.tpl.waNote')}</Note>
              </>
            )}
            {eposta && (
              <>
                <Field label={t('set.tpl.subject')} htmlFor="tp-sub" hint={t('set.tpl.subjectHint')} error={err('subject')}>
                  <input id="tp-sub" className="ui-input" value={b.subject ?? ''} maxLength={200} onChange={(e) => set({ subject: e.target.value })} />
                </Field>
                <Note tone="info">{t('set.tpl.emailNote')}</Note>
              </>
            )}
            <Switch checked={b.corporate} onChange={(v) => set({ corporate: v })} label={t('set.tpl.corporate')} hint={t('set.tpl.corporateHint')} />
            <Field label={t('set.tpl.text')} htmlFor="tp-text" error={err('text') ?? (bilinmeyen.length ? t('set.tpl.err.text.unknownPlaceholder', { name: braced(bilinmeyen) }) : missing ? t(`set.tpl.err.text.${b.kind === 'takeover' ? 'noCode' : 'noLink'}`) : undefined)}>
              <textarea id="tp-text" ref={area} className="ui-input tpled__text" rows={eposta ? 9 : 5} maxLength={eposta ? 4000 : 1000} value={b.text} onChange={(e) => set({ text: e.target.value })} />
            </Field>
            <div className="tpled__vars" role="group" aria-label={t('set.tpl.vars')}>
              <span className="muted small">{t('set.tpl.vars')}:</span>
              {chips.map((v) => (
                <button key={v.token} type="button" className={'tpled__chip' + (v.token === need ? ' is-req' : '')} title={v.sample} onClick={() => insert(v.token)}>
                  <Plus size={12} aria-hidden="true" />{v.label}
                </button>
              ))}
            </div>
            {!wa && !eposta && <p className="tpled__count" aria-live="polite">
              <span className="table__num">{t('set.tpl.count', { chars: info.chars, sms: info.segments, enc: info.unicode ? 'Unicode' : 'GSM' })}</span>
              {/* Metinde Türkçe karakter yoksa bile ad/anket adı gibi değerler Türkçe karakter getirebilir */}
              {info.unicode && <span className="muted small">{t(hasTurkish(b.text) ? 'set.tpl.unicode' : 'set.tpl.unicodeVars')}</span>}
            </p>}
            {!wa && !eposta && hasTurkish(b.text) && (
              <Note tone="info">
                {t('set.tpl.simplifyNote')} <button type="button" className="link-btn" onClick={() => set({ text: simplify(b.text) })}>{t('set.tpl.simplify')}</button>
              </Note>
            )}
            {errors.form && <Note tone="error">{t('set.err.save')}</Note>}
          </div>
          <div className="tpled__phone" aria-label={t('set.tpl.preview')}>
            {eposta ? (
              <div className="mailprev">
                <p className="mailprev__subject">{sample(b.subject ?? '', b.kind, ph.list) || t('set.tpl.subject')}</p>
                {filled.trim() ? <p className="mailprev__body">{filled}</p> : <p className="muted small">{t('set.tpl.previewEmpty')}</p>}
                <span className="mailprev__btn" aria-hidden="true">{t('set.tpl.emailButton')}</span>
              </div>
            ) : (
            <div className="phone">
              <div className="phone__bar">{b.channel === 'sms' ? sirket || 'SMS' : 'WhatsApp'}</div>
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
