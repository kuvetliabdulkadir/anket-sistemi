// Rapor listesinin veritabanı satırından sözleşme şekline çevrilmesi (Faz 4 / 4.3a). Saf, testli.
// Sözleşme: frontend/packages/api/src/reports.ts → ReportListItem.
import { raporEsigi, raporKilitli } from './privacy-rules.js';

export type ReportStatus = 'active' | 'finished' | 'archived';

/** Anket durumu → rapor durumu. Raporu olabilen durumlar yalnız bu üçü. */
export const DURUM: Record<string, ReportStatus> = {
  live: 'active',
  closed: 'finished',
  archived: 'archived',
};
export const DURUM_TERS: Record<ReportStatus, string> = {
  active: 'live',
  finished: 'closed',
  archived: 'archived',
};

export interface ListeSatiri {
  id: string;
  title: string;
  category_id: string | null;
  state: string;
  privacy: string | null;
  /** kullanıcı anketin sahibi mi (pano: "Aktif anketlerim" yalnız kendi anketleri) */
  sahip?: boolean;
  start: Date | null;
  end_at: Date | null;
  wave_count: number;
  esikler: number[];
  invited: number;
  /** tamamlanan (bekleyenler dahil) */
  n: number;
  /** raporda sayılan (görünür parti) */
  gorunur: number;
  /** görünür cevapların en son günü (YYYY-MM-DD, İstanbul) */
  son_gun: string | null;
  /** isimlide görünür cevapların en son anı */
  son_an: Date | null;
}

export interface ReportListItem {
  surveyId: string;
  title: string;
  categoryId: string | null;
  status: ReportStatus;
  privacy: 'anonymous' | 'named';
  start: string | null;
  end: string | null;
  participation: { invited: number; completed: number } | null;
  locked: boolean;
  waveCount: number;
  updatedAt: string | null;
}

/**
 * Sonuçların son güncellenmesi. İsimlide son cevabın anı; anonimde yalnız gün bilinir
 * (saat tutulmaz), günün sonu gösterilir ama şimdiden ileri gitmez.
 */
export function guncellemeZamani(
  anonim: boolean,
  sonGun: string | null,
  sonAn: Date | null,
  simdi: Date,
): string | null {
  if (!anonim) return sonAn ? sonAn.toISOString() : null;
  if (!sonGun) return null;
  const gunSonu = new Date(`${sonGun}T23:59:00+03:00`);
  return new Date(Math.min(gunSonu.getTime(), simdi.getTime())).toISOString();
}

export function listeOgesi(r: ListeSatiri, simdi: Date): ReportListItem {
  const anonim = r.privacy !== 'named';
  const locked = raporKilitli({
    anonim,
    gorunur: r.gorunur,
    esik: raporEsigi(r.esikler),
  });
  return {
    surveyId: r.id,
    title: r.title,
    categoryId: r.category_id,
    status: DURUM[r.state] ?? 'active',
    privacy: anonim ? 'anonymous' : 'named',
    start: r.start ? r.start.toISOString() : null,
    end: r.end_at ? r.end_at.toISOString() : null,
    // Kilitliyken hiçbir sayı gitmez (K16): "kaç kişi cevapladı" bile eşik altında bilgi verir
    participation: locked ? null : { invited: r.invited, completed: r.n },
    locked,
    waveCount: r.wave_count,
    updatedAt: locked
      ? null
      : guncellemeZamani(anonim, r.son_gun, r.son_an, simdi),
  };
}
