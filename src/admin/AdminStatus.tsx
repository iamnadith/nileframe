import type { ComponentProps } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export default function AdminStatus({ variant = 'outline', className, ...props }: ComponentProps<typeof Badge>) {
  return <Badge {...props} variant={variant} className={cn(
    'h-auto rounded-none border-0 bg-transparent p-0 text-xs font-normal tracking-normal text-medium dark:bg-transparent',
    variant === 'destructive' && 'text-destructive', className,
  )} />;
}
