// "Excel ile işlem listesi yükle" (tasarım 7.9-7b): şirket sistemi bağlanana kadar olay kaynağı.
// Adımlar: olay türü (ya da dosyadaki tür sütunu) → dosya (kişi içe aktarmadaki esnek okuyucu) → sütun eşleme (başlıktan tahmin) → yükle → sonuç.
// Yüklenen satırlar olay olarak işlenir ve o olay türünü dinleyen aktif kuralların olay günlüğüne düşer.
import { Select } from '../../components/Select';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FileUp, RotateCcw } from 'lucide-react';
import { ApiError, automationsApi, eventFieldsApi, settingsApi, type EventImportResult, type EventImportRow } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { Note } from '../../components/formBits';
import { guessHeaderRow, readSheetFile, SheetError } from '../../lib/sheetReader';

type Col = Exclude<keyof EventImportRow, 'attributes'>;
const COLS: Col[] = ['phone', 'name', 'dealer', 'date', 'type'];
/** Başlıktan sütun tahmini (Türkçe harf duyarsız) */
const GUESS: Record<Col, RegExp> = { phone: /telefon|gsm|cep/, name: /ad|müşteri|musteri|isim/, dealer: /bayi|şube|sube|mağaza|magaza/, date: /tarih/, type: /işlem|islem|tür|tur|tip/ };
/** Tür sütunu tahmini diğer sütunların başlığını (ör. "İşlem tarihi") çalmasın */
const TYPE_NOT = /tarih|telefon|gsm|cep|bayi|şube|sube|mağaza|magaza|müşteri|musteri|isim/;

/** "24.10.2026", "2026-10-24" veya Excel gün sayısı → YYYY-AA-GG (anlaşılmazsa olduğu gibi; sunucu reddeder) */
function toIso(v: string): string {
  const s = v.trim();
  const tr = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (tr) return `${tr[3]}-${tr[2].padStart(2, '0')}-${tr[1].padStart(2, '0')}`;
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000).toISOString().slice(0, 10);
  return s.slice(0, 10);
}

export function EventImport() {
  const { t } = useTranslation('admin');
  const meta = useQuery({ queryKey: ['automations', 'meta'], queryFn: automationsApi.meta });
  const fields = useQuery({ queryKey: ['settings', 'event-fields'], queryFn: eventFieldsApi.list });
  const input = useRef<HTMLInputElement>(null);
  const [eventType, setEventType] = useState('');
  const [history, setHistory] = useState(false); // yalnız geçmiş olarak kaydet (K17)
  const [file, setFile] = useState<{ name: string; header: string[]; rows: string[][] } | null>(null);
  const [map, setMap] = useState<Record<Col, number>>({ phone: -1, name: -1, dealer: -1, date: -1, type: -1 });
  const [extra, setExtra] = useState<Record<string, number>>({}); // alan kodu → sütun (ek alanlar)
  const [readErr, setReadErr] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (confirmNewTypes: boolean) => settingsApi.importEvents(eventType, file!.rows.map((r) => ({
      phone: r[map.phone] ?? '', name: map.name >= 0 ? r[map.name] ?? '' : '', dealer: map.dealer >= 0 ? r[map.dealer] ?? '' : '', date: toIso(r[map.date] ?? ''),
      ...(map.type >= 0 ? { type: r[map.type] ?? '' } : {}),
      ...ekAlanlar(r),
    })), history, confirmNewTypes),
  });

  /** Eşlenen ek sütunlar → { alanKodu: değer }; hiç eşleme yoksa alan eklenmez */
  const ekAlanlar = (r: string[]) => {
    const a = Object.fromEntries(Object.entries(extra).filter(([, i]) => i >= 0).map(([k, i]) => [k, r[i] ?? '']));
    return Object.keys(a).length ? { attributes: a } : {};
  };

  async function pick(f: File | undefined) {
    setReadErr(null);
    send.reset();
    if (!f) return;
    try {
      const { sheets } = await readSheetFile(f);
      const rows = sheets[0]?.rows ?? [];
      const h = guessHeaderRow(rows);
      const header = rows[h] ?? [];
      const body = rows.slice(h + 1).filter((r) => r.some((c) => c.trim()));
      const low = header.map((x) => x.toLocaleLowerCase('tr'));
      // Önce başlığı ek alan adıyla birebir aynı sütunlar (ör. "Mağaza" alanı varsa bayi tahmini onu almasın)
      const extra = Object.fromEntries((fields.data ?? []).map((fl) => [fl.code, low.findIndex((x) => x.trim() === fl.label.toLocaleLowerCase('tr'))]));
      const alinan = (i: number) => Object.values(extra).includes(i);
      const guess = Object.fromEntries(COLS.filter((c) => c !== 'type').map((c) => [c, low.findIndex((x, i) => GUESS[c].test(x) && !alinan(i))])) as Record<Col, number>;
      guess.type = low.findIndex((x, i) => GUESS.type.test(x) && !TYPE_NOT.test(x) && !alinan(i) && !Object.values(guess).includes(i));
      setMap(guess);
      setExtra(extra);
      setFile({ name: f.name, header, rows: body });
    } catch (e) {
      setReadErr(t(`set.ev.read.${e instanceof SheetError ? e.code : 'unreadable'}`));
    }
  }
  const reset = () => { setFile(null); send.reset(); };
  // Bayi sütunu isteğe bağlı: internet satışında bayi olmayabilir.
  // Tür sütunu eşlendiyse üstteki tür seçimi yalnız türü boş satırlar için varsayılandır.
  const ready = (!!eventType || map.type >= 0) && !!file && map.phone >= 0 && map.date >= 0 && file.rows.length > 0;
  const confirmTypes = send.data && 'needsConfirm' in send.data ? send.data.newTypes : null;
  const r: EventImportResult | undefined = send.data && !('needsConfirm' in send.data) ? send.data : undefined;
  const limitErr = send.error instanceof ApiError && send.error.fields?.types === 'limit';

  if (r) {
    const reasons = r.skipped.reduce<Record<string, number>>((a, s) => ({ ...a, [s.reason]: (a[s.reason] ?? 0) + 1 }), {});
    return (
      <div className="pform">
        <Note tone={r.accepted ? 'info' : 'warn'}>{t('set.ev.result', { accepted: r.accepted, skipped: r.skipped.length })}</Note>
        {Object.entries(reasons).length > 0 && (
          <ul className="setreasons">{Object.entries(reasons).map(([k, n]) => <li key={k}>{t(`set.ev.skip.${k}`)}: <span className="table__num">{n}</span></li>)}</ul>
        )}
        {!!r.fieldIssues?.length && <Note tone="warn">{t('set.ev.fieldIssues', { count: r.fieldIssues.length })}</Note>}
        <p className="muted small">{r.matchedRules ? t('set.ev.matched', { count: r.matchedRules }) : t('set.ev.noRule')}</p>
        <div className="setbtns">
          {r.matchedRules > 0 && <Link className="ui-btn ui-btn--secondary ui-btn--md" to="/gonderimler/otomatik">{t('set.ev.toRules')}</Link>}
          <Button variant="ghost" icon={RotateCcw} onClick={reset}>{t('set.ev.again')}</Button>
        </div>
      </div>
    );
  }

  // Dosyada tanınmayan yeni işlem türleri var: onay gelene kadar sunucu hiçbir şey yazmadı.
  if (confirmTypes) {
    return (
      <div className="pform">
        <Note tone="warn">{t('set.ev.newTypes')}</Note>
        <ul className="setreasons">{confirmTypes.map((x) => <li key={x}>{x}</li>)}</ul>
        <div className="setbtns">
          <Button loading={send.isPending} onClick={() => send.mutate(true)}>{t('set.ev.confirm')}</Button>
          <Button variant="ghost" onClick={() => send.reset()}>{t('set.ev.cancel')}</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="pform">
      <Field label={map.type >= 0 ? t('set.ev.typeDefault') : t('set.ev.type')} hint={map.type >= 0 ? t('set.ev.typeDefaultHint') : undefined} htmlFor="ev-type">
        <Select id="ev-type" className="ui-input" value={eventType} onChange={(e) => setEventType(e.target.value)}>
          <option value="">{t(map.type >= 0 ? 'set.ev.noDefault' : 'set.ev.pickType')}</option>
          {meta.data?.events.map((e) => <option key={e.type} value={e.type}>{e.label}</option>)}
        </Select>
      </Field>
      <Field label={t('set.ev.file')} hint={t('set.ev.fileHint')} error={readErr ?? undefined}>
        <div className="setadd">
          <input ref={input} type="file" hidden accept=".xlsx,.csv,text/csv" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          <Button variant="secondary" icon={FileUp} onClick={() => input.current?.click()}>{t(file ? 'set.ev.change' : 'set.ev.choose')}</Button>
          {file && <span className="muted small">{t('set.ev.fileInfo', { name: file.name, count: file.rows.length })}</span>}
        </div>
      </Field>
      {file && (
        <fieldset className="pform__groups">
          <legend>{t('set.ev.mapping')}</legend>
          <div className="evmap">
            {COLS.map((c) => (
              <Field key={c} label={t(`set.ev.col.${c}`) + (c === 'name' || c === 'type' ? ` (${t('set.ev.optional')})` : '')} htmlFor={`ev-${c}`}>
                <Select id={`ev-${c}`} className="ui-input" value={map[c]} onChange={(e) => setMap({ ...map, [c]: Number(e.target.value) })}>
                  <option value={-1}>{t('set.ev.noCol')}</option>
                  {file.header.map((h, i) => <option key={i} value={i}>{h || t('set.ev.colN', { n: i + 1 })}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          {!!fields.data?.length && (
            <>
              <p className="muted small">{t('set.ev.extraCols')}</p>
              <div className="evmap">
                {fields.data.map((fl) => (
                  <Field key={fl.code} label={fl.label} htmlFor={`ev-x-${fl.code}`}>
                    <Select id={`ev-x-${fl.code}`} className="ui-input" value={extra[fl.code] ?? -1} onChange={(e) => setExtra({ ...extra, [fl.code]: Number(e.target.value) })}>
                      <option value={-1}>{t('set.ev.noCol')}</option>
                      {file.header.map((h, i) => <option key={i} value={i}>{h || t('set.ev.colN', { n: i + 1 })}</option>)}
                    </Select>
                  </Field>
                ))}
              </div>
            </>
          )}
        </fieldset>
      )}
      <label className="wz-check">
        <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} />
        <span>{t('set.ev.history')}</span>
      </label>
      <p className="muted small">{t('set.ev.historyHint')}</p>
      {send.isError && <Note tone="error">{t(limitErr ? 'set.ev.limit' : 'set.err.save')}</Note>}
      <div className="setbtns">
        <Button disabled={!ready} loading={send.isPending} onClick={() => send.mutate(false)}>{file ? t('set.ev.send', { count: file.rows.length }) : t('set.ev.sendEmpty')}</Button>
      </div>
    </div>
  );
}
