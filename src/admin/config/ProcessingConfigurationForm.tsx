'use client';

import { useState, useTransition } from 'react';
import { Settings2, SlidersHorizontal } from 'lucide-react';
import { ProcessingSettings, PROCESSING_NUMBER_LIMITS } from '@/processing/settings-schema';
import { saveProcessingSettingsAction } from '@/processing/settings-actions';
import type { ConfigurationView } from '@/configuration/ConfigurationEditor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import WorkerSection from '../workers/WorkerSection';
import ProcessorSetup from '../workers/ProcessorSetup';
import GithubConfiguration from '../workers/GithubConfiguration';

type Connections = { orchestratorBaseUrl?: string; hasOrchestratorSecret: boolean;
  hasProcessorSecret: boolean; usingEnvironmentFallback: boolean };
type Editor = 'orchestrator-setup' | 'orchestrator-advanced' | 'processor-setup' | 'processor-advanced';
const numberLabels: Record<keyof typeof PROCESSING_NUMBER_LIMITS, string> = {
  registerBatchSize: 'Registration batch size', maxRegisterPasses: 'Registration passes per scan',
  registrationMaxAttempts: 'Maximum registration attempts', staleProcessingMinutes: 'Processing recovery lease (minutes)',
  staleRegistrationMinutes: 'Registration recovery lease (minutes)', registrationHistoryDays: 'Registration history (days)',
  processorPollIntervalMs: 'Active polling interval (ms)', processorIdleIntervalMs: 'Idle polling interval (ms)',
  processorHeartbeatIntervalMs: 'Heartbeat interval (ms)', processorClaimLimit: 'Jobs per processor',
};
const workerNumbers = Object.keys(PROCESSING_NUMBER_LIMITS).filter(key => !key.startsWith('processor')) as (keyof typeof PROCESSING_NUMBER_LIMITS)[];
const processorNumbers = Object.keys(PROCESSING_NUMBER_LIMITS).filter(key => key.startsWith('processor')) as (keyof typeof PROCESSING_NUMBER_LIMITS)[];

export default function ProcessingConfigurationForm({ settings: initial, connectionSettings, githubConfiguration }: {
  settings: ProcessingSettings; connectionSettings?: Connections; githubConfiguration?: ConfigurationView;
}) {
  const [settings, setSettings] = useState(initial), [draft, setDraft] = useState(initial);
  const [connections, setConnections] = useState(connectionSettings);
  const [editor, setEditor] = useState<Editor>();
  const [url, setUrl] = useState(connectionSettings?.orchestratorBaseUrl ?? '');
  const [key, setKey] = useState(''), [message, setMessage] = useState(''), [error, setError] = useState('');
  const [pending, startTransition] = useTransition(), [setupBusy, setSetupBusy] = useState(false);
  const busy = pending || setupBusy;
  const open = (next: Editor) => {
    setDraft({ ...settings }); setUrl(connections?.orchestratorBaseUrl ?? ''); setKey(''); setError(''); setEditor(next);
  };
  const save = (next: ProcessingSettings, connectionUpdates?: Record<string, string>) => {
    setError(''); setMessage('');
    startTransition(async () => {
      const data = new FormData(); data.set('expectedSettings', JSON.stringify(settings));
      Object.entries(next).forEach(([name, value]) => { if (typeof value === 'number' || value === true) data.set(name, String(value)); });
      Object.entries(connectionUpdates ?? {}).forEach(([name, value]) => data.set(name, value));
      try {
        const result = await saveProcessingSettingsAction({}, data);
        if (result.error) { setError(result.error); return; }
        setSettings(next); setEditor(undefined); setKey(''); setMessage('Saved');
        setConnections(current => ({ ...current, usingEnvironmentFallback: current?.usingEnvironmentFallback ?? false,
          hasOrchestratorSecret: current?.hasOrchestratorSecret || Boolean(connectionUpdates?.orchestratorSharedSecret),
          hasProcessorSecret: current?.hasProcessorSecret || Boolean(connectionUpdates?.processorSharedSecret),
          orchestratorBaseUrl: connectionUpdates?.orchestratorBaseUrl ?? current?.orchestratorBaseUrl }));
      } catch { setError('Could not save settings. Try again.'); }
    });
  };
  const toggle = (name: keyof ProcessingSettings, label: string) => <Field orientation="horizontal" className="justify-between gap-4">
    <FieldLabel htmlFor={name}>{label}</FieldLabel><Switch id={name} checked={Boolean(draft[name])} disabled={busy}
      onCheckedChange={checked => setDraft(current => ({ ...current, [name]: checked,
        ...(name === 'processorRegistrationEnabled' && !checked ? { processorOnlyRegistration: false } : {}) }))} />
  </Field>;
  const processor = editor?.startsWith('processor'), advanced = editor?.endsWith('advanced');
  return <div className="flex min-w-0 flex-col">
    <WorkerSection title="Backend orchestrator" description={settings.separateWorkerEnabled ? 'Cloudflare Worker' : 'Runs within this panel'}>
      <div className="flex flex-wrap items-center gap-3">
        <Switch id="separate-worker" aria-label="Separate backend orchestrator" checked={settings.separateWorkerEnabled} disabled={busy} onCheckedChange={enabled => save({ ...settings, separateWorkerEnabled: enabled })} />
        {settings.separateWorkerEnabled && <><Button size="sm" variant="outline" disabled={busy} onClick={() => open('orchestrator-setup')}><Settings2 data-icon="inline-start" />Configure</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => open('orchestrator-advanced')}><SlidersHorizontal data-icon="inline-start" />Advanced</Button></>}
      </div>
    </WorkerSection>
    <Separator />
    <WorkerSection title="Backend processor" description="GitHub, local or server workers">
      <div className="flex flex-wrap items-center gap-3">
        <Switch id="backend-processor" aria-label="Backend processor" checked={settings.videoProcessingEnabled} disabled={busy}
          onCheckedChange={enabled => save({ ...settings, videoProcessingEnabled: enabled, ...(!enabled ? { processorRegistrationEnabled: false, processorOnlyRegistration: false } : {}) })} />
        {settings.videoProcessingEnabled && <><Button size="sm" variant="outline" disabled={busy} onClick={() => open('processor-setup')}><Settings2 data-icon="inline-start" />Configure</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => open('processor-advanced')}><SlidersHorizontal data-icon="inline-start" />Advanced</Button></>}
      </div>
    </WorkerSection>
    {!editor && (busy || error || message) && <p role={error ? 'alert' : 'status'} className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>{busy ? 'Saving...' : error || message}</p>}
    <Dialog open={Boolean(editor)} onOpenChange={next => { if (!next && !busy) { setEditor(undefined); setKey(''); } }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg"><DialogHeader>
        <DialogTitle>{processor ? 'Backend processor' : 'Backend orchestrator'}{advanced ? ' settings' : ''}</DialogTitle>
        <DialogDescription>{advanced ? 'Advanced options.' : processor ? 'Add workers. GitHub and server workers can run together.' : 'Connect your Cloudflare Worker.'}</DialogDescription>
      </DialogHeader>
        {processor && !advanced ? <ProcessorSetup githubConfiguration={githubConfiguration} onBusyChange={setSetupBusy} /> : <form className="flex flex-col gap-5" onSubmit={event => {
          event.preventDefault();
          save(draft, advanced ? processor && key.trim() ? { processorSharedSecret: key } : undefined : { orchestratorBaseUrl: url, orchestratorSharedSecret: key });
        }}>
          <FieldGroup>
            {!advanced && <><Field><FieldLabel htmlFor="orchestrator-url">Worker URL</FieldLabel><Input id="orchestrator-url" type="url" required disabled={busy} value={url} onChange={event => setUrl(event.target.value)} placeholder="https://worker.example.com" /></Field>
              <Field><FieldLabel htmlFor="processing-key">Panel key</FieldLabel><Input id="processing-key" type="password" value={key} disabled={busy} autoComplete="new-password" required={!connections?.hasOrchestratorSecret} placeholder={connections?.hasOrchestratorSecret ? 'Leave blank to keep current key' : 'Shared key'} onChange={event => setKey(event.target.value)} /></Field></>}
            {advanced && <>{processor ? <>{toggle('processorRegistrationEnabled', 'Register uploads')}{draft.processorRegistrationEnabled && toggle('processorOnlyRegistration', 'Register only through processors')}</>
              : <>{toggle('orchestratorEnabled', 'Background coordination')}{toggle('registrationEnabled', 'Scan and register uploads')}</>}
              {(processor ? processorNumbers : workerNumbers).map(name => <Field key={name}><FieldLabel htmlFor={name}>{numberLabels[name]}</FieldLabel><Input id={name} type="number" required min={PROCESSING_NUMBER_LIMITS[name][0]} max={PROCESSING_NUMBER_LIMITS[name][1]} disabled={busy} value={draft[name]} onChange={event => setDraft(current => ({ ...current, [name]: Number(event.target.value) }))} /></Field>)}
              {processor && <Field><FieldLabel htmlFor="legacy-processor-key">Shared key for legacy processors</FieldLabel><Input id="legacy-processor-key" type="password" value={key} disabled={busy} autoComplete="new-password" placeholder="Leave blank to keep current key" onChange={event => setKey(event.target.value)} /></Field>}
            </>}
          </FieldGroup>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => { setEditor(undefined); setKey(''); }}>Cancel</Button><Button type="submit" disabled={busy}>{pending ? 'Saving...' : 'Save changes'}</Button></DialogFooter>
        </form>}
        {processor && advanced && githubConfiguration && <details className="text-sm"><summary className="cursor-pointer">GitHub credentials</summary><div className="pt-5"><GithubConfiguration initial={githubConfiguration} edit onBusyChange={setSetupBusy} /></div></details>}
      </DialogContent>
    </Dialog>
  </div>;
}
