// Kişi rolleri şemasının (göç 028) testleri. Nest uygulaması açılmıyor; sınanan şey
// doğrudan veritabanı: tetikleyici, kısıtlar, kolon tipleri ve göçün veri taşıması.
//
// Çalıştırma: npm run test:e2e
//
// Kendi kiracısını ('e2e-roles') her çalıştırmada SİLİP yeniden açar — tetikleyicinin
// gerçekten yeni satırda çalıştığını görmek için kiracının yeni olması gerekiyor.
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let pool: Pool;
let tenantId: string;

beforeAll(async () => {
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query('DELETE FROM people.roles WHERE tenant_id IN (SELECT id FROM sys.tenants WHERE slug = $1)', ['e2e-roles']);
  await pool.query('DELETE FROM sys.tenants WHERE slug = $1', ['e2e-roles']);
  tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Roller','e2e-roles') RETURNING id`,
    )
  ).rows[0]!.id;
});

afterAll(async () => {
  await pool?.query('DELETE FROM people.roles WHERE tenant_id = $1', [tenantId]);
  await pool?.query('DELETE FROM sys.tenants WHERE id = $1', [tenantId]);
  await pool?.end();
});

describe('sistem rolleri', () => {
  it('yeni kiracıda üç sistem rolü kendiliğinden açılır', async () => {
    const { rows } = await pool.query<{ code: string; name: string; is_system: boolean }>(
      'SELECT code, name, is_system FROM people.roles WHERE tenant_id = $1 ORDER BY sort',
      [tenantId],
    );

    expect(rows.map((r) => r.code)).toEqual(['employee', 'customer', 'stakeholder']);
    expect(rows.map((r) => r.name)).toEqual(['Çalışan', 'Müşteri', 'Paydaş']);
    expect(rows.every((r) => r.is_system)).toBe(true);
  });

  it('aynı kiracıda aynı kod ikinci kez yazılamaz', async () => {
    await expect(
      pool.query(`INSERT INTO people.roles (tenant_id, code, name) VALUES ($1,'employee','Kopya')`, [
        tenantId,
      ]),
    ).rejects.toThrow(/roles_tenant_id_code_key/);
  });

  it('kod ASCII küçük harf olmak zorunda', async () => {
    // Kod rapor anlık görüntülerinde metin olarak kalıyor; ekran adı ayrı kolonda.
    for (const kotu of ['Çalışan', 'Employee', '1rol', 'rol-kodu']) {
      await expect(
        pool.query(`INSERT INTO people.roles (tenant_id, code, name) VALUES ($1,$2,'Deneme')`, [
          tenantId,
          kotu,
        ]),
      ).rejects.toThrow(/roles_code_check/);
    }
  });
});

describe('anlık görüntü kolonları', () => {
  // Kurumun eklediği rol enum'a giremez; davet/cevap/rapor kolonları rol kodunu metin tutar.
  const beklenen = [
    ['dist', 'invitations', 'person_type_snap'],
    ['resp', 'responses', 'person_type'],
    ['report', 'agg_participation', 'person_type'],
    ['report', 'agg_question', 'person_type'],
    ['survey', 'templates', 'suggested_audience'],
  ] as const;

  it.each(beklenen)('%s.%s.%s artık text', async (sema, tablo, kolon) => {
    const { rows } = await pool.query<{ data_type: string }>(
      `SELECT data_type FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2 AND column_name = $3`,
      [sema, tablo, kolon],
    );

    expect(rows[0]?.data_type).toBe('text');
  });

  it('yönetici kapsamının kişi türü boyutu text dizisi', async () => {
    const { rows } = await pool.query<{ udt_name: string }>(
      `SELECT udt_name FROM information_schema.columns
       WHERE table_schema = 'iam' AND table_name = 'role_assignments'
         AND column_name = 'person_types'`,
    );

    expect(rows[0]?.udt_name).toBe('_text');
  });
});

describe('rol bağı kişinin parçası', () => {
  it('kişi silinince rolleri de siliniyor', async () => {
    // 028 her kişiye rol bağladığı için düz yabancı anahtar, kişi silen her yolu
    // (testlerin temizliği ve saklama süresi dolunca kalıcı silme) kilitliyordu → 029.
    const { rows } = await pool.query<{ delete_rule: string }>(
      `SELECT rc.delete_rule
         FROM information_schema.referential_constraints rc
         JOIN information_schema.table_constraints tc
           ON tc.constraint_name = rc.constraint_name
          AND tc.constraint_schema = rc.constraint_schema
        WHERE tc.table_schema = 'people' AND tc.table_name = 'person_roles'
          AND tc.constraint_name = 'person_roles_person_id_fkey'`,
    );

    expect(rows[0]?.delete_rule).toBe('CASCADE');
  });
});

describe('göçün veri taşıması', () => {
  it('göçten önce var olan her kişinin en az bir rolü var', async () => {
    // Göçten SONRA açılan kişiler bu testin dışında: onlara rolü uygulama katmanı
    // yazacak (planın 4. adımı). Sınır olarak göçün uygulanma zamanı kullanılıyor.
    const { rows } = await pool.query<{ eksik: string }>(
      `SELECT count(*)::text AS eksik
       FROM people.persons p
       WHERE p.created_at < (SELECT applied_at FROM public.schema_migrations
                             WHERE filename = '028_person_roles.sql')
         AND NOT EXISTS (SELECT 1 FROM people.person_roles pr WHERE pr.person_id = p.id)`,
    );

    expect(rows[0]!.eksik).toBe('0');
  });

  it('rol kişiyle aynı kiracıda', async () => {
    const { rows } = await pool.query<{ yabanci: string }>(
      `SELECT count(*)::text AS yabanci
       FROM people.person_roles pr
       JOIN people.persons p ON p.id = pr.person_id
       JOIN people.roles r ON r.id = pr.role_id
       WHERE r.tenant_id <> p.tenant_id`,
    );

    expect(rows[0]!.yabanci).toBe('0');
  });

  it('tek rollü kişide rol kodu eski türle aynı', async () => {
    // Çoklu rol henüz hiçbir yerden yazılmıyor; ikinci rol eklenince bu test
    // yalnız tek rollü kişilere bakmaya devam eder.
    const { rows } = await pool.query<{ uyusmaz: string }>(
      `SELECT count(*)::text AS uyusmaz
       FROM people.persons p
       JOIN people.person_roles pr ON pr.person_id = p.id
       JOIN people.roles r ON r.id = pr.role_id
       WHERE (SELECT count(*) FROM people.person_roles x WHERE x.person_id = p.id) = 1
         AND r.code <> p.type::text`,
    );

    expect(rows[0]!.uyusmaz).toBe('0');
  });
});
