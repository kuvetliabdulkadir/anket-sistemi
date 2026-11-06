// Auth modülü: giriş, çıkış, parola değiştirme ve oturum doğrulama.
// Repository ve guard dışa açılır; /api/me ve Adım 7'deki izin kontrolü bunları kullanır.
import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService } from './auth.service.js';
import { SessionGuard } from './session.guard.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthRepository, SessionGuard],
  exports: [AuthRepository, SessionGuard],
})
export class AuthModule {}
