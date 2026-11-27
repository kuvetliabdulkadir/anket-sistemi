// Hazır paket tanımı katalogla uyumlu mu: yazım hatalı bir izin kodu tohumda sessizce
// düşerdi (INSERT ... WHERE name = ANY(...) eşleşmeyeni atlar).
import { describe, expect, it } from 'vitest';
import { PERMISSION_CATALOG } from '../../common/security/permissions.js';
import { SYSTEM_PACKAGES } from './system-packages.js';

const kodlar = new Set(PERMISSION_CATALOG.map((i) => i.code));

describe('SYSTEM_PACKAGES', () => {
  it('her izin kodu katalogda var', () => {
    for (const p of SYSTEM_PACKAGES) {
      for (const izin of p.permissions) expect(kodlar.has(izin), `${p.name}: ${izin}`).toBe(true);
    }
  });

  it('paket adları tekil ve her pakette en az bir izin var', () => {
    const adlar = SYSTEM_PACKAGES.map((p) => p.name);
    expect(new Set(adlar).size).toBe(adlar.length);
    for (const p of SYSTEM_PACKAGES) expect(p.permissions.length).toBeGreaterThan(0);
  });

  it('rapor izleyici gönderemez, oluşturamaz; aksiyonu yalnız görür (Faz 6, K1)', () => {
    const rapor = SYSTEM_PACKAGES.find((p) => p.name === 'Rapor izleyici');
    expect(rapor?.permissions).toEqual(['report.view', 'action.view']);
  });

  it('aksiyon yöneten pakette görme izni de var (Faz 6, K1)', () => {
    for (const p of SYSTEM_PACKAGES.filter((x) => x.permissions.includes('action.manage'))) {
      expect(p.permissions, p.name).toContain('action.view');
    }
  });

  it('gönderen her pakette SMS ve WhatsApp kanalı da açık (K10, 27 Kasım)', () => {
    for (const p of SYSTEM_PACKAGES.filter((x) => x.permissions.includes('dispatch.send'))) {
      expect(p.permissions, p.name).toContain('channel.sms');
      expect(p.permissions, p.name).toContain('channel.whatsapp');
      expect(p.permissions, p.name).toContain('channel.email');
    }
  });

  it('ham yorum, kişi/soru dökümü, kimlik çözme hiçbir pakette yok; İK dışa aktarır (Faz 4, K10)', () => {
    const verilmez = ['report.rawComments', 'report.respondentList', 'report.questionRespondents', 'report.revealIdentity'];
    for (const p of SYSTEM_PACKAGES) {
      expect(p.permissions.filter((x) => verilmez.includes(x)), p.name).toEqual([]);
    }
    expect(SYSTEM_PACKAGES.find((p) => p.name === 'İK')?.permissions).toContain('report.export');
  });
});
