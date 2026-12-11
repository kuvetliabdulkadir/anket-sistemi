// Cihaz-kilitli aksiyon paylaşım linki birim testleri (ilk tıklama, aynı cihaz, farklı cihaz OTP, sahip değişimi).
import { createHash } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../common/http/api-error.js';
import { ActionShareService } from './action-share.service.js';

const sha = (s: string) => createHash('sha256').update(s).digest();

function kur(link: Record<string, unknown> | null, ownerId = '42') {
  const shareRepo = {
    olustur: vi.fn().mockResolvedValue(undefined),
    bul: vi.fn().mockResolvedValue(link),
    cihazBagla: vi.fn().mockResolvedValue(true),
    otpKaydet: vi.fn().mockResolvedValue(undefined),
    otpDenemeArtir: vi.fn().mockResolvedValue(undefined),
    otpTemizleVeBagla: vi.fn().mockResolvedValue(true),
  };
  const actionsRepo = {
    detailById: vi.fn().mockResolvedValue({
      tenant_id: '1',
      id: '99',
      title: 'Düşük puan: Memnuniyet',
      description: 'Özet',
      state: 'planned',
      priority: 'medium',
      due_on: '2026-12-25',
      overdue: false,
      owner_id: ownerId,
      owner_name: 'Ayşe',
      unit_id: '5',
      unit_name: 'Kadıköy',
      survey_id: '7',
      survey_title: 'Memnuniyet',
      wave_id: '8',
      wave_name: 'Otomatik',
      question_lineage_id: null,
      question_text: null,
      source_invitation_id: null,
      contact_consent: null,
      follow_up_wave_id: null,
      follow_up_wave_name: null,
      follow_up_done: false,
      baseline: null,
      outcome: null,
      cancel_reason: null,
      unit_path: 'a.b',
      created_by_name: 'Sistem',
      created_at: new Date('2026-12-11T09:00:00Z'),
      updated_at: new Date('2026-12-11T09:00:00Z'),
      done_at: null,
    }),
    updates: vi.fn().mockResolvedValue([]),
    postaAlicisi: vi.fn().mockResolvedValue({ tenantId: '1', name: 'Ayşe', email: 'ayse@firma.com', kurum: 'Firma' }),
  };
  const cevaplar = { ozet: vi.fn().mockResolvedValue(null) };
  const posta = { send: vi.fn().mockResolvedValue(undefined) };
  const audit = { append: vi.fn().mockResolvedValue(undefined) };
  const svc = new ActionShareService(
    shareRepo as never,
    actionsRepo as never,
    cevaplar as never,
    posta as never,
    audit as never,
  );
  return { svc, shareRepo, posta };
}

describe('ActionShareService', () => {
  const token = 'a'.repeat(32);

  it('ilk tıklamada doğrudan açılır ve cihaz çerezi üretir', async () => {
    const { svc, shareRepo } = kur({
      id: '1', tenant_id: '1', action_id: '99', owner_id: '42',
      claimed_device_hash: null, otp_hash: null, otp_expires_at: null, otp_attempts: 0, otp_sent_at: null,
      expires_at: new Date(Date.now() + 60_000),
    });
    const res = await svc.ac(token, undefined);
    expect(res.status).toBe('ok');
    if (res.status === 'ok') expect(res.setDeviceCookie).toBeTruthy();
    expect(shareRepo.cihazBagla).toHaveBeenCalledTimes(1);
  });

  it('aynı cihaz çereziyle tekrar açılışta OTP sormaz', async () => {
    const { svc } = kur({
      id: '1', tenant_id: '1', action_id: '99', owner_id: '42',
      claimed_device_hash: sha('cihaz-1'), otp_hash: null, otp_expires_at: null, otp_attempts: 0, otp_sent_at: null,
      expires_at: new Date(Date.now() + 60_000),
    });
    const res = await svc.ac(token, 'cihaz-1');
    expect(res.status).toBe('ok');
  });

  it('başka cihazda (link kopyalanınca) OTP ister', async () => {
    const { svc } = kur({
      id: '1', tenant_id: '1', action_id: '99', owner_id: '42',
      claimed_device_hash: sha('cihaz-1'), otp_hash: null, otp_expires_at: null, otp_attempts: 0, otp_sent_at: null,
      expires_at: new Date(Date.now() + 60_000),
    });
    const res = await svc.ac(token, 'baska-cihaz');
    expect(res.status).toBe('otp_required');
    if (res.status === 'otp_required') expect(res.maskedEmail).toContain('@');
  });

  it('aksiyon başka sorumluya atanmışsa eski link 404 döner', async () => {
    const { svc } = kur(
      {
        id: '1', tenant_id: '1', action_id: '99', owner_id: '42',
        claimed_device_hash: null, otp_hash: null, otp_expires_at: null, otp_attempts: 0, otp_sent_at: null,
        expires_at: new Date(Date.now() + 60_000),
      },
      '77', // yeni sorumlu
    );
    const err = await svc.ac(token, undefined).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect((err as ApiError).code).toBe('SHARE_LINK_INVALID');
  });

  it('geçerli OTP atomik olarak tüketilir ve cihaz çerezi üretir', async () => {
    const otpHash = sha('action-otp:1:123456');
    const { svc, shareRepo } = kur({
      id: '1', tenant_id: '1', action_id: '99', owner_id: '42',
      claimed_device_hash: sha('eski-cihaz'), otp_hash: otpHash,
      otp_expires_at: new Date(Date.now() + 60_000), otp_attempts: 0, otp_sent_at: new Date(),
      expires_at: new Date(Date.now() + 60_000),
    });
    const res = await svc.otpDogrula(token, '123456');
    expect(res.status).toBe('ok');
    expect(res.setDeviceCookie).toBeTruthy();
    expect(shareRepo.otpTemizleVeBagla).toHaveBeenCalledWith('1', otpHash, 5, expect.any(Buffer));
  });

  it('eşzamanlı OTP doğrulamasında kod zaten tüketilmişse 400 OTP_EXPIRED döner', async () => {
    const otpHash = sha('action-otp:1:123456');
    const { svc, shareRepo } = kur({
      id: '1', tenant_id: '1', action_id: '99', owner_id: '42',
      claimed_device_hash: sha('eski-cihaz'), otp_hash: otpHash,
      otp_expires_at: new Date(Date.now() + 60_000), otp_attempts: 0, otp_sent_at: new Date(),
      expires_at: new Date(Date.now() + 60_000),
    });
    shareRepo.otpTemizleVeBagla.mockResolvedValueOnce(false);
    const err = await svc.otpDogrula(token, '123456').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect((err as ApiError).code).toBe('OTP_EXPIRED');
  });

  it('deneme sınırı dolmuş OTP 429 OTP_LOCKED döner', async () => {
    const otpHash = sha('action-otp:1:123456');
    const { svc } = kur({
      id: '1', tenant_id: '1', action_id: '99', owner_id: '42',
      claimed_device_hash: sha('eski-cihaz'), otp_hash: otpHash,
      otp_expires_at: new Date(Date.now() + 60_000), otp_attempts: 5, otp_sent_at: new Date(),
      expires_at: new Date(Date.now() + 60_000),
    });
    const err = await svc.otpDogrula(token, '123456').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect((err as ApiError).code).toBe('OTP_LOCKED');
  });
});
