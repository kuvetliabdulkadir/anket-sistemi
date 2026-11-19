// GET /api/health — uygulamanın ve veritabanı bağlantısının ayakta olduğunu söyler.
// Adım 1'in doğrulama noktası; Faz 7'de Nginx/izleme de burayı yoklar.
import { Controller, Get, Inject } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { ApiTags } from '@nestjs/swagger';

@Controller('health')
@ApiTags('Sistem')
export class HealthController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Sağlık kontrolü: uygulama ayakta mı, veritabanına erişiyor mu. */
  @Get()
  async check(): Promise<{ status: string; db: string | null; time: string }> {
    const result = await sql<{ now: Date }>`select now() as now`.execute(this.db);
    return {
      status: 'ok',
      db: result.rows.length > 0 ? 'ok' : null,
      time: new Date().toISOString(),
    };
  }
}
