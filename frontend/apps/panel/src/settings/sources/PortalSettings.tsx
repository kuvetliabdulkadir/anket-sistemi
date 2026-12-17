// "Portal bağlantısı": otomatik aksiyonlar için kurumun portalında talep açılır, portalda kapanınca aksiyon da kapanır.
// "Sahte portal" gerçek portal belli olana kadar deneme içindir; gerçek portal için "Genel HTTP" seçilir.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, portalApi, type PortalBody } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { Select } from '../../components/Select';
import { Note } from '../../components/formBits';

const KEY = ['settings', 'portal'] as const;
// Virgülle yazılan durum listesini diziye çevirir (kırp, küçük harf, boşları at)
const durumlar = (m: string) => m.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

export function PortalSettings() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: portalApi.get });
  const [d, setD] = useState<(PortalBody & { secret: string }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [yeniAnahtar, setYeniAnahtar] = useState<string | null>(null);
  const [aksiyonNo, setAksiyonNo] = useState('');
  const [kapandi, setKapandi] = useState(false);
  const [kaydedildi, setKaydedildi] = useState(false); // başarılı kayıttan sonra "Kaydedildi" notu
  const [durumMetni, setDurumMetni] = useState<string | null>(null); // null: sunucudaki liste

  const s = q.data;
  const v = d ?? (s ? { driver: s.driver, baseUrl: s.baseUrl, createPath: s.createPath, statusPath: s.statusPath, authKind: s.authKind,
    authHeader: s.authHeader, enabled: s.enabled, pollEnabled: s.pollEnabled, secret: '' } : null);
  const durumDeger = durumMetni ?? (s?.closedStatuses ?? []).join(', ');
  const set = (p: Partial<PortalBody & { secret: string }>) => { setKaydedildi(false); if (v) setD({ ...v, ...p }); };

  const save = useMutation({
    mutationFn: (rotate: boolean) => portalApi.save({ ...v!, secret: v!.secret || undefined, closedStatuses: durumlar(durumDeger), rotateWebhookSecret: rotate }),
    onSuccess: (r) => { setErr(null); setKaydedildi(true); setD(null); setDurumMetni(null); setYeniAnahtar(r.webhookSecret); qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => {
      setKaydedildi(false);
      const f = e instanceof ApiError ? e.fields : undefined;
      setErr(t(f?.baseUrl ? 'set.prt.errUrl' : f?.statusPath ? 'set.prt.errStatus' : f?.closedStatuses ? 'set.prt.errClosed' : f?.secret || f?.authHeader ? 'set.prt.errSecret' : 'set.err.save'));
    },
  });
  const close = useMutation({
    mutationFn: () => portalApi.sandboxClose(aksiyonNo.trim()),
    onSuccess: () => { setKapandi(true); setErr(null); },
    onError: () => { setKapandi(false); setErr(t('set.prt.closeErr')); },
  });

  if (!s || !v) return null;
  const http = v.driver === 'http';
  return (
    <div className="pform">
      {err && <Note tone="error">{err}</Note>}
      {kaydedildi && <Note tone="info">{t('set.aut.saved')}</Note>}
      {yeniAnahtar && <Note tone="warn">{t('set.prt.newSecret', { secret: yeniAnahtar })}</Note>}
      <Field label={t('set.prt.driver')} htmlFor="prt-driver">
        <Select id="prt-driver" className="ui-input" value={v.driver} onChange={(e) => {
          const driver = e.target.value as PortalBody['driver'];
          // Kayıtlı anahtar yokken genel HTTP'ye geçişte boş Bearer ile 422 almasın: varsayılan "Yok"
          set({ driver, ...(driver === 'http' && !s.secretSet && !v.secret ? { authKind: 'none' as const } : {}) });
        }}>
          <option value="sandbox">{t('set.prt.sandbox')}</option>
          <option value="http">{t('set.prt.http')}</option>
        </Select>
      </Field>
      {http && (
        <>
          <Field label={t('set.prt.baseUrl')} hint={t('set.prt.baseUrlHint')} htmlFor="prt-url"><input id="prt-url" className="ui-input" value={v.baseUrl ?? ''} onChange={(e) => set({ baseUrl: e.target.value || null })} /></Field>
          <div className="evmap">
            <Field label={t('set.prt.createPath')} htmlFor="prt-cp"><input id="prt-cp" className="ui-input" value={v.createPath} onChange={(e) => set({ createPath: e.target.value })} /></Field>
            <Field label={t('set.prt.statusPath')} hint={t('set.prt.statusPathHint')} htmlFor="prt-sp"><input id="prt-sp" className="ui-input" value={v.statusPath} onChange={(e) => set({ statusPath: e.target.value })} /></Field>
          </div>
          <Field label={t('set.prt.authKind')} htmlFor="prt-auth">
            <Select id="prt-auth" className="ui-input" value={v.authKind} onChange={(e) => set({ authKind: e.target.value as PortalBody['authKind'] })}>
              <option value="none">{t('set.prt.auth.none')}</option>
              <option value="bearer">{t('set.prt.auth.bearer')}</option>
              <option value="header">{t('set.prt.auth.header')}</option>
            </Select>
          </Field>
          {v.authKind === 'header' && <Field label={t('set.prt.authHeader')} htmlFor="prt-ah"><input id="prt-ah" className="ui-input" value={v.authHeader ?? ''} onChange={(e) => set({ authHeader: e.target.value || null })} /></Field>}
          {v.authKind !== 'none' && (
            <Field label={t('set.prt.secret')} hint={s.secretSet ? t('set.prt.secretSet', { last4: s.secretLast4 ?? '••••' }) : undefined} htmlFor="prt-sec">
              <input id="prt-sec" className="ui-input" type="password" autoComplete="new-password" value={v.secret} onChange={(e) => set({ secret: e.target.value })} />
            </Field>
          )}
        </>
      )}
      <Field label={t('set.prt.closedStatuses')} hint={t('set.prt.closedStatusesHint')} htmlFor="prt-cs"><input id="prt-cs" className="ui-input" value={durumDeger} onChange={(e) => { setDurumMetni(e.target.value); setKaydedildi(false); }} /></Field>
      <label className="wz-check"><input type="checkbox" checked={v.pollEnabled} onChange={(e) => set({ pollEnabled: e.target.checked })} /><span>{t('set.prt.poll')}</span></label>
      <label className="wz-check"><input type="checkbox" checked={v.enabled} onChange={(e) => set({ enabled: e.target.checked })} /><span>{t('set.prt.enabled')}</span></label>
      {s.webhookUrl && <p className="muted small">{t('set.prt.webhook', { url: s.webhookUrl, last4: s.webhookLast4 ?? '••••' })}</p>}
      {s.configured && !s.webhookUrl && <p className="muted small">{t('set.prt.webhookNoUrl')}</p>}
      <div className="setbtns">
        <Button loading={save.isPending} onClick={() => save.mutate(false)}>{t('set.prt.save')}</Button>
        {s.webhookSecretSet && <Button variant="ghost" loading={save.isPending} onClick={() => save.mutate(true)}>{t('set.prt.rotate')}</Button>}
      </div>
      {s.configured && s.driver === 'sandbox' && v.driver === 'sandbox' && (
        <fieldset className="pform__groups">
          <legend>{t('set.prt.simTitle')}</legend>
          <p className="muted small">{t('set.prt.simHint')}</p>
          <div className="setadd">
            <input className="ui-input" aria-label={t('set.prt.actionNo')} placeholder={t('set.prt.actionNo')} inputMode="numeric" value={aksiyonNo} onChange={(e) => { setAksiyonNo(e.target.value); setKapandi(false); }} />
            <Button variant="secondary" disabled={!/^\d+$/.test(aksiyonNo.trim())} loading={close.isPending} onClick={() => close.mutate()}>{t('set.prt.simClose')}</Button>
          </div>
          {kapandi && <Note tone="info">{t('set.prt.closed')}</Note>}
        </fieldset>
      )}
    </div>
  );
}
