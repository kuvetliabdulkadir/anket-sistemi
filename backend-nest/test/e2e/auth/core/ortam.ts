// Kimlik doğrulama testlerinin ortak kurulumu: uygulama, veritabanı, kiracı ve iki kullanıcı.
// Her konu dosyası kendi anahtarıyla ortamiKur çağırır; kiracı ve e-postalar dosyaya özgüdür.
import { ValidationPipe, Controller, Get, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { AuthModule } from '../../../../src/modules/auth/auth.module.js';
import { LoginRateLimitGuard } from '../../../../src/common/http/rate-limit.guard.js';
import {
  PermissionGuard,
  RequirePermission,
} from '../../../../src/modules/auth/guards/permission.guard.js';
import { SessionGuard } from '../../../../src/modules/auth/guards/session.guard.js';
import { hashPassword } from '../../../../src/modules/auth/lib/password.js';
import { cerez } from '../../../helpers/e2e.js';

export const PAROLA = 'E2eParola123';
export let ADMIN = '';
export let KULLANICI = '';
let anahtar = '';

/**
 * Yalnız testte var olan uçlar: PermissionGuard'ın gerçek bir istekte çalıştığını
 * kanıtlamak için. Üretim koduna sahte uç konmaması adına burada duruyor.
 */
@Controller('__e2e')
class DenemeController {
  @Get('normal')
  @UseGuards(SessionGuard, PermissionGuard)
  @RequirePermission('report.view')
  normal(): { ok: boolean } {
    return { ok: true };
  }

  @Get('hassas')
  @UseGuards(SessionGuard, PermissionGuard)
  @RequirePermission('people.revealPhone')
  hassas(): { ok: boolean } {
    return { ok: true };
  }

  @Get('cokizin')
  @UseGuards(SessionGuard, PermissionGuard)
  @RequirePermission('report.view', 'units.manage')
  cokIzin(): { ok: boolean } {
    return { ok: true };
  }
}

let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;

export async function giris(email: string, parola = PAROLA): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: parola })
    .expect(200);
  return cerez(res);
}

/** Konu dosyasının en üstünde çağrılır; kancaları kaydeder. */
export function ortamiKur(a: string): void {
  anahtar = a;
  ADMIN = `e2e-auth-${a}-admin@ozbag.local`;
  KULLANICI = `e2e-auth-${a}-user@ozbag.local`;
  beforeAll(async () => {
    const modul = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
      controllers: [DenemeController],
    }).compile();

    app = modul.createNestApplication<NestExpressApplication>({
      logger: false,
    });
    // main.ts ile aynı kurulum: aynı davranışı test etmek için gerekli.
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();

    sunucu = request(app.getHttpServer());
    // Testlerin hepsi aynı IP'den geliyor; sayaç sıfırlanmazsa sonraki testler 429 alır.
    hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await veriKur();
  });

  afterAll(async () => {
    await pool?.end();
    await app?.close();
  });

  // Her testten önce kullanıcı durumunu sıfırla: önceki testin kilidi sonrakini etkilemesin.
  beforeEach(async () => {
    hizSiniri.sifirla();
    // TOTP kayıtları bu dosyanın konusu değil; kalmışsa giriş iki aşamalı olur ve testler bozulur.
    await pool.query(
      `DELETE FROM iam.totp_recovery_codes
        WHERE user_id IN (SELECT id FROM iam.users WHERE email = ANY($1::text[]))`,
      [[ADMIN, KULLANICI]],
    );
    await pool.query(
      `DELETE FROM iam.user_totp
        WHERE user_id IN (SELECT id FROM iam.users WHERE email = ANY($1::text[]))`,
      [[ADMIN, KULLANICI]],
    );
    await pool.query(
      `UPDATE iam.users SET failed_login_count = 0, locked_until = NULL, must_change_password = false,
              status = 'active', deactivated_at = NULL
        WHERE email = ANY($1::text[])`,
      [[ADMIN, KULLANICI]],
    );
  });
}

/** Test kiracısı, izin kataloğu, iki kullanıcı, bir rol ve kapsamlı atama. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    const kok = `e2e_merkez_${anahtar}`;
    const t = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E', $1)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [`e2e-auth-${anahtar}`],
      )
    ).rows[0].id;

    // İzin kataloğu: test rol izinlerini buradan bağlıyor.
    const { PERMISSION_CATALOG } =
      await import('../../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module, is_sensitive = EXCLUDED.is_sensitive`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    // Not: e-posta tekilligi kısmi indeksle kurulu (lower(email) WHERE email IS NOT NULL),
    // bu yüzden ON CONFLICT kullanılamıyor; önce aranıp sonra yazılıyor.
    const kullaniciKur = async (
      email: string,
      ad: string,
      superAdmin: boolean,
    ) => {
      const v = await c.query(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [t, email],
      );
      if (v.rows[0]) {
        await c.query(
          `UPDATE iam.users SET name=$2, password=$3, is_super_admin=$4, status='active', deactivated_at=NULL,
                  failed_login_count=0, locked_until=NULL, must_change_password=false WHERE id=$1`,
          [v.rows[0].id, ad, ozet, superAdmin],
        );
        return v.rows[0].id;
      }
      const r = await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [t, ad, email, ozet, superAdmin],
      );
      return r.rows[0].id;
    };

    const adminId = await kullaniciKur(ADMIN, 'E2E Yönetici', true);
    const userId = await kullaniciKur(KULLANICI, 'E2E Kullanıcı', false);

    // Birim ağacı (kapsam için) ve rol paketi: yalnız report.view
    const tip = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name) VALUES ($1,'e2e-dept','E2E Departman')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [t],
      )
    ).rows[0].id;
    const birim = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'E2E Merkez','e2e-merkez',$3::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [t, tip, kok],
      )
    ).rows[0].id;

    const rol = (
      await c.query(
        `INSERT INTO iam.roles (tenant_id, name) VALUES ($1,'E2E Rapor')
         ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [t],
      )
    ).rows[0].id;
    await c.query('DELETE FROM iam.role_permissions WHERE role_id=$1', [rol]);
    await c.query(
      `INSERT INTO iam.role_permissions (role_id, permission_id)
       SELECT $1, id FROM iam.permissions WHERE name = 'report.view'`,
      [rol],
    );

    await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
      userId,
    ]);
    await c.query(
      `INSERT INTO iam.role_assignments (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
       VALUES ($1,$2,$3,$5::ltree,true,$4)`,
      [userId, rol, birim, adminId, kok],
    );
    await c.query('DELETE FROM iam.special_grants WHERE user_id=$1', [userId]);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
