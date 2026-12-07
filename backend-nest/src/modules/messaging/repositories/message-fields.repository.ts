// Mesajda {değişken} olarak kullanılabilen olay alanları (dist.event_fields.in_messages, göç 074).
// Alanın kendisi automations modülünde yönetilir; burada yalnız okunur (doğrulama ve örnek listesi).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

export interface MesajAlani {
  code: string;
  label: string;
  kind: 'text' | 'number' | 'date' | 'choice';
}

@Injectable()
export class MessageFieldsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Kurumun mesaja açık alanları (eklenme sırasıyla). */
  async acik(tenantId: string): Promise<MesajAlani[]> {
    const { rows } = await sql<MesajAlani>`
      SELECT code, label, kind FROM dist.event_fields
       WHERE tenant_id = ${tenantId}::bigint AND in_messages ORDER BY id
    `.execute(this.db);
    return rows;
  }

  /** Ayarlar → Genel kurum adı (yoksa boş). */
  async kurumAdi(tenantId: string): Promise<string> {
    const { rows } = await sql<{ ad: string | null }>`
      SELECT value #>> '{}' AS ad FROM sys.settings
       WHERE tenant_id = ${tenantId}::bigint AND key = 'general.company_name'
    `.execute(this.db);
    return rows[0]?.ad ?? '';
  }

  async kodlar(tenantId: string): Promise<string[]> {
    return (await this.acik(tenantId)).map((a) => a.code);
  }
}
