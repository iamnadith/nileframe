// Retained independently of media rows: acceptance is never proof of deletion.
export const integrationDeletionsSql = `
SELECT pg_advisory_xact_lock(731642,18);
CREATE TABLE IF NOT EXISTS nileframe_project_deletions (
  client_id text NOT NULL, upload_id uuid NOT NULL, request_id uuid NOT NULL,
  media_id text NOT NULL, input_hash text NOT NULL, receipt jsonb NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','completed','failed')),
  error_code text, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(client_id,upload_id,request_id)
);
CREATE INDEX IF NOT EXISTS project_deletions_pending_media
ON nileframe_project_deletions(media_id) WHERE state='pending';
ALTER TABLE nileframe_project_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nileframe_project_deletions FROM PUBLIC;
DO $roles$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=name) THEN
      EXECUTE format('REVOKE ALL ON nileframe_project_deletions FROM %I',name);
    END IF;
  END LOOP;
END $roles$;
CREATE OR REPLACE FUNCTION nileframe_guard_deleting_media_source() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(OLD)->'url',to_jsonb(OLD)->'poster_url',to_jsonb(OLD)->'preview_url')
     IS DISTINCT FROM (to_jsonb(NEW)->'url',to_jsonb(NEW)->'poster_url',to_jsonb(NEW)->'preview_url')
     AND EXISTS(SELECT 1 FROM media_deletion_queue WHERE media_id=OLD.id)
  THEN RAISE EXCEPTION 'Media deletion is in progress' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
-- A new Panel may start its queue before the first media migration.
-- The bound API also installs this schema before accepting a request.
DO $install$ BEGIN
IF to_regclass('media') IS NOT NULL THEN
DROP TRIGGER IF EXISTS nileframe_guard_deleting_media_source ON media;
CREATE TRIGGER nileframe_guard_deleting_media_source BEFORE UPDATE ON media
FOR EACH ROW EXECUTE FUNCTION nileframe_guard_deleting_media_source();
END IF; END $install$;
REVOKE ALL ON FUNCTION nileframe_guard_deleting_media_source() FROM PUBLIC;
`;
