// Sol menü tanımı (tasarım 6.2). Yetkisi olmayan öğe soluk gösterilmez, hiç görünmez.
import type { ComponentType } from 'react';
import {
  BarChart3, Building2, ClipboardList, FileText, LayoutDashboard, ListChecks, ScrollText, Send, Settings, ShieldCheck, Users,
} from 'lucide-react';
import type { Me } from '@anket/api';
import { can, hasManagement } from './auth';

export interface MenuItem {
  key: string; // çeviri anahtarı: panel:menu.<key>
  to: string;
  icon: ComponentType<{ size?: number }>;
  group?: 'groupWork' | 'groupDirectory' | 'groupAdmin';
  visible: (me: Me) => boolean;
}

export const MENU: MenuItem[] = [
  // "Çalışma Alanı": anket yönetim ekranları
  { key: 'dashboard', to: '/', icon: LayoutDashboard, group: 'groupWork', visible: hasManagement },
  { key: 'surveys', to: '/anketler', icon: ClipboardList, group: 'groupWork', visible: (m) => can(m, 'survey.create') },
  { key: 'templates', to: '/sablonlar', icon: FileText, group: 'groupWork', visible: (m) => can(m, 'survey.create') },
  { key: 'dispatches', to: '/gonderimler', icon: Send, group: 'groupWork', visible: (m) => can(m, ['dispatch.send', 'automation.manage']) },
  { key: 'reports', to: '/raporlar', icon: BarChart3, group: 'groupWork', visible: (m) => can(m, 'report.view') },
  // Faz 6: aksiyon takibi (görme ya da yönetme izni)
  { key: 'actions', to: '/aksiyonlar', icon: ListChecks, group: 'groupWork', visible: (m) => can(m, ['action.view', 'action.manage']) },
  // Yalnız grup yetkisi olan yönetici de rehbere girer; /kisiler onu Gruplar sekmesine yönlendirir
  { key: 'people', to: '/kisiler', icon: Users, group: 'groupDirectory', visible: (m) => can(m, ['people.manage', 'groups.manage']) },
  { key: 'units', to: '/birimler', icon: Building2, group: 'groupDirectory', visible: (m) => can(m, ['units.manage', 'people.manage']) },
  { key: 'managers', to: '/yoneticiler', icon: ShieldCheck, group: 'groupAdmin', visible: (m) => m.isAdmin },
  { key: 'settings', to: '/ayarlar', icon: Settings, group: 'groupAdmin', visible: (m) => m.isAdmin || can(m, 'messageTemplates.manage') },
  { key: 'logs', to: '/loglar', icon: ScrollText, group: 'groupAdmin', visible: (m) => m.isAdmin },
];

/** Adrese karşılık gelen menü öğesi (üst bardaki sayfa adı için) */
export function findMenuItem(pathname: string): MenuItem | undefined {
  if (pathname === '/') return MENU.find((m) => m.to === '/');
  return MENU.find((m) => m.to !== '/' && pathname.startsWith(m.to));
}
