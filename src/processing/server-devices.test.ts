/** @jest-environment node */
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { authenticateProcessorDevice, ensureProcessorDevices, registerProcessorDevice } from '@/access/processor-devices';
import { pauseServerProcessor, createProcessorSetup, redeemProcessorSetup, processorSetupStatus, revokeServerProcessor, serverProcessorInventory } from './server-devices';

let mockPool: Pool;
jest.mock('@/platforms/postgres', () => ({
  query: (sql: string, params: unknown[]) => mockPool.query(sql, params),
  withPostgresTransaction: async (callback: (client: unknown) => Promise<unknown>) => {
    const client = await mockPool.connect();
    try { await client.query('BEGIN'); const value = await callback(client); await client.query('COMMIT'); return value; }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  },
}));
const database = process.env.NILEFRAME_WORKER_TEST_DATABASE_URL;
const schema = 'nfservices_' + randomUUID().replaceAll('-', '');
const owner = randomUUID(), other = randomUUID();
const credential = () => randomBytes(32).toString('base64url');

(database ? describe : describe.skip)('self-hosted processor identities on real PostgreSQL', () => {
  let admin: Pool;
  beforeAll(async () => {
    const url = new URL(database!);
    expect(url.hostname).toBe('127.0.0.1'); expect(url.pathname).toMatch(/^\/nfworkers_[a-f0-9]+$/);
    admin = new Pool({ connectionString: database });
    await admin.query(`CREATE SCHEMA ${schema}`);
    mockPool = new Pool({ connectionString: database, max: 5, options: `-c search_path=${schema}` });
    await ensureProcessorDevices();
    await mockPool.query('CREATE TABLE auth_users(id uuid PRIMARY KEY,role text,status text)');
  });
  afterAll(async () => {
    await mockPool?.end();
    if (admin) { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end(); }
  });
  beforeEach(async () => {
    await mockPool.query('TRUNCATE nileframe_processor_assignments,nileframe_processor_setups,nileframe_processor_devices,auth_users CASCADE');
    await mockPool.query('DROP TABLE IF EXISTS nileframe_connector_settings');
    await mockPool.query("INSERT INTO auth_users(id,role,status) VALUES($1,'admin','active'),($2,'admin','active')", [owner, other]);
  });
  const enroll = async (name = 'Server') => {
    const setup = await createProcessorSetup(owner, name), key = credential();
    expect(await redeemProcessorSetup(setup.code, key, setup.instance)).toEqual({ processorId: setup.instance });
    return { ...setup, key };
  };
  it('keeps plaintext setup codes and credentials out of the database', async () => {
    const setup = await enroll();
    const data = JSON.stringify((await mockPool.query('SELECT * FROM nileframe_processor_setups')).rows);
    expect(data).not.toContain(setup.code); expect(data).not.toContain(setup.key);
    expect((await mockPool.query('SELECT kind FROM nileframe_processor_devices')).rows[0].kind).toBe('server');
  });
  it('retries a lost enrollment response without creating another device', async () => {
    const setup = await createProcessorSetup(owner, 'Parallel server'), key = credential();
    const responses = await Promise.all(Array.from({ length: 5 }, () => redeemProcessorSetup(setup.code, key, setup.instance)));
    expect(responses.every(row => row?.processorId === setup.instance)).toBe(true);
    expect((await mockPool.query('SELECT count(*)::int count FROM nileframe_processor_devices')).rows[0].count).toBe(1);
  });
  it('rejects replay with a different credential or worker instance', async () => {
    const setup = await enroll();
    expect(await redeemProcessorSetup(setup.code, credential(), setup.instance)).toBeNull();
    expect(await redeemProcessorSetup(setup.code, setup.key, randomUUID())).toBeNull();
  });
  it('cannot bind one credential to multiple worker identities', async () => {
    const first = await enroll(), second = await createProcessorSetup(owner, 'Second');
    expect(await redeemProcessorSetup(second.code, first.key, second.instance)).toBeNull();
    expect(await redeemProcessorSetup(second.code, credential(), second.instance)).toEqual({ processorId: second.instance });
  });
  it('rejects expired codes before creating any device', async () => {
    const setup = await createProcessorSetup(owner, 'Expired');
    await mockPool.query("UPDATE nileframe_processor_setups SET expires_at=now()-interval '1 second'");
    expect(await redeemProcessorSetup(setup.code, credential(), setup.instance)).toBeNull();
    expect((await mockPool.query('SELECT * FROM nileframe_processor_devices')).rowCount).toBe(0);
  });
  it.each([['user', 'active'], ['admin', 'disabled']])('rechecks owner %s/%s at redemption', async (role, status) => {
    const setup = await createProcessorSetup(owner, 'Unauthorized');
    await mockPool.query('UPDATE auth_users SET role=$2,status=$3 WHERE id=$1', [owner, role, status]);
    expect(await redeemProcessorSetup(setup.code, credential(), setup.instance)).toBeNull();
  });
  it('works without dashboard linking or connector tables', async () => {
    const setup = await enroll();
    expect((await authenticateProcessorDevice(setup.key))?.id).toBe(setup.instance);
    expect(await authenticateProcessorDevice(credential())).toBeNull();
  });
  it('preserves the desktop dashboard requirement and its fixed expiry', async () => {
    const desktop = await registerProcessorDevice(owner, 'Desktop');
    await mockPool.query('CREATE TABLE nileframe_connector_settings(id boolean PRIMARY KEY,sync_enabled boolean)');
    await mockPool.query('INSERT INTO nileframe_connector_settings VALUES(true,false)');
    expect(await authenticateProcessorDevice(desktop!.credential)).toBeNull();
    await mockPool.query('UPDATE nileframe_connector_settings SET sync_enabled=true');
    const before = (await mockPool.query('SELECT expires_at FROM nileframe_processor_devices WHERE id=$1', [desktop!.id])).rows[0].expires_at;
    expect((await authenticateProcessorDevice(desktop!.credential))?.kind).toBe('desktop');
    expect((await mockPool.query('SELECT expires_at FROM nileframe_processor_devices WHERE id=$1', [desktop!.id])).rows[0].expires_at).toEqual(before);
  });
  it('renews active services and refuses expired credentials', async () => {
    const setup = await enroll();
    await mockPool.query("UPDATE nileframe_processor_devices SET expires_at=now()+interval '1 minute'");
    expect(await authenticateProcessorDevice(setup.key)).not.toBeNull();
    expect((await mockPool.query("SELECT expires_at>now()+interval '89 days' AS renewed FROM nileframe_processor_devices")).rows[0].renewed).toBe(true);
    await mockPool.query("UPDATE nileframe_processor_devices SET expires_at=now()-interval '1 second'");
    expect(await authenticateProcessorDevice(setup.key)).toBeNull();
  });
  it('keeps multiple hosts independent without consuming desktop slots', async () => {
    const hosts = [];
    for (let i = 0; i < 7; i++) { const host = await enroll('Host ' + i); await authenticateProcessorDevice(host.key); hosts.push(host); }
    expect((await serverProcessorInventory(owner)).length).toBe(7);
    expect(await registerProcessorDevice(owner, 'Separate desktop')).not.toBeNull();
    await revokeServerProcessor(owner, hosts[0].instance);
    expect(await authenticateProcessorDevice(hosts[0].key)).toBeNull();
    expect(await authenticateProcessorDevice(hosts[1].key)).not.toBeNull();
  });
  it('pauses and resumes one service without disabling its credentials', async () => {
    const a = await enroll(), b = await enroll();
    expect(await pauseServerProcessor(other, a.instance, true)).toBe(false);
    expect(await pauseServerProcessor(owner, a.instance, true)).toBe(true);
    expect(await authenticateProcessorDevice(a.key)).toMatchObject({ paused: true });
    expect(await authenticateProcessorDevice(b.key)).toMatchObject({ paused: false });
    expect(await pauseServerProcessor(owner, a.instance, false)).toBe(true);
    expect(await authenticateProcessorDevice(a.key)).toMatchObject({ paused: false });
  });
  it('isolates inventory, status and revocation by administrator', async () => {
    const setup = await enroll();
    expect(await serverProcessorInventory(other)).toEqual([]);
    expect((await processorSetupStatus(other, setup.code)).state).toBe('expired');
    await revokeServerProcessor(other, setup.instance);
    expect(await authenticateProcessorDevice(setup.key)).not.toBeNull();
  });
  it('reports registration, heartbeat and revocation separately', async () => {
    const setup = await enroll();
    expect((await processorSetupStatus(owner, setup.code)).state).toBe('registered');
    await authenticateProcessorDevice(setup.key);
    expect((await processorSetupStatus(owner, setup.code)).state).toBe('online');
    await revokeServerProcessor(owner, setup.instance);
    expect((await processorSetupStatus(owner, setup.code)).state).toBe('expired');
    expect(await redeemProcessorSetup(setup.code, setup.key, setup.instance)).toBeNull();
  });
  it('rejects credential use after the owner loses administrator access', async () => {
    const setup = await enroll();
    await mockPool.query("UPDATE auth_users SET role='user' WHERE id=$1", [owner]);
    expect(await authenticateProcessorDevice(setup.key)).toBeNull();
  });
  it('bounds outstanding setup commands without limiting installed hosts', async () => {
    for (let i = 0; i < 20; i++) await createProcessorSetup(owner, 'Pending ' + i);
    await expect(createProcessorSetup(owner, 'Excess')).rejects.toThrow('pending setup');
  });
});
