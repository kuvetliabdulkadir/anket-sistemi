// Auth modülü: giriş, çıkış, parola değiştirme ve oturum doğrulama.
// Repository ve guard dışa açılır; /api/me ve Adım 7'deki izin kontrolü bunları kullanır.
import { Module } from '@nestjs/common';
import { LoginRateLimitGuard } from '../../common/rate-limit.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService } from './auth.service.js';
import { PermissionGuard } from './permission.guard.js';
import { PermissionsService } from './permissions.service.js';
import { SessionGuard } from './session.guard.js';
import { StepUpGuard } from './stepup.guard.js';
import { TotpController } from './totp.controller.js';
import { TotpRepository } from './totp.repository.js';
import { TotpService } from './totp.service.js';

@Module({
  controllers: [AuthController, TotpController],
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
  ],
  exports: [
    AuthRepository,
    PermissionsService,
    SessionGuard,
    PermissionGuard,
    StepUpGuard,
    TotpService,
    TotpRepository,
  ],
})
export class AuthModule {}
