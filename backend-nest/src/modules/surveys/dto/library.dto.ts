// Soru bankası gövdesi (2.10). Karşılığı frontend/packages/api/src/surveys.ts (libraryApi.create).
// Sorunun içi serbest biçimli nesne; yapısı serviste survey-validate ile denetlenir.
import { IsObject } from 'class-validator';

export class LibraryCreateDto {
  @IsObject()
  question!: Record<string, unknown>;
}
