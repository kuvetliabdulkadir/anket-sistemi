// İleti Merkezi bağlantı denemesi. Kullanım:
//   npm run sms:check                 → yalnız bakiye (kredi HARCAMAZ; anahtar doğru mu?)
//   npm run sms:check -- 05551112233  → o numaraya tek deneme SMS'i (1 kredi)
// Ayarlar .env'den: ILETIMERKEZI_KEY, ILETIMERKEZI_HASH, ILETIMERKEZI_SENDER (+ isteğe bağlı _IYS).
// Uygulamayı açmaz, veritabanına dokunmaz.
import { izinListesi } from '../../modules/messaging/services/sms-driver.factory.js';
import { IletiMerkeziDriver } from '../../modules/messaging/services/iletimerkezi.driver.js';
import { SmsSendError } from '../../modules/messaging/messaging.types.js';

async function main(): Promise<void> {
  const {
    ILETIMERKEZI_KEY: key,
    ILETIMERKEZI_HASH: hash,
    ILETIMERKEZI_SENDER: sender,
  } = process.env;
  if (!key || !hash || !sender) {
    console.error(
      'Eksik ayar: .env içinde ILETIMERKEZI_KEY, ILETIMERKEZI_HASH ve ILETIMERKEZI_SENDER olmalı.',
    );
    process.exit(1);
  }
  const surucu = new IletiMerkeziDriver({
    key,
    hash,
    sender,
    iys: process.env.ILETIMERKEZI_IYS === '1' ? '1' : '0',
  });

  const b = await surucu.balance();
  if (b.code !== 200) {
    console.error(`Bakiye sorgusu başarısız (${b.code}): ${b.message}`);
    console.error(
      '401 ise: anahtar/hash yanlış, panelde "API erişimine izin ver" kapalı ya da IP kısıtı var.',
    );
    process.exit(1);
  }
  console.log(`Bağlantı tamam. Bakiye: ${b.amount} TL (yaklaşık ${b.sms} SMS)`);

  const numara = process.argv[2];
  if (!numara) return;
  const [to] = [...izinListesi(numara)];
  if (!to) {
    console.error(`Numara anlaşılamadı: ${numara} (ör. 05551112233)`);
    process.exit(1);
  }
  try {
    const r = await surucu.send({
      to,
      text: `Anket sistemi deneme mesajı (${new Date().toLocaleString('tr-TR')})`,
      ref: `check-${Date.now()}`,
    });
    console.log(`Gönderildi → …${to.slice(-4)} (sipariş ${r.providerMsgId})`);
  } catch (e) {
    console.error(
      `Gönderilemedi: ${e instanceof SmsSendError ? e.reason : (e as Error).message}`,
    );
    process.exit(1);
  }
}

void main();
