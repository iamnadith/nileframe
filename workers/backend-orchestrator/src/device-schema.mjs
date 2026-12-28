export const processorDeviceSchema = `
  CREATE TABLE IF NOT EXISTS nileframe_processor_devices (
    id uuid PRIMARY KEY, owner uuid NOT NULL, credential_hash text NOT NULL UNIQUE,
    name text NOT NULL, touched_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL, revoked_at timestamptz
  );
  CREATE TABLE IF NOT EXISTS nileframe_processor_assignments (
    media_id text PRIMARY KEY,
    device_id uuid NOT NULL REFERENCES nileframe_processor_devices(id)
  );
  ALTER TABLE nileframe_processor_devices ADD COLUMN IF NOT EXISTS paused boolean NOT NULL DEFAULT false;
  ALTER TABLE nileframe_processor_devices ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'desktop';
  CREATE TABLE IF NOT EXISTS nileframe_processor_setups (
    token_hash text PRIMARY KEY, owner uuid NOT NULL, device_id uuid NOT NULL UNIQUE,
    name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL, redeemed_at timestamptz, credential_hash text
  );
  REVOKE ALL ON nileframe_processor_setups FROM PUBLIC;
`;
