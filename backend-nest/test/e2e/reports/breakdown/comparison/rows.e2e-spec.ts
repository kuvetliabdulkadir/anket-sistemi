// Karşılaştırma: birim, bayi ve kişi türü kırılımı; gizli grup kuralları; kapsam ve kilit.
import { describe, expect, it } from 'vitest';
import {
  IZLEYICI,
  SAHIP,
  birim,
  kirilim,
  ozetle,
  pool,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('satirlar');

describe('Karşılaştırma kırılımı', () => {
  it('birim: tek gizli grup (C) → en küçük görünen (B) tamamlayıcı gizlenir', async () => {
    const b = await kirilim(SAHIP, '?dim=unit&measure=overall');
    expect(b.dims).toEqual(['unit', 'dealer', 'personType']);
    expect(b.measures.map((m: { id: string }) => m.id)).toEqual([
      'overall',
      'tag:Genel',
      'q:memnun',
    ]);
    expect(b.kind).toBe('avg');
    expect(b.path).toEqual([{ id: birim['Kök'], label: 'Kök' }]);
    expect(ozetle(b.rows)).toEqual([
      ['A', 8, null],
      ['B', null, 'complement'],
      ['C', null, 'insufficient'],
    ]);
    expect(b.rows[0]).toMatchObject({ value: 5, hasChildren: true });
    // (8·5 + 6·3 + 3·1) / 17 = 3,6
    expect(b.total).toEqual({ n: 17, value: 3.6 });
  });

  it('ağaçta inme: A altında A1 ve doğrudan A cevapları ayrı grup, ikisi de eşik altı', async () => {
    const b = await kirilim(SAHIP, `?dim=unit&parentId=${birim.A}`);
    expect(b.path.map((p: { label: string }) => p.label)).toEqual(['Kök', 'A']);
    expect(ozetle(b.rows).sort()).toEqual([
      ['A', null, 'insufficient'],
      ['A1', null, 'insufficient'],
    ]);
    expect(b.total).toEqual({ n: 8, value: 5 });
  });

  it('gizli satıra (B, tamamlayıcı; C, eşik altı) adresle inilemez: 404', async () => {
    // B'nin toplamı görünseydi 17 kişilik toplamdan A ve B çıkarılıp C'nin puanı bulunurdu
    for (const id of [birim.B, birim.C]) {
      expect((await kirilim(SAHIP, `?dim=unit&parentId=${id}`, 404)).code).toBe(
        'BREAKDOWN_UNIT_HIDDEN',
      );
    }
  });

  it('bayi: toplam yalnız bayili cevaplar; kişi türü: rol adıyla', async () => {
    const d = await kirilim(SAHIP, '?dim=dealer');
    expect(ozetle(d.rows)).toEqual([['D', 6, null]]);
    expect(d.total).toEqual({ n: 6, value: 3 });
    const t = await kirilim(SAHIP, '?dim=personType');
    // Müşteri 3 → eşik altı; tek gizli grup → Çalışan da gizlenir
    expect(ozetle(t.rows).sort()).toEqual([
      ['Müşteri', null, 'insufficient'],
      ['Çalışan', null, 'complement'],
    ]);
  });

  it('kapsamı A olan izleyici yalnız A cevaplarını görür', async () => {
    const b = await kirilim(IZLEYICI);
    expect(b.dims).toEqual(['unit']);
    expect(ozetle(b.rows)).toEqual([['A', 8, null]]);
    expect(b.total).toEqual({ n: 8, value: 5 });
  });

  it('kilitliyken 409; geçersiz boyut 400; bilinmeyen ölçüt ilk ölçüte düşer', async () => {
    const esik = (n: number) =>
      pool.query(`UPDATE dist.waves SET min_group=$2 WHERE tenant_id=$1`, [
        tenantId,
        n,
      ]);
    await esik(20);
    try {
      expect((await kirilim(SAHIP, '', 409)).code).toBe('REPORT_LOCKED');
    } finally {
      await esik(5);
    }
    await kirilim(SAHIP, '?dim=sehir', 400);
    expect((await kirilim(SAHIP, '?measure=q:yok')).total.value).toBe(3.6);
  });
});
