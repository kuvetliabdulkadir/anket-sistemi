// Kopyalanan link, hatırlatma linki ve aynı telefonda iki anket (ikinci cihaz davranışı).

import { describe, expect, it } from 'vitest';
import { ac, cihazCerezi, davet, ortamiKur, tokens } from './ortam.js';

ortamiKur('second-device');

describe('kopyalanan link ve ikinci cihaz', () => {
  it('link çerezsiz ya da başka çerezle açılırsa "başka cihazda açık" + telefonun son 4 hanesi', async () => {
    const d = await davet();
    await ac(d.token).expect(200);
    expect((await ac(d.token).expect(200)).body).toEqual({
      status: 'locked_elsewhere',
      phoneLast4: '4567',
      logoPosition: 'left', // ayar yok → sol
    });
    const yabanci = `anket_fill=${'x'.repeat(43)}`;
    expect((await ac(d.token, yabanci).expect(200)).body.status).toBe(
      'locked_elsewhere',
    );
  });

  it('devralma kapalıysa telefon numarası gösterilmez', async () => {
    const d = await davet({ devralma: 'none' });
    await ac(d.token).expect(200);
    expect((await ac(d.token).expect(200)).body).toEqual({
      status: 'locked_elsewhere',
      logoPosition: 'left',
    });
  });

  it('hatırlatma linki (yeni sürüm) aynı cihazda açılır, başka cihazda açılmaz', async () => {
    const d = await davet();
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    const hatirlatma = tokens.token(d.id, 2).token; // ilk açılıştan sonraki link
    expect((await ac(hatirlatma).expect(200)).body.status).toBe(
      'locked_elsewhere',
    );
    expect((await ac(hatirlatma, cerez).expect(200)).body.status).toBe('ok');
  });

  it('aynı telefonda iki ayrı anket: ikinci link aynı çerezi kullanır, ilki bozulmaz', async () => {
    const a = await davet();
    const b = await davet();
    const cerez = cihazCerezi(await ac(a.token).expect(200))!;
    const res = await ac(b.token, cerez).expect(200);
    expect(res.body.status).toBe('ok');
    expect(cihazCerezi(res)).toBeNull();
    expect((await ac(a.token, cerez).expect(200)).body.status).toBe('ok');
  });
});
