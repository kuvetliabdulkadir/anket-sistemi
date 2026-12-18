// Önizlenen partiyi uygulama: yazma, güncelleme, izinler, roller, olası tekrar kararları, idempotency.

import { describe, expect, it } from 'vitest';
import {
  AKTARAN,
  MEVCUT_TEL,
  denetim,
  gecmis,
  giris,
  ham,
  kisiBul,
  mevcutId,
  onizleme,
  ortamiKur,
  parti,
  partiSatirlari,
  pool,
  satir,
  satisId,
  sifre,
  statikGrupId,
  sunucu,
  tenantId,
  uretimId,
  uygula,
} from './ortam.js';

ortamiKur('apply');

describe('aktarımı uygulama', () => {
  it('yeni kişiyi yazar: telefon şifreli, kaynak excel, geçmişe kayıt satırı', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ email: 'yeni@ozbag.local', group: 'E2E Aktarım Grubu' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc).toMatchObject({
      added: 1,
      updated: 0,
      skipped: 0,
      deactivated: 0,
    });

    const id = await kisiBul('S-900');
    expect(id).not.toBeNull();
    const k = await ham(id!);
    expect(k).toMatchObject({
      first_name: 'Yeni',
      last_name: 'Kişi',
      source: 'excel',
      status: 'active',
      phone_last4: '0011',
      tel_sifreli: true,
      eposta_sifreli: true,
      sms_ok: true,
    });

    // Dosyadan gelen kişi de rolsüz kalmaz: türünün rolüyle açılır (çoklu rol planı).
    const rol = await pool.query<{ code: string }>(
      `SELECT r.code FROM people.person_roles pr
         JOIN people.roles r ON r.id = pr.role_id WHERE pr.person_id = $1`,
      [id],
    );
    expect(rol.rows.map((r) => r.code)).toEqual(['employee']);

    // Dosyadaki grup adı statik gruba üyelik olur.
    const uye = await pool.query(
      'SELECT 1 FROM people.group_members WHERE group_id=$1 AND person_id=$2',
      [statikGrupId, id],
    );
    expect(uye.rowCount).toBe(1);

    expect((await gecmis(id!)).map((g) => g.field)).toContain('created');
    const b = await parti(p.id);
    expect(b).toMatchObject({ state: 'applied', added_ct: 1 });
    expect((await partiSatirlari(p.id))[0]).toMatchObject({
      outcome: 'add',
      person_id: id,
    });
    expect((await denetim('person.import'))[0]?.meta).toMatchObject({
      added: 1,
      source: 'excel',
    });
  });

  it('aynı Idempotency-Key ikinci kez gelirse iş tekrarlanmaz', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    const key = 'tek-seferlik-anahtar';

    const ilk = await uygula(oturum, p.id, {}, key);
    const ikinci = await uygula(oturum, p.id, {}, key);

    expect(ikinci).toEqual(ilk);
    const sayi = await pool.query(
      'SELECT count(*)::int AS n FROM people.persons WHERE tenant_id=$1 AND external_ref=$2',
      [tenantId, 'S-900'],
    );
    expect(sayi.rows[0].n).toBe(1);
  });

  it('Idempotency-Key başlığı yoksa 400 döner', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    const res = await sunucu
      .post(`/api/imports/${p.id}/commit`)
      .set('Cookie', oturum)
      .send({ mode: 'upsert', decisions: {}, deactivateMissing: null })
      .expect(400);
    expect(res.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('eşleşen kaydı günceller, SMS izni ve e-postayı korur, geçmişe birim satırı yazar', async () => {
    const oturum = await giris(AKTARAN);
    await pool.query(
      'UPDATE people.persons SET sms_ok=false, email_enc=$2 WHERE id=$1',
      [mevcutId, sifre.encryptEmail('eski@ozbag.local')],
    );

    const p = await onizleme(oturum, [
      satir({
        externalRef: 'S-100',
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        phone: MEVCUT_TEL,
        unit: satisId,
        unitRaw: 'Satış',
      }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc).toMatchObject({ added: 0, updated: 1 });
    const k = await ham(mevcutId);
    expect(k.unit_id).toBe(satisId);
    // Dosyada olmayan alanlar korunur: izin kutusu ve e-posta silinmez.
    expect(k.sms_ok).toBe(false);
    expect(k.eposta_sifreli).toBe(true);

    const g = await gecmis(mevcutId);
    const birim = g.find((x) => x.field === 'unit');
    expect(birim).toMatchObject({ old_value: 'Üretim', new_value: 'Satış' });
    expect(birim!.reason).toContain('Excel içe aktarma');
  });

  it('izin kolonları: yenide dosyadaki değer, güncellemede yalnız dolu hücre yazılır', async () => {
    const oturum = await giris(AKTARAN);
    await pool.query(
      'UPDATE people.persons SET sms_ok=true, wa_ok=false, email_ok=true WHERE id=$1',
      [mevcutId],
    );

    const p = await onizleme(oturum, [
      satir({ smsOk: 'Hayır', waOk: 'Evet', emailOk: 'hayır' }),
      // Mevcut kişi: yalnız WhatsApp dolu; SMS ve e-posta boş = korunur.
      satir({
        rowNo: 3,
        externalRef: 'S-100',
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        phone: MEVCUT_TEL,
        smsOk: '',
        waOk: '1',
        emailOk: '',
      }),
    ]);
    expect(p.rows[1]).toMatchObject({
      status: 'update',
      warnings: ['WhatsApp izni açılacak'],
    });
    await uygula(oturum, p.id);

    const yeni = await ham((await kisiBul('S-900'))!);
    expect(yeni).toMatchObject({ sms_ok: false, wa_ok: true, email_ok: false });
    expect(await ham(mevcutId)).toMatchObject({
      sms_ok: true,
      wa_ok: true,
      email_ok: true,
    });
  });

  it('tanınmayan izin değeri satırı hatalı yapar', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir({ emailOk: 'belki' })]);
    expect(p.rows[0].status).toBe('error');
    expect(p.rows[0].errors[0].message).toContain('İzin değeri tanınmadı');
  });

  it('dosyadaki farklı tür rolü EKLER, mevcut rolü silmez', async () => {
    // eşleşen kişinin rollerini dosyadan gelen tek değerle ezmek.
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({
        externalRef: 'S-100',
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        phone: MEVCUT_TEL,
        type: 'customer',
        typeRaw: 'Müşteri',
      }),
    ]);
    expect(p.rows[0].status).not.toBe('error');

    const sonuc = await uygula(oturum, p.id);
    expect(sonuc).toMatchObject({ updated: 1 });

    const roller = await pool.query<{ code: string }>(
      `SELECT r.code FROM people.person_roles pr JOIN people.roles r ON r.id = pr.role_id
        WHERE pr.person_id = $1 ORDER BY r.sort`,
      [mevcutId],
    );
    expect(roller.rows.map((r) => r.code)).toEqual(['employee', 'customer']);
    // Birincil tür dosyadan değişmez.
    expect((await ham(mevcutId)).type).toBe('employee');
  });

  it('onlyNew modunda mevcut kayıt güncellenmez, sebebiyle atlanır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({
        externalRef: 'S-100',
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        phone: MEVCUT_TEL,
        unit: satisId,
        unitRaw: 'Satış',
      }),
    ]);
    const sonuc = await uygula(oturum, p.id, { mode: 'onlyNew' });

    expect(sonuc).toMatchObject({ updated: 0, skipped: 1 });
    expect(sonuc.skippedRows[0].reason).toContain('Yalnız yeni ekle');
    expect((await ham(mevcutId)).unit_id).toBe(uretimId);
  });

  it('hatalı satır atlanır, temiz satır yazılır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({ rowNo: 2, phone: '0212 123 45 67', externalRef: 'S-901' }),
      satir({ rowNo: 3, externalRef: 'S-902', phone: '0532 000 00 22' }),
    ]);
    const sonuc = await uygula(oturum, p.id);

    expect(sonuc).toMatchObject({ added: 1, skipped: 1 });
    expect(await kisiBul('S-901')).toBeNull();
    expect(await kisiBul('S-902')).not.toBeNull();
  });

  it('olası tekrarda karar verilmezse satır yazılmaz', async () => {
    const oturum = await giris(AKTARAN);
    // Aynı birimde aynı adlı aktif kişi var (Ahmet Yılmaz), sicil ve telefon farklı.
    const p = await onizleme(oturum, [
      satir({
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        externalRef: 'S-903',
        phone: '0532 000 00 33',
      }),
    ]);
    expect(p.rows[0].status).toBe('duplicate');
    expect(p.rows[0].candidates[0].id).toBe(mevcutId);

    const sonuc = await uygula(oturum, p.id);
    expect(sonuc).toMatchObject({ added: 0, skipped: 1 });
    expect(await kisiBul('S-903')).toBeNull();
  });

  it('olası tekrarda "farklı kişi" denirse yeni kayıt açılır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({
        rowNo: 7,
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        externalRef: 'S-904',
        phone: '0532 000 00 44',
      }),
    ]);
    const sonuc = await uygula(oturum, p.id, {
      decisions: { 7: { action: 'new' } },
    });

    expect(sonuc.added).toBe(1);
    expect(await kisiBul('S-904')).not.toBeNull();
  });

  it('olası tekrarda "aynı kişi" denirse hedef kayıt güncellenir', async () => {
    const oturum = await giris(AKTARAN);
    // Aynı birimde aynı adlı aktif kişi (mevcutId) var; dosyadaki satırın sicili farklı.
    const p = await onizleme(oturum, [
      satir({
        rowNo: 8,
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        externalRef: 'S-905',
        phone: '0532 000 00 55',
      }),
    ]);
    expect(p.rows[0].status).toBe('duplicate');

    const sonuc = await uygula(oturum, p.id, {
      decisions: { 8: { action: 'update', targetId: mevcutId } },
    });

    expect(sonuc).toMatchObject({ added: 0, updated: 1 });
    // Yeni kayıt AÇILMADI, var olan kayda yazıldı
    expect(await kisiBul('S-905')).toBe(mevcutId);
    const k = await ham(mevcutId);
    expect(k.external_ref).toBe('S-905');
    expect(k.phone_last4).toBe('0055');
  });

  it('olası tekrarda hedef kayıt bulunamazsa satır sebebiyle atlanır', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [
      satir({
        rowNo: 9,
        firstName: 'Ahmet',
        lastName: 'Yılmaz',
        externalRef: 'S-906',
        phone: '0532 000 00 66',
      }),
    ]);

    // Aday listesinde olmayan bir kimlik: sistem tahminle kayıt açmaz, satırı atlar
    const sonuc = await uygula(oturum, p.id, {
      decisions: { 9: { action: 'update', targetId: '99999999' } },
    });

    expect(sonuc).toMatchObject({ added: 0, updated: 0, skipped: 1 });
    expect(sonuc.skippedRows[0]).toMatchObject({ rowNo: 9 });
    expect(sonuc.skippedRows[0].reason).toContain('bulunamadı');
    expect(await kisiBul('S-906')).toBeNull();
  });

  it('uygulanmış parti ikinci kez uygulanamaz: 409', async () => {
    const oturum = await giris(AKTARAN);
    const p = await onizleme(oturum, [satir()]);
    await uygula(oturum, p.id);

    const res = await sunucu
      .post(`/api/imports/${p.id}/commit`)
      .set('Cookie', oturum)
      .set('Idempotency-Key', 'baska-anahtar')
      .send({ mode: 'upsert', decisions: {}, deactivateMissing: null })
      .expect(409);
    expect(res.body.code).toBe('IMPORT_ALREADY_APPLIED');
  });
});
