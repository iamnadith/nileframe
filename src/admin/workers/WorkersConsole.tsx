'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Activity, ExternalLink, GitFork, Server } from 'lucide-react';
import { PATH_ADMIN_WORKERS } from '@/app/path';
import { useRegisterAdminNavigationActions } from '../AdminNavigationActions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Empty, EmptyDescription } from '@/components/ui/empty';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import BackendStats from '../stats/BackendStats';
import WorkerSection from './WorkerSection';
import ProcessorSetup from './ProcessorSetup';
import type { ConfigurationView } from '@/configuration/ConfigurationEditor';
import type { BackendStatus } from '../stats/status-state';

type Account = { id: string; login: string; enabled: boolean; worker_limit: number; error: string | null; checked_at: string | null;
  provision_state: string; discovery_page: number; backoff_until: string | null; external_active: number };
type Repository = { id: string; account_id: string; full_name: string; enabled: boolean; ready_sha: string | null };
type Run = { id: string; account_id: string; repository_name: string; state: string; url: string | null;
  busy: boolean; stop_requested?: boolean; conclusion: string | null; created_at: string; github_run_id?: string; touched_at?: string };
type ServerWorker = { id: string; name: string; online: boolean; paused?: boolean; touched_at: string; revoked_at: string | null };
type Inventory = { accounts: Account[]; repositories: Repository[]; runs: Run[]; oauthConfigured: boolean; servers?: ServerWorker[] };
const activeStates = new Set(['reserved', 'uncertain', 'queued', 'in_progress', 'draining']);
const date = (value: string | null) => value ? new Date(value).toLocaleString() : 'Not checked yet';

function AccountControls({ account, busy, act }: { account: Account; busy: boolean;
  act: (value: Record<string, unknown>) => Promise<void> }) {
  const [limit, setLimit] = useState(account.worker_limit);
  return <FieldGroup className="min-w-0 w-full max-w-full flex-row flex-wrap items-center gap-x-3 gap-y-2 sm:w-[22rem]">
    <Field orientation="horizontal" className="w-auto"><Switch aria-label={`Enable ${account.login} workers`}
      checked={account.enabled} disabled={busy} onCheckedChange={enabled => void act({ action: 'configure', account: account.id,
        enabled, limit: account.worker_limit })} /><FieldLabel className="text-xs normal-case tracking-normal">{account.enabled ? 'Enabled' : 'Paused'}</FieldLabel></Field>
    <Field orientation="horizontal" className="w-auto"><FieldLabel htmlFor={`limit-${account.id}`} className="text-xs normal-case tracking-normal">Run limit</FieldLabel><Input id={`limit-${account.id}`} aria-label={`${account.login} maximum workers`} className="h-7 min-h-0 w-14"
      type="number" min={1} max={5} value={limit} disabled={busy} onChange={event => setLimit(Number(event.target.value))} /></Field>
    <Button variant="outline" size="sm" disabled={busy || limit === account.worker_limit || !Number.isInteger(limit) || limit < 1 || limit > 5}
      onClick={() => void act({ action: 'configure', account: account.id, enabled: account.enabled, limit })}>Save limit</Button>
  </FieldGroup>;
}

export default function WorkersConsole({ initialStatus, configuration, configurationRevision, authorizationResult, processingEnabled = true, githubConfiguration }: {
  initialStatus?: BackendStatus; configuration?: ReactNode; configurationRevision?: number; authorizationResult?: string;
  processingEnabled?: boolean; githubConfiguration?: ConfigurationView;
}) {
  const [tab, setTab] = useState<'queue' | 'accounts' | 'configuration'>(authorizationResult ? 'accounts' : 'queue');
  const [inventory, setInventory] = useState<Inventory>();
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const generation = useRef(0);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false), [setupBusy, setSetupBusy] = useState(false);
  const navigationActions = useMemo(() => processingEnabled
    ? [{ id: 'add', label: 'Add worker', onClick: () => setAdding(true), disabled: setupBusy }]
    : [], [processingEnabled, setupBusy]);
  useRegisterAdminNavigationActions(PATH_ADMIN_WORKERS, navigationActions);
  const [notice, setNotice] = useState(authorizationResult === 'connected' ? 'GitHub account connected. Repository setup will continue automatically.' :
    authorizationResult ? 'GitHub authorization failed. Reconnect and grant repository and workflow access.' : '');
  const [confirm, setConfirm] = useState<{ title: string; description: string; payload: Record<string, unknown> }>();
  const load = useCallback(async () => {
    const version = generation.current;
    try {
      const response = await fetch('/api/workers', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Worker accounts could not be loaded.');
      if (generation.current === version) { setInventory(data); setReadError(''); }
    } catch (reason) {
      if (generation.current === version) setReadError(reason instanceof Error ? reason.message : 'Worker accounts could not be loaded.');
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(() => { void load(); }, 0);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15_000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [load, configurationRevision]);
  const act = async (payload: Record<string, unknown>) => {
    if (busy) return;
    generation.current += 1;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/workers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The operation could not be completed.');
      generation.current += 1;
      setInventory(data); setReadError(''); setConfirm(undefined); setNotice(payload.action === 'cancel' ? 'Stop requested. Waiting for GitHub to confirm the run has ended.' :
        payload.action === 'drain' ? 'This worker will finish its current work and take no new jobs.' :
          payload.action === 'pause-server' ? payload.paused ? 'Paused new jobs for this server.' : 'Server can accept jobs again.' :
            'Worker settings updated.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The operation could not be completed.'); }
    finally { setBusy(false); }
  };
  const active = inventory?.runs.filter(run => activeStates.has(run.state)) ?? [];
  const servers = inventory?.servers?.filter(worker => !worker.revoked_at) ?? [];
  const history = inventory?.runs.filter(run => !activeStates.has(run.state)).slice(0, 100) ?? [];
  const runList = (runs: Run[]) => (<ul className="flex min-w-0 flex-col divide-y divide-border">{runs.map(run => <li key={run.id} className="flex min-w-0 flex-col gap-3 py-2.5 first:pt-0 last:pb-0">
            <div className="flex flex-col gap-2"><h3 className="break-all text-sm font-medium">{run.repository_name} <span className="font-mono text-xs text-muted-foreground">#{run.github_run_id ?? run.id.slice(0, 8)}</span></h3>
              <Badge variant="secondary">{run.state === 'draining' ? run.stop_requested ? 'Stopping' : 'Finishing current work' : run.state === 'in_progress' ? run.busy ? 'Processing' : 'Idle' : run.state.replaceAll('_', ' ')}{run.conclusion ? ` - ${run.conclusion}` : ''}</Badge></div>
            <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Run identity</summary><div className="flex flex-col gap-1 pt-2"><p className="break-all">{run.id}</p><p>{run.github_run_id ? `GitHub #${run.github_run_id}` : 'Awaiting GitHub confirmation'}</p><p>Started {date(run.created_at)}</p><p>Last heartbeat {date(run.touched_at ?? null)}</p></div></details>
            <div className="flex flex-wrap gap-2">{run.url && <Button size="sm" variant="outline" render={<a href={run.url} target="_blank" rel="noreferrer" />}><ExternalLink data-icon="inline-start" />Logs</Button>}
              {activeStates.has(run.state) && <>
                {run.state !== 'draining' && <Button size="sm" variant="outline" disabled={busy}
                  onClick={() => void act({ action: 'drain', account: run.account_id, run: run.id })}>Finish current job</Button>}
                <Button size="sm" variant="destructive" disabled={busy || run.stop_requested} onClick={() => setConfirm({
                  title: `Stop worker #${run.github_run_id ?? run.id.slice(0, 8)}?`,
                  description: `${run.repository_name} will stop taking jobs immediately. Unfinished processing returns to the queue once GitHub confirms the run has ended. Automatic scheduling may start a replacement.`,
                  payload: { action: 'cancel', account: run.account_id, run: run.id },
                })}>{run.stop_requested ? 'Stop requested' : 'Stop now'}</Button>
              </>}
            </div>
          </li>)}</ul>);
  const activeWorkers = active.length > 0 && <WorkerSection title="Active GitHub workers" icon={Activity}
    description="Stopping a run keeps its account enabled. Pause the account to prevent replacements.">
    {runList(active)}
  </WorkerSection>;
  return <div className="flex w-full min-w-0 flex-col gap-2">
    <h1 className="sr-only">Workers</h1>
    <Tabs value={tab} onValueChange={value => setTab(value as typeof tab)} className="min-w-0 gap-4">
      <TabsList variant="default" aria-label="Worker views" className="navigation-glass h-auto! w-full justify-start gap-1 rounded-lg p-1 sm:w-fit" activateOnFocus>
        <TabsTrigger value="queue" className="navigation-item h-8 px-2 text-xs font-normal shadow-none sm:flex-none sm:px-4 sm:text-sm">Activity</TabsTrigger>
        <TabsTrigger value="accounts" className="navigation-item h-8 px-2 text-xs font-normal shadow-none sm:flex-none sm:px-4 sm:text-sm">Workers</TabsTrigger>
        {configuration && <TabsTrigger value="configuration" className="navigation-item h-8 px-2 text-xs font-normal shadow-none sm:flex-none sm:px-4 sm:text-sm">Configuration</TabsTrigger>}
      </TabsList>
      {error && <Alert variant="destructive" className="mt-5"><AlertDescription>{error}</AlertDescription></Alert>}
      {readError && <Alert variant="destructive" className="mt-5"><AlertDescription>{readError}</AlertDescription></Alert>}
      {busy && <p role="status" className="pt-4 text-sm text-muted-foreground">Applying changes...</p>}
      {notice && <p role="status" className="pt-4 text-sm text-muted-foreground">{notice}</p>}
      <TabsContent value="queue">{tab === 'queue' && <div className="flex min-w-0 flex-col gap-3">{activeWorkers}<BackendStats initialStatus={initialStatus} /></div>}</TabsContent>
      {configuration && <TabsContent value="configuration">{configuration}</TabsContent>}
      <TabsContent value="accounts" className="flex min-w-0 flex-col gap-3">
        {tab === 'accounts' && activeWorkers}
        {servers.length > 0 && <><WorkerSection title="Local / server" icon={Server}>
          <ul className="flex min-w-0 flex-col divide-y divide-border">{servers.map(worker => <li key={worker.id} className="flex flex-col gap-3 py-2.5 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="min-w-0 break-words text-sm font-medium">{worker.name}</h3><Badge variant={worker.online ? 'secondary' : 'outline'}>{worker.paused ? 'Paused' : worker.online ? 'Online' : 'Offline'}</Badge></div>
            <div className="flex flex-wrap items-center justify-between gap-3"><details className="min-w-0 text-xs text-muted-foreground"><summary className="cursor-pointer">Details</summary><div className="flex flex-col gap-1 pt-2"><p className="break-all">{worker.id}</p><p>Last seen {date(worker.touched_at)}</p></div></details>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void act({ action: 'pause-server', id: worker.id, paused: !worker.paused })}>
                {worker.paused ? 'Resume' : 'Pause new jobs'}
              </Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm({ title: `Revoke ${worker.name}?`, description: 'Stop this worker from accessing the panel. Unfinished jobs will return to the queue.', payload: { action: 'revoke-server', id: worker.id } })}>Revoke</Button></div>
          </li>)}</ul>
        </WorkerSection></>}
        <WorkerSection title="GitHub" icon={GitFork} description={`${active.length} active runs`}>
          <div className="flex flex-wrap gap-2">
            {processingEnabled && inventory?.oauthConfigured && <Button size="sm" variant="outline" onClick={() => window.location.assign('/api/workers/github/connect')}><GitFork data-icon="inline-start" />Connect account</Button>}
            <Button size="sm" variant="ghost" disabled={busy || !inventory?.accounts.length} onClick={() => void act({ action: 'reconcile' })}>Reconcile runs</Button>
          </div>
        </WorkerSection>
        {!inventory && !error && !readError && <p role="status" className="py-5 text-sm text-muted-foreground">Loading workers...</p>}
        {inventory?.accounts.length === 0 && servers.length === 0 && <Empty><EmptyDescription>No workers connected yet.</EmptyDescription></Empty>}
        {inventory?.accounts.map(account => <div key={account.id}>
          <WorkerSection title={account.login} icon={GitFork} action={<AccountControls key={`${account.id}:${account.worker_limit}`} account={account} busy={busy} act={act} />}>
            <div className="flex min-w-0 flex-col gap-3">
              {account.error && <Alert variant="destructive"><AlertDescription>{account.error}</AlertDescription></Alert>}
              <ul className="flex min-w-0 flex-col divide-y divide-border">{inventory.repositories.filter(repo => repo.account_id === account.id).map(repo => <li key={repo.id} className="flex min-w-0 flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 flex-1 basis-full items-center justify-between gap-4 sm:basis-0"><p className="min-w-0 flex-1 break-all text-sm font-medium">{repo.full_name}</p>
                  <Switch checked={repo.enabled} disabled={busy} aria-label={`Use ${repo.full_name}`} onCheckedChange={enabled => void act({ action: 'repository', account: account.id, repository: repo.id, enabled })} /></div>
              </li>)}</ul>
              <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Account options</summary>
                <div className="flex flex-col gap-4 pt-4">
                  <p>{account.provision_state?.replaceAll('_', ' ')}{account.provision_state === 'discovering' ? ` - page ${account.discovery_page}` : ''}</p>
                  <p>Checked {date(account.checked_at)}{account.backoff_until ? ` - Retry after ${date(account.backoff_until)}` : ''}</p>
                  <p>{inventory.runs.filter(run => run.account_id === account.id && activeStates.has(run.state)).length} managed runs - {account.external_active ?? 0} other runs</p>
                  <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => void act({ action: 'discover', account: account.id })}>Discover repositories</Button>
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => void act({ action: 'discover', account: account.id, fork: true })}>Reuse or fork Nileframe</Button>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm({ title: `Disconnect ${account.login}?`, description: 'Disconnect after its runs finish. Repositories and media are preserved.', payload: { action: 'disconnect', account: account.id } })}>Disconnect</Button></div>
                </div>
              </details>
            </div>
          </WorkerSection>
        </div>)}
        {history.length > 0 && <WorkerSection title="Recent runs" icon={Activity}>{runList(history)}</WorkerSection>}
      </TabsContent>
    </Tabs>
    <Dialog open={adding} onOpenChange={next => { if (!setupBusy) setAdding(next); }}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Add worker</DialogTitle><DialogDescription>Choose where it runs.</DialogDescription></DialogHeader>
      <ProcessorSetup githubConfiguration={githubConfiguration} oauthConfigured={inventory?.oauthConfigured} onBusyChange={setSetupBusy} />
    </DialogContent></Dialog>
    <Dialog open={Boolean(confirm)} onOpenChange={open => { if (!open && !busy) setConfirm(undefined); }}><DialogContent><DialogHeader><DialogTitle>{confirm?.title}</DialogTitle><DialogDescription>{confirm?.description}</DialogDescription></DialogHeader>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setConfirm(undefined)}>{confirm?.payload.action === 'cancel' ? 'Keep running' : 'Keep current setup'}</Button><Button variant="destructive" disabled={busy} onClick={() => confirm && void act(confirm.payload)}>{busy ? 'Working…' : confirm?.payload.action === 'cancel' ? 'Stop worker' : 'Confirm'}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
