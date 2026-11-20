// E-posta sürücü sözleşmesi (Faz 5 / 5.7, K8). Yalnız parola kurma / sıfırlama ve yönetici daveti
// e-postayla gider; anket daveti GİTMEZ (anket kanalı SMS / WhatsApp).

export interface MailGonderim {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Hangi kurumun SMTP hesabıyla (yoksa sahte sürücü). */
  tenantId?: string;
}

export interface MailDriver {
  readonly name: string;
  send(m: MailGonderim): Promise<{ messageId: string }>;
}

/** Ayarlar ekranında gösterilen hata kodları. */
export type MailHataKodu =
  'AUTH_FAILED' | 'CONNECTION_FAILED' | 'INVALID_ADDRESS' | 'SEND_FAILED';

export class MailSendError extends Error {
  constructor(readonly code: MailHataKodu) {
    super(`E-posta gönderilemedi: ${code}`);
  }
}
