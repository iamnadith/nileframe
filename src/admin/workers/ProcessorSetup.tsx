'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Copy, GitFork, Loader2, Server } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { ConfigurationView } from '@/configuration/ConfigurationEditor';
import { createProcessorSetupAction, processorSetupStatusAction } from '@/processing/installation-actions';
import GithubConfiguration from './GithubConfiguration';

type Setup = { code: string; instance: string; panel: string; expiresAt: string };
const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
const powershellQuote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
export default function ProcessorSetup({ githubConfiguration, oauthConfigured = false, onBusyChange }: {
  githubConfiguration?: ConfigurationView; oauthConfigured?: boolean; onBusyChange?: (busy: boolean) => void;
}) {
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState('windows');
  const [setup, setSetup] = useState<Setup>();
  const [state, setState] = useState('waiting');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [copied, setCopied] = useState(false);
  const creating = useRef(false);
  useEffect(() => {
    if (!setup) return;
    let active = true, timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      if (!active) return;
      if (Date.now() >= Date.parse(setup.expiresAt)) { setState('expired'); return; }
      if (document.visibilityState === 'visible') {
        try {
          const result = await processorSetupStatusAction(setup.code);
          if (!active) return;
          setState(result.state);
          if (result.state === 'online' || result.state === 'expired') return;
        } catch { /* A temporary refresh failure must not discard the command. */ }
      }
      timer = setTimeout(check, 5000);
    };
    timer = setTimeout(check, 5000);
    return () => { active = false; clearTimeout(timer); };
  }, [setup]);
  const create = async () => {
    if (creating.current || !name.trim()) return;
    creating.current = true;
    setBusy(true); onBusyChange?.(true); setError(''); setCopied(false);
    try {
      const result = await createProcessorSetupAction(name);
      if ('error' in result) throw new Error(result.error);
      setSetup(result); setState('waiting');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Setup command could not be created.'); }
    finally { creating.current = false; setBusy(false); onBusyChange?.(false); }
  };
  const linuxArguments = setup ? `--panel ${quote(setup.panel)} --code ${quote(setup.code)} --instance ${quote(setup.instance)}` : '';
  const command = !setup ? '' : platform === 'windows'
    ? `& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString((Invoke-WebRequest -UseBasicParsing -Uri ${powershellQuote(setup.panel + '/install/processor.ps1')}).RawContentStream.ToArray()))) -PanelUrl ${powershellQuote(setup.panel)} -Code ${powershellQuote(setup.code)} -Instance ${powershellQuote(setup.instance)}`
    : `(\nsetup_file="$(mktemp)" || exit\ntrap 'rm -f -- "$setup_file"' EXIT\ncurl --fail --silent --show-error --proto '=https' ${quote(setup.panel + '/install/processor.sh')} -o "$setup_file" || exit\nif [ "$(id -u)" -eq 0 ]; then\n  bash "$setup_file" ${linuxArguments}\nelse\n  sudo bash "$setup_file" ${linuxArguments}\nfi\n)`;
  return <Tabs defaultValue="github" className="min-w-0 gap-6">
    <TabsList className="w-full" aria-label="Worker hosting">
      <TabsTrigger value="github"><GitFork />GitHub</TabsTrigger>
      <TabsTrigger value="server"><Server />Local / server</TabsTrigger>
    </TabsList>
    <TabsContent value="github">
      {githubConfiguration ? <GithubConfiguration initial={githubConfiguration} onBusyChange={onBusyChange} />
        : oauthConfigured ? <Button onClick={() => window.location.assign('/api/workers/github/connect')}><GitFork data-icon="inline-start" />Connect account</Button>
          : <p className="text-sm text-muted-foreground">The panel owner needs to configure GitHub first.</p>}
    </TabsContent>
    <TabsContent value="server" className="flex min-w-0 flex-col gap-5">
      {state === 'online' ? <div className="flex flex-col items-start gap-4"><div role="status" className="flex items-center gap-2 text-sm"><Check className="size-4" />Worker connected</div><Button variant="outline" size="sm" onClick={() => { setSetup(undefined); setState('waiting'); setName(''); }}>Add another worker</Button></div> : <>
        {!setup || state === 'expired' ? <form onSubmit={event => { event.preventDefault(); void create(); }}>
          <FieldGroup><Field><FieldLabel htmlFor="processor-name">Worker name</FieldLabel><Input id="processor-name" value={name} maxLength={80} required disabled={busy} placeholder="Home PC or Ubuntu server" onChange={event => setName(event.target.value)} /></Field>
            <Field><Button type="submit" disabled={busy || !name.trim()}>{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}Create setup command</Button></Field>
          </FieldGroup>
          {state === 'expired' && <p role="status" className="pt-3 text-xs text-muted-foreground">The previous command expired.</p>}
        </form> : <>
          <ToggleGroup value={[platform]} onValueChange={values => { if (values[0]) { setPlatform(String(values[0])); setCopied(false); } }} variant="outline" size="sm" aria-label="Server operating system">
            <ToggleGroupItem value="windows">Windows</ToggleGroupItem><ToggleGroupItem value="linux">Ubuntu / Linux</ToggleGroupItem>
          </ToggleGroup>
          <p className="text-sm text-muted-foreground">{platform === 'windows' ? 'Run in PowerShell as Administrator (Windows x64).' : 'Run on Ubuntu or another systemd Linux x64 host.'}</p>
          <pre className="min-w-0 whitespace-pre-wrap break-all rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed" aria-label="Worker setup command">{command}</pre>
          <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">{state === 'registered' ? 'Registered. Waiting for its heartbeat.' : 'One-time command. Valid for 10 minutes.'}</p>
            <Button variant="outline" size="sm" onClick={async () => { try { await navigator.clipboard.writeText(command); setCopied(true); } catch { setError('Copy the command above. Clipboard access is unavailable.'); } }}>
              {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}{copied ? 'Copied' : 'Copy command'}
            </Button></div>
          <p className="text-xs leading-relaxed text-muted-foreground">Starts automatically after restart. No static IP or open port needed.</p>
        </>}
      </>}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    </TabsContent>
  </Tabs>;
}
