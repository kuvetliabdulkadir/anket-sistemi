// Zamanlayıcının pano durumu (Sistem kartı): kapalı / bekliyor / çalışıyor / gecikti / hata.
import { describe, expect, it } from 'vitest';
import { SchedulerService } from './scheduler.service.js';

/** Bağımlılıksız örnek: durum() yalnız iç alanlara bakar. */
function ornek(
  acik: boolean,
  son: { at: Date; hata: string | null } | null,
): SchedulerService {
  const s = Object.create(SchedulerService.prototype) as SchedulerService;
  Object.assign(s, {
    zamanlayici: acik ? ({} as NodeJS.Timeout) : undefined,
    son,
  });
  return s;
}

const simdi = new Date('2026-11-27T12:00:00Z');
const dakikaOnce = (n: number) => new Date(simdi.getTime() - n * 60_000);

describe('zamanlayıcı durumu', () => {
  it('kapalıysa off (testler, SCHEDULER_ENABLED=false)', () => {
    expect(ornek(false, null).durum(simdi)).toEqual({
      state: 'off',
      lastRunAt: null,
      lastError: null,
    });
  });

  it('açık ama ilk tur yoksa waiting', () => {
    expect(ornek(true, null).durum(simdi).state).toBe('waiting');
  });

  it('son tur 5 dakika içindeyse ok, hatalıysa error', () => {
    expect(ornek(true, { at: dakikaOnce(1), hata: null }).durum(simdi)).toEqual(
      {
        state: 'ok',
        lastRunAt: dakikaOnce(1).toISOString(),
        lastError: null,
      },
    );
    expect(
      ornek(true, { at: dakikaOnce(1), hata: 'bağlantı yok' }).durum(simdi),
    ).toMatchObject({
      state: 'error',
      lastError: 'bağlantı yok',
    });
  });

  it('son turdan 5 dakikadan uzun süre geçtiyse late', () => {
    expect(
      ornek(true, { at: dakikaOnce(6), hata: null }).durum(simdi).state,
    ).toBe('late');
  });
});
