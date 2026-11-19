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
  const yol = sql.ref(kolon);
  const parcalar = [
    ...scope.subtreePaths.map((p) => sql`${yol} <@ ${p}::ltree`),
    ...scope.exactPaths.map((p) => sql`${yol} = ${p}::ltree`),
  ];
  if (parcalar.length === 0) return sql`FALSE`;
  return sql`(${sql.join(parcalar, sql` OR `)})`;
}
