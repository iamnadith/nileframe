import Link from 'next/link';
import { AppWindow, ArrowRight, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  approveProject,
  revokeProject,
} from '@/integrations/authorization/actions';
import { approveDashboardApplication } from './actions';
import AccessSubmitButton from './AccessSubmitButton';

export type ApplicationAccess = {
  requestId: string;
  clientId: string;
  name: string;
  grantId: string;
  scopes: string[];
  approvedScopes?: string[];
  status: 'connected' | 'pending' | 'revoked';
  canApprove: boolean;
  dashboardOrigin?: string;
  installationId?: string;
  dashboardGrant?: boolean;
  availability?: 'active' | 'inactive' | 'unknown' | 'blocked' | 'restricted';
};

const scopeLabels: Record<string, string> = {
  'media:delete': 'Delete application uploads',
  'panels:read': 'View accessible panels',
  profile: 'Read profile',
  email: 'Read email',
  offline_access: 'Stay connected',
  'media:upload': 'Upload media',
  'media:metadata': 'Synchronize metadata',
};

export function AccessStatus({ value }: {
  value: ApplicationAccess['status'];
}) {
  return <Badge variant={value === 'connected' ? 'secondary' : 'outline'}>
    {value === 'connected' && <ShieldCheck data-icon="inline-start" />}
    {value === 'connected' ? 'Connected' : value === 'revoked'
      ? 'Revoked' : 'Approval required'}
  </Badge>;
}

export function AccessScopes({ scopes }: { scopes: string[] }) {
  return <div className="flex flex-wrap gap-1.5" aria-label="Permissions">
    {scopes.map(scope => <Badge key={scope} variant="outline">
      {scopeLabels[scope] ?? scope}
    </Badge>)}
    {!scopes.length && <span className="text-sm text-muted-foreground">
      No permissions requested
    </span>}
  </div>;
}

export function ConnectionState({ application }: { application: ApplicationAccess }) {
  const state = application.availability;
  if (!state || state === 'active') return <AccessStatus value={application.status} />;
  const labels = {
    unknown: 'Not verified',
    inactive: 'Dashboard access ended',
    blocked: 'Blocked on this panel',
    restricted: 'Permission changed',
  };
  return <Badge variant="outline">{labels[state]}</Badge>;
}

export function ApplicationActions({ application }: { application: ApplicationAccess }) {
  const revoke = application.requestId && (application.status === 'connected' || application.approvedScopes)
    ? <form action={revokeProject}>
      <input type="hidden" name="request" value={application.requestId} />
      <AccessSubmitButton revoke pendingLabel="Revoking access">Revoke access</AccessSubmitButton>
    </form> : null;
  if (application.status === 'connected') return revoke;
  const existing = revoke && application.approvedScopes && <div className="flex min-w-0 flex-col items-start gap-2">
    <p className="text-sm text-muted-foreground">Previously approved on this panel</p>
    <AccessScopes scopes={application.approvedScopes} />
    {revoke}
  </div>;
  if (!application.canApprove) return existing || <span className="text-sm text-muted-foreground">
    {application.availability === 'blocked'
      ? 'A panel administrator has blocked this application.'
      : 'Open the application to request access again.'}
  </span>;
  const approve = <form action={application.dashboardGrant ? approveDashboardApplication : approveProject}>
    <input type="hidden" name="request" value={application.requestId} />
    <input type="hidden" name="grant" value={application.grantId} />
    <input type="hidden" name="client" value={application.clientId} />
    <input type="hidden" name="installation" value={application.installationId} />
    <AccessSubmitButton pendingLabel="Approving application">
      {application.status === 'revoked' ? 'Approve again' : 'Approve application'}
    </AccessSubmitButton>
  </form>;
  return existing ? <div className="flex min-w-0 flex-col items-start gap-4">
    {approve}{existing}
  </div> : approve;
}

export default function ConnectedApplicationsList({
  applications,
  owner,
}: {
  applications: ApplicationAccess[];
  owner: string;
}) {
  if (!applications.length) return <Empty>
    <EmptyHeader>
      <EmptyMedia variant="icon"><AppWindow /></EmptyMedia>
      <EmptyTitle>No connected applications</EmptyTitle>
      <EmptyDescription>
        Applications appear here when they request access to this panel
        under your account.
      </EmptyDescription>
    </EmptyHeader>
  </Empty>;
  return <ul className="overflow-hidden rounded-lg border">
    {applications.map(application => <li
      key={application.clientId}
      className="flex flex-col gap-4 border-b p-4 last:border-b-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 className="wrap-anywhere text-base font-medium">
            <Link className="hover:underline" href={'/integrations/approve?client=' + encodeURIComponent(application.clientId)}>
              {application.name}
            </Link>
          </h2>
          <p className="wrap-anywhere text-sm text-muted-foreground">
            Panel account: {owner}
          </p>
        </div>
        <ConnectionState application={application} />
      </div>
      <AccessScopes scopes={application.scopes} />
      <details className="min-w-0 text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground">
          Connection details
        </summary>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          {[
            ['Client ID', application.clientId],
            ['Dashboard grant', application.grantId],
            ['Access dashboard', application.dashboardOrigin],
            ['Panel installation', application.installationId],
          ].filter(([, value]) => value).map(([label, value]) =>
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 break-all font-mono text-xs">{value}</dd>
            </div>)}
        </dl>
      </details>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="ghost"
          size="sm"
          render={<Link
            href={'/integrations/approve?client=' + encodeURIComponent(application.clientId)}
          />}
        >
          View access
          <ArrowRight data-icon="inline-end" />
        </Button>
        <ApplicationActions application={application} />
      </div>
    </li>)}
  </ul>;
}
