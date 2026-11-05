// Sahte API'nin gönderim deposu (bellekte). Gönderimler, Gönderim sihirbazı ve Genel Bakış paylaşır.
// Gizlilik: anonim gönderimde kimin doldurduğu dışarı verilmez; anket sonuçları kilitliyse sayı da verilmez (K16).
import type { WaveSummary } from '../../waves';
import { deliveryOf, seedWaves, settle, type StoredWave } from '../data/waves';
import { currentUser } from './panel';
import { isLocked, surveys } from './surveyStore';

export const waves: StoredWave[] = seedWaves(surveys);

/** Kişinin kendi gönderimi (başkasınınki "bulunamadı" sayılır, K2) */
export function ownWave(id: string): StoredWave | undefined {
  const w = waves.find((x) => x.id === id && x.ownerId === currentUser().id);
  if (w) settle(w);
  return w;
}

export function myWaves(): StoredWave[] {
  const list = waves.filter((w) => w.ownerId === currentUser().id);
  list.forEach(settle);
  return list;
}

export const surveyOf = (w: StoredWave) => surveys.find((s) => s.id === w.surveyId)!;

/** Sonuçlar kilitli mi: anketin toplamı eşik altındaysa (anonim) */
export const waveLocked = (w: StoredWave) => w.privacy === 'anonymous' && isLocked(surveyOf(w));

export function waveSummary(w: StoredWave): WaveSummary {
  const d = deliveryOf(w);
  const locked = waveLocked(w);
  const started = w.status !== 'draft' && w.status !== 'scheduled';
  return {
    id: w.id,
    name: w.name,
    surveyId: w.surveyId,
    surveyTitle: surveyOf(w).title,
    status: w.status,
    privacy: w.privacy,
    channels: w.channels,
    recipients: w.recipientIds.length,
    delivered: d.delivered,
    failed: d.failed,
    completed: started && !locked ? w.completedCount : null,
    locked: started && locked,
    startAt: w.startAt,
    endAt: w.endAt,
    updatedAt: w.updatedAt,
  };
}
