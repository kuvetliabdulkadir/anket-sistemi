// Dinamik grup sayımlarının toplu hesabı (ruleCounts) ile grup başına hesabın (ruleCount)
// eşitliği (8 Aralık 2026). Liste ucu toplu hesaba geçti; detay, önizleme ve kaydetme
// tek grup hesabını kullanmaya devam ediyor. İkisi her kural × kapsam bileşiminde aynı
// sayıyı vermeli: kapsam içi / dışı ayrımı, kurum izolasyonu, birim/rol/kaynak kuralları,
// var olmayan birim, boş kural ve 1000'den çok grup (sorgu parçalara bölünür).
//
// Kendi iki kiracısını ('e2e-group-counts', '-2') kurar; kişileri her koşuda yeniden yazar.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool, type PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter.js';
import type { Scope } from '../src/modules/auth/lib/scope.js';
import { hashPassword } from '../src/modules/auth/lib/password.js';
import type { GroupRule } from '../src/modules/groups/groups.types.js';
import { GroupsRepository } from '../src/modules/groups/repositories/groups.repository.js';
import { cerez, kullaniciYaz } from './helpers/e2e.js';

const ADMIN = 'e2e-gcount-admin@ozbag.local';
const PAROLA = 'E2eParola123';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let repo: GroupsRepository;
let tenantId: string;
let birim: Record<'kok' | 'a' | 'a1' | 'b', string>;
let digerBirim: string;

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
  repo = modul.get(GroupsRepository, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  if (pool && tenantId) {
    await pool.query('DELETE FROM people.groups WHERE tenant_id = $1', [
      tenantId,
    ]);
  }
  await pool?.end();
  await app?.close();
});

/** Kiracı + birim ağacı: kök > a > a1, kök > b. */
async function kiraciKur(c: PoolClient, slug: string, kod: string) {
  const t = (
    await c.query(
      `INSERT INTO sys.tenants (name, slug) VALUES ($1,$1)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [slug],
    )
  ).rows[0].id as string;
  const tur = (
    await c.query(
      `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-gc','GC','folder')
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [t],
    )
  ).rows[0].id;
  const yaz = async (ad: string, yol: string, ust: string | null) =>
    (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,$3,$4,$5::ltree,nlevel($5::ltree) - 1,$6)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [t, tur, ad, `${kod}-${ad}`, yol, ust],
      )
    ).rows[0].id as string;
  const kok = await yaz('kok', kod, null);
  const a = await yaz('a', `${kod}.a`, kok);
  const a1 = await yaz('a1', `${kod}.a.a1`, a);
  const b = await yaz('b', `${kod}.b`, kok);
  return { t, birim: { kok, a, a1, b } };
}

/** Kişileri baştan yazar: birim × kaynak × rol × durum bileşimleri. */
async function kisileriYaz(c: PoolClient, t: string, birimler: string[]) {
  const kisiler = `(SELECT id FROM people.persons WHERE tenant_id = $1)`;
  for (const tablo of [
    'person_roles',
    'unit_assignments',
    'person_history',
    'group_members',
  ]) {
    await c.query(`DELETE FROM people.${tablo} WHERE person_id IN ${kisiler}`, [
      t,
    ]);
  }
  await c.query('DELETE FROM people.persons WHERE tenant_id = $1', [t]);

  const roller = [[], ['employee'], ['customer'], ['employee', 'customer']];
  const kaynaklar = ['manual', 'excel', 'integration'];
  let n = 0;
  for (const u of birimler) {
    for (const kaynak of kaynaklar) {
      for (const rol of roller) {
        for (const pasif of [false, true]) {
          n++;
          const id = (
            await c.query(
              `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, source, status, deactivated_at)
               VALUES ($1,'GC',$2,$3,$4,$5,$6) RETURNING id`,
              [
                t,
                `K${n}`,
                u,
                kaynak,
                pasif ? 'passive' : 'active',
                pasif ? new Date() : null,
              ],
            )
          ).rows[0].id;
          if (rol.length) {
            await c.query(
              `INSERT INTO people.person_roles (person_id, role_id)
               SELECT $1, id FROM people.roles WHERE tenant_id = $2 AND code = ANY($3::text[])`,
              [id, t, rol],
            );
          }
        }
      }
    }
  }
}

async function veriKur(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const bir = await kiraciKur(c, 'e2e-group-counts', 'e2e_gc');
    const iki = await kiraciKur(c, 'e2e-group-counts-2', 'e2e_gc2');
    tenantId = bir.t;
    birim = bir.birim;
    digerBirim = iki.birim.a;
    await kisileriYaz(c, bir.t, Object.values(bir.birim));
    // Öteki kiracıda da aynı biçimde kişiler var: hiçbiri sayılmamalı
    await kisileriYaz(c, iki.t, Object.values(iki.birim));
    await kullaniciYaz(
      c,
      tenantId,
      await hashPassword(PAROLA),
      ADMIN,
      'GC Admin',
      true,
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

// --- kurallar ve kapsamlar

function kurallar(): GroupRule[][] {
  const u = (op: GroupRule['op'], value: string): GroupRule => ({
    field: 'unit',
    op,
    value,
  });
  const t = (op: GroupRule['op'], value: string): GroupRule => ({
    field: 'type',
    op,
    value,
  });
  const s = (op: GroupRule['op'], value: string): GroupRule => ({
    field: 'source',
    op,
    value,
  });
  return [
    [],
    [u('under', birim.a)],
    [u('eq', birim.a)],
    [u('neq', birim.a)],
    [u('under', birim.kok)],
    [u('neq', '999999999')], // var olmayan birim: herkes uyar
    [u('eq', '999999999')], // var olmayan birim: kimse uymaz
    [u('under', digerBirim)], // öteki kiracının birimi: kimse uymaz
    [t('eq', 'employee')],
    [t('neq', 'employee')],
    [t('eq', 'customer')],
    [t('eq', 'yok-boyle-rol')],
    [t('neq', 'yok-boyle-rol')],
    [s('eq', 'excel')],
    [s('neq', 'manual')],
    [u('under', birim.a), t('eq', 'customer')],
    [u('neq', birim.b), t('neq', 'customer'), s('eq', 'integration')],
    [t('eq', 'employee'), t('eq', 'customer')],
    [u('under', birim.a), u('neq', birim.a1)],
  ];
}

const kapsam = (o: Partial<Scope>): Scope => ({
  unlimited: false,
  allUnits: false,
  types: null,
  subtreePaths: [],
  exactPaths: [],
  ...o,
});

function kapsamlar(): Record<string, Scope> {
  return {
    sinirsiz: kapsam({ unlimited: true, allUnits: true }),
    tumBirimlerYalnizMusteri: kapsam({ allUnits: true, types: ['customer'] }),
    altAgacA: kapsam({ subtreePaths: ['e2e_gc.a'] }),
    yalnizB: kapsam({ exactPaths: ['e2e_gc.b'] }),
    altAgacACalisan: kapsam({
      subtreePaths: ['e2e_gc.a'],
      types: ['employee'],
    }),
    bos: kapsam({}),
  };
}

describe('dinamik grup sayımı: toplu = grup başına', () => {
  it('her kural × kapsam bileşiminde aynı sayılar', async () => {
    const liste = kurallar();
    const gruplar = liste.map((rules, n) => ({ id: String(n + 1), rules }));
    for (const [ad, scope] of Object.entries(kapsamlar())) {
      const toplu = await repo.ruleCounts(tenantId, gruplar, scope);
      for (const g of gruplar) {
        const tek = await repo.ruleCount(tenantId, g.rules, scope);
        expect({ kapsam: ad, kural: g.rules, sayi: toplu.get(g.id) }).toEqual({
          kapsam: ad,
          kural: g.rules,
          sayi: tek,
        });
      }
    }
  });

  it('sayılar anlamlı: kurum izolasyonu, pasifler hariç, boş kural ve kapsam ayrımı', async () => {
    const sinirsiz = kapsamlar().sinirsiz;
    const herkes = await repo.ruleCounts(
      tenantId,
      [
        {
          id: 'herkes',
          rules: [{ field: 'unit', op: 'neq', value: '999999999' }],
        },
        { id: 'bos', rules: [] },
        { id: 'a', rules: [{ field: 'unit', op: 'under', value: birim.a }] },
      ],
      sinirsiz,
    );
    // 4 birim × 3 kaynak × 4 rol bileşimi = 48 aktif kişi (pasifler ve öteki kiracı sayılmaz)
    expect(herkes.get('herkes')).toEqual({ inScope: 48, outOfScope: 0 });
    expect(herkes.get('bos')).toEqual({ inScope: 0, outOfScope: 0 });
    expect(herkes.get('a')).toEqual({ inScope: 24, outOfScope: 0 });

    // Alt ağaç A kapsamı: a + a1 içeride (24), kök + b dışarıda (24)
    const a = await repo.ruleCounts(
      tenantId,
      [
        {
          id: 'herkes',
          rules: [{ field: 'unit', op: 'neq', value: '999999999' }],
        },
      ],
      kapsamlar().altAgacA,
    );
    expect(a.get('herkes')).toEqual({ inScope: 24, outOfScope: 24 });
  });

  it('1000 grubu aşan liste parçalara bölünür, sonuç değişmez', async () => {
    const liste = kurallar();
    const gruplar = Array.from({ length: 1100 }, (_, n) => ({
      id: `g${n}`,
      rules: liste[n % liste.length]!,
    }));
    const scope = kapsamlar().altAgacACalisan;
    const toplu = await repo.ruleCounts(tenantId, gruplar, scope);
    expect(toplu.size).toBe(1100);
    const tekler = new Map<number, unknown>();
    for (let k = 0; k < liste.length; k++) {
      tekler.set(k, await repo.ruleCount(tenantId, liste[k]!, scope));
    }
    gruplar.forEach((g, n) =>
      expect(toplu.get(g.id)).toEqual(tekler.get(n % liste.length)),
    );
  });

  it('GET /api/groups: listedeki sayılar grup başına hesapla aynı', async () => {
    await pool.query('DELETE FROM people.groups WHERE tenant_id = $1', [
      tenantId,
    ]);
    const liste = kurallar().filter((r) => r.length > 0);
    for (const [n, rules] of liste.entries()) {
      await pool.query(
        `INSERT INTO people.groups (tenant_id, name, is_dynamic, rule) VALUES ($1,$2,true,$3)`,
        [tenantId, `Sayım ${n}`, JSON.stringify({ all: rules })],
      );
    }
    const oturum = cerez(
      await sunucu
        .post('/api/auth/login')
        .send({ email: ADMIN, password: PAROLA })
        .expect(200),
    );
    const res = await sunucu
      .get('/api/groups')
      .set('Cookie', oturum)
      .expect(200);
    expect(res.body).toHaveLength(liste.length);
    const sinirsiz = kapsamlar().sinirsiz;
    for (const g of res.body as {
      name: string;
      members: number;
      outOfScope: number;
    }[]) {
      const tek = await repo.ruleCount(
        tenantId,
        liste[Number(g.name.split(' ')[1])]!,
        sinirsiz,
      );
      expect({
        ad: g.name,
        members: g.members,
        outOfScope: g.outOfScope,
      }).toEqual({
        ad: g.name,
        members: tek.inScope,
        outOfScope: tek.outOfScope,
      });
    }
  });
});
