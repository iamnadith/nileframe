import type { ReactNode } from 'react';

/** Open sections use the same reading rhythm as the account settings page. */
export default function WorkerSection({ title, description, action, children }: {
  title: string; description?: string; action?: ReactNode; children: ReactNode;
}) {
  return <section className="grid min-w-0 gap-5 py-7 md:grid-cols-[10rem_minmax(0,1fr)] md:gap-8 md:py-8">
    <header className="flex flex-wrap items-start justify-between gap-3 md:flex-col md:justify-start">
      <div className="flex min-w-0 flex-col gap-1.5"><h2 className="break-words text-base font-medium [overflow-wrap:anywhere]">{title}</h2>
        {description && <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {action}
    </header>
    <div className="min-w-0">{children}</div>
  </section>;
}
