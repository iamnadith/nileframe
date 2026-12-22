'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import ConfigurationEditor, { type ConfigurationView } from '@/configuration/ConfigurationEditor';
import { Button } from '@/components/ui/button';
import { GitFork } from 'lucide-react';

export default function GithubConfiguration({ initial, edit = false, onBusyChange }: {
  initial: ConfigurationView; edit?: boolean; onBusyChange?: (busy: boolean) => void;
}) {
  const [configuration, setConfiguration] = useState(initial);
  const router = useRouter();
  let callback = '';
  try {
    const domain = configuration.values.NEXT_PUBLIC_DOMAIN;
    if (domain) callback = new URL('/api/workers/github/callback', domain.includes('://') ? domain : `https://${domain}`).href;
  } catch { /* The Panel URL editor validates the origin. */ }
  const configured = Boolean(configuration.values.GITHUB_CLIENT_ID && configuration.configuredSecrets.includes('GITHUB_CLIENT_SECRET'));
  if (configured && !edit) return <div className="flex flex-col items-start gap-4">
    <p className="text-sm text-muted-foreground">GitHub is configured. Connect an account to add runners.</p>
    <Button onClick={() => window.location.assign('/api/workers/github/connect')}><GitFork data-icon="inline-start" />Connect account</Button>
  </div>;
  return <div className="flex min-w-0 flex-col gap-5">
    <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">OAuth callback URL</summary>
      {callback ? <code className="block break-all pt-2 leading-relaxed">{callback}</code> : <p className="pt-2">Set the Panel URL in Settings first.</p>}
    </details>
    <ConfigurationEditor key={configuration.revision} initial={configuration} fieldKeys={['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']}
      onBusyChange={onBusyChange} onSaved={saved => { setConfiguration(saved); onBusyChange?.(false); router.refresh(); }} />
  </div>;
}
