// Kurulumda hazır gelen yetki paketleri (iam.roles.is_system = true).
// Karar: Yapılacaklar 1.14 (17 Kasım 2026). Hazır paket düzenlenemez, yalnız kopyalanır;
// kurum farklı isterse kopyasını düzenler, kod değişmez.
//
// Kapsam (kurum geneli / kendi birimi) pakette değil, yöneticiye paket verilirken seçilir.
// Açıklamadaki kapsam yalnız öneri.
//
// channel.sms (Faz 3, plan K10): gönderen paketlerde SMS kanalı da açık; yoksa sihirbaz SMS'i
// seçtirmez ve sunucu gönderimi 403 ile reddeder.

export interface SystemPackage {
  name: string;
  description: string;
  permissions: readonly string[];
}

export const SYSTEM_PACKAGES: readonly SystemPackage[] = [
  {
    name: 'İK',
    description: 'Anket oluşturur, gönderir (isimli dahil), raporları görür. Önerilen kapsam: tüm kurum.',
    permissions: ['survey.create', 'dispatch.send', 'dispatch.named', 'channel.sms', 'report.view'],
  },
  {
    name: 'Birim yöneticisi',
    description: 'Kendi birimine anket oluşturur, gönderir (isimli dahil), raporları görür. Önerilen kapsam: kendi birimi ve altı.',
    permissions: ['survey.create', 'dispatch.send', 'dispatch.named', 'channel.sms', 'report.view'],
  },
  {
    name: 'Rapor izleyici',
    description: 'Yalnız raporları görür.',
    permissions: ['report.view'],
  },
] as const;
