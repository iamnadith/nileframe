'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { FileText, List, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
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

function WorkloadRow({ title, description, values, action }: {
  title: string; description: string; values: [string, number | undefined][]; action?: ReactNode;
}) {
  return <div className="flex flex-col gap-4 py-5 first:pt-0 last:pb-0">
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1"><h3 className="text-sm font-medium">{title}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p></div>
      {action}
    </div>
    <dl className="grid grid-cols-3 gap-3">{values.map(([label, value]) => <div key={label} className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-xl font-medium tabular-nums">{value ?? '-'}</dd>
    </div>)}</dl>
  </div>;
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
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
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
  const registrationOwnerLabel = latest?.registrationOwner === 'processor'
    ? 'Backend processor'
    : latest?.registrationOwner === 'processor-waiting'
      ? 'Processor-only mode · waiting for processor'
      : latest?.registrationOwner === 'worker'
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
  const totals = hasMetrics ? [
    ['In progress', (snapshot?.processing || 0) + (registrationQueue.registering || 0) + (deletionQueue.processing || 0)],
    ['Queued', (snapshot?.pending || 0) + (registrationQueue.detected || 0) + (deletionQueue.pending || 0)],
    ['Need attention', (snapshot?.failed || 0) + (registrationQueue.error || 0) + (deletionQueue.failed || 0)],
  ] as const : [['In progress', undefined], ['Queued', undefined], ['Need attention', undefined]] as const;

  return <div className="flex min-w-0 flex-col">
    <dl className="grid grid-cols-3 gap-3 py-7 sm:py-8" aria-label="Workload summary">
      {totals.map(([label, value]) => <div key={label} className="flex min-w-0 flex-col gap-2">
        <dt className="text-xs text-muted-foreground sm:text-sm">{label}</dt>
        <dd className="text-3xl font-medium tracking-tight tabular-nums sm:text-4xl">{value ?? '-'}</dd>
      </div>)}
    </dl>
    <div className="flex flex-wrap items-center justify-between gap-3 pb-6">
      <Badge variant={isConnected ? 'secondary' : !latest || isTransient || latest.storedSnapshot ? 'outline' : 'destructive'}>{isConnected ? 'Connected' : !latest ? 'Checking' : isTransient ? 'Reconnecting' : latest.storedSnapshot ? 'Last snapshot' : 'Offline'}</Badge>
      <Button variant="ghost" size="sm" onClick={() => setIsDetailsOpen(true)}>System details</Button>
    </div>
    {hasProcessingQueue && <>
      <Separator />
      <WorkerSection title="Processing" action={<Button variant="ghost" size="sm" onClick={() => setQueueModal('processing')}><List data-icon="inline-start" />View all</Button>}>
        <div className="flex min-w-0 flex-col gap-4">
          {processingPreviewJobs.length === 0 ? <Empty><EmptyDescription>No media is waiting for processing.</EmptyDescription></Empty>
            : <ul className="flex min-w-0 flex-col divide-y divide-border">{processingPreviewJobs.map((job, index) => {
              const progress = getProcessingProgress(job.transcode_error);
              const failed = ['failed', 'error', 'missing'].includes((job.transcode_status || '').toLowerCase());
              return <li key={job.id || index} className="flex min-w-0 items-start gap-3 py-4 first:pt-0 last:pb-0">
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="min-w-0 break-words text-sm font-medium">{job.title || job.id || 'Untitled job'}</h3><Badge variant={failed ? 'destructive' : 'secondary'}>{job.transcode_status || 'unknown'}</Badge></div>
                  {progress && <div className="flex flex-col gap-2"><div className="flex items-start justify-between gap-3 text-xs text-muted-foreground"><span className="min-w-0 break-words">{progress.stage}</span><span className="shrink-0 tabular-nums">{progress.percent}%</span></div>
                    <Progress value={progress.percent} aria-label={`${progress.stage} progress`} />
                  </div>}
                </div>
                {failed && job.transcode_error && !progress && <AdminRegistrationErrorButton title={job.title || job.id || 'Processing error'} errorMessage={job.transcode_error} dialogTitle="Processing error" />}
              </li>;
            })}</ul>}
        </div>
      </WorkerSection>
    </>}
    {hasRegistrationQueue && <>
      <Separator />
      <WorkerSection title="Registration" action={<Button variant="ghost" size="sm" onClick={() => setQueueModal('registration')}><List data-icon="inline-start" />View all</Button>}>
        <div className="flex min-w-0 flex-col gap-4">
          {registrationPreviewJobs.length === 0 ? <Empty><EmptyDescription>No files are waiting for registration.</EmptyDescription></Empty>
            : <ul className="flex min-w-0 flex-col divide-y divide-border">{registrationPreviewJobs.map((job, index) => {
              const name = job.title || job.original_file_name || job.file_name || 'Unnamed upload';
              return <li key={job.url || `${name}-${index}`} className="flex min-w-0 flex-col gap-2 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="min-w-0 break-words text-sm font-medium">{name}</h3>
                  <div className="flex items-center gap-2"><Badge variant={job.status === 'error' ? 'destructive' : 'secondary'}>{job.status || 'detected'}</Badge>
                    {job.status === 'error' && job.url && <AdminRegistrationRetryButton url={job.url} sourceUrl={job.source_url} originalFileName={job.original_file_name || job.file_name} title={job.title} />}
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {job.extension && <span>{job.extension.toUpperCase()}</span>}{job.media_id && <span>Media {job.media_id}</span>}

                </div>
                {job.error_message && <p className="break-words text-xs text-destructive">{job.error_message}</p>}
              </li>;
            })}</ul>}
        </div>
      </WorkerSection>
    </>}
    <Dialog open={isDetailsOpen} onOpenChange={setIsDetailsOpen}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>System details</DialogTitle><DialogDescription>Connection, workload and recovery tools.</DialogDescription></DialogHeader>
    <Separator />
    <WorkerSection title="System status" description="Connection, storage and the latest confirmed activity.">
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={isConnected ? 'default' : isTransient || !latest || latest.storedSnapshot ? 'secondary' : 'destructive'}>
            {isConnected ? 'Connected' : isTransient ? 'Reconnecting' : latest?.storedSnapshot ? 'Last snapshot' : !latest ? 'Checking' : !isConfigured ? 'Not configured' : 'Offline'}
          </Badge>
          <p className="min-w-0 break-words text-xs text-muted-foreground">{connectionText}</p>
        </div>
        {isTransient && <Alert><AlertDescription>Showing the last confirmed snapshot while the connection retries.</AlertDescription></Alert>}
        <dl className="grid grid-cols-2 gap-x-5 gap-y-4 text-sm">
          <div className="flex flex-col gap-1"><dt className="text-xs text-muted-foreground">Storage</dt><dd>{snapshot?.storageProvider || 'Not available'}</dd></div>
          <div className="flex min-w-0 flex-col gap-1"><dt className="text-xs text-muted-foreground">Worker build</dt><dd className="break-all">{snapshot?.build || 'Not available'}</dd></div>
          <div className="col-span-2 flex flex-col gap-1"><dt className="text-xs text-muted-foreground">Last successful check</dt><dd>{formatDate(statusState.lastConnected?.checkedAt)}</dd></div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => { setIsDetailsOpen(false); setIsLogsOpen(true); }}><FileText data-icon="inline-start" />View logs</Button>
          <Button variant="ghost" size="sm" onClick={() => void runRecoveryScan()} disabled={isRecoveryRunning}>
            {isRecoveryRunning ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <RefreshCw data-icon="inline-start" />}
            Recovery scan
          </Button>
        </div>
        {recoveryMessage && <p role="status" className="text-sm text-muted-foreground">{recoveryMessage}</p>}
      </div>
    </WorkerSection>
    <Separator />
    <WorkerSection title="Workload" description="Jobs waiting, running or needing your attention.">
      <div className="flex flex-col">
        <WorkloadRow title="Media processing" description="Video conversions, posters and previews."
          values={[["Pending", snapshot?.pending], ["Processing", snapshot?.processing], ["Failed", snapshot?.failed]]}
          action={Boolean(snapshot?.failed) && <Button variant="outline" size="sm" disabled={Boolean(retryingFailedType)} onClick={() => void retryAllFailed('processing')}>
            {retryingFailedType === 'processing' && <Loader2 data-icon="inline-start" className="animate-spin" />}Retry all
          </Button>} />
        <Separator />
        <WorkloadRow title="Registration intake" description={registrationOwnerLabel}
          values={[["Detected", snapshot ? registrationQueue.detected || 0 : undefined], ["Registering", snapshot ? registrationQueue.registering || 0 : undefined], ["Failed", snapshot ? registrationQueue.error || 0 : undefined]]}
          action={Boolean(registrationQueue.error) && <Button variant="outline" size="sm" disabled={Boolean(retryingFailedType)} onClick={() => void retryAllFailed('registration')}>
            {retryingFailedType === 'registration' && <Loader2 data-icon="inline-start" className="animate-spin" />}Retry all
          </Button>} />
        {latest?.processorOnlyRegistration && <Badge variant="secondary" className="mb-5">Processor-only registration</Badge>}
        <Separator />
        <WorkloadRow title="Storage cleanup" description="Files queued for deletion and cleanup."
          values={[["Pending", snapshot ? deletionQueue.pending || 0 : undefined], ["Deleting", snapshot ? deletionQueue.processing || 0 : undefined], ["Failed", snapshot ? deletionQueue.failed || 0 : undefined]]} />
      </div>
    </WorkerSection>
    <Separator />
    <WorkerSection title="Processors" description="Dedicated workers and their latest heartbeats.">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{processorSummary}</p>
        {processors.length > 0 && <ul className="flex min-w-0 flex-col divide-y divide-border">{processors.map((processor, index) => <li key={processor.processor_id || index} className="flex min-w-0 flex-col gap-2 py-4 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="min-w-0 break-all text-sm font-medium">{processor.processor_id || 'Unnamed processor'}</h3><Badge variant="secondary">{processor.state || 'idle'}</Badge></div>
          <p className="text-xs leading-relaxed text-muted-foreground">{processor.platform || 'Unknown platform'} - Last heartbeat {formatDate(processor.last_seen_at)}</p>
        </li>)}</ul>}
      </div>
    </WorkerSection>
      </DialogContent>
    </Dialog>
    {isLogsOpen && <BackendLogsModal onClose={() => setIsLogsOpen(false)} />}
    {queueModal && <BackendQueueModal type={queueModal} onClose={() => setQueueModal(undefined)} />}
  </div>;
}
