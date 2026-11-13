// Hayali yöneticiler, yetki listesi ve yetki paketleri (tasarım 7.8). Gerçek kişi verisi DEĞİLDİR.
// Tanıtım rolleri (u-admin, u-ik, u-birim) bu depodan okunur: yetkisi değişen tanıtım kişisinin menüsü de değişir.
import type { ManagerScope, ManagerStatus, PermissionCatalog, RolePackage } from '../../managers';
import type { Permission } from '../../panel';

export const CATALOG: PermissionCatalog = {
  groups: [
    { id: 'survey', perms: [{ code: 'survey.create', sensitive: false }, { code: 'template.save', sensitive: false }, { code: 'survey.import', sensitive: false }] },
    {
      id: 'dispatch',
      perms: [
        { code: 'dispatch.send', sensitive: false }, { code: 'automation.manage', sensitive: false }, { code: 'customer.followup', sensitive: true },
        { code: 'channel.sms', sensitive: false }, { code: 'channel.portal', sensitive: false }, { code: 'channel.whatsapp', sensitive: false },
        { code: 'dispatch.named', sensitive: true },
      ],
    },
    { id: 'report', perms: [{ code: 'report.view', sensitive: false }, { code: 'report.export', sensitive: false }, { code: 'report.rawComments', sensitive: true }, { code: 'report.respondentList', sensitive: true }, { code: 'report.questionRespondents', sensitive: true }] },
    {
      id: 'directory',
      perms: [{ code: 'people.manage', sensitive: false }, { code: 'people.import', sensitive: false }, { code: 'people.revealPhone', sensitive: true }, { code: 'groups.manage', sensitive: false }],
    },
    { id: 'org', perms: [{ code: 'units.manage', sensitive: false }, { code: 'units.import', sensitive: false }] },
    { id: 'settings', perms: [{ code: 'messageTemplates.manage', sensitive: false }] },
  ],
};

export const ALL_PERMS: Permission[] = CATALOG.groups.flatMap((g) => g.perms.map((p) => p.code));
export const SENSITIVE = new Set<Permission>(CATALOG.groups.flatMap((g) => g.perms.filter((p) => p.sensitive).map((p) => p.code)));

export type StoredPackage = Omit<RolePackage, 'userCount'>;

const IK: Permission[] = ['survey.create', 'template.save', 'survey.import', 'dispatch.send', 'automation.manage', 'channel.sms', 'channel.portal',
  'dispatch.named', 'customer.followup', 'report.view', 'report.export', 'report.rawComments', 'report.respondentList', 'report.questionRespondents', 'people.manage', 'people.import', 'groups.manage'];

export const packages: StoredPackage[] = [
  { id: 'pkg-full', name: 'Tam yönetici', description: 'Anket, gönderim, rapor ve rehberin tamamı. Hassas izinler dahil değil.', builtIn: true,
    permissions: ALL_PERMS.filter((p) => !SENSITIVE.has(p)) },
  { id: 'pkg-report', name: 'Yalnız rapor', description: 'Kendisiyle paylaşılan raporları görür ve Excel alır.', builtIn: true, permissions: ['report.view', 'report.export'] },
  { id: 'pkg-dealer', name: 'Bayi sorumlusu', description: 'Bölgesindeki bayilere SMS ile gönderim yapar, rehberini yönetir.', builtIn: true,
    permissions: ['survey.create', 'dispatch.send', 'channel.sms', 'report.view', 'people.manage', 'groups.manage'] },
  { id: 'pkg-ik', name: 'Anket yöneticisi (İK)', description: 'İK ekibi için: anket, gönderim, otomatik gönderim ve rapor.', builtIn: false, permissions: IK },
  { id: 'pkg-dir', name: 'Rehber sorumlusu', description: 'Kişi, grup ve birim kayıtlarını yönetir; anket göndermez.', builtIn: false,
    permissions: ['people.manage', 'people.import', 'groups.manage', 'units.manage'] },
];

export interface StoredManager {
  id: string;
  name: string;
  email: string;
  portalSub: string;
  parentId: string | null;
  isAdmin: boolean;
  packageId: string | null;
  extra: Permission[];
  removed: Permission[];
  sensitiveUntil: Partial<Record<Permission, string | null>>;
  scope: ManagerScope;
  status: ManagerStatus;
  lastLoginAt: string | null;
  firstLoginAt: string;
  portalTitle: string | null;
  portalUnit: string | null;
  transfers: { at: string; from: string; to: string; count: number }[];
  version: number;
}

const ago = (h: number) => new Date(Date.now() - h * 3600000).toISOString();
const ALL_TYPES: ManagerScope['types'] = ['employee', 'customer', 'stakeholder'];

type Seed = Pick<StoredManager, 'id' | 'name' | 'portalSub'> & Partial<StoredManager>;
const make = (s: Seed): StoredManager => ({
  email: '', parentId: null, isAdmin: false, packageId: null, extra: [], removed: [], sensitiveUntil: {},
  scope: { unitIds: [], types: ALL_TYPES }, status: 'active', lastLoginAt: ago(30), firstLoginAt: ago(24 * 90),
  portalTitle: null, portalUnit: null, transfers: [], version: 1, ...s,
});

// Kapsam: seçilen birimler; her biri alt birimlerini (sonradan eklenenler dahil) kapsar.
// Boş liste = kapsam yok; adminin kapsamı her zaman tüm şirkettir.
const ALL_UNITS = ['u1'];

export const managers: StoredManager[] = [
  make({ id: 'u-admin', name: 'Abdulkadir K.', email: 'admin@ozbag.example', portalSub: 'P-0001', isAdmin: true, lastLoginAt: ago(0.2), scope: { unitIds: ALL_UNITS, types: ALL_TYPES } }),
  make({ id: 'u-ik', name: 'Ayşe Kaya', email: 'ayse.kaya@ozbag.example', portalSub: 'P-0107', parentId: 'u-admin', packageId: 'pkg-ik',
    sensitiveUntil: { 'dispatch.named': null, 'customer.followup': null }, lastLoginAt: ago(1),
    scope: { unitIds: ALL_UNITS, types: ALL_TYPES } }),
  make({ id: 'u-birim', name: 'Mehmet Ak', email: 'mehmet.ak@ozbag.example', portalSub: 'P-0230', parentId: 'u-ik', packageId: 'pkg-dir', lastLoginAt: ago(26),
    scope: { unitIds: ['u4'], types: ['employee'] } }),
  make({ id: 'u-4', name: 'Selin Doğan', email: 'selin.dogan@ozbag.example', portalSub: 'P-0145', parentId: 'u-ik', packageId: 'pkg-report', lastLoginAt: ago(72),
    scope: { unitIds: ['u3'], types: ['employee'] } }),
  make({ id: 'u-5', name: 'Burak Çelik', email: 'burak.celik@ozbag.example', portalSub: 'P-0312', parentId: 'u-admin', packageId: 'pkg-dealer', lastLoginAt: ago(5),
    scope: { unitIds: ['u20'], types: ['customer', 'stakeholder'] } }),
  make({ id: 'u-6', name: 'Elif Arslan', email: 'elif.arslan@ozbag.example', portalSub: 'P-0318', parentId: 'u-5', packageId: 'pkg-dealer', lastLoginAt: ago(50),
    scope: { unitIds: ['u21'], types: ['customer'] } }),
  make({ id: 'u-7', name: 'Oğuz Kurt', email: 'oguz.kurt@ozbag.example', portalSub: 'P-0322', parentId: 'u-5', packageId: 'pkg-dealer', lastLoginAt: ago(200),
    scope: { unitIds: ['u22'], types: ['customer', 'stakeholder'] } }),
  make({ id: 'u-8', name: 'Murat Koç', email: 'murat.koc@ozbag.example', portalSub: 'P-0201', parentId: 'u-ik', packageId: 'pkg-full', removed: ['automation.manage'], lastLoginAt: ago(8),
    scope: { unitIds: ['u4'], types: ['employee'] } }),
  make({ id: 'u-9', name: 'Derya Polat', email: 'derya.polat@ozbag.example', portalSub: 'P-0150', parentId: 'u-ik', packageId: 'pkg-ik', removed: ['automation.manage', 'customer.followup', 'dispatch.named'],
    lastLoginAt: ago(3), scope: { unitIds: ['u3'], types: ['employee'] } }),
  make({ id: 'u-10', name: 'Can Yıldız', email: 'can.yildiz@ozbag.example', portalSub: 'P-0119', parentId: 'u-ik', packageId: 'pkg-report', status: 'inactive', lastLoginAt: ago(24 * 60),
    scope: { unitIds: ['u10'], types: ['employee'] } }),
  make({ id: 'u-11', name: 'Gizem Şahin', email: '', portalSub: 'P-0410', status: 'pending', lastLoginAt: ago(1), firstLoginAt: ago(1), portalTitle: 'Kalite Uzmanı', portalUnit: 'Kalite' }),
  make({ id: 'u-12', name: 'Hakan Öztürk', email: '', portalSub: 'P-0415', status: 'pending', lastLoginAt: ago(20), firstLoginAt: ago(20), portalTitle: 'Bölge Satış Müdürü', portalUnit: 'İç Anadolu Bölgesi' }),
];

/** Bugün geçerli yetkiler: admin hepsi; değilse paket + ek − çıkarılan; süresi dolmuş hassas izin düşer; pasif/onaysız kişide yok */
export function effectivePerms(m: StoredManager): Permission[] {
  if (m.status !== 'active') return [];
  if (m.isAdmin) return ALL_PERMS;
  const pkg = packages.find((p) => p.id === m.packageId)?.permissions ?? [];
  const today = new Date().toISOString().slice(0, 10);
  return ALL_PERMS.filter((p) => (pkg.includes(p) || m.extra.includes(p)) && !m.removed.includes(p))
    .filter((p) => { const u = m.sensitiveUntil[p]; return !SENSITIVE.has(p) || !u || u >= today; });
}

/** Görünen paket adı (admin için "Admin") */
export const packageNameOf = (m: StoredManager) => (m.isAdmin ? 'Admin' : packages.find((p) => p.id === m.packageId)?.name ?? null);
