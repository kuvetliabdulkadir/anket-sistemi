// Anonim sonuç eşiğinin sınırları: kaç kişinin altında sonuç gösterilmez.
// Karar (18 Kasım 2026, kullanıcı): en az 5; 5'in üstünü anketi hazırlayan seçer, üst sınır yok.
// ESIK_TAVANI yalnız saçma değeri (ör. 99999) engelleyen teknik tavan.
//
// TEK YER: Ayarlar (kurum alt sınırı) ve anket yayını aynı sabitleri kullanır. Veritabanındaki
// karşılığı dist.waves.min_group CHECK (göç 035); sayı değişirse yeni göç de yazılır.
// İsimli ankette eşik yoktur (kim doldurdu zaten belli).
export const ESIK_EN_AZ = 5;
export const ESIK_TAVANI = 1000;
