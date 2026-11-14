// Sol menü tanımı (tasarım 6.2). Yetkisi olmayan öğe soluk gösterilmez, hiç görünmez.
// "step": tanıtım sürümünde ekranın hangi adımda ekleneceği.
import type { ComponentType } from 'react';
import {
  BarChart3, Building2, ClipboardList, FileText, Inbox, LayoutDashboard, ScrollText, Send, Settings, ShieldCheck, Users,
} from 'lucide-react';
import type { Me } from '@anket/api';
import { can, hasManagement } from './auth';

export interface MenuItem {
  key: string; // çeviri anahtarı: panel:menu.<key>
  to: string;
  icon: ComponentType<{ size?: number }>;
  group?: 'groupPersonal' | 'groupWork' | 'groupDirectory' | 'groupAdmin';
  visible: (me: Me) => boolean;
  step?: number;
}

export const MENU: MenuItem[] = [
  // "Bana Özel": her kullanıcıda görünen kişisel alan (en üstte, kendi grubu)
  { key: 'pending', to: '/bekleyen', icon: Inbox, group: 'groupPersonal', visible: () => true },
  // "Çalışma Alanı": anket yönetim ekranları
  { key: 'dashboard', to: '/', icon: LayoutDashboard, group: 'groupWork', visible: hasManagement, step: 4 },
  { key: 'surveys', to: '/anketler', icon: ClipboardList, group: 'groupWork', visible: (m) => can(m, 'survey.create'), step: 4 },
  { key: 'templates', to: '/sablonlar', icon: FileText, group: 'groupWork', visible: (m) => can(m, 'survey.create'), step: 4 },
  { key: 'dispatches', to: '/gonderimler', icon: Send, group: 'groupWork', visible: (m) => can(m, ['dispatch.send', 'automation.manage']), step: 5 },
  { key: 'reports', to: '/raporlar', icon: BarChart3, group: 'groupWork', visible: (m) => can(m, 'report.view'), step: 6 },
  // Yalnız grup yetkisi olan yönetici de rehbere girer; /kisiler onu Gruplar sekmesine yönlendirir
  { key: 'people', to: '/kisiler', icon: Users, group: 'groupDirectory', visible: (m) => can(m, ['people.manage', 'groups.manage']), step: 7 },
  { key: 'units', to: '/birimler', icon: Building2, group: 'groupDirectory', visible: (m) => can(m, ['units.manage', 'people.manage']), step: 7 },
  { key: 'managers', to: '/yoneticiler', icon: ShieldCheck, group: 'groupAdmin', visible: (m) => m.isAdmin, step: 8 },
  { key: 'settings', to: '/ayarlar', icon: Settings, group: 'groupAdmin', visible: (m) => m.isAdmin || can(m, 'messageTemplates.manage'), step: 8 },
  { key: 'logs', to: '/loglar', icon: ScrollText, group: 'groupAdmin', visible: (m) => m.isAdmin, step: 8 },
];

/** Adrese karşılık gelen menü öğesi (üst bardaki sayfa adı için) */
export function findMenuItem(pathname: string): MenuItem | undefined {
  if (pathname === '/') return MENU.find((m) => m.to === '/');
  return MENU.find((m) => m.to !== '/' && pathname.startsWith(m.to));
}
