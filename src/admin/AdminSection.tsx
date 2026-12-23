import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export default function AdminSection({ title, description, action, children, className }: {
  title: ReactNode; description?: string; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={cn('min-w-0 py-4', className)}>
    <header className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="break-words text-xs font-medium uppercase tracking-wider text-medium [overflow-wrap:anywhere]">{title}</h2>
        {description && <p className="mt-1 text-xs leading-relaxed text-medium">{description}</p>}
      </div>
      {action}
    </header>
    <div className="min-w-0">{children}</div>
  </section>;
}
