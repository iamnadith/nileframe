import { z } from 'zod';
import { accessRequest } from '@/access/request';
import { getAccessConfig } from '@/access/enrollment';
import { getConnectorSettings } from '@/access/settings';
import { hasCapability } from '@/auth/permissions';
import type { AppUser } from '@/auth/users';
import { query } from '@/platforms/postgres';
import { ensureProjects } from '@/integrations/schema';
import { readProjectApprovals, type ProjectApproval } from '@/integrations/authorization/consent';
import type { ApplicationAccess } from './ConnectedApplicationsList';

const client = z.object({
  clientId: z.string().regex(/^nf_client_[a-f0-9]{32}$/),
  name: z.string().trim().min(1).max(100),
});
const connector = z.object({
  installationId: z.uuid(),
  enabled: z.boolean(),
  available: z.boolean(),
  lastSync: z.iso.datetime().nullable(),
  installed: z.array(client),
  applications: z.array(client.extend({
    grantId: z.uuid(),
    scopes: z.array(z.string().max(80)).max(64),
  })),
});
type Live = z.infer<typeof connector>;
export type PanelApp = z.infer<typeof client> & { blocked: boolean };
type Member = Pick<AppUser, 'id' | 'role'>;
type Config = NonNullable<Awaited<ReturnType<typeof getAccessConfig>>>;
export type SystemConnection = {
  dashboard: string;
  installationId: string;
  status: 'connected' | 'paused' | 'disabled' | 'unavailable' | 'pending' | 'reconnect';
  lastSync: string | null;
  apps: PanelApp[];
};
export type ApplicationConnections = {
  system: SystemConnection | null;
  applications: ApplicationAccess[];
};

export async function currentGrants(config: Config, user: Member, grantId?: string) {
  const response = await accessRequest(config, 'applications', {
    localId: user.id, grantId,
    includeInstallation: hasCapability(user.role, 'manage-integrations'),
  }, 8000);
  if (!response.ok) return response.status === 403 ? 'reconnect' : null;
  const body = connector.safeParse(await response.json());
  if (!body.success || body.data.installationId !== config.installationId) return null;
  return body.data;
}

type Consent = {
  client_id: string;
  scopes: string[];
  revoked: boolean;
  approved: boolean;
};

export function combineApplications(
  local: ProjectApproval[], live: Live | null, consents: Consent[],
  system: SystemConnection, canDelete: boolean,
) {
  const apps = new Map<string, ApplicationAccess>();
  const enabled = system.status === 'connected';
  const approvals = new Map(consents.filter(item => item.approved && !item.revoked)
    .map(item => [item.client_id, item.scopes]));
  const revoked = new Set(consents.filter(item => item.revoked).map(item => item.client_id));
  for (const item of local) {
    apps.set(item.clientId, {
      requestId: item.id, clientId: item.clientId, name: item.clientName,
      grantId: item.grantId, scopes: item.scopes, status: item.status,
      dashboardOrigin: item.dashboard, installationId: item.installationId,
      approvedScopes: approvals.get(item.clientId),
      canApprove: false, availability: live ? 'inactive' : 'unknown',
    });
  }
  if (enabled && live) for (const grant of live.applications) {
    const approvedScopes = approvals.get(grant.clientId);
    const previous = apps.get(grant.clientId);
    const approved = approvedScopes && grant.scopes.every(scope => approvedScopes.includes(scope));
    const blocked = system.apps.some(item => item.clientId === grant.clientId && item.blocked);
    const roleDenied = !canDelete && grant.scopes.includes('media:delete');
    apps.set(grant.clientId, {
      ...grant,
      requestId: previous?.requestId ?? '',
      dashboardOrigin: system.dashboard, installationId: system.installationId,
      availability: blocked ? 'blocked' : roleDenied ? 'restricted' : 'active',
      approvedScopes,
      status: approved ? 'connected' : revoked.has(grant.clientId) ? 'revoked' : 'pending',
      canApprove: !blocked && !roleDenied && !approved,
      dashboardGrant: true,
    });
  }
  return [...apps.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function applicationConnections(user: Member, grantId?: string): Promise<ApplicationConnections> {
  const config = await getAccessConfig();
  if (!config) return { system: null, applications: [] };
  const { syncEnabled } = await getConnectorSettings();
  const managing = hasCapability(user.role, 'manage-integrations');
  const canUpload = hasCapability(user.role, 'upload');
  if (canUpload) await ensureProjects();
  const keys = [config.dashboard, config.installationId];
  const [local, remote, blocks, consents] = await Promise.all([
    canUpload ? readProjectApprovals(user.id) : [],
    syncEnabled ? currentGrants(config, user, grantId).catch(() => null) : null,
    canUpload ? query<{ client_id: string; client_name: string }>(
      'SELECT client_id,client_name FROM nileframe_project_blocks WHERE dashboard_origin=$1 AND installation_id=$2',
      keys,
    ) : { rows: [] },
    canUpload ? query<Consent>(`SELECT client_id,scopes,approved_at IS NOT NULL AS approved,
      revoked_at IS NOT NULL AS revoked FROM nileframe_project_consents
      WHERE dashboard_origin=$1 AND installation_id=$2 AND owner=$3`, [...keys, user.id]) : { rows: [] },
  ]);
  const live = remote === 'reconnect' ? null : remote;
  const apps = new Map<string, PanelApp>();
  for (const item of live?.installed ?? []) apps.set(item.clientId, { ...item, blocked: false });
  for (const item of blocks.rows) apps.set(item.client_id, {
    clientId: item.client_id, name: item.client_name, blocked: true,
  });
  const system: SystemConnection = {
    dashboard: config.dashboard, installationId: config.installationId,
    lastSync: live?.lastSync ?? null,
    status: !syncEnabled ? 'paused' : remote === 'reconnect' ? 'reconnect' :
      !live ? 'unavailable' : !live.enabled || !live.available ? 'disabled' :
        !live.lastSync ? 'pending' : 'connected',
    apps: managing ? [...apps.values()] : [],
  };
  return {
    system,
    applications: canUpload ? combineApplications(local, live, consents.rows, system, hasCapability(user.role, 'delete')) : [],
  };
}
