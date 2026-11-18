// Anket modülü (Faz 2). Plan: docs/Faz 2 Planı — Anket Oluşturucu.md
// 2.2 kategoriler, 2.3 anket oluştur/aç/taslak kaydet. Yayınlama ve diğerleri sonraki adımlarda.
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesRepository } from './categories.repository.js';
import { CategoriesService } from './categories.service.js';
import { SurveysController } from './surveys.controller.js';
import { SurveysRepository } from './surveys.repository.js';
import { SurveysService } from './surveys.service.js';

@Module({
  imports: [AuthModule],
  controllers: [CategoriesController, SurveysController],
  providers: [CategoriesService, CategoriesRepository, SurveysService, SurveysRepository],
})
export class SurveysModule {}
