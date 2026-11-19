// Dinamik grubun kayıtlı kuralını (people.groups.rule) koşul listesine çevirir.
// Kayıt {"all":[...]} ya da düz dizi olabilir. Gruplar ve kitle hesabı (dispatch) kullanır.
import type { GroupRule } from '../groups.types.js';

export function rulesOf(g: {
  is_dynamic: boolean;
  rule: unknown;
}): GroupRule[] {
  if (!g.is_dynamic || g.rule == null) return [];
  const ham = g.rule as { all?: unknown };
  const liste = Array.isArray(ham)
    ? ham
    : Array.isArray(ham.all)
      ? ham.all
      : [];
  return liste as GroupRule[];
}
