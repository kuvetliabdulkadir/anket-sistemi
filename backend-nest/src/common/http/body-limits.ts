// Gövde sınırları (main.ts ve e2e testleri aynı kurulumu kullansın diye ayrı dosya).
//
// Excel içe aktarma uçları 10 MB (panel en çok 10 MB / 20.000 satır kabul ediyor,
// sheetReader.ts MAX_BYTES). Genel ayarlar da 10 MB: açık + koyu logo, her biri en çok 2 MB dosya
// (base64 ile ~2,8 milyon karakter). Geri kalan her uç 2 MB.
// Güvenlik O10: 10 MB ayrıştırıcı guard'lardan önce çalışır; oturumsuz biri bu yola büyük
// gövde gönderip sunucuya ayrıştırtabiliyordu. Artık yalnız geçerli, tamamlanmış oturumda
// 10 MB okunur; değilse istek 2 MB genel ayrıştırıcıya düşer (büyükse 413, sonra guard 401).
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, type NextFunction, type Request, type Response } from 'express';
import { AuthRepository } from '../../modules/auth/repositories/auth.repository.js';
import { SESSION_COOKIE } from '../../modules/auth/lib/cookie.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUYUK_GOVDE_YOLLARI = ['/api/imports', '/api/settings/events/import', '/api/settings/general'];

/** cookieParser'dan SONRA çağrılmalı (oturum çerezi okunuyor). */
export function govdeSinirlariniKur(app: NestExpressApplication): void {
  const oturumlar = (app as INestApplication).get(AuthRepository, { strict: false });
  const buyuk = json({ limit: '10mb' });

  app.use(BUYUK_GOVDE_YOLLARI, (req: Request, res: Response, next: NextFunction) => {
    const id = (req.cookies as Record<string, unknown> | undefined)?.[SESSION_COOKIE];
    if (typeof id !== 'string' || !UUID.test(id)) return next();
    oturumlar
      .touchSession(id)
      .then((k) => (k && !k.totpPending && !k.mustChangePassword ? buyuk(req, res, next) : next()))
      // Oturum bakılamadıysa büyük gövde okunmaz; karar guard'a kalır
      .catch(() => next());
  });
  app.useBodyParser('json', { limit: '2mb' });
}
