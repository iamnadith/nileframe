import { redirect } from 'next/navigation';
import { hasCapability } from '@/auth/permissions';
import { applicationViewer } from '@/integrations/authorization/http';
import { applicationConnections } from '@/integrations/applications/connections';
import { ConnectionPage, ConnectionSection, DashboardConnection } from '@/integrations/applications/ConnectionPage';
import ConnectedApplicationsList from '@/integrations/applications/ConnectedApplicationsList';
import { UploadError } from '@/access/uploads/jobs';
import { Alert, AlertDescription } from '@/components/ui/alert';

const notices: Record<string, string> = {
  restricted: 'You can view the panel connection. Application approvals require an account with upload permission.',
  changed: 'The connection changed. Check the current permissions before trying again.',
  blocked: 'Application blocked for all users of this panel.',
  restored: 'Panel block removed. Individual approvals still apply.',
};

export default async function ConnectedApplications({ searchParams }: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await applicationViewer().catch((error: unknown) => {
    if (error instanceof UploadError && error.code === 'verification_required') return null;
    throw error;
  });
  if (!user) redirect('/sign-in?callbackUrl=' + encodeURIComponent('/integrations'));
  const [{ system, applications }, { status }] = await Promise.all([
    applicationConnections(user), searchParams,
  ]);
  return <ConnectionPage owner={user.email} title="Connected applications">
    {status && Object.hasOwn(notices, status) && <Alert className="mt-5">
      <AlertDescription>{notices[status]}</AlertDescription>
    </Alert>}
    <DashboardConnection system={system} manage={hasCapability(user.role, 'manage-integrations')} />
    {hasCapability(user.role, 'upload') && <ConnectionSection title="Your applications"
      description="Open an application to review its permissions. Your consent stays in place until you revoke it.">
      {applications.length ? <ConnectedApplicationsList owner={user.email} applications={applications} /> :
        <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
          {system && system.status !== 'connected'
            ? 'Personal connections cannot be verified while Dashboard sync is unavailable.'
            : 'No applications have requested access under your account.'}
        </p>}
    </ConnectionSection>}
  </ConnectionPage>;
}
