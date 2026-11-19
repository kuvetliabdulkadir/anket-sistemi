// Arayüz ↔ API birebir uyum kontrolü (Faz 1 kapanış maddesi 1.3.2).
//
// Bu test sözleşmeyi KOPYALAMAZ: frontend'deki sözleşme dosyalarını diskten okur,
// `export interface X { ... }` içindeki alan adlarını çıkarır ve gerçek API yanıtının
// anahtarlarıyla karşılaştırır. Sözleşme ya da yanıt ileride kayarsa test kırmızıya
// döner — asıl amacı bu.
//
// Çalıştırma: npm run test:e2e
//
// Bilinen sapmalar BİLEREK yazılıdır (her birinin sebebi yanında): portal kaldırıldığı
// için düşen alanlar, Faz 1'de olmayan alanlar ve yalnız yetkiye göre gönderilen alanlar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import { LoginRateLimitGuard } from '../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import { cerez } from './helpers/e2e.js';

const ADMIN = 'e2e-contract-admin@ozbag.local';
const PAROLA = 'E2eParola123';
const SOZLESME = join(
  process.cwd(),
  '..',
  'frontend',
  'packages',
  'api',
  'src',
);

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let kokId: string;
let oturum: string;

/**
 * Sözleşme dosyasındaki arayüzün ÜST DÜZEY alan adları.
 * `extends` varsa üst arayüzün alanları da eklenir (ManagerDetail extends ManagerListItem).
 */
function sozlesmeAlanlari(dosya: string, arayuz: string): Set<string> {
  const metin = readFileSync(join(SOZLESME, dosya), 'utf8');
  const bas = new RegExp(
    `export interface ${arayuz}(\\s+extends\\s+([A-Za-z]+))?\\s*\\{`,
  ).exec(metin);
  if (!bas) throw new Error(`Sözleşmede bulunamadı: ${arayuz} (${dosya})`);

  const alanlar = new Set<string>();
  // Üst arayüz başka sözleşme dosyasından içe aktarılmış olabilir (CategoryAdmin extends Category).
  if (bas[2])
    for (const x of sozlesmeAlanlari(ustDosya(dosya, bas[2]), bas[2]))
      alanlar.add(x);

  let derinlik = 1;
  const satirlar = metin.slice(bas.index + bas[0].length).split('\n');
  for (const satir of satirlar) {
    const temiz = satir.trim();
    if (
      temiz.startsWith('//') ||
      temiz.startsWith('*') ||
      temiz.startsWith('/*')
    )
      continue;

    // Alan adı yalnız ÜST düzeyde (derinlik 1) sayılır; iç içe nesneler atlanır.
    if (derinlik === 1) {
      const eslesme = /^(\w+)\??\s*:/.exec(temiz);
      if (eslesme) alanlar.add(eslesme[1]!);
    }
    derinlik +=
      (satir.match(/\{/g)?.length ?? 0) - (satir.match(/\}/g)?.length ?? 0);
    if (derinlik <= 0) break;
  }
  return alanlar;
}

/** Arayüzün tanımlandığı dosya: önce aynı dosya, yoksa sözleşme kökündeki diğer .ts dosyaları. */
function ustDosya(dosya: string, arayuz: string): string {
  const desen = new RegExp(`export interface ${arayuz}\\b`);
  if (desen.test(readFileSync(join(SOZLESME, dosya), 'utf8'))) return dosya;
  const bulunan = readdirSync(SOZLESME).find(
    (f) =>
      f.endsWith('.ts') && desen.test(readFileSync(join(SOZLESME, f), 'utf8')),
  );
  if (!bulunan)
    throw new Error(`Sözleşmede bulunamadı: ${arayuz} (üst arayüz)`);
  return bulunan;
}

/** Yanıt anahtarları ile sözleşme alanlarını karşılaştırır. */
function karsilastir(
  yanit: Record<string, unknown>,
  dosya: string,
  arayuz: string,
  sapma: { eksik?: string[]; fazla?: string[] } = {},
): void {
  const beklenen = sozlesmeAlanlari(dosya, arayuz);
  const gelen = new Set(Object.keys(yanit));

  const eksik = [...beklenen].filter(
    (a) => !gelen.has(a) && !(sapma.eksik ?? []).includes(a),
  );
  const fazla = [...gelen].filter(
    (a) => !beklenen.has(a) && !(sapma.fazla ?? []).includes(a),
  );

  expect({ arayuz, eksik, fazla }).toEqual({ arayuz, eksik: [], fazla: [] });
}

beforeAll(async () => {
  const modul = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  app = modul.createNestApplication<NestExpressApplication>({
    logger: ['error'],
  });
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
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();

  hizSiniri.sifirla();
  oturum = cerez(
    await sunucu
      .post('/api/auth/login')
      .send({ email: ADMIN, password: PAROLA })
      .expect(200),
  );
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

/** Tek kişi, tek grup, tek birim: her uçtan dolu bir satır dönsün. */
async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Sözleşme','e2e-contract')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-c-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ECKOK','e2e_contract_kok'::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId],
      )
    ).rows[0].id;

    const v = await c.query(
      'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
      [tenantId, ADMIN],
    );
    if (v.rows[0]) {
      await c.query(
        `UPDATE iam.users SET password=$2, is_super_admin=true, status='active',
                deactivated_at=NULL, failed_login_count=0, locked_until=NULL,
                must_change_password=false WHERE id=$1`,
        [v.rows[0].id, ozet],
      );
    } else {
      await c.query(
        `INSERT INTO iam.users (tenant_id, name, email, password, is_super_admin)
         VALUES ($1,'E2E Sözleşme Admini',$2,$3,true)`,
        [tenantId, ADMIN, ozet],
      );
    }

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

const al = (yol: string) => sunucu.get(yol).set('Cookie', oturum).expect(200);

describe('sözleşme okuyucusunun kendisi', () => {
  // Bu testler olmadan karşılaştırma BOŞA geçebilir: ayrıştırıcı hiçbir alan bulmazsa
  // "eksik yok, fazla yok" der ve her şey yeşil görünür.
  it('arayüz alanlarını gerçekten çıkarır', () => {
    const me = sozlesmeAlanlari('panel.ts', 'Me');
    expect(me.size).toBeGreaterThan(8);
    expect([...me]).toContain('totpRequired');

    // İç içe nesnenin alanları üst düzeye KARIŞMAZ.
    const liste = sozlesmeAlanlari('managers.ts', 'ManagerListItem');
    expect([...liste]).toContain('scopeSummary');
    expect([...liste]).not.toContain('first');

    // extends zinciri izlenir: ManagerDetail, ManagerListItem alanlarını da taşır.
    const detay = sozlesmeAlanlari('managers.ts', 'ManagerDetail');
    expect([...detay]).toContain('parentLimit');
    expect([...detay]).toContain('name');
  });

  it('olmayan arayüzde sessiz kalmaz', () => {
    expect(() => sozlesmeAlanlari('panel.ts', 'OlmayanArayuz')).toThrow();
  });

  it('eksik alanı yakalar', () => {
    // Yanıttan bir alan düşerse karşılaştırma patlamalı.
    expect(() => karsilastir({ id: '1' }, 'panel.ts', 'Me')).toThrow();
  });
});

describe('sözleşme uyumu — oturum ve kurum', () => {
  it('GET /me → Me', async () => {
    const res = await al('/api/me');
    karsilastir(res.body, 'panel.ts', 'Me');
  });

  it('GET /units → UnitTree ve UnitNode', async () => {
    const res = await al('/api/units');
    karsilastir(res.body, 'units.ts', 'UnitTree');
    expect(res.body.units.length).toBeGreaterThan(0);
    karsilastir(res.body.units[0], 'units.ts', 'UnitNode');
  });

  it('GET /person-roles → PersonRole', async () => {
    const res = await al('/api/person-roles');
    expect(res.body.length).toBeGreaterThan(0);
    karsilastir(res.body[0], 'personRoles.ts', 'PersonRole');
  });
});

describe('sözleşme uyumu — kişiler ve gruplar', () => {
  it('GET /people → PeopleListResult ve PersonListItem', async () => {
    const kisi = await sunucu.post('/api/people').set('Cookie', oturum).send({
      type: 'employee',
      firstName: 'Sözleşme',
      lastName: 'Kişisi',
      phone: '0532 777 00 01',
      email: '',
      externalRef: 'SOZ-1',
      unitId: kokId,
      smsOk: true,
      whatsappOk: false,
      groupIds: [],
    });
    expect([201, 409]).toContain(kisi.status);

    const res = await al('/api/people');
    karsilastir(res.body, 'people.ts', 'PeopleListResult');
    karsilastir(res.body.items[0], 'people.ts', 'PersonListItem');

    const id = res.body.items[0].id as string;
    const detay = await al(`/api/people/${id}`);
    // SAPMA: portal kaldırıldı (014) — hasPortal ve portalSub alanları yok.
    karsilastir(detay.body, 'people.ts', 'PersonDetail', {
      eksik: ['hasPortal', 'portalSub'],
    });
  });

  it('POST /people/check → DuplicateCheck', async () => {
    const res = await sunucu
      .post('/api/people/check')
      .set('Cookie', oturum)
      .send({
        type: 'employee',
        firstName: 'Sözleşme',
        lastName: 'Kişisi',
        phone: '0532 777 00 01',
        email: '',
        externalRef: 'SOZ-1',
        unitId: kokId,
        smsOk: true,
        whatsappOk: false,
        groupIds: [],
      })
      .expect(200);
    karsilastir(res.body, 'people.ts', 'DuplicateCheck');
  });

  it('GET /groups → GroupSummary', async () => {
    const olusan = await sunucu.post('/api/groups').set('Cookie', oturum).send({
      name: 'Sözleşme Grubu',
      description: '',
      kind: 'static',
      rules: [],
      memberIds: [],
    });
    expect([201, 409]).toContain(olusan.status);

    const res = await al('/api/groups');
    karsilastir(
      res.body.items ? res.body.items[0] : res.body[0],
      'groups.ts',
      'GroupSummary',
    );
  });

  it('GET /groups/:id → GroupDetail, GroupMember ve GroupRule', async () => {
    const kisiler = await al('/api/people');
    const kisiId = kisiler.body.items[0].id as string;

    // Statik grup üyeli kurulur: memberRows[0] boş gelirse GroupMember denetlenemezdi
    const statikAd = 'Sözleşme Statik Detay';
    const dinamikAd = 'Sözleşme Dinamik Detay';
    for (const govde of [
      {
        name: statikAd,
        description: 'detay',
        kind: 'static',
        rules: [],
        memberIds: [kisiId],
      },
      {
        name: dinamikAd,
        description: 'detay',
        kind: 'dynamic',
        rules: [{ field: 'unit', op: 'under', value: kokId }],
        memberIds: [],
      },
    ]) {
      const olusan = await sunucu
        .post('/api/groups')
        .set('Cookie', oturum)
        .send(govde);
      // 409: test daha önce çalışmış, grup duruyor
      expect([201, 409]).toContain(olusan.status);
    }

    const liste = await al('/api/groups');
    const satirlar = (liste.body.items ?? liste.body) as {
      id: string;
      name: string;
    }[];
    const bul = (ad: string) => satirlar.find((g) => g.name === ad)!.id;

    const statik = await al(`/api/groups/${bul(statikAd)}`);
    karsilastir(statik.body, 'groups.ts', 'GroupDetail');
    expect(statik.body.memberRows.length).toBeGreaterThan(0);
    karsilastir(statik.body.memberRows[0], 'groups.ts', 'GroupMember');

    const dinamik = await al(`/api/groups/${bul(dinamikAd)}`);
    expect(dinamik.body.rules.length).toBeGreaterThan(0);
    karsilastir(dinamik.body.rules[0], 'groups.ts', 'GroupRule');
  });
});

describe('sözleşme uyumu — içe aktarma', () => {
  it('POST /imports/preview → PeopleImportPreview ve RowResult', async () => {
    const res = await sunucu
      .post('/api/imports/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'sozlesme.xlsx',
        hash: `h-${Date.now()}`,
        rows: [
          {
            rowNo: 2,
            firstName: 'Yeni',
            lastName: 'Satır',
            phone: '0532 777 00 02',
            externalRef: 'SOZ-2',
            unit: kokId,
            unitRaw: 'E2E Kök',
            type: 'employee',
            typeRaw: 'Çalışan',
            email: '',
            group: '',
            warnings: [],
          },
        ],
      })
      .expect(200);

    karsilastir(res.body, 'imports.ts', 'PeopleImportPreview');
    karsilastir(res.body.rows[0], 'imports.ts', 'RowResult');
  });

  it('GET /imports/layouts → ImportLayout', async () => {
    const kaydedilen = await sunucu
      .post('/api/imports/layouts')
      .set('Cookie', oturum)
      .send({
        name: 'Sözleşme Düzeni',
        headers: ['Ad'],
        columns: { Ad: 'firstName' },
        values: {},
      })
      .expect(201);
    // SAPMA: sözleşmede olmayan by + at alanları bilerek eklendi (kim kaydetti, ne zaman).
    karsilastir(kaydedilen.body, 'imports.ts', 'ImportLayout', {
      fazla: ['by', 'at'],
    });
  });

  it('POST /imports/units/preview → UnitImportPreview ve UnitRowResult', async () => {
    const res = await sunucu
      .post('/api/imports/units/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'birimler.xlsx',
        hash: `hu-${Date.now()}`,
        rows: [
          {
            rowNo: 2,
            name: 'Sözleşme Birimi',
            code: 'SOZ-B1',
            parentRef: 'E2ECKOK',
            typeRaw: 'E2E Departman',
            address: '',
            city: '',
            contact: '',
            warnings: [],
          },
        ],
      })
      .expect(200);

    karsilastir(res.body, 'unitImports.ts', 'UnitImportPreview');
    karsilastir(res.body.rows[0], 'unitImports.ts', 'UnitRowResult');
  });

  it('GET /imports ve /imports/units → ImportHistoryRow', async () => {
    // Geçmiş yalnız UYGULANMIŞ partileri gösterir: önizleyip commit etmek gerekiyor.
    const on = await sunucu
      .post('/api/imports/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'sozlesme-gecmis.xlsx',
        hash: `h-gecmis-${Date.now()}`,
        rows: [
          {
            rowNo: 2,
            firstName: 'Geçmiş',
            lastName: 'Satırı',
            phone: `053277${String(Date.now()).slice(-5)}`,
            externalRef: `SOZ-G-${Date.now()}`,
            unit: kokId,
            unitRaw: 'E2E Kök',
            type: 'employee',
            typeRaw: 'Çalışan',
            email: '',
            group: '',
            warnings: [],
          },
        ],
      })
      .expect(200);

    await sunucu
      .post(`/api/imports/${on.body.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', `soz-gecmis-${Date.now()}`)
      .send({ mode: 'upsert', decisions: {}, deactivateMissing: null })
      .expect(200);

    const kisi = await al('/api/imports');
    expect(kisi.body.length).toBeGreaterThan(0);
    karsilastir(kisi.body[0], 'imports.ts', 'ImportHistoryRow');

    // Birim tarafı aynı arayüzü döner (parti kaydı tek tabloda, entity kolonu ayırır).
    // Birim aktarımı uygulanmamış olabilir; liste boşsa denetlenecek satır yok.
    const birim = await al('/api/imports/units');
    if (birim.body.length > 0) {
      karsilastir(birim.body[0], 'imports.ts', 'ImportHistoryRow');
    }
  });

  it('GET /imports/units/:id/missing → UnitMissingList ve MissingUnit', async () => {
    const onizleme = await sunucu
      .post('/api/imports/units/preview')
      .set('Cookie', oturum)
      .send({
        fileName: 'birimler.xlsx',
        hash: `hu-${Date.now()}-2`,
        rows: [
          {
            rowNo: 2,
            name: 'Sözleşme Alt Birimi',
            code: 'SOZ-B2',
            parentRef: 'E2ECKOK',
            typeRaw: 'E2E Departman',
            address: '',
            city: '',
            contact: '',
            warnings: [],
          },
        ],
      })
      .expect(200);

    const res = await al(`/api/imports/units/${onizleme.body.id}/missing`);
    karsilastir(res.body, 'unitImports.ts', 'UnitMissingList');
    // Kiracıda kökten başka birim varsa satır gelir; yoksa alan kontrolü atlanır.
    if (res.body.units.length > 0) {
      karsilastir(res.body.units[0], 'unitImports.ts', 'MissingUnit');
    }
  });
});

describe('sözleşme uyumu — yöneticiler', () => {
  it('GET /managers → ManagerListItem', async () => {
    const res = await al('/api/managers');
    // SAPMA: portalSub kalktı (portal kaldırıldı); version listeye eklendi.
    karsilastir(res.body.items[0], 'managers.ts', 'ManagerListItem');
  });

  it('GET /managers/:id → ManagerDetail', async () => {
    const liste = await al('/api/managers');
    const id = liste.body.items[0].id as string;
    const res = await al(`/api/managers/${id}`);
    karsilastir(res.body, 'managers.ts', 'ManagerDetail');
  });

  it('GET /managers/:id/activity → ActivityRow', async () => {
    const liste = await al('/api/managers');
    const id = liste.body.items[0].id as string;
    const res = await al(`/api/managers/${id}/activity`);
    // Admin en az bir kez giriş yaptı: işlem geçmişi boş kalmaz.
    expect(res.body.length).toBeGreaterThan(0);
    karsilastir(res.body[0], 'managers.ts', 'ActivityRow');
  });

  it('GET /managers/pending → PendingUser', async () => {
    // Davet kuyruğu "parolası kurulmamış kullanıcı" demektir: davet oluşturup bakıyoruz.
    const davet = await sunucu
      .post('/api/managers')
      .set('Cookie', oturum)
      .send({
        name: 'Sözleşme Daveti',
        email: 'e2e-contract-invite@ozbag.local',
      });
    // 409: davet daha önceki çalışmada oluşmuş, kuyrukta duruyor
    expect([201, 409]).toContain(davet.status);

    const res = await al('/api/managers/pending');
    expect(res.body.length).toBeGreaterThan(0);
    karsilastir(res.body[0], 'managers.ts', 'PendingUser');
  });

  it('POST /managers/scope-preview → ScopePreview', async () => {
    const res = await sunucu
      .post('/api/managers/scope-preview')
      .set('Cookie', oturum)
      .send({ unitIds: [kokId], types: ['employee'] })
      .expect(200);
    karsilastir(res.body, 'managers.ts', 'ScopePreview');
  });

  it('GET /role-packages → RolePackage', async () => {
    const olusan = await sunucu
      .post('/api/role-packages')
      .set('Cookie', oturum)
      .send({
        name: 'Sözleşme Paketi',
        description: '',
        permissions: ['report.view'],
      });
    expect([201, 409]).toContain(olusan.status);

    const res = await al('/api/role-packages');
    karsilastir(res.body[0], 'managers.ts', 'RolePackage');
  });

  it('GET /permissions/catalog → PermissionCatalog', async () => {
    const res = await al('/api/permissions/catalog');
    karsilastir(res.body, 'managers.ts', 'PermissionCatalog');
  });
});

describe('sözleşme uyumu — günlük ve ayarlar', () => {
  it('GET /audit → AuditList ve AuditRow', async () => {
    const res = await al('/api/audit');
    karsilastir(res.body, 'audit.ts', 'AuditList');
    expect(res.body.items.length).toBeGreaterThan(0);
    // device: cihaz bilgisi saklanmıyor (user-agent yazılmıyor), bu yüzden gönderilmez.
    karsilastir(res.body.items[0], 'audit.ts', 'AuditRow', {
      eksik: ['device'],
    });
  });

  it('GET /audit/:id → AuditDetail', async () => {
    const liste = await al('/api/audit');
    const id = liste.body.items[0].id as string;
    const res = await al(`/api/audit/${id}`);
    // diff yalnız alan değişikliği olan kayıtlarda, device hiç yok.
    karsilastir(res.body, 'audit.ts', 'AuditDetail', {
      eksik: ['device', 'diff', 'meta'],
    });
  });

  it('GET /settings/general → GeneralSettings', async () => {
    const res = await al('/api/settings/general');
    karsilastir(res.body, 'settings.ts', 'GeneralSettings');
  });
});

describe('sözleşme uyumu — anket (Faz 2)', () => {
  it('GET /survey-categories → Category; GET /settings/categories → CategoryAdmin', async () => {
    const olusan = await sunucu
      .post('/api/survey-categories')
      .set('Cookie', oturum)
      .send({ name: 'Sözleşme Kategorisi', color: '#6b9bd1' });
    expect([201, 409]).toContain(olusan.status);

    const liste = await al('/api/survey-categories');
    karsilastir(liste.body[0], 'surveys.ts', 'Category');

    const yonetim = await al('/api/settings/categories');
    karsilastir(yonetim.body[0], 'settings.ts', 'CategoryAdmin');
  });

  it('POST /surveys → { id }; GET /surveys/:id → SurveyDraft', async () => {
    const olusan = await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({
        title: 'Sözleşme Anketi',
        categoryId: null,
        source: { kind: 'blank' },
      })
      .expect(201);
    expect(Object.keys(olusan.body)).toEqual(['id']);
    const res = await al(`/api/surveys/${olusan.body.id}`);
    karsilastir(res.body, 'surveys.ts', 'SurveyDraft');
  });

  it('POST /templates, GET /templates → TemplateSummary; GET /templates/:id → TemplateDetail', async () => {
    const anket = await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({
        title: 'Sözleşme Şablon Kaynağı',
        categoryId: null,
        source: { kind: 'blank' },
      })
      .expect(201);
    // Bu dosya veriyi temizlemiyor: ad her çalıştırmada farklı, şablon sonda silinir.
    const kayit = await sunucu
      .post('/api/templates')
      .set('Cookie', oturum)
      .send({
        surveyId: anket.body.id,
        name: `Sözleşme Şablonu ${Date.now()}`,
        description: '',
        categoryId: null,
      })
      .expect(201);
    karsilastir(kayit.body, 'surveys.ts', 'TemplateSummary');

    const liste = await al('/api/templates');
    karsilastir(liste.body[0], 'surveys.ts', 'TemplateSummary');
    const detay = await al(`/api/templates/${kayit.body.id}`);
    karsilastir(detay.body, 'surveys.ts', 'TemplateDetail');

    await sunucu
      .delete(`/api/templates/${kayit.body.id}`)
      .set('Cookie', oturum)
      .expect(204);
  });

  it('POST/GET /library → LibraryItem; GET /meta/survey → SurveyMeta; /report-tags → ReportTag', async () => {
    // Aynı soru tekrar gelirse 200 + mevcut kayıt döner: veri temizlenmese de test tekrar çalışır.
    const soru = { id: 'k1', type: 'short_text', text: 'Sözleşme sorusu' };
    const oge = await sunucu
      .post('/api/library')
      .set('Cookie', oturum)
      .send({ question: soru });
    expect([200, 201]).toContain(oge.status);
    karsilastir(oge.body, 'surveys.ts', 'LibraryItem');
    karsilastir(
      (await al('/api/library')).body[0],
      'surveys.ts',
      'LibraryItem',
    );

    karsilastir(
      (await al('/api/meta/survey')).body,
      'surveys.ts',
      'SurveyMeta',
    );

    const etiket = await sunucu
      .post('/api/report-tags')
      .set('Cookie', oturum)
      .send({ name: 'Sözleşme' });
    expect([201, 422]).toContain(etiket.status);
    karsilastir(
      (await al('/api/report-tags')).body[0],
      'settings.ts',
      'ReportTag',
    );
  });
});

describe('sözleşme uyumu — gönderim kitlesi (Faz 3)', () => {
  it('GET /audience/scope → AudienceScope ve ScopeUnit', async () => {
    const res = await al('/api/audience/scope');
    karsilastir(res.body, 'dispatchWizard.ts', 'AudienceScope');
    karsilastir(res.body.units[0], 'dispatchWizard.ts', 'ScopeUnit');
  });

  it('GET /audience/people → PersonRow', async () => {
    const res = await al('/api/audience/people?q=');
    expect(res.body.items.length).toBeGreaterThan(0);
    karsilastir(res.body.items[0], 'dispatchWizard.ts', 'PersonRow');
  });

  it('POST /audience/preview → AudiencePreview', async () => {
    const bos = {
      people: [],
      groups: [],
      units: [],
      dealers: [],
      excludePeople: [],
      excludeGroups: [],
      types: [],
    };
    const res = await sunucu
      .post('/api/audience/preview')
      .set('Cookie', oturum)
      .send({
        spec: {
          ...bos,
          withChildren: true,
          dealerMode: 'customers',
          everyone: true,
        },
        channels: ['sms'],
      })
      .expect(200);
    karsilastir(res.body, 'dispatchWizard.ts', 'AudiencePreview');
  });
});

describe('sözleşme uyumu — gönderim sihirbazı (Faz 3)', () => {
  it('GET /waves/wizard → WizardMeta ve WizardSurvey', async () => {
    // Süper yöneticinin kendi anketi olmayabilir: anket satırı varsa onu da karşılaştır.
    const anket = await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({
        title: `Sözleşme Gönderim ${Date.now()}`,
        categoryId: null,
        source: { kind: 'blank' },
      })
      .expect(201);
    const res = await al('/api/waves/wizard');
    karsilastir(res.body, 'dispatchWizard.ts', 'WizardMeta');
    const satir = res.body.surveys.find(
      (s: { id: string }) => s.id === anket.body.id,
    );
    karsilastir(satir, 'dispatchWizard.ts', 'WizardSurvey');
  });
});

describe('sözleşme uyumu — gönderimler (Faz 3)', () => {
  it('GET /waves → WaveListResult ve WaveSummary; GET /waves/:id → WaveDetail', async () => {
    const anket = await sunucu
      .post('/api/surveys')
      .set('Cookie', oturum)
      .send({
        title: `Sözleşme Dalga ${Date.now()}`,
        categoryId: null,
        source: { kind: 'blank' },
      })
      .expect(201);
    const taslak = await sunucu
      .post('/api/waves/drafts')
      .set('Cookie', oturum)
      .send({ state: { surveyId: anket.body.id, name: 'Sözleşme taslağı' } })
      .expect(201);
    const liste = await al('/api/waves');
    karsilastir(liste.body, 'waves.ts', 'WaveListResult');
    karsilastir(liste.body.items[0], 'waves.ts', 'WaveSummary');
    karsilastir(
      (await al(`/api/waves/${taslak.body.id}`)).body,
      'waves.ts',
      'WaveDetail',
    );
    await sunucu
      .delete(`/api/waves/${taslak.body.id}`)
      .set('Cookie', oturum)
      .expect(204);
  });
});

describe('sözleşme uyumu — otomatik gönderim (Faz 3 / 3.11)', () => {
  it('meta → AutomationMeta; kural → RuleSummary, RuleDetail; stats → RuleStats', async () => {
    const meta = (await al('/api/automations/meta')).body;
    karsilastir(meta, 'automations.ts', 'AutomationMeta');
    karsilastir(meta.events[0], 'automations.ts', 'EventType');
    karsilastir(meta.defaults, 'automations.ts', 'RuleConfig');
    const olusan = await sunucu
      .post('/api/automations')
      .set('Cookie', oturum)
      .send({ config: { ...meta.defaults, name: `Sözleşme kuralı ${Date.now()}` }, activate: false })
      .expect(201);
    karsilastir((await al('/api/automations')).body[0], 'automations.ts', 'RuleSummary');
    karsilastir((await al(`/api/automations/${olusan.body.id}`)).body, 'automations.ts', 'RuleDetail');
    karsilastir((await al(`/api/automations/${olusan.body.id}/stats?period=week`)).body, 'automations.ts', 'RuleStats');
  });
});
