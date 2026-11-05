// Soru bileşenlerinin ortak tipleri.
import type { FC } from 'react';
import type { AnswerValue, PrivacyMode, Question } from '@anket/api';

/** "Diğer (belirtiniz)" seçeneğinin sabit kimliği */
export const OTHER = '__other';

/** Her soru bileşenine gelen bilgiler */
export interface QuestionInputProps {
  question: Question;
  value: AnswerValue;
  other: string; // "Diğer" metni
  privacy: PrivacyMode;
  invalid: boolean; // hata var mı (kırmızı çerçeve)
  /**
   * Cevap değişti. commit=true: kişi dokunarak/Enter ile kesin seçim yaptı
   * (otomatik geçiş yalnız bunda çalışır; klavye okları commit sayılmaz).
   */
  onChange: (value: AnswerValue, opts?: { commit?: boolean }) => void;
  onOtherChange: (text: string) => void;
}

/** Doğrulama hatası: çeviri anahtarı + değerler */
export interface ValidationError {
  key: string;
  values?: Record<string, string | number>;
}

/** Bir soru tipinin tanımı (tasarım 11.3): yeni tip = yeni tanım */
export interface QuestionTypeDef {
  Component: FC<QuestionInputProps>;
  /** Soru cevaplanmış sayılır mı */
  isAnswered: (q: Question, v: AnswerValue, other: string) => boolean;
  /** Tipe özel kurallar (zorunluluk ortak kontrolde) */
  validate?: (q: Question, v: AnswerValue, other: string) => ValidationError | null;
  /** Seçimden sonra otomatik geçilir mi */
  autoAdvance: (q: Question, v: AnswerValue) => boolean;
  /** Tahmini cevaplama süresi (saniye) */
  seconds: number;
}
