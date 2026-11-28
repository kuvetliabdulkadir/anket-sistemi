// Kapsam (yöneticinin neyi görebildiği) hesabı. Veritabanı kapsamı kendiliğinden daraltmaz;
// kural burada kurulur, sorgulara ltree koşulu olarak eklenir.
//
// Bir rol ataması (iam.role_assignments) şunu söyler:
//   unit_path = NULL                  → kapsam sınırı yok (tüm kurum)
//   unit_path = 'merkez.uretim'       → o birim
//   include_descendants = true        → o birim VE altındakiler
//   person_types = NULL / ['dealer'…] → kişi türü sınırı (28 Kasım): kişinin rollerinden BİRİ
//                                        listede olmalı; davet/cevapta anlık görüntüdeki tür
//
// ltree operatörleri: `<@` "şu yolun altında mı", `=` tam eşitlik.

/** Tek bir rol atamasının kapsamı. */
export interface ScopeRow {
  unitPath: string | null;
  includeDescendants: boolean;
  /** Anket kapsamı (jsonb): belirli anketlere sınırlı atamalarda dolu. */
  surveyScope: unknown | null;
  /** Kişi türü sınırı; null = sınır yok. */
  personTypes?: string[] | null;
}

/** Hesaplanmış kapsam. */
export interface Scope {
  /** true ise HİÇ sınır yok: tüm birimler ve tüm kişi türleri. */
  unlimited: boolean;
  /** Birim sınırı yok (kurum geneli); kişi türü sınırı yine olabilir. */
  allUnits: boolean;
  /** Görülen kişi türleri (rol kodu); null = tür sınırı yok. */
  types: string[] | null;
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
  if (isSuperAdmin) return { unlimited: true, allUnits: true, types: null, subtreePaths: [], exactPaths: [] };

  const subtree = new Set<string>();
  const exact = new Set<string>();
  let allUnits = false;
  // Türler birleşim; türsüz (NULL) tek atama bile varsa tür sınırı yok
  let turSiniri = rows.length > 0;
  const turler = new Set<string>();

  for (const r of rows) {
    if (r.personTypes == null || r.personTypes.length === 0) turSiniri = false;
    else r.personTypes.forEach((t) => turler.add(t));
    if (r.unitPath == null) {
      // Birimsiz atama = kurum geneli yetki.
      allUnits = true;
      continue;
    }
    if (r.includeDescendants) subtree.add(r.unitPath);
    else exact.add(r.unitPath);
  }
  const types = turSiniri ? [...turler].sort() : null;

  if (allUnits) return { unlimited: types === null, allUnits: true, types, subtreePaths: [], exactPaths: [] };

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

  return { unlimited: false, allUnits: false, types, subtreePaths: [...subtree], exactPaths: [...exact] };
}

/** Kapsam hiçbir şeyi içermiyor mu? (atama yok → hiçbir kayıt görünmez) */
export function isEmptyScope(s: Scope): boolean {
  return !s.allUnits && s.subtreePaths.length === 0 && s.exactPaths.length === 0;
}

/** Verilen birim yolu bu kapsamın içinde mi? (yalnız birim boyutu) */
export function scopeCovers(s: Scope, unitPath: string): boolean {
  if (s.allUnits) return true;
  if (s.exactPaths.includes(unitPath)) return true;
  return s.subtreePaths.some((p) => unitPath === p || unitPath.startsWith(p + '.'));
}

/** Kişi görülebilir mi: birimi kapsamda VE (tür sınırı yoksa ya da) rollerinden biri izinli. */
export function scopeCoversPerson(s: Scope, unitPath: string, roles: readonly string[]): boolean {
  if (s.unlimited) return true;
  if (!scopeCovers(s, unitPath)) return false;
  return s.types == null || roles.some((r) => s.types!.includes(r));
}

/** Bu rol kümesiyle kişi yazılabilir mi (oluşturma/güncelleme): her rol izinli türlerde olmalı. */
export function typesAllow(s: Scope, roles: readonly string[]): boolean {
  return s.types == null || roles.every((r) => s.types!.includes(r));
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
