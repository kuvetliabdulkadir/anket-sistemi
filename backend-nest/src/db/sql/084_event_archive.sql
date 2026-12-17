ALTER TABLE iam.users ADD COLUMN event_archive jsonb NOT NULL DEFAULT '{}'::jsonb;
