// Liste ucu backend'de henüz yoksa (404) bu bir arıza değil: o bölüm yazılmadığı için
// kayıt da yoktur. Ekran "yüklenemedi" yerine "henüz kayıt yok" gösterir.
import { ApiError } from '@anket/api';

export function ucHenuzYok(hata: unknown): boolean {
  const yok = hata instanceof ApiError && hata.status === 404;
  if (yok && import.meta.env.DEV) console.warn('[panel] liste ucu 404 verdi, boş liste gösteriliyor', hata);
  return yok;
}
