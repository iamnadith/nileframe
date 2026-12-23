import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export default function AdminButton({ size = 'sm', className, ...props }: ComponentProps<typeof Button>) {
  return <Button {...props} size={size} className={cn('rounded-sm text-xs font-normal shadow-none focus-visible:border-current focus-visible:ring-0', className)} />;
}
