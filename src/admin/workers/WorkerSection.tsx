import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** The original worker management card, shared with newer setup controls. */
export default function WorkerSection({ title, description, action, children }: {
  title: string; description?: string; action?: ReactNode; children?: ReactNode;
}) {
  return <section className="min-w-0 rounded-xl border border-border">
    <header className={cn('flex min-w-0 flex-wrap items-start justify-between gap-4 p-4', Boolean(children) && 'border-b border-border')}>
      <div className="min-w-0"><h2 className="break-words font-medium">{title}</h2>
        {description && <p className="mt-1 max-w-xl text-sm text-dim">{description}</p>}
      </div>
      {action}
    </header>
    {children && <div className="min-w-0 p-4">{children}</div>}
  </section>;
}
