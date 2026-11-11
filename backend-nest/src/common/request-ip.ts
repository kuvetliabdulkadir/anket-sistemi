// İstemci IP'si ve tarayıcı bilgisi. Denetim kaydına yazılan değerler burada tek yerde
// durur: iki controller'ın aynı başlığı farklı okuması, aynı olayın farklı IP ile
// kaydedilmesi demek olurdu.
//
// GÜVENLİK: X-Forwarded-For başlığı burada DOĞRUDAN OKUNMAZ. Başlığı istemci istediği
// gibi yazabilir; geçersiz bir değer (ör. "abc") inet kolonuna yazılamaz, denetim
// kaydının transaction'ı geri alınır ve hatalı giriş sayacı hiç artmaz — hesap kilidi
// böyle atlatılabiliyordu. Vekil arkasındaki gerçek IP'yi Express çözer (main.ts →
// TRUST_PROXY); burada yalnız req.ip'ye bakılır ve geçerli bir IP değilse null yazılır.
import { isIP } from 'node:net';
import type { Request } from 'express';

/** İstemci IP'si; bulunamazsa veya geçerli bir IP değilse null. */
export function istekIp(req: Request): string | null {
  const ip = req.ip;
  return typeof ip === 'string' && isIP(ip) !== 0 ? ip : null;
}

/** Tarayıcı bilgisi; oturum kaydında tutulur, 500 karakterle sınırlanır. */
export function istekUA(req: Request): string | null {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 500) : null;
}
