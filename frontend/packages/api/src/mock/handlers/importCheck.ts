// İçe aktarma satır doğrulaması (sahte sunucu): elle eklemeyle aynı bütünlük kuralları (7.6.4).
// Eşleşme: önce sicil/cari kod, yoksa telefon. Eşleşen kayıt güncellenir (değişiklikler uyarı olarak gösterilir) ya da
// "değişmeyecek" sayılır; eşleşmeyen yeni kişi olur. Aynı birimde benzer adlı kayıt varsa "olası tekrar" (kullanıcı seçer).
import type { ImportRow, RowResult } from '../../imports';
import { fold, maskPhone, normPhone, normRef, titleCase } from '../data/normalize';
import { people, type MockPerson } from '../data/people';
import { fullName, inScope, isLocked, scopeUnits, unitName } from './peopleStore';

export interface Checked extends RowResult {
  match: MockPerson | null; // güncellenecek kayıt
  norm: { firstName: string; lastName: string; phone: string | null; ref: string };
}

const err = (column: string, value: string, message: string) => ({ column, value, message });

// İzin hücresi: gerçek sunucudaki izinDegeri() ile aynı kural (sync/lib/plan.ts).
const EVET = new Set(['evet', 'e', 'var', 'acik', '1', 'x', 'true', 'yes']);
const HAYIR = new Set(['hayir', 'h', 'yok', 'kapali', '0', 'false', 'no']);
export function consentOf(raw: string | undefined): boolean | null | 'error' {
  const f = fold(raw ?? '');
  if (!f) return null;
  return EVET.has(f) ? true : HAYIR.has(f) ? false : 'error';
}
const CONSENTS = [
  { key: 'smsOk', prop: 'smsOk', label: 'SMS izni' },
  { key: 'waOk', prop: 'whatsappOk', label: 'WhatsApp izni' },
  { key: 'emailOk', prop: 'emailOk', label: 'E-posta izni' },
] as const;

export function checkRows(rows: ImportRow[]): Checked[] {
  const scope = scopeUnits();
  // Dosya içi tekrar: aynı telefon veya sicil/cari iki satırda
  const seen = new Map<string, number[]>();
  rows.forEach((r) => {
    const ph = normPhone(r.phone);
    if (ph) seen.set(`p:${ph}`, [...(seen.get(`p:${ph}`) ?? []), r.rowNo]);
    if (r.externalRef.trim()) seen.set(`r:${normRef(r.externalRef)}`, [...(seen.get(`r:${normRef(r.externalRef)}`) ?? []), r.rowNo]);
  });

  return rows.map((r): Checked => {
    const first = titleCase(r.firstName);
    const last = titleCase(r.lastName);
    const phone = normPhone(r.phone);
    const ref = r.externalRef.trim() ? normRef(r.externalRef) : '';
    const errors: RowResult['errors'] = [];
    const warnings = [...r.warnings];

    if (!first) errors.push(err('Ad', r.firstName, 'Ad boş'));
    if (!last) errors.push(err('Soyad', r.lastName, 'Soyad boş'));
    if (!r.phone.trim()) errors.push(err('Telefon', '', 'Telefon yok'));
    else if (!phone) errors.push(err('Telefon', r.phone, 'Telefon geçersiz'));
    if (!r.unit) errors.push(err('Birim', r.unitRaw, r.unitRaw ? `Birim bulunamadı: '${r.unitRaw}'` : 'Birim boş'));
    else if (!scope.has(r.unit)) errors.push(err('Birim', r.unitRaw, 'Birim kapsamınız dışında'));
    if (!r.type) errors.push(err('Tür', r.typeRaw, r.typeRaw ? `Tür tanınmadı: '${r.typeRaw}'` : 'Tür belirsiz'));
    for (const z of CONSENTS) {
      if (consentOf(r[z.key]) === 'error') errors.push(err(z.label, r[z.key] ?? '', `İzin değeri tanınmadı: '${r[z.key]}' (Evet / Hayır)`));
    }
    for (const key of [phone && `p:${phone}`, ref && `r:${ref}`]) {
      const at = key ? seen.get(key) : undefined;
      if (at && at.length > 1) errors.push(err(key!.startsWith('p') ? 'Telefon' : 'Sicil / cari', key!.startsWith('p') ? r.phone : r.externalRef, `Dosyada iki kez geçiyor (satır ${at.join(' ve ')})`));
    }
    if (`${first} ${last}` !== `${r.firstName.trim()} ${r.lastName.trim()}`.replace(/\s+/g, ' ') && first && last) {
      warnings.push(`Ad düzeltilecek: '${r.firstName.trim()} ${r.lastName.trim()}' → '${first} ${last}'`);
    }

    // Mevcut kayıtla eşleşme
    const match = (ref && people.find((p) => p.externalRef && normRef(p.externalRef) === ref)) || (phone && people.find((p) => p.phone === phone)) || null;
    const base = { rowNo: r.rowNo, name: `${first} ${last}`.trim(), candidates: [] as RowResult['candidates'], norm: { firstName: first, lastName: last, phone, ref } };
    if (match) {
      if (!inScope(match)) errors.push(err('Sicil / cari', r.externalRef || r.phone, 'Kapsamınız dışındaki bir kayıtla eşleşiyor'));
      else if (isLocked(match)) errors.push(err('Kaynak', '', 'Kayıt şirket sisteminden geliyor; buradan güncellenemez'));
      if (r.type && match.type !== r.type) errors.push(err('Tür', r.typeRaw, 'Kişi türü değiştirilemez'));
      const phoneOwner = phone && people.find((p) => p.active && p.phone === phone && p.id !== match.id);
      if (phoneOwner) errors.push(err('Telefon', r.phone, 'Numara başka aktif kişide kayıtlı'));
      if (errors.length) return { ...base, status: 'error', errors, warnings, match: null };
      const changes: string[] = [];
      if (fullName(match) !== `${first} ${last}`) changes.push(`Ad değişecek: '${fullName(match)}' → '${first} ${last}'`);
      if (match.unitId !== r.unit) changes.push(`Birim değişecek: ${unitName(match.unitId)} → ${unitName(r.unit)}`);
      if (match.phone !== phone) changes.push(`Telefon değişecek: ${maskPhone(match.phone) ?? '—'} → ${maskPhone(phone)}`);
      if (!match.active) changes.push('Pasif kişi aktifleştirilecek');
      if (ref && match.externalRef !== r.externalRef.trim()) changes.push(`Sicil / cari yazımı: '${match.externalRef}' → '${r.externalRef.trim()}'`);
      for (const z of CONSENTS) {
        const v = consentOf(r[z.key]);
        if (typeof v === 'boolean' && v !== (match[z.prop] ?? true)) changes.push(`${z.label} ${v ? 'açılacak' : 'kapanacak'}`);
      }
      // Ad ve telefon birlikte değişiyorsa bu farklı bir kişi olabilir (7.6.4-5)
      if (fullName(match) !== `${first} ${last}` && match.phone !== phone) {
        return { ...base, status: 'error', errors: [err('Ad / Telefon', '', 'Ad ve telefon birlikte değişiyor: farklı kişi gibi görünüyor')], warnings, match: null };
      }
      return changes.length
        ? { ...base, status: 'update', errors, warnings: [...warnings, ...changes], match }
        : { ...base, status: 'unchanged', errors, warnings, match };
    }
    if (errors.length) return { ...base, status: 'error', errors, warnings, match: null };
    const similar = people.filter((p) => p.active && inScope(p) && p.unitId === r.unit && fold(fullName(p)) === fold(`${first} ${last}`));
    if (similar.length) {
      return { ...base, status: 'duplicate', errors, warnings, match: null, candidates: similar.map((p) => ({ id: p.id, name: fullName(p), unit: unitName(p.unitId), phoneLast4: p.phone?.slice(-4) ?? null })) };
    }
    return { ...base, status: 'new', errors, warnings, match: null };
  });
}
