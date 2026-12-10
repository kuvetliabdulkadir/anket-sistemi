// Canlı testlerin ortak sabitleri: playwright.live.config.ts ve testler aynı değeri kullanır.
// Uydurma test anahtarıdır, hiçbir gerçek ortamda kullanılmaz. Backend bu anahtarla açılır;
// test de doldurma linkindeki token'ı aynı anahtarla hesaplar (SMS'i okumaya gerek kalmaz).
export const TEST_ANAHTARI = 'dbHMxTOc/tphWHVAgHRRSyDhLe4pheilB2Bge/Fca8g=';

export const API_PORT = 3100;
export const PANEL_PORT = 5185;
export const FILL_PORT = 5186;
