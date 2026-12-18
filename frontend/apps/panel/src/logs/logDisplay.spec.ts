import { expect, it } from 'vitest';
import type { AuditDetail } from '@anket/api';
import { initI18n } from '@anket/i18n';
import { importSummary, logMeta, logTarget } from './logDisplay';

const t = initI18n().getFixedT('tr', 'admin');
const record: AuditDetail = {
  id: '1', at: '2026-12-18T05:24:00Z', userId: '1', userName: 'Yönetici',
  action: 'person.import', category: 'people', result: 'ok', hasDiff: false, target: 'import_batch#1457',
  meta: { mode: 'upsert', added: '0', updated: '0', unchanged: '125', skipped: '0', deactivated: '0' },
};

it('aynı kalan kayıtlar atlananlarla karıştırılmaz', () => {
  expect(logTarget(record.target, t)).toBe('Aktarım no. 1457');
  expect(importSummary(record, t)).toBe('125 kişinin bilgileri zaten günceldi. Hiçbir kayıt değişmedi.');
  expect(logMeta(record, t).map(x => x.label)).toEqual([
    'İşlem yöntemi', 'Eklenen', 'Güncellenen', 'Bilgileri aynı kalan', 'Atlanan satır', 'Pasife alınan',
  ]);
  expect(logMeta(record, t)[0].value).toBe('Yeni kişileri ekle, değişen bilgileri güncelle');
});

it('kaynak ve karma sonuç açıklanır, eksik veya reddedilen kayda sonuç uydurulmaz', () => {
  const mixed = { ...record, meta: { ...record.meta, source: 'integration', added: '3', skipped: '2' } };
  expect(importSummary(mixed, t)).toBe('3 kişi eklendi · 125 kişinin bilgileri aynı kaldı · 2 satır atlandı');
  expect(logMeta(mixed, t).some(x => x.value === 'Entegrasyon')).toBe(true);
  expect(importSummary({ ...record, meta: {} }, t)).toBe('');
  expect(importSummary({ ...record, result: 'denied' }, t)).toBe('');
});

it.each([
  ['person#162', 'Kişi no. 162'],
  ['importBatch#1458', 'Aktarım no. 1458'],
  ['wave#22', 'Gönderim no. 22'],
  ['survey#22', 'Anket no. 22'],
  ['setting#actions.auto', 'Ayar · actions.auto'],
  ['person#9007199254740993', 'Kişi no. 9007199254740993'],
  ['Özel anket #3', 'Özel anket #3'],
  ['unknown#7', 'unknown#7'],
  ['', '—'],
])('ilgili kayıt %s anlaşılır biçimde gösterilir', (raw, expected) => {
  expect(logTarget(raw, t)).toBe(expected);
});

it('aktarım kaydında kategoriyi, işlem listesini ve gerçek işlem adını ayırır', () => {
  expect(logTarget('event', t)).toBe('İşlem listesi');
  expect(logTarget('event#25', t)).toBe('İşlem no. 25');
  const meta = { event: 'Döviz Satış', accepted: '125', newDealers: '1', skipped: '0', history: 'true' };
  const fields = logMeta({ ...record, action: 'event.import', meta }, t);
  expect(fields.map(x => x.label)).toEqual(['Aktarılan işlem türü', 'Kabul edilen işlem', 'Yeni açılan bayi', 'Atlanan satır', 'Aktarım yöntemi']);
  expect(fields.map(x => x.value)).toEqual(['Döviz Satış', '125', '1', '0', 'Yalnızca geçmişe kaydet']);
});

it('işlem alanlarının teknik değerlerini Türkçeye çevirir', () => {
  const meta = { label: 'Tutar', kind: 'number', inMessages: 'false' };
  const fields = logMeta({ ...record, action: 'event_field.create', meta }, t);
  expect(fields.map(x => x.value)).toEqual(['Tutar', 'Sayı', 'Hayır']);
});

it('kod biçimli değerler Türkçe gösterilir, serbest metin olduğu gibi kalır', () => {
  const r = { ...record, action: 'person.bulk', meta: { op: 'deactivate', fields: 'phone,unit', locked: 'true', name: 'Lojistik', status: 'blocked' } };
  expect(logMeta(r, t).map(x => x.value)).toEqual(['Pasife al', 'Telefon, Birim', 'Evet', 'Lojistik', 'Onay bekliyor']);
  expect(logMeta(r, t).map(x => x.label)).toEqual(['İşlem türü', 'Değişen alanlar', 'Kilitli kayıt', 'Ad', 'Durum']);
});

it('dizi ve kapsam biçimli değerler de çevrilir; bilinmeyen kod olduğu gibi kalır', () => {
  const r = { ...record, action: 'report.exported', meta: { parts: '["summary","comments"]', scopes: '["events:write"]', cadence: 'biweekly', fields: '["dueOn","title"]' } };
  expect(logMeta(r, t).map(x => x.value)).toEqual(['Özet, Yorumlar', 'İşlem gönderme', 'biweekly', 'Son tarih, Başlık']);
});
