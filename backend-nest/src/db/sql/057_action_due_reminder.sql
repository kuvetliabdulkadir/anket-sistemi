-- 057_action_due_reminder.sql — 28 Kasım: aksiyonda son güne 2 gün kala tek hatırlatma postası.
-- Hangi son tarih için hatırlatıldığı tutulur: son tarih ileri alınırsa yeni tarih için bir kez
-- daha hatırlatılır; aynı tarih için ikinci posta gitmez.
ALTER TABLE act.actions ADD COLUMN due_reminded_for date;

COMMENT ON COLUMN act.actions.due_reminded_for IS
  'son güne 2 gün kala hatırlatmanın gittiği son tarih (due_on); farklıysa yeniden hatırlatılır (057)';
