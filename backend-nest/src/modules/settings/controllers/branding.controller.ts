// Kurum adı ve logosu — GİRİŞSİZ uçlar: giriş ekranı, açılış ekranı ve anket doldurma ekranı kullanır.
// GET /api/branding      → { companyName, hasLogo, hasLogoDark } (sekme başlığı, giriş sayfası; hasLogo
//                           false ise ekran logo resmini hiç istemez, konsolda 404 gürültüsü olmaz)
// GET /api/branding/logo → resim (PNG/SVG); logo yüklenmemişse 404 (ekran şirket adını yazar).
// GET /api/branding/logo-dark → koyu tema logosu; yoksa 404 (koyu temada da açık logo gösterilir).
// Ad zaten anket linkini açan herkese görünen bilgidir; başka ayar dönmez.
//
// GÜVENLİK: SVG yönetici yüklemesi; <img> içinde betik çalışmaz ama adres doğrudan açılırsa
// belge gibi işlenir. CSP "sandbox" + default-src 'none' ile o durumda da betik çalışmaz.
import { Controller, Get, NotFoundException, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { logoCoz } from '../lib/logo-image.js';
import { SettingsRepository } from '../repositories/settings.repository.js';
import { runAsSystem } from '../../../db/tenant-context.js';

@Controller('branding')
@ApiTags('Ayarlar')
export class BrandingController {
  constructor(private readonly repo: SettingsRepository) {}

  /** Kurum adı ve logo varlık bilgisini döner (girişsiz). */
  @Get()
  async brand(
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ companyName: string; hasLogo: boolean; hasLogoDark: boolean }> {
    // Ad değişince açılan her sayfa yeni adı görsün
    res.setHeader('Cache-Control', 'no-cache');
    // Girişsiz uç: kurum ayarı sistem kapsamında okunur.
    const [ad, logo, koyu] = await runAsSystem(() => Promise.all([
      this.repo.publicCompanyName(),
      this.repo.publicLogo(),
      this.repo.publicLogo(true),
    ]));
    return {
      companyName: (ad ?? '').trim(),
      hasLogo: logoCoz(logo) !== null,
      hasLogoDark: logoCoz(koyu) !== null,
    };
  }

  /** Açık tema kurum logosunu ETag ile döner (girişsiz). */
  @Get('logo')
  async logo(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.gonder(false, req, res);
  }

  /** Koyu tema kurum logosunu ETag ile döner (girişsiz). */
  @Get('logo-dark')
  async logoDark(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.gonder(true, req, res);
  }

  /** Resmi ETag ile gönderir; yoksa 404. */
  private async gonder(koyu: boolean, req: Request, res: Response): Promise<void> {
    const resim = logoCoz(await runAsSystem(() => this.repo.publicLogo(koyu)));
    if (!resim) throw new NotFoundException();

    // Logo değişince ETag değişir; tarayıcı her açılışta kısa bir "değişti mi" sorar.
    const etag = '"' + createHash('sha256').update(resim.govde).digest('base64url').slice(0, 27) + '"';
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.type(resim.tur).send(resim.govde);
  }
}
