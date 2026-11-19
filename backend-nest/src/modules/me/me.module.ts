// /api/me ucu. Auth modülünün repository ve guard'ını kullanır.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { MeController } from './controllers/me.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [MeController],
})
export class MeModule {}
