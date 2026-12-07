-- 073_recurrence_notifications.sql — tekrarlayan gönderimde bir dönem atlanınca ya da tanım
-- duraklatılınca tanımlayana panel zili düşer (e-posta ile birlikte). Zil türlerine iki yeni tür.
-- Anahtar: "recurrence_skipped:<tanım>:<dönem no>", "recurrence_paused:<tanım>:<biten dönem sayısı>".

ALTER TABLE sys.notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE sys.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('dispatch_done', 'results_open', 'action_assigned', 'action_overdue',
                  'recurrence_skipped', 'recurrence_paused'));
