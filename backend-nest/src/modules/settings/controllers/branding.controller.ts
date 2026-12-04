// Kurum adı ve logosu — GİRİŞSİZ uçlar: giriş ekranı, açılış ekranı ve anket doldurma ekranı kullanır.
// GET /api/branding      → { companyName, hasLogo } (sekme başlığı, giriş sayfası; hasLogo false ise
//                           ekran logo resmini hiç istemez, konsolda 404 gürültüsü olmaz)
// GET /api/branding/logo → resim (PNG/SVG); logo yüklenmemişse 404 (ekran şirket adını yazar).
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

@Controller('branding')
@ApiTags('Ayarlar')
export class BrandingController {
  constructor(private readonly repo: SettingsRepository) {}

  @Get()
  async brand(@Res({ passthrough: true }) res: Response): Promise<{ companyName: string; hasLogo: boolean }> {
    // Ad değişince açılan her sayfa yeni adı görsün
    res.setHeader('Cache-Control', 'no-cache');
    const [ad, logo] = await Promise.all([this.repo.publicCompanyName(), this.repo.publicLogo()]);
    return { companyName: (ad ?? '').trim(), hasLogo: logoCoz(logo) !== null };
  }

  @Get('logo')
  async logo(@Req() req: Request, @Res() res: Response): Promise<void> {
    const resim = logoCoz(await this.repo.publicLogo());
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
