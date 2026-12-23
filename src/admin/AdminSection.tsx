import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardAction, CardContent } from '@/components/ui/card';

export default function AdminSection({ title, description, action, children, className, icon: Icon }: {
  title: ReactNode; description?: string; action?: ReactNode; children: ReactNode; className?: string; icon?: LucideIcon;
}) {
  return <Card as="section" size="sm" className={cn('min-w-0', className)}>
    <CardHeader className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2">
      <div className="min-w-0">
        <CardTitle as="h2" className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]">{Icon && <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}{title}</CardTitle>
        {description && <CardDescription className="mt-1 text-xs">{description}</CardDescription>}
      </div>
      {action && <CardAction className="max-w-full">{action}</CardAction>}
    </CardHeader>
    <CardContent className="min-w-0">{children}</CardContent>
  </Card>;
}
