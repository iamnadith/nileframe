import { createHash } from 'node:crypto';
import { ensureAuthTables } from '@/auth/users';
import { getSiteAccessSettingsForAuthorization } from '@/auth/site-access';
import { configuredAuthMethods } from '@/auth/config';
import { withPostgresTransaction } from '@/platforms/postgres';
import { getAccessBootstrapConfig } from './config';
import { getAccessConfig } from './enrollment';
import { accessRequest, readConnectorEnrollment } from './request';
import { ensureConnectorSettingsTable, getConnectorSettings } from './settings';

let sequenceReady: Promise<unknown> | undefined;

const ensureSnapshotSequence = () => sequenceReady ??= withPostgresTransaction(async client => {
  await client.query('SELECT pg_advisory_xact_lock(731642, 2)');
  await client.query('CREATE SEQUENCE IF NOT EXISTS nileframe_access_snapshot_revision');
}).catch(error => {
  sequenceReady = undefined;
  throw error;
});

type Enrollment = Awaited<ReturnType<typeof readConnectorEnrollment>>;
type Snapshot = NonNullable<Awaited<ReturnType<typeof captureSnapshot>>>;

// Keep only digests and negotiated capabilities between syncs. A restart,
// origin change or key rotation requires a new full snapshot.
let accepted: {
  binding: string; content: string; tag: string; enrollment: Enrollment; checked: number;
} | undefined;
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const snapshotContent = (value: Snapshot) => fingerprint([value.members, value.authOptions]);

async function snapshotOptions(enrollment: Enrollment, panel: string) {
  const { loginVerificationRequired } = await getSiteAccessSettingsForAuthorization();
  let rpId: string | null = null;
  if (Array.isArray(enrollment.authMethods) && enrollment.authMethods.includes('Passkey')) {
    try {
      const rp = (await import('@/auth/passkey-http')).passkeyConfiguration();
      if (rp.origin === panel) rpId = rp.rpId;
    } catch { /* Invalid passkey settings should not disable membership sync. */ }
  }
  // A verified number is only a suggestion. Both operators must opt in.
  // No panel provider configuration is included in the payload.
  const shareMobile = enrollment.mobileSyncVersion === 1 && process.env.NILEFRAME_DASHBOARD_SYNC_MOBILE === '1';
  // Older dashboards need the effective flag on every member. New dashboards
  // combine the panel rule with each member's own preference when reading.
  const separate = enrollment.authOptionsVersion === 1 && enrollment.memberMfaVersion === 1;
  const base = { rpId, requireForAll: !separate && loginVerificationRequired, shareMobile };
  if (enrollment.authOptionsVersion !== 1) return { ...base, authOptions: undefined };
  const { google, email, sms } = await configuredAuthMethods();
  return {
    ...base,
    authOptions: {
      version: 1,
      signInMethods: ['Password', ...(google ? ['Google'] : []), ...(rpId ? ['Passkey'] : [])],
      verificationMethods: [
        ...(email ? ['Email'] : []), ...(sms ? ['SMS'] : []), 'Authenticator', ...(rpId ? ['Passkey'] : []),
      ],
      loginVerificationRequired,
    },
  };
}

async function captureSnapshot(
  { requireForAll, rpId, authOptions, shareMobile }: Awaited<ReturnType<typeof snapshotOptions>>,
  retry?: { issued: string; remote: string },
) {
  return withPostgresTransaction(async client => {
    const lock = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_xact_lock(731642, 2) AS acquired',
    );
    if (!lock.rows[0]?.acquired) return null;
    if (retry) {
      // A newer capture already owns reconciliation. Never give the older snapshot a new revision.
      const { rows: [sequence] } = await client.query<{ last_value: string }>(
        'SELECT last_value FROM nileframe_access_snapshot_revision',
      );
      if (BigInt(sequence.last_value) !== BigInt(retry.issued)) return null;
      await client.query(
        "SELECT setval('nileframe_access_snapshot_revision', greatest(last_value, $1::bigint)) FROM nileframe_access_snapshot_revision",
        [retry.remote],
      );
    }

    const { syncEnabled } = await getConnectorSettings(client);
    const eligibleMobile = `status='active' AND email_verified AND mobile_verified
      AND length(mobile_number) BETWEEN 8 AND 40`;
    const mobileColumns = shareMobile ? `
          CASE WHEN ${eligibleMobile} THEN mobile_number END AS mobile_number,
          CASE WHEN ${eligibleMobile} THEN true ELSE false END AS mobile_verified,` : '';
    const users = syncEnabled ? await client.query(`
        SELECT id AS local_id, name, first_name, last_name, username, email, email_verified, role, status,${mobileColumns}
          CASE WHEN google_linked AND email_verified THEN google_sub END AS google_subject,
          array_remove(ARRAY[
            CASE WHEN password_hash IS NOT NULL THEN 'Password' END,
            CASE WHEN google_linked THEN 'Google' END,
            CASE WHEN email_verified THEN 'Email' END,
            CASE WHEN mobile_verified AND mobile_number <> '' THEN 'SMS' END,
            CASE WHEN totp_enabled AND totp_secret <> '' THEN 'Authenticator' END,
            CASE WHEN $2::text IS NOT NULL AND EXISTS (
              SELECT 1 FROM auth_passkeys WHERE user_id=auth_users.id AND rp_id=$2
            ) THEN 'Passkey' END
          ], NULL) AS methods,
          (two_factor_enabled OR $1::boolean) AS mfa_required
        FROM auth_users ORDER BY id LIMIT 20001
      `, [requireForAll, rpId]) : { rows: [] };
    if (users.rows.length > 20_000) {
      throw new Error('The connected installation exceeds the 20,000-account sync limit.');
    }
    const { rows: [{ revision }] } = await client.query<{ revision: string }>(
      "SELECT nextval('nileframe_access_snapshot_revision') AS revision",
    );
    return { revision, available: syncEnabled, members: users.rows, ...(authOptions && { authOptions }) };
  });
}

export async function syncAccessMembership() {
  const config = await getAccessConfig();
  if (!config) { accepted = undefined; return 'disabled'; }
  const binding = fingerprint([config.installationId, config.panel, config.dashboard, config.credential]);
  const previous = accepted?.binding === binding ? accepted : undefined;
  const recent = previous && previous.checked > Date.now() - 300_000;
  let enrollment = recent ? previous.enrollment : await readConnectorEnrollment(config);
  if (!enrollment.enabled) { accepted = undefined; return 'paused-by-dashboard'; }
  let options = await snapshotOptions(enrollment, config.panel);
  await (await import('@/auth/passkeys')).ensurePasskeyTables();
  await Promise.all([ensureAuthTables(), ensureSnapshotSequence(), ensureConnectorSettingsTable()]);

  // Release the database connection before the outbound request. A lost reply cannot reuse a revision.
  let snapshot = await captureSnapshot(options);
  if (!snapshot) return 'busy';
  let content = snapshot.available && enrollment.snapshotTagVersion === 1 ? snapshotContent(snapshot) : undefined;
  const unchanged = previous && content === previous.content;
  if (unchanged) {
    const response = await accessRequest(config, 'sync', {
      origin: config.panel, revision: snapshot.revision,
    }, 12_000, previous.tag);
    if (response.ok) {
      const result = await response.json() as { ok?: boolean; revision?: string; stale?: boolean };
      if (result.ok === true && !result.stale && result.revision === snapshot.revision) {
        if (!recent) accepted = { ...previous, enrollment, checked: Date.now() };
        return 'synced';
      }
    } else if (response.status >= 500) {
      throw new Error(`Nileframe Access heartbeat failed (${response.status}).`);
    }
  }

  // Never transmit account data on the strength of an earlier enrollment.
  // Refresh on any mismatch and recapture if capabilities have changed.
  if (recent || unchanged) {
    accepted = undefined;
    const refreshed = await readConnectorEnrollment(config);
    if (!refreshed.enabled) return 'paused-by-dashboard';
    if (refreshed.authOptionsVersion !== enrollment.authOptionsVersion ||
        refreshed.memberMfaVersion !== enrollment.memberMfaVersion ||
        refreshed.mobileSyncVersion !== enrollment.mobileSyncVersion ||
        JSON.stringify(refreshed.authMethods) !== JSON.stringify(enrollment.authMethods)) {
      options = await snapshotOptions(refreshed, config.panel);
      snapshot = await captureSnapshot(options);
      if (!snapshot) return 'busy';
      content = undefined;
    }
    enrollment = refreshed;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!snapshot) return 'busy';
    const response = await accessRequest(config, 'sync', { origin: config.panel, ...snapshot });
    if (!response.ok) throw new Error(`Nileframe Access sync failed (${response.status}).`);
    const result = await response.json() as { ok?: boolean; stale?: boolean; revision?: string };
    if (result.ok === true && !result.stale && result.revision === snapshot.revision) {
      const tag = response.headers.get('etag');
      accepted = snapshot.available && enrollment.snapshotTagVersion === 1 && tag && /^"nf1-[a-f0-9]{64}"$/.test(tag)
        ? { binding, enrollment, tag, content: content ?? snapshotContent(snapshot), checked: Date.now() }
        : undefined;
      return snapshot.available ? 'synced' : 'paused';
    }
    if (result.ok !== true || !result.stale || !result.revision ||
        !/^[1-9]\d{0,17}$/.test(result.revision) || attempt > 0) break;
    snapshot = await captureSnapshot(options, { issued: snapshot.revision, remote: result.revision });
    content = undefined;
  }
  throw new Error('Nileframe Access snapshot revision needs reconciliation.');
}

export function scheduleAccessSync() {
  if (!getAccessBootstrapConfig()) return;
  const runtime = globalThis as typeof globalThis & { nileframeAccessSyncScheduled?: boolean };
  if (runtime.nileframeAccessSyncScheduled) return;
  runtime.nileframeAccessSyncScheduled = true;
  let retryDelay = 0;
  async function run() {
    try {
      await syncAccessMembership();
      retryDelay = 0;
    } catch (error) {
      console.warn('Nileframe Access membership sync failed', error instanceof Error ? error.message : 'Unknown error');
      retryDelay = retryDelay === 0 ? 15_000 : Math.min(retryDelay * 2, 300_000);
    } finally {
      setTimeout(run, retryDelay || 60_000).unref();
    }
  }
  setTimeout(run, 3000).unref();
}
