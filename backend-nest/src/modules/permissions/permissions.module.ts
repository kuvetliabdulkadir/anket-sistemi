// İzin kataloğu ucu.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PermissionsController } from './controllers/permissions.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [PermissionsController],
})
export class PermissionsModule {}
