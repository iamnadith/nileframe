import type { PoolClient } from 'pg';
import { UploadError } from '@/access/uploads/jobs';
import type { ProjectUser } from './http';

export async function assertApplicationEnabled(client:Pick<PoolClient,'query'>,dashboard:string,installation:string,application:string) {
  // A panel-wide block must serialize with local approvals for this app.
  await client.query('SELECT pg_advisory_xact_lock_shared(hashtext($1),hashtext($2))',
    [dashboard+'|'+installation,application]);
  const result=await client.query(
    'SELECT 1 FROM nileframe_project_blocks WHERE dashboard_origin=$1 AND installation_id=$2 AND client_id=$3',
    [dashboard,installation,application],
  );
  if(result.rowCount) throw new UploadError(403,'access_revoked','This application was disabled for this panel.');
}

// A pending request has a deadline. An approved connection stays active
// while both the individual consent and the panel's access settings allow it.
// Lock the live rows for this write after projectUser checked the Dashboard.
export async function assertProjectPermission(client:Pick<PoolClient,'query'>,user:ProjectUser,
  scope:'media:upload'|'media:metadata'|'media:delete') {
  await assertApplicationEnabled(client,user.dashboard,user.installationId,user.clientId);
  const allowed=await client.query(`SELECT u.id FROM auth_users u JOIN nileframe_project_approvals a ON a.owner=u.id
    JOIN nileframe_project_consents c ON c.owner=a.owner AND c.client_id=a.client_id
      AND c.dashboard_origin=a.dashboard_origin AND c.installation_id=a.installation_id
    JOIN nileframe_connector_settings settings ON settings.id AND settings.sync_enabled
    WHERE u.id=$1 AND u.status='active' AND u.role IN ('admin','superadmin') AND u.email_verified
      AND a.client_id=$2 AND a.grant_id=$3 AND a.approved_at IS NOT NULL AND $6::text=ANY(a.scopes)
      AND a.dashboard_origin=$4 AND a.installation_id=$5 AND a.revoked_at IS NULL
      AND c.approved_at IS NOT NULL AND c.revoked_at IS NULL AND a.scopes <@ c.scopes
      AND coalesce(u.registration_approval,'approved') NOT IN ('pending','rejected')
      AND ($6::text<>'media:delete' OR u.role='superadmin')
    FOR SHARE OF u,a,c,settings`,[user.id,user.clientId,user.grantId,user.dashboard,user.installationId,scope]);
  if(!allowed.rowCount)throw new UploadError(403,'access_revoked','The local project authorization changed.');
}
