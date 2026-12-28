import 'server-only';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { query, withPostgresTransaction } from '@/platforms/postgres';
import { ensureProcessorDevices } from '@/access/processor-devices';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function createProcessorSetup(owner: string, name: string) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error('Choose a worker name of 1–80 characters.');
  await ensureProcessorDevices();
  const code = randomBytes(32).toString('base64url');
  const deviceId = randomUUID();
  return withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1), 25)', [owner]);
    await client.query("DELETE FROM nileframe_processor_setups WHERE expires_at<now()-interval '1 day'");
    const pending = await client.query("SELECT count(*)::int count FROM nileframe_processor_setups WHERE owner=$1 AND expires_at>now() AND redeemed_at IS NULL", [owner]);
    if (pending.rows[0].count >= 20) throw new Error('Too many pending setup commands. Wait for a command to expire.');
    const { rows } = await client.query(`INSERT INTO nileframe_processor_setups(token_hash,owner,device_id,name,expires_at)
      VALUES($1,$2,$3,$4,now()+interval '10 minutes') RETURNING expires_at`, [hash(code), owner, deviceId, name.trim()]);
    return { code, instance: deviceId, expiresAt: new Date(rows[0].expires_at).toISOString() };
  });
}

/** Save the installer credential before redemption so a lost response is retryable. */
export async function redeemProcessorSetup(code: string, credential: string, instance: string) {
  if (!tokenPattern.test(code) || !tokenPattern.test(credential) || !uuidPattern.test(instance)) return null;
  instance = instance.toLowerCase();
  await ensureProcessorDevices();
  return withPostgresTransaction(async client => {
    const { rows: [setup] } = await client.query(`SELECT s.* FROM nileframe_processor_setups s
      JOIN auth_users u ON u.id=s.owner WHERE s.token_hash=$1 AND s.expires_at>now()
      AND u.status='active' AND u.role IN ('admin','superadmin') FOR UPDATE OF s`, [hash(code)]);
    if (!setup || setup.device_id !== instance) return null;
    const credentialHash = hash(credential);
    if (setup.redeemed_at) {
      if (setup.credential_hash !== credentialHash) return null;
      const active = await client.query("SELECT 1 FROM nileframe_processor_devices WHERE id=$1 AND kind='server' AND revoked_at IS NULL AND expires_at>now()", [setup.device_id]);
      return active.rowCount ? { processorId: setup.device_id } : null;
    }
    const inserted = await client.query(`INSERT INTO nileframe_processor_devices(id,owner,credential_hash,name,kind,expires_at,touched_at)
      VALUES($1,$2,$3,$4,'server',now()+interval '90 days',now()-interval '1 day') ON CONFLICT(credential_hash) DO NOTHING RETURNING id`, [setup.device_id, setup.owner, credentialHash, setup.name]);
    if (!inserted.rowCount) return null;
    await client.query('UPDATE nileframe_processor_setups SET credential_hash=$2,redeemed_at=now() WHERE token_hash=$1', [hash(code), credentialHash]);
    return { processorId: setup.device_id };
  });
}

export async function serverProcessorInventory(owner: string) {
  await ensureProcessorDevices();
  return (await query(`SELECT id,name,touched_at,expires_at,revoked_at,paused,
    (revoked_at IS NULL AND expires_at>now() AND touched_at>now()-interval '2 minutes') AS online
    FROM nileframe_processor_devices WHERE owner=$1 AND kind='server' ORDER BY name,id`, [owner])).rows;
}

export async function processorSetupStatus(owner: string, code: string) {
  if (!tokenPattern.test(code)) return { state: 'expired' as const };
  await ensureProcessorDevices();
  const { rows: [setup] } = await query(`SELECT s.expires_at,s.redeemed_at,d.revoked_at,
    d.touched_at>now()-interval '2 minutes' AS online FROM nileframe_processor_setups s
    LEFT JOIN nileframe_processor_devices d ON d.id=s.device_id WHERE s.owner=$1 AND s.token_hash=$2`, [owner, hash(code)]);
  return { state: !setup || setup.revoked_at ? 'expired' : setup.redeemed_at ? setup.online ? 'online' : 'registered'
    : new Date(setup.expires_at).getTime() <= Date.now() ? 'expired' : 'waiting' };
}

export async function pauseServerProcessor(owner: string, id: string, paused: boolean) {
  if (!uuidPattern.test(id)) throw new Error('Invalid worker.');
  await ensureProcessorDevices();
  const updated = await query(`UPDATE nileframe_processor_devices SET paused=$3
    WHERE id=$1 AND owner=$2 AND kind='server' AND revoked_at IS NULL RETURNING id`, [id, owner, paused]);
  return !!updated.rows.length;
}

export async function revokeServerProcessor(owner: string, id: string) {
  if (!uuidPattern.test(id)) throw new Error('Invalid worker.');
  await ensureProcessorDevices();
  await query("UPDATE nileframe_processor_devices SET revoked_at=now() WHERE id=$1 AND owner=$2 AND kind='server' AND revoked_at IS NULL", [id, owner]);
}
