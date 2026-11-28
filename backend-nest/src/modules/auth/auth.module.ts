// Auth modülü: giriş, çıkış, parola değiştirme ve oturum doğrulama.
// Repository ve guard dışa açılır; /api/me ve Adım 7'deki izin kontrolü bunları kullanır.
import { Module } from '@nestjs/common';
import { LoginRateLimitGuard } from '../../common/http/rate-limit.guard.js';
import { MailModule } from '../mail/mail.module.js';
import { AuthController } from './controllers/auth.controller.js';
import { AuthRepository } from './repositories/auth.repository.js';
import { AuthService } from './services/auth.service.js';
import { PasswordTokenController } from './controllers/password-token.controller.js';
import { PasswordTokenRepository } from './repositories/password-token.repository.js';
import { PasswordTokenService } from './services/password-token.service.js';
import { PermissionGuard } from './guards/permission.guard.js';
import { PermissionsService } from './services/permissions.service.js';
import { SessionGuard } from './guards/session.guard.js';
import { StepUpGuard } from './guards/stepup.guard.js';
import { TotpAdminController, TotpController } from './controllers/totp.controller.js';
import { TotpRepository } from './repositories/totp.repository.js';
import { TotpService } from './services/totp.service.js';

@Module({
  imports: [MailModule], // parola bağlantısı e-postası (Faz 5 / 5.7)
  controllers: [AuthController, TotpController, TotpAdminController, PasswordTokenController],
  providers: [
    AuthService,
    AuthRepository,
    PermissionsService,
    SessionGuard,
    PermissionGuard,
    LoginRateLimitGuard,
    TotpService,
    TotpRepository,
    StepUpGuard,
    PasswordTokenService,
    PasswordTokenRepository,
  ],
  exports: [
    AuthRepository,
    PermissionsService,
    SessionGuard,
    PermissionGuard,
    StepUpGuard,
    TotpService,
    TotpRepository,
    PasswordTokenService,
  ],
})
export class AuthModule {}
