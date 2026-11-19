// Soru bankasının SQL'i (survey.library_items). Kurallar serviste.
// Kurumsal soru = is_approved (kurum onaylı) ya da sistem sorusu (tenant_id NULL, henüz yok).
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';

export interface LibraryRow {
  id: string;
  corporate: boolean;
  payload: Record<string, unknown>;
}

@Injectable()
export class LibraryRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Kişinin görebildiği sorular: önce kurumsallar, sonra en yeni kendi soruları. */
  async list(tenantId: string, userId: string): Promise<LibraryRow[]> {
    const r = await sql<LibraryRow>`
      SELECT l.id::text AS id, (l.tenant_id IS NULL OR l.is_approved) AS corporate, l.payload
        FROM survey.library_items l
       WHERE l.tenant_id IS NULL
          OR (l.tenant_id = ${tenantId} AND (l.is_approved OR l.created_by = ${userId}))
       ORDER BY corporate DESC, l.id DESC`.execute(this.db);
    return r.rows;
  }

  /** Kişinin bankasında aynı tip ve metinde soru var mı (çift kaydı önlemek için). */
  async same(
    tenantId: string,
    userId: string,
    type: string,
    text: string,
  ): Promise<LibraryRow | null> {
    const r = await sql<LibraryRow>`
      SELECT l.id::text AS id, false AS corporate, l.payload
        FROM survey.library_items l
       WHERE l.tenant_id = ${tenantId} AND l.created_by = ${userId} AND NOT l.is_approved
         AND l.type::text = ${type} AND l.text = ${text}
       LIMIT 1`.execute(this.db);
    return r.rows[0] ?? null;
  }

  async insert(v: {
    tenantId: string;
    userId: string;
    type: string;
    text: string;
    payload: Record<string, unknown>;
  }): Promise<string> {
    const r = await sql<{ id: string }>`
      INSERT INTO survey.library_items (tenant_id, type, text, payload, created_by)
      VALUES (${v.tenantId}, ${v.type}::survey.question_type, ${v.text}, ${JSON.stringify(v.payload)}::jsonb, ${v.userId})
      RETURNING id::text AS id`.execute(this.db);
    return r.rows[0]!.id;
  }
}
