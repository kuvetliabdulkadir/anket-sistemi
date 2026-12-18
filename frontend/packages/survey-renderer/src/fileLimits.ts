// Fotoğraf / belge sorusunun tür başına sınırı (sunucuyla aynı: settings/photo-policy.ts dosyaSinirlari).
// maxItems fotoğraf, maxDocs belge sayısıdır; kabul edilmeyen tür 0; seçilmemişse 3.
import type { Question } from '@anket/api';

export function fileLimits(q: Pick<Question, 'accept' | 'maxItems' | 'maxDocs'>) {
  const accept = q.accept?.length ? q.accept : ['photo'];
  return {
    photo: accept.includes('photo') ? q.maxItems ?? 3 : 0,
    document: accept.includes('document') ? q.maxDocs ?? 3 : 0,
  };
}
