// Kişi verisinin şifreleme işleri tek yerde. Telefon ve e-posta veritabanında düz metin
// durmaz; telefonun ayrıca aranabilir olması gerektiği için kör indeksi de burada üretilir.
//
// Anahtarlar ana anahtardan (APP_ENCRYPTION_KEY) türetilir, bkz. common/security/keys.ts:
// şifreleme ile kör indeks ayrı alt anahtarlar kullanır.
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decrypt, encrypt, loadKey } from '../../../common/security/crypto.js';
import { blindIndex, deriveKey } from '../../../common/security/keys.js';

@Injectable()
export class PeopleCryptoService {
  constructor(private readonly cfg: ConfigService) {}

  /**
   * Alt anahtarlar ilk kullanımda türetilip saklanır: her satır için yeniden HKDF
   * çalıştırmanın anlamı yok. Anahtar ortamdan okunur, süreç boyunca değişmez.
   */
  private cache?: { enc: Buffer; bidx: Buffer };

  private keys(): { enc: Buffer; bidx: Buffer } {
    if (!this.cache) {
      const ana = loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY'));
      this.cache = {
        enc: deriveKey(ana, 'phone-enc'),
        bidx: deriveKey(ana, 'phone-bidx'),
      };
    }
    return this.cache;
  }
  
  /** phone_enc kolonuna yazılacak değer. */
  encryptPhone(normalized: string): Buffer {
    return encrypt(normalized, this.keys().enc);
  }

  /** Açık numara ("Telefonu göster" ucu); her çağrı denetim günlüğüne yazılır. */
  decryptPhone(paket: Buffer): string {
    return decrypt(paket, this.keys().enc);
  }

  /**
   * phone_bidx kolonuna yazılacak değer: aynı numara her zaman aynı çıktıyı verir,
   * böylece tekrar kontrolü ve numaradan arama anahtarsız çözülemeden yapılabilir.
   */
  phoneIndex(normalized: string): Buffer {
    return blindIndex(normalized, this.keys().bidx);
  }

  /** E-posta da şifreli saklanır (email_enc). Aranmıyor, bu yüzden kör indeksi yok. */
  encryptEmail(email: string): Buffer {
    return encrypt(email, this.keys().enc);
  }

  /** Bozuk/eski kayıt yüzünden liste komple patlamasın diye çözülemeyen değer null döner. */
  decryptEmail(paket: Buffer | null): string | null {
    if (!paket) return null;
    try {
      return decrypt(paket, this.keys().enc);
    } catch {
      return null;
    }
  }
}
