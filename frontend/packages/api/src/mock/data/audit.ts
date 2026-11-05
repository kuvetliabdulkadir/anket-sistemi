// Denetim kaydı deposu (değiştirilemez; yalnız eklenir). Yönetici "Etkinlik" sekmesi ve İşlem Logları buradan okur.
// Kural: anket cevabı ve kişisel veri yazılmaz (telefon "•••• 1234"); anonim ankette kişi bazlı davet olayı yazılmaz.
import type { AuditCategory } from '../../audit';
import { seedAudit } from './auditSeed';

export type { AuditCategory };

export interface AuditEntry {
  id: string;
  at: string;
  userId: string;
  userName: string;
  category: AuditCategory;
  action: string; // çeviri anahtarı: admin:audit.action.<action>
  target: string; // nesne adı (anket adı, kişi adı, birim…)
  result: 'ok' | 'denied';
  ip: string;
  device: string;
  /** Ayar ve yetki değişikliklerinde önce/sonra */
  diff?: { field: string; before: string; after: string }[];
  meta?: Record<string, string>;
}

/** Örnek geçmişle başlar; tanıtımda yapılan her işlem en üste eklenir */
export const audit: AuditEntry[] = seedAudit();

/** Yeni kayıt ekler (tanıtımda IP ve cihaz sabit) */
export function record(e: Omit<AuditEntry, 'id' | 'at' | 'ip' | 'device' | 'result'> & Partial<Pick<AuditEntry, 'at' | 'result'>>) {
  audit.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), ip: '10.0.4.21', device: 'Chrome · Windows', result: 'ok', ...e });
}
