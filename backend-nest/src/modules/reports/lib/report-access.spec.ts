// raporErisimSql testleri: üretilen SQL ve parametreler (veritabanı açılmaz); sistem oturumu taklit edilemez.
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler, sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { raporErisimSql, raporKimi, sistemOturumu } from './report-access.js';

const db = new Kysely<unknown>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (k) => new PostgresIntrospector(k),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});

describe('raporErisimSql', () => {
  it('kullanıcı: standart VEYA sahip VEYA listede; kimlik parametre olur', () => {
    const c = raporErisimSql({ userId: '42', sistem: false, superAdmin: false }, sql`s.id`).compile(db);
    expect(c.sql).toContain("es.report_access = 'standard'");
    expect(c.sql).toContain('es.owner_id = $1::bigint');
    expect(c.sql).toContain('survey.report_viewers');
    expect(c.sql).not.toContain('42');
    expect(c.parameters).toEqual(['42', '42', '42']);
  });

  it('süper yönetici bayrağı verilmezse kullanıcı kaydından bakılır', () => {
    expect(raporErisimSql({ userId: '42', sistem: false }, sql`s.id`).compile(db).sql).toContain('eu.is_super_admin');
  });

  it('sistem oturumu: TRUE', () => {
    expect(raporErisimSql({ userId: '0', sistem: true, superAdmin: true }, sql`s.id`).compile(db).sql).toBe('TRUE');
  });

  it('süper yönetici: TRUE (özel erişime tabi değil)', () => {
    expect(raporErisimSql({ userId: '7', sistem: false, superAdmin: true }, sql`s.id`).compile(db).sql).toBe('TRUE');
  });
});

describe('raporKimi', () => {
  it('fabrikadan gelen oturum sistemdir', () => {
    expect(raporKimi(sistemOturumu('1')).sistem).toBe(true);
  });

  it('aynı alanları taşıyan kopya (istekten gelebilecek nesne) sistem DEĞİLDİR', () => {
    const kopya = { ...sistemOturumu('1') };
    expect(raporKimi(kopya).sistem).toBe(false);
  });

  it('süper yönetici kullanıcı sistem değildir', () => {
    const o = { ...sistemOturumu('1'), userId: '7', sessionId: 's' };
    expect(raporKimi(o)).toEqual({ userId: '7', sistem: false, superAdmin: true });
  });
});
