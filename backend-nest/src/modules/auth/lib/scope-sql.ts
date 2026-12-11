// Kapsam koşulunun SQL karşılığı: "bu kullanıcı hangi birimleri görür".
//
// GÜVENLİK KURALI, TEK YER. 18 Kasım 2026'ya kadar aynı 12 satır dört repository'de kopyaydı
// (groups, people, sync, units); biri düzeltilip öteki unutulsaydı veri sızardı. Bellekteki
// karşılığı scope.ts → scopeCovers; ikisi aynı kuralı söyler:
//   - sınırsız kapsam (süper yönetici) → TRUE
//   - kapsam boş (atama yok)          → FALSE: hiçbir şey görünmez
//   - alt ağaç yolu → path <@ yol ; tek birim yolu → path = yol ; aralarında VEYA
import { sql, type RawBuilder } from 'kysely';
import type { Scope } from './scope.js';

/**
 * Birim yolunun bulunduğu kolon: sorgudaki birim tablosu takma adıyla.
 * Raporlar (Faz 4): cevap anındaki birim (r.unit_path) ve davet anındaki birim (i.unit_path_snap).
 */
export type YolKolonu =
  'u.path' | 'cu.path' | 'r.unit_path' | 'i.unit_path_snap';

export function kapsamSql(scope: Scope, kolon: YolKolonu): RawBuilder<unknown> {
  if (scope.unlimited) return sql`TRUE`;
  const birim = birimSql(scope, kolon);
  // Kişi türü: davet ve cevapta anlık görüntüdeki tür; birim/kişi tablosunda burada eklenmez
  // (kişi sorguları kisiKapsamSql kullanır, birim listelerinde tür yok).
  const tur =
    kolon === 'r.unit_path'
      ? turSql(scope, sql.ref('r.person_type'))
      : kolon === 'i.unit_path_snap'
        ? turSql(scope, sql.ref('i.person_type_snap'))
        : null;
  return tur ? sql`(${birim} AND ${tur})` : birim;
}

/** Kişi sorgusunda birim ve rol kapsamı. Roller önceden gruplanmışsa diziyi kullanır. */
export function kisiKapsamSql(scope: Scope, roller?: RawBuilder<unknown>): RawBuilder<unknown> {
  if (scope.unlimited) return sql`TRUE`;
  const birim = birimSql(scope, 'cu.path');
  if (scope.types == null) return birim;
  const tur = roller
    ? sql`${roller} && ${scope.types}::text[]`
    : sql`EXISTS (
        SELECT 1 FROM people.person_roles kpr JOIN people.roles kro ON kro.id = kpr.role_id
         WHERE kpr.person_id = p.id AND kro.code = ANY(${scope.types}::text[]))`;
  return sql`(${birim} AND ${tur})`;
}

/** Tek bir tür sütunu (davet / cevap anlık görüntüsü) izinli türlerde mi. */
function turSql(scope: Scope, kolon: RawBuilder<unknown>): RawBuilder<unknown> | null {
  if (scope.types == null) return null;
  return sql`${kolon}::text = ANY(${scope.types}::text[])`;
}

/** Yalnız birim boyutu. */
function birimSql(scope: Scope, kolon: YolKolonu): RawBuilder<unknown> {
  if (scope.allUnits) return sql`TRUE`;
  const yol = sql.ref(kolon);
  const parcalar = [
    ...scope.subtreePaths.map((p) => sql`${yol} <@ ${p}::ltree`),
    ...scope.exactPaths.map((p) => sql`${yol} = ${p}::ltree`),
  ];
  if (parcalar.length === 0) return sql`FALSE`;
  return sql`(${sql.join(parcalar, sql` OR `)})`;
}
