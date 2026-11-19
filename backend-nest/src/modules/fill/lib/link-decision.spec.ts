// Doldurma linki kararının birim testleri: kopyalanan, ağdan yakalanan, ikinci cihazda açılan link.
import { describe, expect, it } from 'vitest';
import {
  linkKarari,
  type LinkGirdisi,
  type OturumSatiri,
} from './link-decision.js';

const A = Buffer.from('cihaz-A');
const B = Buffer.from('cihaz-B');
const oturum = (id: string, secret: Buffer, revoked = false): OturumSatiri => ({
  id,
  secretHash: secret,
  revoked,
});

const g = (o: Partial<LinkGirdisi>): LinkGirdisi => ({
  harcanmisOturum: null,
  tazeDavet: false,
  etkinOturumlar: [],
  cerezOzeti: null,
  devralmaAcik: true,
  ...o,
});

describe('link kararı', () => {
  it('tanınmayan token geçersiz', () => {
    expect(linkKarari(g({}))).toEqual({ tur: 'gecersiz' });
  });

  it('ilk açılış: taze token, oturum yok → bu cihaza bağla, yeni çerez', () => {
    expect(linkKarari(g({ tazeDavet: true }))).toEqual({
      tur: 'bagla',
      cerezYenile: true,
    });
  });

  it('aynı cihaz aynı linki yeniden açar → devam', () => {
    const o = oturum('s1', A);
    expect(
      linkKarari(g({ harcanmisOturum: o, etkinOturumlar: [o], cerezOzeti: A })),
    ).toEqual({
      tur: 'devam',
      oturumId: 's1',
    });
  });

  it('kopyalanan / ağdan yakalanan link başka cihazda (çerezsiz ya da farklı çerez) → başka cihaz', () => {
    const o = oturum('s1', A);
    expect(linkKarari(g({ harcanmisOturum: o, etkinOturumlar: [o] }))).toEqual({
      tur: 'baska_cihaz',
      devralmaVar: true,
    });
    expect(
      linkKarari(g({ harcanmisOturum: o, etkinOturumlar: [o], cerezOzeti: B })),
    ).toEqual({
      tur: 'baska_cihaz',
      devralmaVar: true,
    });
  });

  it('devralma kapalıysa başka cihaza kod yolu sunulmaz (K16)', () => {
    const o = oturum('s1', A);
    expect(
      linkKarari(
        g({ harcanmisOturum: o, etkinOturumlar: [o], devralmaAcik: false }),
      ),
    ).toEqual({
      tur: 'baska_cihaz',
      devralmaVar: false,
    });
  });

  it('devralmadan sonra eski cihaz (iptal edilmiş oturum) artık açamaz', () => {
    const eski = oturum('s1', A, true);
    const yeni = oturum('s2', B);
    expect(
      linkKarari(
        g({
          harcanmisOturum: eski,
          etkinOturumlar: [eski, yeni],
          cerezOzeti: A,
        }),
      ),
    ).toEqual({
      tur: 'baska_cihaz',
      devralmaVar: true,
    });
    // Yeni cihaz eski linkle de açabilir (çerezi etkin oturuma uyuyor)
    expect(
      linkKarari(
        g({
          harcanmisOturum: eski,
          etkinOturumlar: [eski, yeni],
          cerezOzeti: B,
        }),
      ),
    ).toEqual({
      tur: 'devam',
      oturumId: 's2',
    });
  });

  it('hatırlatma linki (taze) aynı cihazda → bağla, çerez aynı kalır', () => {
    const o = oturum('s1', A);
    expect(
      linkKarari(g({ tazeDavet: true, etkinOturumlar: [o], cerezOzeti: A })),
    ).toEqual({
      tur: 'bagla',
      cerezYenile: false,
    });
  });

  it('hatırlatma linki başka cihazda → başka cihaz (ikinci cihaz linkle kendini bağlayamaz)', () => {
    const o = oturum('s1', A);
    expect(
      linkKarari(g({ tazeDavet: true, etkinOturumlar: [o], cerezOzeti: B })),
    ).toEqual({
      tur: 'baska_cihaz',
      devralmaVar: true,
    });
  });
});
