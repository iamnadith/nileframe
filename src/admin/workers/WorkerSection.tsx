import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

/** Worker management cards share the panel's existing surface treatment. */
export default function WorkerSection({ title, description, action, children, icon: Icon }: {
  title: string; description?: string; action?: ReactNode; children?: ReactNode; icon?: LucideIcon;
}) {
  return <section className="component-surface min-w-0 shadow-xs">
    <header className={cn('flex min-w-0 flex-wrap items-start justify-between gap-3 p-3 sm:p-4', Boolean(children) && 'border-b border-border')}>
      <div className="min-w-0"><h2 className="flex min-w-0 items-center gap-2 font-medium">{Icon && <Icon className="size-4 shrink-0 text-dim" aria-hidden="true" />}<span className="min-w-0 [overflow-wrap:anywhere]">{title}</span></h2>
        {description && <p className="mt-1 max-w-xl text-sm text-dim">{description}</p>}
      </div>
      {action}
    </header>
    {children && <div className="min-w-0 p-3 sm:p-4">{children}</div>}
  </section>;
}
