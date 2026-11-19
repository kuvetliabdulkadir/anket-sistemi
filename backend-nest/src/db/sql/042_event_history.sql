-- 042_event_history.sql — Faz 3 / 3.11e: olayın kaçıncı tekrarı (plan K17, kullanıcı kararı 19 Kasım).
--
-- Kural "bu kişinin bu olaydaki kaçıncı tekrarı" ile süzülebilir (ör. yalnız ilk alışveriş, 3.–5.
-- servis). Sayım olay TARİHİNE göre yapılır. Sistemin geçmişi ilk yüklemeyle başladığı için
-- "geçmiş" olarak yüklenen olaylar sayılır ama hiçbir kurala uygulanmaz (SMS gitmez).

ALTER TABLE dist.automation_events DROP CONSTRAINT automation_events_source_check;
ALTER TABLE dist.automation_events
  ADD CONSTRAINT automation_events_source_check CHECK (source IN ('import', 'history', 'test', 'api'));

-- Tekrar yükleme engeli geçmiş yüklemeyi de kapsar (aynı gün aynı kişinin aynı olayı bir kez)
DROP INDEX dist.automation_events_once_uq;
CREATE UNIQUE INDEX automation_events_once_uq ON dist.automation_events (tenant_id, event_type, phone_bidx, occurred_on)
  WHERE source IN ('import', 'history') AND phone_bidx IS NOT NULL;

-- Kaçıncı tekrar sayımı: aynı kişinin aynı olaydaki önceki kayıtları
CREATE INDEX automation_events_person_idx ON dist.automation_events (tenant_id, event_type, phone_bidx, occurred_on);
