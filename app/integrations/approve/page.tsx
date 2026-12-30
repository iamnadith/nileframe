import { redirect } from 'next/navigation';
import { z } from 'zod';
import { hasCapability } from '@/auth/permissions';
import { applicationViewer } from '@/integrations/authorization/http';
import { readProjectApproval } from '@/integrations/authorization/consent';
import { applicationConnections } from '@/integrations/applications/connections';
import { ConnectionPage, ConnectionSection, PanelApplicationAccess } from '@/integrations/applications/ConnectionPage';
import {
  AccessScopes, ApplicationActions, ConnectionState, type ApplicationAccess,
} from '@/integrations/applications/ConnectedApplicationsList';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { UploadError } from '@/access/uploads/jobs';

export default async function ApproveProject({ searchParams }: {
  searchParams: Promise<{ request?: string; client?: string }>;
}) {
  const params = await searchParams;
  const request = z.uuid().safeParse(params.request);
  const client = z.string().regex(/^nf_client_[a-f0-9]{32}$/).safeParse(params.client);
  if (request.success === client.success) redirect('/integrations?status=changed');
  const user = await applicationViewer().catch((error: unknown) => {
    if (error instanceof UploadError && error.code === 'verification_required') return null;
    throw error;
  });
  const suffix = request.success ? '?request=' + request.data : '?client=' + client.data;
  if (!user) redirect('/sign-in?callbackUrl=' + encodeURIComponent('/integrations/approve' + suffix));
  if (!hasCapability(user.role, 'upload')) redirect('/integrations?status=restricted');
  const approval = request.success ? await readProjectApproval(request.data, user.id) : null;
  if (request.success && !approval) redirect('/integrations?status=changed');
  const { applications, system } = await applicationConnections(user, approval?.grantId);
  const clientId = approval?.clientId ?? client.data;
  const current = applications.find(item => item.clientId === clientId);
  const installed = hasCapability(user.role, 'manage-integrations')
    ? system?.apps.find(item => item.clientId === clientId) : undefined;
  if (!current) {
    if (!installed || !system || approval) redirect('/integrations?status=changed');
    return <ConnectionPage detail title={installed.name} owner={user.email}>
      <ConnectionSection title="Your access" description="You are viewing an application used on this installation.">
        <p className="text-sm text-muted-foreground">
          This account has no current grant for the application. Open the application to request your own access.
        </p>
      </ConnectionSection>
      <PanelApplicationAccess app={installed} system={system} />
    </ConnectionPage>;
  }
  // Preserve grant-specific links from Flow. A new grant must never change
  // which permissions are approved through an earlier request.
  let app: ApplicationAccess = current;
  if (approval) {
    const matching = current.grantId === approval.grantId && current.scopes.length === approval.scopes.length &&
      current.scopes.every(scope => approval.scopes.includes(scope));
    app = {
      ...current, requestId: approval.id, grantId: approval.grantId,
      name: approval.clientName, scopes: approval.scopes, status: approval.status,
      dashboardGrant: matching && current.dashboardGrant,
      availability: matching ? current.availability : 'inactive',
      canApprove: matching && (current.canApprove ||
        (system?.status === 'unavailable' && approval.canApprove)),
    };
  }
  const connected = app.status === 'connected' && app.availability === 'active';
  return <ConnectionPage detail title={app.name} owner={user.email}>
    <ConnectionSection title="Your access"
      description="This decision applies to your account on this panel. It does not change anyone else’s permissions.">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-medium">Nileframe Dashboard</span>
        <ConnectionState application={app} />
      </div>
      {connected && <Alert><AlertDescription>Access is approved. Return to the application to continue.</AlertDescription></Alert>}
      <p className="text-sm text-muted-foreground">
        {app.availability === 'inactive' ? 'The original authorization is no longer active. Open Applications for the latest request.' :
          app.availability === 'unknown' ? 'Dashboard status is unavailable. This page shows your local panel request.' :
            app.availability === 'restricted' ? 'Your current role does not allow every requested permission.' :
              'Approval lasts until you revoke it. Each operation also requires current Dashboard and panel permissions.'}
      </p>
      <AccessScopes scopes={app.scopes} />
      <ApplicationActions application={app} />
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-sm text-muted-foreground">Dashboard grant</span>
        <span className="font-mono text-xs break-all">{app.grantId}</span>
      </div>
    </ConnectionSection>
    {installed && system ? <PanelApplicationAccess app={installed} system={system} /> :
    <ConnectionSection title="Connection details" description="Confirm the application and installation before granting access.">
      <dl className="flex flex-col divide-y text-sm">
        {[
          ['Dashboard', app.dashboardOrigin], ['Installation', app.installationId],
          ['Client ID', app.clientId],
        ].map(([label, value]) => <div key={label} className="flex flex-col gap-1 py-3 first:pt-0">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-mono text-xs break-all">{value}</dd>
        </div>)}
      </dl>
    </ConnectionSection>}
  </ConnectionPage>;
}
