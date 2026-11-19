// /api/me ve /api/me/phone uçları. Auth modülünün repository ve guard'ını kullanır.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PeopleModule } from '../people/people.module.js';
import { MeController } from './controllers/me.controller.js';
import { MePhoneService } from './services/me-phone.service.js';

@Module({
  imports: [AuthModule, PeopleModule], // PeopleModule: telefonu şifrelemek için
  controllers: [MeController],
  providers: [MePhoneService],
})
export class MeModule {}
