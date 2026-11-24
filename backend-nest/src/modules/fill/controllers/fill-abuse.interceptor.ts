// Doldurma uçlarına freni bağlar: istekten önce IP denetlenir; sonuç "geçersiz link" ise ya da
// sayılan bir hata kodu döndüyse o IP'ye bir hatalı deneme yazılır.
import {
  HttpException,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { catchError, tap, throwError, type Observable } from 'rxjs';
import {
  FillAbuseService,
  SAYILAN_HATALAR,
} from '../services/fill-abuse.service.js';

/** Hata gövdesindeki sunucu kodu ({ code }). */
function kodu(e: unknown): string | null {
  if (!(e instanceof HttpException)) return null;
  const g = e.getResponse();
  return typeof g === 'object' && g && 'code' in g ? String(g.code) : null;
}

@Injectable()
export class FillAbuseInterceptor implements NestInterceptor {
  constructor(private readonly fren: FillAbuseService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const ip = ctx.switchToHttp().getRequest<Request>().ip ?? 'bilinmeyen';
    this.fren.denetle(ip);
    return next.handle().pipe(
      // GET /f/:token geçersiz linkte hata atmaz, { status: 'invalid' } döner
      tap((body) => {
        if (
          body &&
          typeof body === 'object' &&
          (body as { status?: unknown }).status === 'invalid'
        )
          this.fren.hata(ip);
      }),
      catchError((e: unknown) => {
        const k = kodu(e);
        if (k && SAYILAN_HATALAR.has(k)) this.fren.hata(ip);
        return throwError(() => e);
      }),
    );
  }
}
