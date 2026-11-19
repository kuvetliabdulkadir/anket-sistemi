// Kapsam (yöneticinin neyi görebildiği) hesabı. Veritabanı kapsamı kendiliğinden daraltmaz;
// kural burada kurulur, sorgulara ltree koşulu olarak eklenir.
//
// Bir rol ataması (iam.role_assignments) şunu söyler:
//   unit_path = NULL                  → kapsam sınırı yok (tüm kurum)
//   unit_path = 'merkez.uretim'       → o birim
//   include_descendants = true        → o birim VE altındakiler
//
// ltree operatörleri: `<@` "şu yolun altında mı", `=` tam eşitlik.

/** Tek bir rol atamasının kapsamı. */
export interface ScopeRow {
  unitPath: string | null;
  includeDescendants: boolean;
  /** Anket kapsamı (jsonb): belirli anketlere sınırlı atamalarda dolu. */
  surveyScope: unknown | null;
}

/** Hesaplanmış kapsam. */
export interface Scope {
  /** true ise sınır yok: kullanıcı tüm kurumu görür. */
  unlimited: boolean;
  /** Alt birimleriyle birlikte görülen yollar. */
  subtreePaths: string[];
  /** Yalnız kendisi görülen (alt birimleri hariç) yollar. */
  exactPaths: string[];
}

/**
 * Rol atamalarını tek bir kapsama indirir.
 * Atamalar **toplanır** (birleşim): iki rolü olan kullanıcı ikisinin kapsamını da görür.
 * Hiç atama yoksa kapsam boştur — yani hiçbir şey görmez (sınırsız DEĞİL).
 */
export function buildScope(rows: readonly ScopeRow[], isSuperAdmin = false): Scope {
  if (isSuperAdmin) return { unlimited: true, subtreePaths: [], exactPaths: [] };

  const subtree = new Set<string>();
  const exact = new Set<string>();
  let unlimited = false;

  for (const r of rows) {
    if (r.unitPath == null) {
      // Birimsiz atama = kurum geneli yetki.
      unlimited = true;
      continue;
    }
    if (r.includeDescendants) subtree.add(r.unitPath);
    else exact.add(r.unitPath);
  }

  if (unlimited) return { unlimited: true, subtreePaths: [], exactPaths: [] };

  // Bir yol zaten alt ağacıyla kapsanıyorsa, onu ayrıca "tam eşitlik" listesinde tutmak gereksiz.
  for (const p of exact) {
    if (isCoveredBySubtree(p, subtree)) exact.delete(p);
  }
  // Alt ağaç yolları birbirini kapsıyorsa küçüğü atılır (merkez varsa merkez.uretim gereksiz).
  // Kopya üzerinde dönülüyor: döngü içinde kümeden başka eleman silindiği için gerekli.
  // oxlint-disable-next-line unicorn/no-useless-spread
  for (const p of [...subtree]) {
    if (hasStrictAncestorIn(p, subtree)) subtree.delete(p);
  }

  return { unlimited: false, subtreePaths: [...subtree], exactPaths: [...exact] };
}

/** Kapsam hiçbir şeyi içermiyor mu? (atama yok → hiçbir kayıt görünmez) */
export function isEmptyScope(s: Scope): boolean {
  return !s.unlimited && s.subtreePaths.length === 0 && s.exactPaths.length === 0;
}

/** Verilen birim yolu bu kapsamın içinde mi? */
export function scopeCovers(s: Scope, unitPath: string): boolean {
  if (s.unlimited) return true;
  if (s.exactPaths.includes(unitPath)) return true;
  return s.subtreePaths.some((p) => unitPath === p || unitPath.startsWith(p + '.'));
}

function isCoveredBySubtree(path: string, subtree: ReadonlySet<string>): boolean {
  for (const p of subtree) {
    if (path === p || path.startsWith(p + '.')) return true;
  }
  return false;
}

function hasStrictAncestorIn(path: string, kume: ReadonlySet<string>): boolean {
  for (const p of kume) {
    if (p !== path && path.startsWith(p + '.')) return true;
  }
  return false;
}
