// Birim işlemlerinin denetim kaydına yazılması.
import { describe, expect, it } from 'vitest';
import {
  binaTuru,
  birimEkle,
  giris,
  ortamiKur,
  pool,
  sunucu,
  tenantId,
  YONETICI,
} from './ortam.js';

ortamiKur('audit');

describe('denetim kaydı', () => {
  it('ekleme ve taşıma denetim kaydına yazılır', async () => {
    const oturum = await giris(YONETICI);
    const hedef = await birimEkle(oturum, {
      name: 'Audit Hedef',
      typeId: binaTuru,
    });
    const id = await birimEkle(oturum, { name: 'Audit Birim' });
    await sunucu
      .post(`/api/units/${id}/move`)
      .set('Cookie', oturum)
      .send({ parentId: hedef })
      .expect(204);

    const r = await pool.query<{ action: string }>(
      `SELECT action FROM audit.log
        WHERE tenant_id = $1 AND subject_type = 'unit' AND subject_id = $2
        ORDER BY id`,
      [tenantId, id],
    );
    expect(r.rows.map((x) => x.action)).toEqual(['unit.create', 'unit.move']);
  });
});
