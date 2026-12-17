// "Excel ile işlem listesi yükle" (tasarım 7.9-7b): şirket sistemi bağlanana kadar olay kaynağı.
// Önce dosya okunur, tür sütunu yoksa kullanıcıdan tür istenir.
// Yüklenen satırlar olay olarak işlenir ve o olay türünü dinleyen aktif kuralların olay günlüğüne düşer.
import { Select } from '../../components/Select';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, RotateCcw } from 'lucide-react';
import { ApiError, automationsApi, eventFieldsApi, settingsApi, unitsApi, type DealerChoices, type EventImportResult, type EventImportRow } from '@anket/api';
import { useTranslation } from '@anket/i18n';
import { Button, Field } from '@anket/ui';
import { Note } from '../../components/formBits';
import { UnitSelect } from '../../components/UnitSelect';
import { guessHeaderRow, readSheetFile, SheetError } from '../../lib/sheetReader';
import { downloadXlsx } from '../../lib/xlsx';

type Col = Exclude<keyof EventImportRow, 'attributes'>;
const COLS: Col[] = ['phone', 'name', 'dealer', 'date', 'type'];
/** Başlıktan sütun tahmini (Türkçe harf duyarsız) */
const GUESS: Record<Col, RegExp> = {
  phone: /telefon|gsm|cep|phone|mobile/,
  name: /^(?:(?:müşteri|musteri|kişi|kisi) ?)?(?:adi?|isim|ad soyad|adsoyad|adi soyadi|name)$|^(müşteri|musteri)$/,
  dealer: /bayi|dealer/,
  date: /tarih|^date$/,
  type: /^(?:(?:işlem|islem|olay|event) ?)?(?:türü?|turu?|tipi?|type)$|^(?:işlem|islem|olay)$/,
};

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
  const qc = useQueryClient();
  const [reading, setReading] = useState(false);
  const meta = useQuery({ queryKey: ['automations', 'meta'], queryFn: automationsApi.meta });
  const fields = useQuery({ queryKey: ['settings', 'event-fields'], queryFn: eventFieldsApi.list });
  const input = useRef<HTMLInputElement>(null);
  const [eventType, setEventType] = useState('');
  const [history, setHistory] = useState(false); // yalnız geçmiş olarak kaydet (K17)
  const [file, setFile] = useState<{ name: string; header: string[]; rows: string[][] } | null>(null);
  const [map, setMap] = useState<Record<Col, number>>({ phone: -1, name: -1, dealer: -1, date: -1, type: -1 });
  const [extra, setExtra] = useState<Record<string, number>>({}); // alan kodu → sütun (ek alanlar)
  const [readErr, setReadErr] = useState<string | null>(null);
  // Bulunamayan bayiler: ad → mevcut bayi kimliği | 'new' | 'skip' (seçilmeyen satır öneriye ya da 'new'e düşer)
  const tree = useQuery({ queryKey: ['units', 'tree'], queryFn: () => unitsApi.tree() });
  const [dealerDec, setDealerDec] = useState<Record<string, string>>({});
  const [dealerParent, setDealerParent] = useState('');
  const [dealerType, setDealerType] = useState('');
  const send = useMutation({
    mutationFn: ({ dealers }: { dealers?: DealerChoices }) => settingsApi.importEvents(needsType ? eventType : undefined, file!.rows.map((r) => ({
      phone: r[map.phone] ?? '', name: map.name >= 0 ? r[map.name] ?? '' : '', dealer: map.dealer >= 0 ? r[map.dealer] ?? '' : '', date: toIso(r[map.date] ?? ''),
      ...(map.type >= 0 ? { type: r[map.type] ?? '' } : {}),
      ...ekAlanlar(r),
    })), history, true, dealers),
    onSuccess: (result) => {
      if ('needsConfirm' in result) return;
      for (const queryKey of [['settings', 'event-types'], ['settings', 'event-overview'], ['settings', 'event-fields'], ['automations'], ['units', 'tree']]) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });

  /** Eşlenen ek sütunlar → { alanKodu: değer }; hiç eşleme yoksa alan eklenmez */
  const [excluded, setExcluded] = useState<number[]>([]);
  const unmatched = (file?.header ?? []).map((label, i) => ({ label: label.trim(), i }))
    .filter(({ label, i }) => label && !Object.values(map).includes(i) && !Object.values(extra).includes(i));
  const ekAlanlar = (r: string[]) => {
    const a = Object.fromEntries([
      ...unmatched.filter(x => !excluded.includes(x.i)).map(x => [x.label, r[x.i] ?? '']),
      ...Object.entries(extra).filter(([, i]) => i >= 0).map(([k, i]) => [k, r[i] ?? '']),
    ]);
    return Object.keys(a).length ? { attributes: a } : {};
  };

  async function pick(f: File | undefined) {
    setReadErr(null);
    send.reset();
    if (!f) return;
    setExcluded([]);
    setReading(true);
    setFile(null);
    setEventType('');
    setDealerDec({});
    try {
      const { sheets } = await readSheetFile(f);
      const rows = sheets[0]?.rows ?? [];
      const h = guessHeaderRow(rows);
      const header = rows[h] ?? [];
      const body = rows.slice(h + 1).filter((r) => r.some((c) => c.trim()));
      const normalize = (x: string) => x.trim().toLocaleLowerCase('tr').replaceAll('ı', 'i').replace(/[_ -]+/g, ' ');
      const low = header.map(normalize);
      // Önce başlığı ek alan adıyla birebir aynı sütunlar (ör. "Mağaza" alanı varsa bayi tahmini onu almasın)
      const extra = Object.fromEntries((fields.data ?? []).map((fl) => [fl.code, low.findIndex((x) => x === normalize(fl.label) || x === normalize(fl.code))]));
      const used = new Set(Object.values(extra));
      const guess = {} as Record<Col, number>;
      for (const col of COLS) {
        guess[col] = low.findIndex((x, i) => GUESS[col].test(x) && !used.has(i));
        used.add(guess[col]);
      }
      setMap(guess);
      setExtra(extra);
      setFile({ name: f.name, header, rows: body });
    } catch (e) {
      setReadErr(t(`set.ev.read.${e instanceof SheetError ? e.code : 'unreadable'}`));
    } finally {
      setReading(false);
    }
  }
  const reset = () => { setFile(null); send.reset(); setDealerDec({}); };
  // Bayi sütunu isteğe bağlı: internet satışında bayi olmayabilir.
  // Tür sütunu eşlendiyse üstteki tür seçimi yalnız türü boş satırlar için varsayılandır.
  const needsType = map.type < 0 || file?.rows.some((row) => !row[map.type]?.trim());
  const ready = !!file && map.phone >= 0 && map.date >= 0 && file.rows.length > 0 && (!!eventType || map.type >= 0);
  const confirm = send.data && 'needsConfirm' in send.data ? send.data : null;
  const r: EventImportResult | undefined = send.data && !('needsConfirm' in send.data) ? send.data : undefined;
  const limitErr = send.error instanceof ApiError && send.error.fields?.types === 'limit';
  const dealerErr = send.error instanceof ApiError && !!(send.error.fields?.dealerParent || send.error.fields?.dealerType);
  const dealerTypes = (tree.data?.types ?? []).filter((x) => x.dealerLike);
  const existingDealers = (tree.data?.units ?? []).filter((u) => u.active && dealerTypes.some((x) => x.id === u.typeId));

  /** Atlanan satırlar: satır no, sebep ve dosyadaki ham satır (kullanıcı düzeltip yeniden yükler) */
  const downloadSkipped = (res: EventImportResult) =>
    downloadXlsx('atlanan-satirlar', [
      [t('set.ev.dlRow'), t('set.ev.dlReason'), ...(file?.header ?? [])],
      ...res.skipped.map((s) => [s.row, t(`set.ev.skip.${s.reason}`), ...(file?.rows[s.row - 2] ?? [])]),
    ]);

  if (r) {
    const reasons = r.skipped.reduce<Record<string, number>>((a, s) => ({ ...a, [s.reason]: (a[s.reason] ?? 0) + 1 }), {});
    return (
      <div className="pform">
        <Note tone={r.accepted ? 'info' : 'warn'}>{t('set.ev.result', { accepted: r.accepted, skipped: r.skipped.length })}</Note>
        {!!r.newDealers && <p className="muted small">{t('set.ev.newDealersDone', { count: r.newDealers })}</p>}
        {Object.entries(reasons).length > 0 && (
          <ul className="setreasons">{Object.entries(reasons).map(([k, n]) => <li key={k}>{t(`set.ev.skip.${k}`)}: <span className="table__num">{n}</span></li>)}</ul>
        )}
        {r.skipped.length > 0 && (
          <div className="setbtns">
            <Button variant="secondary" icon={Download} onClick={() => downloadSkipped(r)}>{t('set.ev.downloadSkipped')}</Button>
          </div>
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

  // Dosyada tanınmayan yeni işlem türü ya da bayi var: onay gelene kadar sunucu hiçbir şey yazmadı.
  if (confirm) {
    const unknown = confirm.unknownDealers ?? [];
    const choice = (d: (typeof unknown)[number]) => dealerDec[d.name] ?? d.suggestion?.id ?? 'new';
    const wantsNew = unknown.some((d) => choice(d) === 'new');
    const typeId = dealerType || dealerTypes[0]?.id || '';
    const blocked = wantsNew && (!dealerParent || !typeId);
    const go = () =>
      send.mutate({
        dealers: unknown.length
          ? { decisions: Object.fromEntries(unknown.map((d) => [d.name, choice(d)])), ...(wantsNew ? { parentId: dealerParent, typeId } : {}) }
          : undefined,
      });
    return (
      <div className="pform">
        {confirm.newTypes.length > 0 && (
          <>
            <Note tone="warn">{t('set.ev.newTypes')}</Note>
            <ul className="setreasons">{confirm.newTypes.map((x) => <li key={x}>{x}</li>)}</ul>
          </>
        )}
        {unknown.length > 0 && (
          <>
            <Note tone="warn">{t('set.ev.newDealers')}</Note>
            <table className="table">
              <thead><tr><th>{t('set.ev.dlDealer')}</th><th className="table__num">{t('set.ev.dlRows')}</th><th>{t('set.ev.dlAction')}</th></tr></thead>
              <tbody>
                {unknown.map((d) => (
                  <tr key={d.name}>
                    <td>{d.name}</td>
                    <td className="table__num">{d.rows}</td>
                    <td>
                      <Select searchable className="ui-input" aria-label={t('set.ev.dlAction')} value={choice(d)} onChange={(e) => setDealerDec({ ...dealerDec, [d.name]: e.target.value })}>
                        {d.suggestion && <option value={d.suggestion.id}>{t('set.ev.dlSuggest', { name: d.suggestion.name })}</option>}
                        <option value="new">{t('set.ev.dlNew')}</option>
                        <option value="skip">{t('set.ev.dlSkip')}</option>
                        <optgroup label={t('set.ev.dlExisting')}>
                          {existingDealers.filter((u) => u.id !== d.suggestion?.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                        </optgroup>
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {wantsNew && (
              <div className="evmap">
                <Field label={t('set.ev.dlParent')} htmlFor="ev-dl-parent">
                  <UnitSelect id="ev-dl-parent" units={tree.data?.units ?? []} value={dealerParent} empty={t('set.ev.dlPick')} only={(u) => u.active} onChange={setDealerParent} />
                </Field>
                <Field label={t('set.ev.dlType')} htmlFor="ev-dl-type">
                  <Select id="ev-dl-type" className="ui-input" value={typeId} onChange={(e) => setDealerType(e.target.value)}>
                    {dealerTypes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </Select>
                </Field>
              </div>
            )}
            {wantsNew && !dealerTypes.length && <Note tone="error">{t('set.ev.dlNoType')}</Note>}
          </>
        )}
        <div className="setbtns">
          <Button loading={send.isPending} disabled={blocked} onClick={go}>{t('set.ev.confirm')}</Button>
          <Button variant="ghost" onClick={() => send.reset()}>{t('set.ev.cancel')}</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="pform">
      <Field label={t('set.ev.file')} hint={t('set.ev.fileHint')} error={readErr ?? undefined}>
        <div className="setadd">
          <input ref={input} type="file" hidden accept=".xlsx,.csv,text/csv" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          <Button variant="secondary" loading={reading || fields.isPending} disabled={send.isPending} icon={FileUp} onClick={() => input.current?.click()}>{t(file ? 'set.ev.change' : 'set.ev.choose')}</Button>
          {file && <span className="muted small">{t('set.ev.fileInfo', { name: file.name, count: file.rows.length })}</span>}
        </div>
      </Field>
      {file && (
        <>
          {!file.rows.length ? <Note tone="warn">{t('set.ev.emptyRows')}</Note> : (
            <>
              {map.phone < 0 || map.date < 0 ? <Note tone="warn">{t('set.ev.missing')}</Note>
                : map.type < 0 && !eventType && <Note tone="info">{t('set.ev.missingType')}</Note>}
              {needsType && (
                <Field label={map.type >= 0 ? t('set.ev.typeDefault') : t('set.ev.type')} hint={map.type >= 0 ? t('set.ev.typeDefaultHint') : undefined} htmlFor="ev-default-type">
                  <Select id="ev-default-type" className="ui-input" value={eventType} onChange={(e) => setEventType(e.target.value)}>
                    <option value="">{t(map.type >= 0 ? 'set.ev.noDefault' : 'set.ev.pickType')}</option>
                    {meta.data?.events.map((e) => <option key={e.type} value={e.type}>{e.label}</option>)}
                  </Select>
                </Field>
              )}
              <details key={file.name} open={map.phone < 0 || map.date < 0 || undefined}>
                <summary>{t('set.ev.mapping')} · {COLS.filter((c) => map[c] >= 0).map((c) => t(`set.ev.col.${c}`) + ' → ' + file.header[map[c]]).join(' · ')}</summary>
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
              </details>
              {unmatched.length > 0 && <fieldset className="pform__groups">
                <legend>Otomatik algılanan ek alanlar</legend>
                <p className="muted small">Seçili sütunlar kaydedilir. Hassas bilgi içerenleri kaldırın.</p>
                {unmatched.map(({ label, i }) => <label className="wz-check" key={i}>
                  <input type="checkbox" checked={!excluded.includes(i)} onChange={e => setExcluded(e.target.checked ? excluded.filter(x => x !== i) : [...excluded, i])} />
                  {label}
                </label>)}
              </fieldset>}
              <label className="wz-check">
                <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} />
                <span>{t('set.ev.history')}</span>
              </label>
              <p className="muted small">{t(history ? 'set.ev.historyHint' : 'set.ev.live')}</p>
              {send.isError && <Note tone="error">{t(limitErr ? 'set.ev.limit' : dealerErr ? 'set.ev.dlMissing' : 'set.err.save')}</Note>}
              <div className="setbtns">
                <Button disabled={!ready} loading={send.isPending} onClick={() => { setDealerDec({}); send.mutate({}); }}>{t('set.ev.send', { count: file.rows.length })}</Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
