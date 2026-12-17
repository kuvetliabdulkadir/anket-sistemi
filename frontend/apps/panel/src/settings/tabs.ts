// Ayarlar sekmeleri (tasarım 7.9): adres, ikon, kim görür, bileşen. Sıra menüdeki sıradır.
import type { ComponentType } from 'react';
import {
  Archive, Building2, FolderTree, Mail, Plug, MessageSquareText, MessagesSquare, MonitorSmartphone, Settings2, Smartphone, Tags, UsersRound, Zap,
} from 'lucide-react';
import type { Me } from '@anket/api';
import { can } from '../auth';
import { CategoriesTab } from './categories/CategoriesTab';
import { EmailTab } from './email/EmailTab';
import { FillTab } from './fill/FillTab';
import { GeneralTab } from './general/GeneralTab';
import { RetentionTab } from './retention/RetentionTab';
import { RolesTab } from './roles/RolesTab';
import { SmsTab } from './sms/SmsTab';
import { WhatsappTab } from './sms/WhatsappTab';
import { EventSourceTab, IntegrationsTab, PeopleSourceTab } from './sources/SourceTabs';
import { TagsTab } from './tags/TagsTab';
import { TemplatesTab } from './templates/TemplatesTab';

export interface SettingTab {
  slug: string; // adres ve çeviri anahtarı (admin:set.tab.<slug>)
  icon: ComponentType<{ size?: number }>;
  visible: (me: Me) => boolean;
  component: ComponentType;
  soon?: boolean; // "yakında" etiketi
}

const admin = (m: Me) => m.isAdmin;

export const settingTabs: SettingTab[] = [
  { slug: 'genel', icon: Settings2, visible: admin, component: GeneralTab },
  { slug: 'sms', icon: Smartphone, visible: admin, component: SmsTab },
  { slug: 'whatsapp', icon: MessagesSquare, visible: admin, component: WhatsappTab },
  { slug: 'e-posta', icon: Mail, visible: admin, component: EmailTab },
  { slug: 'mesaj-sablonlari', icon: MessageSquareText, visible: (m) => can(m, 'messageTemplates.manage'), component: TemplatesTab },
  { slug: 'doldurma', icon: MonitorSmartphone, visible: admin, component: FillTab },
  { slug: 'kisi-rolleri', icon: UsersRound, visible: admin, component: RolesTab },
  { slug: 'kisi-kaynagi', icon: Building2, visible: admin, component: PeopleSourceTab },
  { slug: 'entegrasyonlar', icon: Plug, visible: admin, component: IntegrationsTab },
  { slug: 'olay-kaynagi', icon: Zap, visible: admin, component: EventSourceTab },
  { slug: 'saklama', icon: Archive, visible: admin, component: RetentionTab },
  { slug: 'rapor-etiketleri', icon: Tags, visible: admin, component: TagsTab },
  { slug: 'kategoriler', icon: FolderTree, visible: admin, component: CategoriesTab },
];
