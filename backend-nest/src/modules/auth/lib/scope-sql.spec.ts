// kapsamSql testleri: üretilen SQL metni ve parametreleri (veritabanı açılmaz).
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { describe, expect, it } from 'vitest';
import { buildScope } from './scope.js';
import { kapsamSql, kisiKapsamSql } from './scope-sql.js';

const db = new Kysely<unknown>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (k) => new PostgresIntrospector(k),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});
const derle = (x: ReturnType<typeof kapsamSql>) => x.compile(db);

describe('kapsamSql', () => {
  it('süper yönetici: TRUE', () => {
    expect(derle(kapsamSql(buildScope([], true), 'u.path')).sql).toBe('TRUE');
  });

  it('atama yok: FALSE (hiçbir şey görünmez)', () => {
    expect(derle(kapsamSql(buildScope([]), 'cu.path')).sql).toBe('FALSE');
  });

  it('alt ağaç ve tek birim yolları VEYA ile, verilen kolonla', () => {
    const scope = { unlimited: false, subtreePaths: ['u1.u2'], exactPaths: ['u1.u9'] } as ReturnType<typeof buildScope>;
    const c = derle(kapsamSql(scope, 'cu.path'));
    expect(c.sql).toBe('("cu"."path" <@ $1::ltree OR "cu"."path" = $2::ltree)');
    expect(c.parameters).toEqual(['u1.u2', 'u1.u9']);
  });

  it('yol metni SQL\'e gömülmez, parametre olur', () => {
    const scope = { unlimited: false, subtreePaths: ["u1'; DROP TABLE x; --"], exactPaths: [] } as unknown as ReturnType<
      typeof buildScope
    >;
    const c = derle(kapsamSql(scope, 'u.path'));
    expect(c.sql).toBe('("u"."path" <@ $1::ltree)');
    expect(c.parameters).toEqual(["u1'; DROP TABLE x; --"]);
  });

  it('kişi türü sınırı: cevapta r.person_type, davette i.person_type_snap, kişide rollerden biri; birimde yok', () => {
    const scope = buildScope([{ unitPath: null, includeDescendants: true, surveyScope: null, personTypes: ['dealer'] }]);
    const r = derle(kapsamSql(scope, 'r.unit_path'));
    expect(r.sql).toBe('(TRUE AND "r"."person_type"::text = ANY($1::text[]))');
    expect(r.parameters).toEqual([['dealer']]);
    expect(derle(kapsamSql(scope, 'i.unit_path_snap')).sql).toContain('"i"."person_type_snap"');
    expect(derle(kapsamSql(scope, 'u.path')).sql).toBe('TRUE');
    const k = derle(kisiKapsamSql(scope));
    expect(k.sql).toContain('kpr.person_id = p.id');
    expect(k.parameters).toEqual([['dealer']]);
  });
});
