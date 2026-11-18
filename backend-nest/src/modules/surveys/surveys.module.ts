// Anket modülü (Faz 2). Plan: docs/Faz 2 Planı — Anket Oluşturucu.md
// Adım 2.2: kategoriler. Anket, taslak ve yayınlama sonraki adımlarda buraya eklenir.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesRepository } from './categories.repository.js';
import { CategoriesService } from './categories.service.js';

@Module({
  imports: [AuthModule],
  controllers: [CategoriesController],
  providers: [CategoriesService, CategoriesRepository],
})
export class SurveysModule {}
