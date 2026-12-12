ALTER TYPE survey.question_type ADD VALUE IF NOT EXISTS 'photo';
ALTER TABLE resp.answers ADD COLUMN photo_count smallint CHECK (photo_count BETWEEN 1 AND 3);
ALTER TABLE resp.answers DROP CONSTRAINT answers_check,
  ADD CHECK (num_nonnulls(option_id,value_num,value_date,comment_id,photo_count) >= 1);
CREATE TABLE resp.photos (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 invitation_id bigint REFERENCES dist.invitations(id) ON DELETE CASCADE,
 question_id bigint NOT NULL REFERENCES survey.questions(id),
 response_id uuid REFERENCES resp.responses(id) ON DELETE CASCADE,
 expires_at timestamptz DEFAULT now()+interval '24 hours',
 image bytea NOT NULL,
 thumb bytea NOT NULL,
 CHECK ((invitation_id IS NULL) <> (response_id IS NULL))
);
CREATE INDEX photos_pending ON resp.photos(invitation_id,expires_at);
CREATE INDEX photos_response ON resp.photos(response_id,question_id);
