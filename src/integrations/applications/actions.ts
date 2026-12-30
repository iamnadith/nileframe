'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getAccessConfig } from '@/access/enrollment';
import { getConnectorSettings } from '@/access/settings';
import { hasCapability } from '@/auth/permissions';
import { withPostgresTransaction } from '@/platforms/postgres';
import { localApprover } from '@/integrations/authorization/http';
import { requestProjectConsent, setProjectConsent } from '@/integrations/authorization/consent';
import { applicationConnections, currentGrants } from './connections';

const application = z.string().regex(/^nf_client_[a-f0-9]{32}$/);

// A directory entry can precede the first media request. Check the live
// connector a second time and never trust scopes or account IDs from the form.
export async function approveDashboardApplication(form: FormData) {
  const user = await localApprover();
  const config = await getAccessConfig();
  const grantId = z.uuid().parse(form.get('grant'));
  const clientId = application.parse(form.get('client'));
  if (!config || config.installationId !== form.get('installation') ||
    !(await getConnectorSettings()).syncEnabled) redirect('/integrations?status=changed');
  const live = await currentGrants(config, user, grantId).catch(() => null);
  const grant = live && live !== 'reconnect' && live.enabled && live.available && live.lastSync &&
    live.applications.find(item => item.clientId === clientId && item.grantId === grantId);
  if (!grant) redirect('/integrations?status=changed');
  const request = await requestProjectConsent({
    dashboard: config.dashboard, installationId: config.installationId,
    clientId, clientName: grant.name, owner: user.id, scopes: grant.scopes, grantId,
    securityNonce: user.loginVerificationNonce ?? null,
  });
  await setProjectConsent(request.id, user.id, true);
  redirect('/integrations/approve?request=' + request.id + '&approved=1');
}

export async function setPanelApplication(form: FormData) {
  const user = await localApprover();
  if (!hasCapability(user.role, 'manage-integrations')) throw new Error('Panel administrator required.');
  const clientId = application.parse(form.get('client'));
  const block = z.enum(['block', 'restore']).parse(form.get('operation')) === 'block';
  const { system } = await applicationConnections(user);
  const app = system?.apps.find(item => item.clientId === clientId);
  if (!app || !system || system.installationId !== form.get('installation') ||
    system.dashboard !== form.get('dashboard') || block === app.blocked) {
    redirect('/integrations?status=changed');
  }
  await withPostgresTransaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',
      [system.dashboard + '|' + system.installationId, clientId]);
    const account = await client.query(`SELECT 1 FROM auth_users
      WHERE id=$1 AND status='active' AND email_verified AND role IN ('admin','superadmin')
        AND coalesce(registration_approval,'approved') NOT IN ('pending','rejected') FOR SHARE`, [user.id]);
    if (!account.rowCount) throw new Error('Panel administrator access changed.');
    const keys = [system.dashboard, system.installationId, clientId];
    if (block) {
      await client.query(`INSERT INTO nileframe_project_blocks
        (dashboard_origin,installation_id,client_id,client_name,blocked_by)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [...keys, app.name, user.id]);
    } else {
      await client.query(`DELETE FROM nileframe_project_blocks
        WHERE dashboard_origin=$1 AND installation_id=$2 AND client_id=$3`, keys);
    }
  });
  redirect('/integrations?status=' + (block ? 'blocked' : 'restored'));
}
