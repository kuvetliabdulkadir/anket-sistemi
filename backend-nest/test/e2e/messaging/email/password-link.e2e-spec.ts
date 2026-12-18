// Parola bağlantısı e-postaları: yönetici daveti, parola sıfırlama ve SMTP yokken geri düşme.
// Gerçek SMTP'ye gidilmez: MailDriverBuilder yerine giden postaları kaydeden test kurucusu takılır.
import { MailSendError } from '../../../../src/modules/mail/mail.types.js';
import { describe, expect, it } from 'vitest';
import {
  ADMIN,
  YONETICI,
  SMTP_PAROLA,
  kurucu,
  pool,
  sunucu,
  parola,
  tenantId,
  adminId,
  giris,
  govde,
  ortamiKur,
} from './ortam.js';
ortamiKur('parola');

describe('parola bağlantısı e-postası', () => {
  const smtpKur = async () => {
    const o = await giris(ADMIN);
    await sunucu
      .put('/api/settings/email')
      .set('Cookie', o)
      .send(govde())
      .expect(200);
  };

  it('yönetici daveti: davetliye kurumun SMTP hesabıyla, bağlantı ve kurum adıyla gider', async () => {
    await smtpKur();
    await pool.query(
      `INSERT INTO sys.settings (tenant_id, key, value) VALUES ($1, 'general.company_name', '"Özbağ Tekstil"')`,
      [tenantId],
    );
    const s = await parola.inviteNewUser(
      tenantId,
      'Deniz Yılmaz',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    const g = kurucu.giden.at(-1)!;
    expect(g.hesap).toBe(`smtp:${SMTP_PAROLA}`);
    expect(g.m.subject).toBe("Özbağ Tekstil: Anket Sistemi'ne davet edildiniz");
    expect(g.m.text).toContain('Merhaba Deniz');
    expect(g.m.text).toContain(s.link);
  });

  it('parolamı unuttum: kayıtlı kullanıcıya sıfırlama postası; kayıtsız adrese hiçbir şey', async () => {
    await smtpKur();
    await sunucu
      .post('/api/auth/forgot-password')
      .send({ email: 'yok-boyle-biri@ornek.com' })
      .expect(204);
    await parola.sonPosta;
    expect(kurucu.giden).toHaveLength(0);

    await sunucu
      .post('/api/auth/forgot-password')
      .send({ email: YONETICI })
      .expect(204);
    await parola.sonPosta;
    expect(kurucu.giden.at(-1)?.m).toMatchObject({
      to: YONETICI,
      subject: 'E2E Posta: parola sıfırlama',
    });
  });

  it('SMTP hesabı yoksa sahte sürücüye düşer; SMTP hatası isteği bozmaz', async () => {
    await parola.inviteNewUser(
      tenantId,
      'Ece Kara',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    expect(kurucu.giden.at(-1)?.hesap).toBe('sahte');

    // Ayarlar kaydedilince önbellek silinir: sonraki posta hemen SMTP hesabıyla gider
    await smtpKur();
    await parola.inviteNewUser(
      tenantId,
      'Eda Tan',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    expect(kurucu.giden.at(-1)?.hesap).toBe(`smtp:${SMTP_PAROLA}`);

    kurucu.hata = new MailSendError('CONNECTION_FAILED');
    const s = await parola.inviteNewUser(
      tenantId,
      'Efe Ak',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    expect(s.link).toMatch(/^http/);
  });

  it('yeniden davet de e-postayla gider', async () => {
    await smtpKur();
    const s = await parola.inviteNewUser(
      tenantId,
      'Ada Su',
      `e2e-davetli-${Date.now()}@ornek.com`,
      adminId,
      null,
    );
    await parola.sonPosta;
    kurucu.giden = [];
    const y = await parola.reinvite(s.userId, tenantId, adminId, null);
    await parola.sonPosta;
    expect(kurucu.giden).toHaveLength(1);
    expect(kurucu.giden[0]!.m.text).toContain(y.link);
  });
});
