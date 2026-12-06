-- 072_portal_closed_statuses.sql — Portalın "kapandı" saydığı durum adları kurum başına ayarlanır.
-- Değerler küçük harfle saklanır; varsayılan eski sabit listeyle aynıdır (portal-driver.ts KAPALI_DURUMLAR).
ALTER TABLE act.portal_connections
  ADD COLUMN closed_statuses text[] NOT NULL DEFAULT ARRAY['closed','done','resolved','kapandi','kapali','cozuldu'],
  ADD CONSTRAINT portal_connections_closed_statuses_chk CHECK (cardinality(closed_statuses) BETWEEN 1 AND 20);
