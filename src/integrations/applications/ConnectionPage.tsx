import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, AppWindow, Network, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { setPanelApplication } from './actions';
import AccessSubmitButton from './AccessSubmitButton';
import type { PanelApp, SystemConnection } from './connections';

export function ConnectionPage({ title, owner, detail = false, children }: {
  title: string; owner: string; detail?: boolean; children: ReactNode;
}) {
  return <main className="profile-settings mx-auto w-full max-w-4xl px-1 pb-12 pt-8 text-foreground sm:pt-12">
    <Link href={detail ? '/integrations' : '/profile'}
      className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" />{detail ? 'Connected applications' : 'Your profile'}
    </Link>
    <header className="flex items-center gap-4 pb-8 sm:gap-5">
      <span className="grid size-14 shrink-0 place-items-center rounded-full border bg-muted sm:size-16">
        {detail ? <ShieldCheck className="size-6" /> : <AppWindow className="size-6" />}
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-xs text-muted-foreground">{detail ? 'Application access' : 'Account settings'}</p>
        <h1 className="text-2xl font-medium tracking-tight wrap-anywhere">{title}</h1>
        <p className="text-sm text-muted-foreground wrap-anywhere">{owner}</p>
      </div>
    </header>
    <Separator />
    {children}
  </main>;
}

export function ConnectionSection({ title, description, children }: {
  title: string; description: string; children: ReactNode;
}) {
  return <section className="grid gap-4 border-b py-8 last:border-b-0 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-10">
    <header className="flex flex-col gap-1.5">
      <h2 className="text-base font-medium">{title}</h2>
      <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
    </header>
    <div className="flex min-w-0 flex-col gap-4">{children}</div>
  </section>;
}

const labels = {
  connected: 'Connected', paused: 'Sync paused', disabled: 'Disabled',
  unavailable: 'Status unavailable', pending: 'Awaiting first sync', reconnect: 'Reconnect required',
};

export function PanelApplicationAccess({ system, app }: {
  system: SystemConnection; app: PanelApp;
}) {
  return <ConnectionSection title="Application on this panel"
    description="Panel administrators manage this setting for everyone on this installation. Other panels keep their own settings.">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="font-medium">Nileframe Dashboard</span>
      <Badge variant="outline">{app.blocked ? 'Blocked on this panel' : 'Allowed on this panel'}</Badge>
    </div>
    <p className="text-sm leading-relaxed text-muted-foreground">{app.blocked
      ? 'Restoring this application still requires active Dashboard access and individual panel approval.'
      : 'Each user also needs Dashboard access and individual approval. Blocking stops this application for all accounts on this panel.'}</p>
    <dl className="grid gap-2 text-sm">
      {[
        ['Dashboard', system.dashboard], ['Installation', system.installationId], ['Client ID', app.clientId],
      ].map(([label, value]) => <div key={label} className="min-w-0">
        <dt className="text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 font-mono text-xs break-all">{value}</dd>
      </div>)}
    </dl>
    <details className="rounded-lg border p-4">
      <summary className="cursor-pointer text-sm font-medium">
        {app.blocked ? 'Restore application access' : 'Block application access'}
      </summary>
      <form action={setPanelApplication} className="mt-3">
        <input type="hidden" name="client" value={app.clientId} />
        <input type="hidden" name="dashboard" value={system.dashboard} />
        <input type="hidden" name="installation" value={system.installationId} />
        <input type="hidden" name="operation" value={app.blocked ? 'restore' : 'block'} />
        <AccessSubmitButton revoke={!app.blocked} pendingLabel="Saving">
          {app.blocked ? 'Restore on this panel' : 'Block on this panel'}
        </AccessSubmitButton>
      </form>
    </details>
  </ConnectionSection>;
}

export function DashboardConnection({ system, manage }: {
  system: SystemConnection | null; manage: boolean;
}) {
  return <ConnectionSection title="Panel connection"
    description="Dashboard connects to this installation for all accounts. It syncs membership, access levels and available sign-in methods.">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <Network className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <h3 className="font-medium">Nileframe Dashboard</h3>
          {system && <a className="text-sm text-muted-foreground wrap-anywhere hover:underline" href={system.dashboard}>
            {new URL(system.dashboard).host}
          </a>}
        </div>
      </div>
      <Badge variant="secondary">{system ? labels[system.status] : 'Not connected'}</Badge>
    </div>
    {system && <dl className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <dt className="text-muted-foreground">Last sync</dt>
        <dd>{system.lastSync ? new Date(system.lastSync).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'Unavailable'}</dd>
      </div>
      {manage && <div className="flex flex-wrap justify-between gap-2">
        <dt className="text-muted-foreground">Installation</dt>
        <dd className="font-mono text-xs break-all">{system.installationId}</dd>
      </div>}
    </dl>}
    {system?.status === 'unavailable' && <p role="status" className="text-sm text-muted-foreground">
      Dashboard could not confirm live access. Local approvals are preserved. Check connectivity and the connector version.
    </p>}
    {manage && <Button variant="outline" className="self-start" render={<Link href="/admin/settings/access" />}>
      {system ? 'Manage connection' : 'Connect Dashboard'}<ArrowUpRight data-icon="inline-end" />
    </Button>}
    {manage && system && system.apps.length > 0 && <>
      <Separator />
      <h3 className="text-sm font-medium">Applications on this panel</h3>
      <ul className="divide-y rounded-lg border">
        {system.apps.map(app => <li key={app.clientId} className="flex min-w-0 flex-col gap-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-sm font-medium wrap-anywhere">{app.name}</strong>
            <Badge variant="outline">{app.blocked ? 'Blocked' : 'Dashboard grant'}</Badge>
          </div>
          <span className="font-mono text-xs break-all text-muted-foreground">{app.clientId}</span>
          <Button variant="outline" size="sm" className="self-start" render={<Link
            href={'/integrations/approve?client=' + encodeURIComponent(app.clientId)}
          />}>
            View panel access <ArrowUpRight data-icon="inline-end" />
          </Button>
        </li>)}
      </ul>
    </>}
  </ConnectionSection>;
}
