// Ayarlar deposu: genel ayarlar, SMS, WhatsApp, doldurma ekranı, saklama, mesaj şablonları,
// rapor etiketleri ve anket kategorileri. Oluşturucu (eşik alt sınırı, etiketler, kategoriler) ve gönderim sihirbazı
// (mesaj şablonları, WhatsApp) değerleri buradan okur; Ayarlar'da yapılan değişiklik o ekranlara yansır.
import type {
  EmailSettings, FillScreenSettings, GeneralSettings, MessageTemplateFull, ReportTag, RetentionSettings, SmsDriver, SmsSettings,
  WhatsappWebhook,
} from '../../settings';
import { CATEGORY_COLORS, type Category } from '../../surveys';
import { seedCategories } from './surveys';
import { DEFAULT_SMS } from './waves';

const ago = (h: number) => new Date(Date.now() - h * 3600000).toISOString();

export const general: GeneralSettings = {
  companyName: 'Özbağ Kuyumculuk', logo: null, logoDark: null, language: 'tr', timezone: 'Europe/Istanbul', thresholdFloor: 5, photoMaxPerQuestion: 10,
  supportContact: 'İnsan Kaynakları · dahili 1200',
  actionsEnabled: true,
};

export const SMS_DRIVERS: SmsDriver[] = [
  { id: 'netgsm', name: 'NetGSM', balance: true },
  { id: 'iletimerkezi', name: 'İleti Merkezi', balance: true },
  { id: 'mutlucell', name: 'Mutlucell', balance: false },
  { id: 'log', name: 'Sahte sürücü (log)', balance: false, devOnly: true },
];

export const sms: SmsSettings & { secret: string } = {
  driver: 'log', apiUrl: 'https://api.ornek-sms.example/v1', username: 'ozbag', secret: 'demo-anahtar-7731', secretSet: true, secretLast4: '7731',
  sender: 'OZBAG', lowBalanceAt: 2000,
};
export const smsState = { balance: 1250, lastSuccessAt: ago(2) };

/** E-posta (sunucu sözleşmesi 5.7): parola görünümde yok */
export const email: EmailSettings & { secret: string } = {
  driver: 'log', host: '', port: 587, security: 'starttls', username: '', from: '', fromName: '',
  secret: '', secretSet: false, secretLast4: null, source: 'none',
};

/** WhatsApp (sunucu sözleşmesi 5.10b): anahtar ayrı tutulur, görünümde yalnız son 4 hane */
export const whatsapp = {
  enabled: false,
  connected: false,
  phoneNumberId: '',
  apiVersion: 'v25.0',
  wabaId: '',
  tokenSet: false,
  tokenLast4: null as string | null,
  lastSuccessAt: null as string | null,
  lastErrorCode: null as string | null,
  webhook: null as WhatsappWebhook | null,
};

export const fillScreen: FillScreenSettings = {
  welcome: 'Görüşleriniz bizim için değerli. Anket birkaç dakika sürer.',
  thanks: 'Katılımınız için teşekkür ederiz.',
  logoPosition: 'left',
};


export const retention: RetentionSettings = { people: 365, users: 365, surveys: 365, responses: 365, audit: 730 }; // gün

export const messageTemplates: (MessageTemplateFull & { ownerId: string })[] = [
  { id: 'mt-1', name: 'Standart davet', kind: 'invite', channel: 'sms', text: DEFAULT_SMS, corporate: true, isDefault: true, updatedAt: ago(24 * 30), updatedBy: 'Abdulkadir K.', ownerId: 'u-admin' },
  { id: 'mt-2', name: 'Kısa davet', kind: 'invite', channel: 'sms', text: '{anket_adi}: {link}', corporate: true, isDefault: false, updatedAt: ago(24 * 12), updatedBy: 'Ayşe Kaya', ownerId: 'u-ik' },
  { id: 'mt-3', name: 'Standart hatırlatma', kind: 'reminder', channel: 'sms', text: 'Hatırlatma: {anket_adi} anketi {son_tarih} tarihinde kapanıyor. {link}', corporate: true, isDefault: true, updatedAt: ago(24 * 30), updatedBy: 'Abdulkadir K.', ownerId: 'u-admin' },
  { id: 'mt-4', name: 'Devralma kodu', kind: 'takeover', channel: 'sms', text: 'Anketinize başka cihazdan devam etmek için kodunuz: {kod}. Kodu kimseyle paylaşmayın.', corporate: true, isDefault: true, updatedAt: ago(24 * 60), updatedBy: 'Abdulkadir K.', ownerId: 'u-admin' },
  { id: 'mt-5', name: 'E-posta daveti', kind: 'invite', channel: 'email', subject: '{anket_adi} anketine katılın', text: 'Merhaba {ad},\n\n{anket_adi} anketimize görüşlerinizle katkı vermenizi rica ederiz. Anket {son_tarih} tarihine kadar açıktır.\n\nAnkete ulaşmak için: {link}\n\nTeşekkürler.', corporate: true, isDefault: true, updatedAt: ago(24 * 20), updatedBy: 'Abdulkadir K.', ownerId: 'u-admin' },
  { id: 'mt-6', name: 'WhatsApp daveti', kind: 'invite', channel: 'whatsapp', text: 'Merhaba {{1}}, {{2}} anketimize katılmanızı rica ederiz. Anket {{4}} tarihine kadar açık: {{3}}', waTemplateName: 'anket_daveti', waLang: 'tr', waApproval: 'approved', corporate: true, isDefault: true, updatedAt: ago(24 * 15), updatedBy: 'Abdulkadir K.', ownerId: 'u-admin' },
];

const TAGS = ['Bağlılık', 'Yönetici', 'Çalışma ortamı', 'Yan haklar', 'İletişim', 'Eğitim', 'İş güvenliği'];
export const reportTags: ReportTag[] = [
  ...TAGS.map((name, i) => ({ id: `tag-${i + 1}`, name, active: true, questionCount: [9, 6, 5, 2, 4, 3, 4][i] })),
  { id: 'tag-8', name: 'Ücret', active: false, questionCount: 1 },
];

/** Anket kategorileri: tek liste (oluşturucu, Anketlerim süzgeci, raporlar ve Ayarlar aynı listeyi kullanır) */
export const categories: (Category & { createdBy: string })[] = [
  ...seedCategories.map((c) => ({ ...c, active: true, createdBy: 'Sistem' })),
  { id: 'cat-isg', name: 'Isg', color: CATEGORY_COLORS[2], active: true, createdBy: 'Mehmet Ak' },
];
