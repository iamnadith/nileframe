import type { ComponentProps } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export default function AdminStatus({ variant = 'outline', className, ...props }: ComponentProps<typeof Badge>) {
  return <Badge {...props} variant={variant} className={cn(
    'h-5 rounded-md px-1.5 py-0 text-[0.6875rem] font-normal tracking-normal', className,
  )} />;
}
