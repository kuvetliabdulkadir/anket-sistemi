// Panel ↔ doldurma uygulaması önizleme mesajları (tasarım 5.4).
// Panel, doldurma uygulamasının /onizleme sayfasını çerçeve (iframe) içinde açar ve anketi postMessage ile yollar.
// Doldurma tarafı yalnız panel adresinden gelen mesajı kabul eder; önizlemede hiçbir şey sunucuya gitmez.
import type { Answers, FillSurvey } from './types';

/** Panel → doldurma: bu anketi göster (nonce değişince akış baştan başlar) */
export interface PreviewShow {
  type: 'anket-preview:show';
  survey: FillSurvey;
  nonce: number;
}

/** Doldurma → panel: sayfa hazır, anketi gönderebilirsin */
export interface PreviewReady {
  type: 'anket-preview:ready';
}

/** Doldurma → panel: cevaplar değişti (panel görünür/gizli soru listesini buna göre çizer) */
export interface PreviewAnswers {
  type: 'anket-preview:answers';
  answers: Answers;
}

export type PreviewMessage = PreviewShow | PreviewReady | PreviewAnswers;

export function isPreviewMessage(data: unknown): data is PreviewMessage {
  return !!data && typeof data === 'object' && typeof (data as { type?: unknown }).type === 'string'
    && (data as { type: string }).type.startsWith('anket-preview:');
}
