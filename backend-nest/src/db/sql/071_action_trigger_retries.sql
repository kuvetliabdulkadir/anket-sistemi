-- 071_action_trigger_retries.sql — Cevap sonrası aksiyon tetikleyicisi için kalıcı yeniden deneme.
-- İsimli cevap kaydedilirken AYNI işlemde satır yazılır; tetikleyici başarılı olunca silinir.
-- Hata ya da süreç kesilirse zamanlayıcı satırı tekrar dener (aksiyon açma tekil indeksle korunur, çift kayıt olmaz).
-- context yalnız koşul için gerekeni tutar: bağlam + sayısal cevaplar + iletişim onayı (yorum metni YOK).
CREATE TABLE act.trigger_retries (
  invitation_id bigint PRIMARY KEY REFERENCES dist.invitations(id) ON DELETE CASCADE,
  tenant_id     bigint NOT NULL REFERENCES sys.tenants(id),
  context       jsonb NOT NULL,
  attempts      int NOT NULL DEFAULT 0,
  -- ilk deneme cevap isteği içinde yapılır; zamanlayıcı onunla yarışmasın diye 2 dk sonra
  next_try_at   timestamptz NOT NULL DEFAULT now() + interval '2 minutes',
  last_error    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trigger_retries_due_idx ON act.trigger_retries (next_try_at) WHERE attempts < 8;
