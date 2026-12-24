// Shared by the website and standalone orchestrator. Generated identities are
// represented by a never-rewound sequence range, not one tombstone per upload.
// Only pre-existing/imported identities need sparse permanent reservations.
export const installMediaIdentitySql = `
DO $install_identity$
DECLARE
  source record;
BEGIN
  IF to_regclass('public.media') IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.media'::regclass
    AND tgname='media_identity_v1' AND tgenabled='O') THEN RETURN; END IF;
  PERFORM set_config('lock_timeout','5s',true);
  PERFORM pg_advisory_xact_lock(1549155131,2);
  LOCK TABLE public.media IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.media'::regclass
    AND tgname='media_identity_v1' AND tgenabled='O') THEN RETURN; END IF;

  CREATE SCHEMA IF NOT EXISTS media_panel_identity;
  REVOKE ALL ON SCHEMA media_panel_identity FROM PUBLIC;
  CREATE SEQUENCE IF NOT EXISTS media_panel_identity.generated
    AS bigint MINVALUE 1 MAXVALUE 999999999999 START 1 INCREMENT 1 CACHE 1 NO CYCLE;
  CREATE TABLE IF NOT EXISTS media_panel_identity.numeric_ids (id bigint PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS media_panel_identity.legacy_ids (id text PRIMARY KEY);
  REVOKE ALL ON ALL TABLES IN SCHEMA media_panel_identity FROM PUBLIC;
  REVOKE ALL ON ALL SEQUENCES IN SCHEMA media_panel_identity FROM PUBLIC;

  -- Preserve exact legacy strings: '123' and '000000000123' are distinct URLs.
  -- Seed only retained evidence. Erased pre-migration history is unknowable.
  FOR source IN
    SELECT table_name,column_name FROM information_schema.columns
    WHERE table_schema='public' AND (
      (table_name IN ('media','photos') AND column_name='id') OR
      (table_name IN ('album_media','album_photo','auth_user_favorites',
        'nileframe_desktop_uploads','nileframe_project_assets',
        'registered_upload_file_map','worker_registration_status',
        'media_deletion_queue','backend_activity_log','nileframe_processor_assignments',
        'subtitle_languages') AND column_name IN ('media_id','photo_id')) OR
      (table_name='auth_passkey_challenges' AND column_name='target_media_id')
    )
  LOOP
    EXECUTE format('INSERT INTO media_panel_identity.numeric_ids(id)
      SELECT DISTINCT %1$I::bigint FROM public.%2$I
      WHERE %1$I::text ~ ''^[0-9]{12}$'' ON CONFLICT DO NOTHING',
      source.column_name,source.table_name);
    EXECUTE format('INSERT INTO media_panel_identity.legacy_ids(id)
      SELECT DISTINCT %1$I::text FROM public.%2$I
      WHERE %1$I IS NOT NULL AND %1$I::text !~ ''^[0-9]{12}$'' ON CONFLICT DO NOTHING',
      source.column_name,source.table_name);
  END LOOP;

  CREATE OR REPLACE FUNCTION media_panel_identity.preserve_reservations()
  RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $preserve$
  BEGIN
    RAISE EXCEPTION 'Permanent media identity reservations cannot be changed or removed'
      USING ERRCODE='23514';
  END $preserve$;
  REVOKE ALL ON FUNCTION media_panel_identity.preserve_reservations() FROM PUBLIC;
  IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='media_panel_identity.numeric_ids'::regclass
    AND tgname='preserve_ids') THEN
    CREATE TRIGGER preserve_ids BEFORE UPDATE OR DELETE OR TRUNCATE
      ON media_panel_identity.numeric_ids FOR EACH STATEMENT
      EXECUTE FUNCTION media_panel_identity.preserve_reservations();
    CREATE TRIGGER preserve_ids BEFORE UPDATE OR DELETE OR TRUNCATE
      ON media_panel_identity.legacy_ids FOR EACH STATEMENT
      EXECUTE FUNCTION media_panel_identity.preserve_reservations();
  END IF;

  CREATE OR REPLACE FUNCTION media_panel_identity.assign_media_id()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $assign$
  DECLARE
    candidate bigint;
    high_water bigint;
    used boolean;
    live_url text;
  BEGIN
    IF TG_OP='UPDATE' THEN
      IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'Media identities are immutable' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END IF;
    -- Allocation and explicit imports share a short transaction lock. No
    -- pooled-session currval, lastval or caller-supplied allocation ticket.
    PERFORM pg_advisory_xact_lock(1549155131,3);
    IF NEW.id IS NULL THEN
      LOOP
        candidate := nextval('media_panel_identity.generated'::regclass);
        EXIT WHEN NOT EXISTS (SELECT FROM media_panel_identity.numeric_ids WHERE id=candidate);
      END LOOP;
      NEW.id := lpad(candidate::text,12,'0');
      RETURN NEW;
    END IF;

    -- An explicit ID can update its SAME live record through ON CONFLICT.
    -- Hold a key lock so concurrent deletion cannot turn this into resurrection.
    SELECT url INTO live_url FROM public.media WHERE id=NEW.id FOR KEY SHARE;
    IF FOUND THEN
      IF live_url IS DISTINCT FROM NEW.url THEN
        RAISE EXCEPTION 'Media identity belongs to another source' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.id::text ~ '^[0-9]{12}$' THEN
      SELECT last_value,is_called INTO high_water,used FROM media_panel_identity.generated;
      IF (used AND NEW.id::bigint <= high_water) OR
        EXISTS (SELECT FROM media_panel_identity.numeric_ids WHERE id=NEW.id::bigint) THEN
        RAISE EXCEPTION 'Media identity was already issued; create the record without an ID'
          USING ERRCODE='23514';
      END IF;
      INSERT INTO media_panel_identity.numeric_ids VALUES (NEW.id::bigint);
    ELSE
      IF EXISTS (SELECT FROM media_panel_identity.legacy_ids WHERE id=NEW.id) THEN
        RAISE EXCEPTION 'Media identity was already issued; create the record without an ID'
          USING ERRCODE='23514';
      END IF;
      INSERT INTO media_panel_identity.legacy_ids VALUES (NEW.id);
    END IF;
    RETURN NEW;
  END $assign$;
  REVOKE ALL ON FUNCTION media_panel_identity.assign_media_id() FROM PUBLIC;
  CREATE TRIGGER media_identity_v1 BEFORE INSERT OR UPDATE OF id ON public.media
    FOR EACH ROW EXECUTE FUNCTION media_panel_identity.assign_media_id();
END $install_identity$;
`;

// Copy destination names are not public media identities. Preserve legacy
// planned filenames through recovery without treating absent IDs as live media.
export const registrationDestinationSchema = `
ALTER TABLE public.worker_registration_status ADD COLUMN IF NOT EXISTS destination_id text;
UPDATE public.worker_registration_status AS s
SET destination_id=s.media_id,
    media_id=CASE WHEN EXISTS(SELECT FROM public.media m WHERE m.id=s.media_id)
      THEN s.media_id ELSE NULL END
WHERE s.destination_id IS NULL AND s.media_id IS NOT NULL;
`;
