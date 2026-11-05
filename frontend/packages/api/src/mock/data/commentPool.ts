// Hayali açık uçlu cevap havuzu (rapor tanıtımı için). Gerçek kişi görüşü DEĞİLDİR.
// {isim}, {tel}, {eposta} yer tutucuları: raporda maskelenir ([İSİM] …), ham hali yalnız özel izinle görülür.

export const EMPLOYEE_COMMENTS = [
  'Vardiya değişimlerinin daha önceden duyurulmasını isterim.',
  'Yemekhanede sebze seçeneği artırılabilir.',
  'Ekip içi iletişim son aylarda çok iyileşti, teşekkürler.',
  '{isim} Bey toplantılarda herkesi dinliyor, bu motive edici.',
  'Kış aylarında üretim alanı çok soğuk oluyor.',
  'Eğitim programlarının mesai içinde yapılması daha iyi olur.',
  'Servis saatleri vardiya bitişine uymuyor, 15 dakika bekliyoruz.',
  'Terfi kriterleri daha açık anlatılmalı.',
  'Dinlenme alanı küçük, kalabalık oluyor.',
  'Bu konuyu ayrıca konuşmak isterim: {tel}',
  '{isim} Hanım ile çalışmak çok öğretici.',
  'Koruyucu ekipmanların yenilenmesi gecikiyor.',
  'Genel olarak memnunum, işimi seviyorum.',
  'Geri bildirimlerin sonuçlarını görmek isteriz; geçen ankette ne değişti?',
  'Esnek çalışma saati özellikle ofis ekipleri için önemli.',
  'Ayrıntıları {eposta} adresinden paylaşabilirim.',
  'Ücret artışları enflasyonun gerisinde kaldı.',
  'Yeni başlayanlara daha uzun bir uyum süreci verilmeli.',
];

export const CUSTOMER_COMMENTS = [
  'Satış temsilcisi çok ilgiliydi, tekrar geleceğim.',
  'Teslimat söylenen tarihten iki gün sonra geldi.',
  'Mağaza çok temiz ve düzenliydi.',
  '{isim} Hanım çok yardımcı oldu, teşekkür ederim.',
  'Fiyatlar diğer mağazalara göre biraz yüksek.',
  'Ürün kutusu hasarlıydı, değişim hızlı yapıldı.',
  'Bilgi için beni arayabilirsiniz: {tel}',
  'Ödeme seçenekleri artırılabilir.',
  'Ölçü ayarı aynı gün yapıldı, harika.',
  'Bekleme süresi uzundu.',
];

export const SHORT_WORDS = ['Aile', 'Güven', 'Gelişim', 'Yoğun', 'Köklü', 'Samimi', 'Disiplinli', 'Değişken', 'Kalite', 'Hızlı'];

export const SUGGESTIONS = [
  'Servis güzergâhları gözden geçirilsin',
  'Aylık ekip toplantısı yapılsın',
  'Yemek menüsü önceden paylaşılsın',
  'Eğitim bütçesi artırılsın',
  'Dinlenme alanı genişletilsin',
  'Vardiya planı 2 hafta önceden çıksın',
];

export const OTHER_TEXTS = ['Otopark', 'Soyunma odası', 'Wi-Fi bağlantısı', 'Su sebili', 'İşe gidiş yolu {isim} Bey ile konuşulmalı'];

/** Tanıtım için yer tutucu değerleri (ham hali) */
const RAW: Record<string, string> = { isim: 'Murat', tel: '0555 000 12 34', eposta: 'ornek@ornek.com' };
const MASK: Record<string, string> = { isim: '[İSİM]', tel: '[TELEFON]', eposta: '[E-POSTA]' };

export const hasPersonal = (s: string) => /\{(isim|tel|eposta)\}/.test(s);
export const masked = (s: string) => s.replace(/\{(isim|tel|eposta)\}/g, (_, k: string) => MASK[k]);
export const raw = (s: string) => s.replace(/\{(isim|tel|eposta)\}/g, (_, k: string) => RAW[k]);
