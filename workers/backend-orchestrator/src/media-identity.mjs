// Shared by the website and standalone orchestrator. Each committed generated
// ID gets a permanent numeric reservation, independent of its media row.
export const installMediaIdentitySql = `
DO $install_identity$
DECLARE
  source record;
  prior_generated_high_water bigint := 0;
BEGIN
  IF to_regclass('public.media') IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.media'::regclass
    AND tgname='media_identity_v2' AND tgenabled='O') THEN RETURN; END IF;
  PERFORM set_config('lock_timeout','5s',true);
  PERFORM pg_advisory_xact_lock(1549155131,2);
  LOCK TABLE public.media IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.media'::regclass
    AND tgname='media_identity_v2' AND tgenabled='O') THEN RETURN; END IF;

  IF to_regclass('media_panel_identity.generated') IS NOT NULL THEN
    EXECUTE 'SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM media_panel_identity.generated'
      INTO prior_generated_high_water;
  END IF;
  CREATE SCHEMA IF NOT EXISTS media_panel_identity;
  REVOKE ALL ON SCHEMA media_panel_identity FROM PUBLIC;
  CREATE SEQUENCE IF NOT EXISTS media_panel_identity.generated
    AS bigint MINVALUE 1 MAXVALUE 999999999999 START 1 INCREMENT 1 CACHE 1 NO CYCLE;
  CREATE TABLE IF NOT EXISTS media_panel_identity.numeric_ids (id bigint PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS media_panel_identity.legacy_ids (id text PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS media_panel_identity.allocator_state (
    singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
    legacy_high_water bigint NOT NULL CHECK(legacy_high_water BETWEEN 0 AND 999999999999)
  );
  INSERT INTO media_panel_identity.allocator_state(singleton,legacy_high_water)
  VALUES(true,prior_generated_high_water) ON CONFLICT(singleton) DO NOTHING;
  REVOKE ALL ON ALL TABLES IN SCHEMA media_panel_identity FROM PUBLIC;
  REVOKE ALL ON ALL SEQUENCES IN SCHEMA media_panel_identity FROM PUBLIC;

  -- Preserve exact legacy strings: '123' and '000000000123' are distinct.
  -- Seed retained evidence only; erased pre-migration history is unknowable.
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

  CREATE OR REPLACE FUNCTION media_panel_identity.assign_media_id_v2()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $assign$
  DECLARE
    candidate bigint;
    numeric_value bigint;
    legacy_high_water bigint;
    random_bytes bytea;
    attempt integer;
    live_url text;
    live_id text;
  BEGIN
    IF TG_OP='UPDATE' THEN
      IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'Media identities are immutable' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END IF;
    -- The lock serializes generated IDs and explicit imports. A reservation is
    -- committed atomically with its media row and remains after media deletion.
    PERFORM pg_advisory_xact_lock(1549155131,3);
    SELECT state.legacy_high_water INTO legacy_high_water
      FROM media_panel_identity.allocator_state AS state WHERE state.singleton;
    IF legacy_high_water IS NULL THEN RAISE EXCEPTION 'Media identity allocator is not initialized'; END IF;
    IF NEW.id IS NULL THEN
      IF NEW.url IS NOT NULL THEN
        SELECT id INTO live_id FROM public.media WHERE url=NEW.url FOR KEY SHARE;
        IF FOUND THEN NEW.id := live_id; RETURN NEW; END IF;
      END IF;
      IF legacy_high_water >= 999999999999 THEN RAISE EXCEPTION 'The 12-digit media ID space is exhausted'; END IF;
      FOR attempt IN 1..10000 LOOP
        random_bytes := decode(replace(gen_random_uuid()::text,'-',''),'hex');
        candidate := (((get_byte(random_bytes,0)::bigint << 40) |
          (get_byte(random_bytes,1)::bigint << 32) |
          (get_byte(random_bytes,2)::bigint << 24) |
          (get_byte(random_bytes,3)::bigint << 16) |
          (get_byte(random_bytes,4)::bigint << 8) |
          get_byte(random_bytes,5)::bigint) % 999999999999) + 1;
        IF candidate <= legacy_high_water THEN CONTINUE; END IF;
        INSERT INTO media_panel_identity.numeric_ids(id) VALUES(candidate)
          ON CONFLICT DO NOTHING RETURNING id INTO numeric_value;
        IF FOUND THEN
          NEW.id := lpad(candidate::text,12,'0');
          RETURN NEW;
        END IF;
      END LOOP;
      RAISE EXCEPTION 'Unable to reserve an unused randomized 12-digit media ID; retry';
    END IF;

    -- An explicit ID can update the SAME live record with its exact source URL.
    SELECT url INTO live_url FROM public.media WHERE id=NEW.id FOR KEY SHARE;
    IF FOUND THEN
      IF live_url IS DISTINCT FROM NEW.url THEN
        RAISE EXCEPTION 'Media identity belongs to another source' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.id::text ~ '^[0-9]{12}$' THEN
      numeric_value := NEW.id::bigint;
      IF numeric_value <= legacy_high_water OR numeric_value > 999999999999 THEN
        RAISE EXCEPTION 'Media identity was already issued; create the record without an ID'
          USING ERRCODE='23514';
      END IF;
      IF EXISTS (SELECT FROM media_panel_identity.numeric_ids WHERE id=numeric_value) THEN
        RAISE EXCEPTION 'Media identity was already issued; create the record without an ID'
          USING ERRCODE='23514';
      END IF;
      INSERT INTO media_panel_identity.numeric_ids VALUES(numeric_value);
    ELSE
      IF EXISTS (SELECT FROM media_panel_identity.legacy_ids WHERE id=NEW.id) THEN
        RAISE EXCEPTION 'Media identity was already issued; create the record without an ID'
          USING ERRCODE='23514';
      END IF;
      INSERT INTO media_panel_identity.legacy_ids VALUES(NEW.id);
    END IF;
    RETURN NEW;
  END $assign$;
  REVOKE ALL ON FUNCTION media_panel_identity.assign_media_id_v2() FROM PUBLIC;
  DROP TRIGGER IF EXISTS media_identity_v1 ON public.media;
  DROP TRIGGER IF EXISTS media_identity_v2 ON public.media;
  CREATE TRIGGER media_identity_v2 BEFORE INSERT OR UPDATE OF id ON public.media
    FOR EACH ROW EXECUTE FUNCTION media_panel_identity.assign_media_id_v2();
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
