// Controller'da oturumdaki kullanıcıyı almak için: metod parametresine @CurrentUser() yazılır.
// SessionGuard'ın isteğe yazdığı nesneyi döndürür.
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { SessionUser } from '../repositories/auth.repository.js';
import type { RequestWithUser } from './session.guard.js';

export const CurrentUser = createParamDecorator((_veri: unknown, ctx: ExecutionContext): SessionUser => {
  const req = ctx.switchToHttp().getRequest<RequestWithUser>();
  // Guard olmadan kullanılırsa programlama hatasıdır; sessiz undefined dönmesin.
  if (!req.user) throw new Error('@CurrentUser için SessionGuard gerekli');
  return req.user;
});
