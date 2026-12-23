'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, FileCheck2, FileText, List, Loader2, RefreshCw, Server, Trash2, type LucideIcon } from 'lucide-react';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import Button from '../AdminButton';
import Badge from '../AdminStatus';
import { Progress } from '@/components/ui/progress';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Empty, EmptyDescription } from '@/components/ui/empty';
import WorkerSection from '../workers/WorkerSection';
import BackendLogsModal from './BackendLogsModal';
import BackendQueueModal from './BackendQueueModal';
import AdminRegistrationRetryButton from '../AdminRegistrationRetryButton';
import AdminRegistrationErrorButton from '../AdminRegistrationErrorButton';
import { toastSuccess, toastWarning } from '@/toast';
import { reloadPreservingShuffle } from '@/media/sort/reload';
import {
  INITIAL_BACKEND_STATUS_STATE,
  getBackendStatusSnapshot,
  isBackendStatusTransient,
  recordBackendStatusProbe,
  type BackendStatus,
} from './status-state';

const formatDate = (value?: string) => {
  if (!value) { return 'Not available'; }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};

const getProcessingProgress = (note?: string) => {
  const match = note?.match(/^(.*?):\s*(\d{1,3})%\s*$/);
  if (!match) { return undefined; }
  return {
    stage: match[1],
    percent: Math.min(99, Math.max(0, Number(match[2]))),
  };
};

function WorkloadRow({ title, values, action, icon: Icon }: {
  title: string; values: [string, number | undefined][]; action?: ReactNode; icon: LucideIcon;
}) {
  return <Card size="sm" className="h-full min-w-0">
    <CardHeader>
      <CardTitle className="flex items-center gap-2"><Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />{title}</CardTitle>
      {action && <CardAction>{action}</CardAction>}
    </CardHeader>
    <CardContent>
    <dl className="grid grid-cols-3 gap-3">{values.map(([label, value]) => <div key={label} className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-medium leading-tight tabular-nums">{value ?? '-'}</dd>
    </div>)}</dl>
    </CardContent>
  </Card>;
}

export default function BackendStats({
  initialStatus,
}: {
  initialStatus?: BackendStatus
}) {
  const [statusState, setStatusState] = useState(
    initialStatus
      ? { ...INITIAL_BACKEND_STATUS_STATE, latest: initialStatus }
      : INITIAL_BACKEND_STATUS_STATE,
  );
  const [isLogsOpen, setIsLogsOpen] = useState(false);
  const [isRecoveryRunning, setIsRecoveryRunning] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState<string>();
  const [retryingFailedType, setRetryingFailedType] = useState<'processing' | 'registration'>();
  const [queueModal, setQueueModal] = useState<
    'registration' | 'processing' | undefined
  >();

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    let inFlight = false;

    const schedule = (delay = 2_000) => {
      if (!active) { return; }
      timer = window.setTimeout(() => void refresh(), delay);
    };

    const refresh = async () => {
      if (!active || inFlight) { return; }
      if (document.visibilityState !== 'visible') {
        schedule();
        return;
      }
      inFlight = true;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 25_000);
      let probe: BackendStatus;
      try {
        // Request the bounded activity window explicitly. Older worker builds
        // defaulted this endpoint to a single active row; without the queued
        // rows the UI cannot fill the three-row activity preview.
        const response = await fetch('/api/processing/status?queueLimit=20', {
          cache: 'no-store',
          signal: controller.signal,
        });
        probe = await response.json().catch(() => ({
          configured: true,
          connected: false,
          error: `Status request failed (${response.status})`,
        }));
      } catch (error) {
        const aborted = controller.signal.aborted;
        probe = {
          configured: true,
          connected: false,
          errorCode: aborted ? 'timeout' : 'connection',
          error: aborted
            ? 'Status check timed out'
            : error instanceof Error ? error.message : 'Connection failed',
        };
      } finally {
        window.clearTimeout(timeout);
        inFlight = false;
      }
      if (active) {
        setStatusState(state => recordBackendStatusProbe(state, probe));
        schedule(2_000);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !inFlight) {
        if (timer) { window.clearTimeout(timer); }
        schedule(0);
      }
    };

    const onFocus = () => {
      if (!inFlight) {
        if (timer) { window.clearTimeout(timer); }
        schedule(0);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    schedule(0);
    return () => {
      active = false;
      controller?.abort();
      if (timer) { window.clearTimeout(timer); }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const latest = statusState.latest;
  const snapshot = getBackendStatusSnapshot(statusState);
  const isTransient = isBackendStatusTransient(statusState);
  const isConnected = Boolean(latest?.connected && !latest?.storedSnapshot);
  const isConfigured = latest?.configured !== false;
  const processors = snapshot?.processors || [];
  const jobs = snapshot?.activeJobs || [];
  const deletionQueue = snapshot?.deletionQueue || {};
  const registrationQueue = snapshot?.registrationQueue || {};
  const registrationJobs = snapshot?.registrationJobs || [];
  const activeRegistrationJobs = registrationJobs.filter(
    job => job.status === 'registering',
  );
  const queuedRegistrationJobs = registrationJobs.filter(
    job => job.status !== 'registering',
  );
  const registrationPreviewJobs = activeRegistrationJobs.length >= 3
    ? activeRegistrationJobs
    : [
      ...activeRegistrationJobs,
      ...queuedRegistrationJobs.slice(0, Math.max(3 - activeRegistrationJobs.length, 0)),
    ];
  const activeProcessingJobs = jobs.filter(
    job => job.transcode_status === 'processing',
  );
  const queuedProcessingJobs = jobs.filter(
    job => job.transcode_status !== 'processing',
  );
  const processingPreviewJobs = activeProcessingJobs.length >= 3
    ? activeProcessingJobs
    : [
      ...activeProcessingJobs,
      ...queuedProcessingJobs.slice(0, Math.max(3 - activeProcessingJobs.length, 0)),
    ];
  const hasRegistrationQueue = Boolean(
    registrationJobs.length || registrationQueue.total,
  );
  const hasProcessingQueue = Boolean(
    jobs.length || snapshot?.pending || snapshot?.processing || snapshot?.failed,
  );

  const connectionText = useMemo(() => {
    if (!latest) { return 'Checking…'; }
    if (latest.storedSnapshot) {
      return `Last synced ${formatDate(latest.syncedAt || latest.checkedAt)}`;
    }
    if (!isConfigured) { return 'Not configured'; }
    if (isConnected) { return 'Connected'; }
    if (isTransient) {
      return `Last confirmed connected ${formatDate(
        statusState.lastConnected?.checkedAt,
      )}; ${latest.error || 'refresh delayed'}`;
    }
    return latest.error || 'Offline';
  }, [
    isConfigured,
    isConnected,
    isTransient,
    latest,
    statusState.lastConnected?.checkedAt,
  ]);

  const processorSummary = !latest
    ? 'Checking processor heartbeats…'
    : !isConfigured
      ? 'Backend Orchestrator is not configured'
      : !isConnected && !isTransient
        ? 'Processor status unavailable while the orchestrator is offline'
        : processors.length > 0
          ? `${processors.length} active processor${processors.length === 1 ? '' : 's'}`
          : isTransient
            ? 'No processors in the last successful status check'
            : 'No active processors';
  const registrationOwnerLabel = snapshot?.registrationOwner === 'processor'
    ? 'Backend processor'
    : snapshot?.registrationOwner === 'processor-waiting'
      ? 'Processor-only mode · waiting for processor'
      : snapshot?.registrationOwner === 'worker'
        ? 'Worker fallback'
        : 'Checking…';

  const runRecoveryScan = async () => {
    if (isRecoveryRunning) { return; }
    setIsRecoveryRunning(true);
    setRecoveryMessage(undefined);
    try {
      const response = await fetch('/api/processing/recovery', {
        method: 'POST',
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.error) {
        throw new Error(data.error || 'Unable to start registration recovery');
      }
      setRecoveryMessage(data.message || 'Registration recovery queued');
    } catch (error) {
      setRecoveryMessage(error instanceof Error
        ? error.message
        : 'Unable to start registration recovery');
    } finally {
      setIsRecoveryRunning(false);
    }
  };

  const retryAllFailed = async (type: 'processing' | 'registration') => {
    if (retryingFailedType) return;
    setRetryingFailedType(type);
    try {
      const response = await fetch('/api/processing/retry-failed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.error) throw new Error(data.error || 'Retry failed');
      toastSuccess(`Requeued ${data.requeued || 0} failed ${type} job${data.requeued === 1 ? '' : 's'}`);
      window.setTimeout(reloadPreservingShuffle, 250);
    } catch (error) {
      toastWarning(error instanceof Error ? error.message : 'Unable to retry failed jobs');
    } finally {
      setRetryingFailedType(undefined);
    }
  };

  const hasMetrics = Boolean(snapshot && (typeof snapshot.pending === 'number' || snapshot.registrationQueue));
  const metric = (value?: number) => value ?? (hasMetrics ? 0 : undefined);
  const lastCheck = statusState.lastConnected?.checkedAt || (latest?.connected ? latest.checkedAt : undefined);
  const workloadSummary = [
    ['In progress', hasMetrics ? (snapshot?.processing ?? 0) + (registrationQueue.registering ?? 0) + (deletionQueue.processing ?? 0) : undefined],
    ['Queued', hasMetrics ? (snapshot?.pending ?? 0) + (registrationQueue.detected ?? 0) + (deletionQueue.pending ?? 0) : undefined],
    ['Need attention', hasMetrics ? (snapshot?.failed ?? 0) + (registrationQueue.error ?? 0) + (deletionQueue.failed ?? 0) : undefined],
  ] as const;

  return <div className="flex min-w-0 flex-col gap-4">
    <WorkerSection title="Backend orchestrator" icon={Server} action={<div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" onClick={() => setIsLogsOpen(true)}><FileText data-icon="inline-start" />View logs</Button>
      <Button variant="ghost" onClick={() => void runRecoveryScan()} disabled={isRecoveryRunning}>
        {isRecoveryRunning ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <RefreshCw data-icon="inline-start" />}Recovery scan
      </Button>
    </div>}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <Badge variant={!isConnected && latest && !isTransient && !latest.storedSnapshot ? 'destructive' : 'outline'}>{isConnected ? 'Connected' : !latest ? 'Checking' : !isConfigured ? 'Not configured' : isTransient ? 'Reconnecting' : latest.storedSnapshot ? 'Last snapshot' : 'Offline'}</Badge>
          {!isConnected && <p className="min-w-0 break-words text-xs text-medium">{connectionText}</p>}
        </div>
        {isTransient && <Alert><AlertDescription>Showing the last confirmed snapshot while the connection retries.</AlertDescription></Alert>}
        <dl className="grid grid-cols-2 gap-x-5 gap-y-2 text-xs sm:grid-cols-4">
          <div className="min-w-0"><dt className="mb-1 text-medium">Storage</dt><dd className="break-words">{snapshot?.storageProvider || 'Not available'}</dd></div>
          <div className="min-w-0"><dt className="mb-1 text-medium">Worker build</dt><dd className="break-all">{snapshot?.build || 'Not available'}</dd></div>
          <div className="min-w-0"><dt className="mb-1 text-medium">Last successful check</dt><dd>{formatDate(lastCheck)}</dd></div>
          <div className="min-w-0"><dt className="mb-1 text-medium">Registration owner</dt><dd>{registrationOwnerLabel}</dd></div>
        </dl>
        {snapshot?.processorOnlyRegistration && <p className="text-xs text-medium">Processor-only registration enabled</p>}
        {recoveryMessage && <p role="status" className="text-xs text-medium">{recoveryMessage}</p>}
      </div>
    </WorkerSection>
    <section className="min-w-0">
    <header className="mb-2 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-sm font-medium">System workload</h2><dl aria-label="Workload summary" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {workloadSummary.map(([label, value]) => <div key={label} className="flex gap-1.5"><dt className="text-medium">{label}</dt><dd>{value ?? '-'}</dd></div>)}
    </dl></header>
      <div className="grid gap-3 sm:grid-cols-3">
        <WorkloadRow title="Media processing" icon={Activity}
          values={[["Pending", metric(snapshot?.pending)], ["Processing", metric(snapshot?.processing)], ["Failed", metric(snapshot?.failed)]]}
          action={Boolean(snapshot?.failed) && <Button variant="ghost" size="xs" disabled={Boolean(retryingFailedType)} onClick={() => void retryAllFailed('processing')}>
            {retryingFailedType === 'processing' && <Loader2 data-icon="inline-start" className="animate-spin" />}Retry all
          </Button>} />
        <WorkloadRow title="Registration intake" icon={FileCheck2}
          values={[["Detected", metric(registrationQueue.detected)], ["Registering", metric(registrationQueue.registering)], ["Failed", metric(registrationQueue.error)]]}
          action={Boolean(registrationQueue.error) && <Button variant="ghost" size="xs" disabled={Boolean(retryingFailedType)} onClick={() => void retryAllFailed('registration')}>
            {retryingFailedType === 'registration' && <Loader2 data-icon="inline-start" className="animate-spin" />}Retry all
          </Button>} />
        <WorkloadRow title="Deletion cleanup" icon={Trash2}
          values={[["Pending", metric(deletionQueue.pending)], ["Deleting", metric(deletionQueue.processing)], ["Failed", metric(deletionQueue.failed)]]} />
      </div>
    </section>
    {(hasProcessingQueue || hasRegistrationQueue) && <div className={cn('grid min-w-0 gap-3', hasProcessingQueue && hasRegistrationQueue && 'lg:grid-cols-2')}>
    {hasProcessingQueue && <WorkerSection title="Media processing activity" icon={Activity} action={<Button variant="ghost" onClick={() => setQueueModal('processing')}><List data-icon="inline-start" />View all</Button>}>
      {processingPreviewJobs.length === 0 ? <Empty className="items-start rounded-none border-0 p-0"><EmptyDescription className="text-xs">No media is waiting for processing.</EmptyDescription></Empty>
        : <ul className="min-w-0 divide-y divide-medium">{processingPreviewJobs.map((job, index) => {
          const progress = getProcessingProgress(job.transcode_error);
          const failed = ['failed', 'error', 'missing'].includes((job.transcode_status || '').toLowerCase());
          return <li key={job.id || index} className="flex min-w-0 items-start gap-3 py-2.5 first:pt-0 last:pb-0">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><h3 className="min-w-0 break-words text-sm">{job.title || job.id || 'Untitled job'}</h3><Badge variant={failed ? 'destructive' : 'outline'}>{job.transcode_status || 'unknown'}</Badge></div>
              {progress ? <div className="flex flex-col gap-1.5"><div className="flex items-start justify-between gap-3 text-xs text-medium"><span className="min-w-0 break-words">{progress.stage}</span><span className="shrink-0 tabular-nums">{progress.percent}%</span></div>
                <Progress className="h-0.5" value={progress.percent} aria-label={progress.stage + ' progress'} />
              </div> : job.transcode_error && <p className={failed ? 'break-words text-xs text-destructive' : 'break-words text-xs text-medium'}>{job.transcode_error}</p>}
              <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-medium">{job.id && job.title && <span className="break-all">Media {job.id}</span>}<span>Updated: {formatDate(job.updated_at)}</span></p>
            </div>
            {failed && job.transcode_error && !progress && <AdminRegistrationErrorButton title={job.title || job.id || 'Processing error'} errorMessage={job.transcode_error} dialogTitle="Processing error" />}
          </li>;
        })}</ul>}
    </WorkerSection>}
    {hasRegistrationQueue && <WorkerSection title="Registration activity" icon={FileCheck2} action={<Button variant="ghost" onClick={() => setQueueModal('registration')}><List data-icon="inline-start" />View all</Button>}>
      {registrationPreviewJobs.length === 0 ? <Empty className="items-start rounded-none border-0 p-0"><EmptyDescription className="text-xs">No files are waiting for registration.</EmptyDescription></Empty>
        : <ul className="min-w-0 divide-y divide-medium">{registrationPreviewJobs.map((job, index) => {
          const name = job.title || job.original_file_name || job.file_name || 'Unnamed upload';
          return <li key={job.url || String(index)} className="flex min-w-0 flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><h3 className="min-w-0 break-words text-sm">{name}</h3>
              <div className="flex items-center gap-2"><Badge variant={job.status === 'error' ? 'destructive' : 'outline'}>{job.status || 'detected'}</Badge>
                {job.status === 'error' && job.url && <AdminRegistrationRetryButton url={job.url} sourceUrl={job.source_url} originalFileName={job.original_file_name || job.file_name} title={job.title} />}
              </div>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-medium">
              {job.extension && <span>{job.extension.toUpperCase()}</span>}{job.media_id && <span className="break-all">Media {job.media_id}</span>}
              <span>Uploaded: {formatDate(job.uploaded_at)}</span><span>Updated: {formatDate(job.updated_at)}</span>
            </div>
            {job.error_message && <p className="break-words text-xs text-destructive">{job.error_message}</p>}
          </li>;
        })}</ul>}
    </WorkerSection>}
    </div>}
    <WorkerSection title="Processor workers" icon={Server} description={processorSummary}>
      {processors.length > 0 && <ul className="min-w-0 divide-y divide-medium">{processors.map((processor, index) => <li key={processor.processor_id || index} className="flex min-w-0 flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><h3 className="min-w-0 break-all text-sm">{processor.processor_id || 'Unnamed processor'}</h3><Badge>{processor.state || 'idle'}</Badge></div>
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-medium"><span>{processor.platform || 'Unknown platform'}</span>{processor.started_at && <span>Started: {formatDate(processor.started_at)}</span>}<span>Last heartbeat: {formatDate(processor.last_seen_at)}</span></p>
      </li>)}</ul>}
    </WorkerSection>
    {isLogsOpen && <BackendLogsModal onClose={() => setIsLogsOpen(false)} />}
    {queueModal && <BackendQueueModal type={queueModal} onClose={() => setQueueModal(undefined)} />}
  </div>;
}
