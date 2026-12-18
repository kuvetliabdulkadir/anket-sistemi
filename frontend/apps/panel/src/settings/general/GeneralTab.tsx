// Genel sekmesi (tasarım 7.9-1): Şirket (ad, logo) · Sonuç eşiği alt sınırı (K3) · Destek iletişimi
// · Aksiyon takibi aç/kapa (24 Kasım). Kartlar aynı ayar kaydını paylaşır; her kart yalnız kendi alanlarını kaydeder.
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageUp, Trash2 } from 'lucide-react';
import { ApiError, settingsApi, type GeneralSettings } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field, OzbagAmblem, Switch, logoYenile } from '@anket/ui';
import { Note } from '../../components/formBits';
import { AdminLoadError } from '../../components/AdminLoadError';
import { SettingsCard } from '../SettingsCard';
import { useSettingForm } from '../useSettingForm';

const KEY = ['settings', 'general'] as const;
const MAX_LOGO = 2 * 1024 * 1024; // backend LOGO_EN_UZUN ile aynı sınır

function useGeneral(fields: (keyof GeneralSettings)[], onSaved?: () => void) {
  return useSettingForm<GeneralSettings>({ queryKey: KEY, load: settingsApi.general, save: kaydet, fields, onSaved });
}

/** Kaydedince üst çubuktaki logo da hemen yenilensin. */
async function kaydet(b: GeneralSettings) {
  const r = await settingsApi.saveGeneral(b);
  logoYenile();
  return r;
}

/** Logonun en uzun kenarı en çok bu kadar piksel olur; ekranlarda en büyük hâli bunun altında. */
const LOGO_KENAR = 384;

/** Şeffaf kenarın dışındaki dolu alan (alfa > 8); tamamen boşsa null */
function doluAlan(img: HTMLImageElement): { x: number; y: number; w: number; h: number } | null {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const a = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (a[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** PNG'nin şeffaf kenar boşluğunu kırpar (logo ekranda küçük kalmasın), sonra oranı koruyarak küçültür. */
function kucult(url: string): Promise<string> {
  return new Promise((ok, hata) => {
    const img = new Image();
    img.onload = () => {
      const k = doluAlan(img) ?? { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
      const oran = Math.min(1, LOGO_KENAR / Math.max(k.w, k.h));
      const kirpik = k.w !== img.naturalWidth || k.h !== img.naturalHeight;
      if (oran === 1 && !kirpik) return ok(url);
      const c = document.createElement('canvas');
      c.width = Math.round(k.w * oran);
      c.height = Math.round(k.h * oran);
      const ctx = c.getContext('2d');
      if (!ctx) return ok(url);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, k.x, k.y, k.w, k.h, 0, 0, c.width, c.height);
      ok(c.toDataURL('image/png'));
    };
    img.onerror = hata;
    img.src = url;
  });
}

/** Tek logo alanı (açık ya da koyu tema). Yalnız PNG/SVG, en çok 2 MB; data: URL olarak kaydedilir. */
function LogoField({ koyu, value, fallback, companyName, serverErr, onChange }: {
  koyu: boolean;
  value: string | null;
  /** Koyu logo boşken önizlemede gösterilecek açık logo */
  fallback?: string | null;
  companyName: string;
  serverErr: boolean;
  onChange: (v: string | null) => void;
}) {
  const { t } = useTranslation('admin');
  const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null);

  function pick(fl: File | undefined) {
    setErr(null);
    if (!fl) return;
    if (!['image/png', 'image/svg+xml'].includes(fl.type)) return setErr(t('set.gen.logoType'));
    if (fl.size > MAX_LOGO) return setErr(t('set.gen.logoSize'));
    const r = new FileReader();
    r.onload = () => {
      const url = String(r.result);
      // SVG olduğu gibi; PNG'nin şeffaf kenarı kırpılır, büyükse küçültülür
      if (fl.type === 'image/svg+xml') return onChange(url);
      void kucult(url).then(onChange, () => onChange(url));
    };
    r.readAsDataURL(fl);
  }

  const goster = value ?? fallback ?? null;
  return (
    <Field
      label={t(koyu ? 'set.gen.logoDark' : 'set.gen.logo')}
      hint={err ? undefined : t(koyu ? 'set.gen.logoDarkHint' : 'set.gen.logoHint')}
      error={err ?? (serverErr ? t('set.gen.logoSize') : undefined)}
    >
      <div className="setlogo">
        <div className={`setlogo__preview${koyu ? ' setlogo__preview--dark' : ''}${!value && goster ? ' is-fallback' : ''}`} aria-label={t('set.gen.logoPreview')}>
          {goster ? <img src={goster} alt={companyName.trim() ? t('set.gen.logoAlt', { name: companyName.trim() }) : t('set.gen.logoPreview')} /> : <OzbagAmblem label={companyName} />}
        </div>
        <div className="setlogo__acts">
          <input ref={file} type="file" accept="image/png,image/svg+xml" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          <Button variant="secondary" size="sm" icon={ImageUp} onClick={() => file.current?.click()}>{t(value ? 'set.gen.logoChange' : 'set.gen.logoUpload')}</Button>
          {value && <Button variant="ghost" size="sm" icon={Trash2} onClick={() => onChange(null)}>{t('set.gen.logoRemove')}</Button>}
        </div>
      </div>
    </Field>
  );
}

function CompanyCard() {
  const { t } = useTranslation('admin');
  const f = useGeneral(['companyName', 'logo', 'logoDark', 'language']);
  const d = f.draft;

  return (
    <SettingsCard title={t('set.gen.company')} desc={t('set.gen.companyDesc')} loading={!d} form={f}>
      {d && (
        <div className="pform">
          <Field label={t('set.gen.companyName')} htmlFor="sg-name" error={f.errors.companyName ? t('set.err.required') : undefined}>
            <input id="sg-name" className="ui-input" value={d.companyName} maxLength={80} onChange={(e) => f.set({ companyName: e.target.value })} />
          </Field>
          <LogoField koyu={false} value={d.logo} companyName={d.companyName} serverErr={!!f.errors.logo} onChange={(logo) => f.set({ logo })} />
          <LogoField koyu value={d.logoDark ?? null} fallback={d.logo} companyName={d.companyName} serverErr={!!f.errors.logoDark} onChange={(logoDark) => f.set({ logoDark })} />
          {/* Dil ve saat dilimi alanı yok: sistem yalnız Türkçe, saatler hep İstanbul */}
        </div>
      )}
    </SettingsCard>
  );
}

function ThresholdCard() {
  const { t } = useTranslation('admin');
  const f = useGeneral(['thresholdFloor']);
  const d = f.draft;
  const v = d?.thresholdFloor ?? 5;
  return (
    <SettingsCard title={t('set.gen.threshold')} desc={t('set.gen.thresholdDesc')} loading={!d} form={f}>
      {d && (
        <div className="pform">
          <Field label={t('set.gen.thresholdLabel')} htmlFor="sg-th" hint={t('set.gen.thresholdHint')} error={f.errors.thresholdFloor ? t('set.gen.thresholdRange') : undefined}>
            <div className="setnum">
              <input id="sg-th" className="ui-input" type="number" min={5} max={1000} step={1} value={v}
                onChange={(e) => f.set({ thresholdFloor: Math.round(Number(e.target.value)) })} />
              <span className="muted small">{t('set.gen.thresholdUnit')}</span>
            </div>
          </Field>
          {f.dirty && <Note>{t('set.gen.thresholdNote')}</Note>}
        </div>
      )}
    </SettingsCard>
  );
}

// Fotoğraf sorusunda anket sahibinin seçebileceği en yüksek sayı (1–10)
function PhotoCard() {
  const { t } = useTranslation('admin');
  const f = useGeneral(['photoMaxPerQuestion']);
  const d = f.draft;
  return (
    <SettingsCard title={t('set.gen.photo')} desc={t('set.gen.photoDesc')} loading={!d} form={f}>
      {d && (
        <div className="pform">
          <Field label={t('set.gen.photoLabel')} htmlFor="sg-photo" hint={t('set.gen.photoHint')} error={f.errors.photoMaxPerQuestion ? t('set.gen.photoRange') : undefined}>
            <div className="setnum">
              <input id="sg-photo" className="ui-input" type="number" min={1} max={10} step={1} value={d.photoMaxPerQuestion ?? 10}
                onChange={(e) => f.set({ photoMaxPerQuestion: Math.round(Number(e.target.value)) })} />
              <span className="muted small">{t('set.gen.photoUnit')}</span>
            </div>
          </Field>
          {f.dirty && <Note>{t('set.gen.photoNote')}</Note>}
        </div>
      )}
    </SettingsCard>
  );
}

function SupportCard() {
  const { t } = useTranslation('admin');
  const f = useGeneral(['supportContact']);
  const d = f.draft;
  return (
    <SettingsCard title={t('set.gen.support')} desc={t('set.gen.supportDesc')} loading={!d} form={f}>
      {d && (
        <Field label={t('set.gen.supportLabel')} htmlFor="sg-sup" hint={t('set.gen.supportHint')}>
          <input id="sg-sup" className="ui-input" value={d.supportContact} maxLength={120} onChange={(e) => f.set({ supportContact: e.target.value })} />
        </Field>
      )}
    </SettingsCard>
  );
}

/** Kapalıyken aksiyon izinleri düşer: menü ve rapordaki "aksiyon aç" düğmeleri gizlenir. */
function ActionsCard() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  // Kaydedince oturum (izinler) yenilensin: menü hemen değişsin
  const f = useGeneral(['actionsEnabled'], () => qc.invalidateQueries({ queryKey: ['me'] }));
  const d = f.draft;
  return (
    <SettingsCard title={t('set.gen.actions')} desc={t('set.gen.actionsDesc')} loading={!d} form={f}>
      {d && (
        <div className="pform">
          <Switch checked={d.actionsEnabled !== false} onChange={(v) => f.set({ actionsEnabled: v })} label={t('set.gen.actionsLabel')} />
          {d.actionsEnabled === false && <Note>{t('set.gen.actionsOffNote')}</Note>}
        </div>
      )}
    </SettingsCard>
  );
}

export function GeneralTab() {
  const { t } = useTranslation('admin');
  const query = useQuery({ queryKey: KEY, queryFn: settingsApi.general });
  const errorState = query.isError && (
    <AdminLoadError error={query.error} title={t('set.gen.loadError')} onRetry={query.refetch} />
  );
  if (query.isError && (!query.data || (query.error instanceof ApiError && query.error.status === 403))) {
    return errorState;
  }
  return (
    <>
      {errorState}
      <CompanyCard />
      <ThresholdCard />
      <PhotoCard />
      <SupportCard />
      <ActionsCard />
    </>
  );
}
