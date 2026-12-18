// Kişi uçlarında çoklu rol: atama, çıkarma, süzme ve davet kilidi.
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  giris,
  ortamiKur,
  pool,
  rolEkle,
  sunucu,
  tenantId,
  birimId,
} from './ortam.js';

ortamiKur('atama');

describe('kişinin rolleri', () => {
  /** Kişi ucunun gövdesi; testler yalnız değişen alanı verir. */
  function kisiGovde(ustu: Record<string, unknown> = {}) {
    return {
      type: 'employee',
      firstName: 'Çoklu',
      lastName: 'Rollü',
      phone: '0555 900 00 11',
      email: '',
      externalRef: '',
      unitId: birimId,
      smsOk: true,
      whatsappOk: false,
      groupIds: [],
      ...ustu,
    };
  }

  it('rol verilmezse kişi türünün rolünü alır', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde())
      .expect(201);

    expect(res.body.roles).toEqual(['employee']);
  });

  it('çoklu rolle kişi açılır', async () => {
    // Planın asıl derdi: mağazadan alışveriş yapan çalışan.
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);

    expect(res.body.roles).toEqual(['employee', 'customer']); // sort: 10, 20
  });

  it('roles ile eski type çelişirse roles kazanır', async () => {
    // "type" geriye uyum için duruyor; roles gönderilince yalnız o küme yazılır.
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(
        kisiGovde({
          type: 'employee',
          roles: ['customer'],
          phone: '0555 900 00 31',
        }),
      )
      .expect(201);

    expect(res.body.roles).toEqual(['customer']);
    expect(res.body.type).toBe('customer');
  });

  it('ne roles ne type verilirse eklemede reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const govde = kisiGovde({ phone: '0555 900 00 32' }) as Record<
      string,
      unknown
    >;
    delete govde.type;
    delete govde.roles;
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(govde)
      .expect(422);

    expect(res.body.fields).toMatchObject({ roles: 'required' });
  });

  it('tanınmayan rol reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'yokboyle'] }))
      .expect(422);

    expect(res.body.fields).toMatchObject({ roles: 'unknown' });
  });

  it('pasif rol yeni atanamaz', async () => {
    const oturum = await giris(ADMIN);
    const rol = await rolEkle(oturum);
    await sunucu
      .delete(`/api/person-roles/${rol.id}`)
      .set('Cookie', oturum)
      .expect(204);

    const res = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', rol.code] }))
      .expect(422);

    expect(res.body.fields).toMatchObject({ roles: 'passive' });
  });

  it('düzenlemede rol gönderilmezse mevcut roller korunur', async () => {
    // Rolleri sessizce silen bir yol bırakmamak bu planın 2. riski.
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ smsOk: false, phone: '' }))
      .expect(200);

    expect(res.body.roles).toEqual(['employee', 'customer']);
  });

  it('düzenlemede rol gönderilirse küme o olur', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee'], phone: '' }))
      .expect(200);

    expect(res.body.roles).toEqual(['employee']);
  });

  /**
   * Kişiye bir rolle davet üretir. Gönderim modülü henüz yok, bu yüzden anket → sürüm →
   * gönderim zinciri doğrudan veritabanında kuruluyor; sınanan tek şey rol çıkarma kuralı.
   */
  async function davetUret(personId: string, rolKodu: string): Promise<void> {
    const kullanici = (
      await pool.query<{ id: string }>(
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)',
        [tenantId, ADMIN],
      )
    ).rows[0]!.id;

    const anket = (
      await pool.query<{ id: string }>(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id) VALUES ($1,'E2E Rol Anketi',$2)
         RETURNING id`,
        [tenantId, kullanici],
      )
    ).rows[0]!.id;
    const surum = (
      await pool.query<{ id: string }>(
        'INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id',
        [anket],
      )
    ).rows[0]!.id;
    const dalga = (
      await pool.query<{ id: string }>(
        `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, audience_def, opens_at, closes_at, created_by)
         VALUES ($1,$4,$2,'E2E Rol Gönderimi','{}'::jsonb, now(), now() + interval '7 days', $3)
         RETURNING id`,
        [tenantId, surum, kullanici, anket],
      )
    ).rows[0]!.id;

    await pool.query(
      `INSERT INTO dist.invitations
         (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
       VALUES ($1,$2,$3,$4,'e2e_roles_kok'::ltree,$5)`,
      [
        dalga,
        personId,
        Buffer.from(`${personId}-${rolKodu}`.padEnd(32, 'x')),
        birimId,
        rolKodu,
      ],
    );
  }

  it('o rolle davet üretilmişse rol çıkarılamaz', async () => {
    // Eski "tür değiştirilemez" engelinin yerini alan kural: eklemek serbest, geçmişe
    // geçmiş rolü çıkarmak engelli (rapor kırılımı sahipsiz kalmasın).
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);
    await davetUret(eklenen.body.id as string, 'customer');

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee'], phone: '' }))
      .expect(422);

    expect(res.body.fields).toMatchObject({ roles: 'inUse' });
  });

  it('kullanılmamış rol çıkarılabilir', async () => {
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee', 'customer'] }))
      .expect(201);
    await davetUret(eklenen.body.id as string, 'employee');

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ roles: ['employee'], phone: '' }))
      .expect(200);

    expect(res.body.roles).toEqual(['employee']);
  });

  it('tür değişikliği artık engel değil, rol EKLİYOR', async () => {
    // Eskiden bu istek 409 PERSON_IDENTITY { identity: 'typeChange' } ile dönüyordu.
    const oturum = await giris(ADMIN);
    const eklenen = await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde())
      .expect(201);

    const res = await sunucu
      .put(`/api/people/${eklenen.body.id}`)
      .set('Cookie', oturum)
      .send(kisiGovde({ type: 'customer', phone: '' }))
      .expect(200);

    // "type" artık yazılan değil türetilen değer: rollerin sıralamada ilki (çalışan 10, müşteri 20).
    expect(res.body.type).toBe('employee');
    expect(res.body.roles).toEqual(['employee', 'customer']); // eski rol DÜŞMEDİ, yenisi eklendi
  });

  it('rol süzgeci kişiyi rollerinden BİRİYLE bulur', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(
        kisiGovde({ roles: ['employee', 'customer'], phone: '0555 900 00 12' }),
      )
      .expect(201);
    await sunucu
      .post('/api/people')
      .set('Cookie', oturum)
      .send(kisiGovde({ firstName: 'Yalnız', phone: '0555 900 00 13' }))
      .expect(201);

    const musteri = await sunucu
      .get('/api/people?roles=customer')
      .set('Cookie', oturum)
      .expect(200);

    const adlar = musteri.body.items.map(
      (k: { firstName: string }) => k.firstName,
    );
    expect(adlar).toContain('Çoklu');
    expect(adlar).not.toContain('Yalnız');
  });
});
