// Her hatayı sözleşmedeki { code, fields? } biçimine çevirir.
// Nest'in kendi hataları (404, ValidationPipe) da buradan geçer; frontend tek biçim görür.
import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly log = new Logger('Http');

  catch(err: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    // Beklenmeyen hata: ayrıntı istemciye sızmaz, sunucu kaydına yazılır.
    if (!(err instanceof HttpException)) {
      this.log.error(err instanceof Error ? err.stack : String(err));
      res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ code: 'SERVER_ERROR' });
      return;
    }

    const status = err.getStatus();
    const body = err.getResponse();

    // ApiError zaten doğru biçimde: olduğu gibi gönder.
    if (typeof body === 'object' && body !== null && 'code' in body) {
      res.status(status).json(body);
      return;
    }

    // ValidationPipe'ın mesaj dizisi → alan bazlı hata.
    const message = (body as { message?: unknown })?.message;
    if (Array.isArray(message)) {
      res.status(status).json({ code: 'VALIDATION_FAILED', fields: toFields(message) });
      return;
    }

    res.status(status).json({ code: codeOf(status) });
  }
}

/** "email must be an email" → { email: 'INVALID' } */
function toFields(messages: unknown[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const m of messages) {
    if (typeof m !== 'string') continue;
    const alan = m.split(' ')[0];
    if (!alan) continue;
    fields[alan] = /should not be empty|must be a string|is required/.test(m) ? 'REQUIRED' : 'INVALID';
  }
  return fields;
}

function codeOf(status: number): string {
  if (status === HttpStatus.NOT_FOUND) return 'NOT_FOUND';
  if (status === HttpStatus.UNAUTHORIZED) return 'UNAUTHENTICATED';
  if (status === HttpStatus.FORBIDDEN) return 'FORBIDDEN';
  if (status === HttpStatus.CONFLICT) return 'CONFLICT';
  if (status === HttpStatus.TOO_MANY_REQUESTS) return 'RATE_LIMITED';
  return status >= 500 ? 'SERVER_ERROR' : 'BAD_REQUEST';
}
