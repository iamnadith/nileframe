import AppGrid from '@/components/AppGrid';
import { Skeleton, SkeletonLine } from '@/components/Skeleton';

export default function Loading() {
  return <AppGrid contentMain={<div className="flex w-full min-w-0 flex-col gap-4 pb-8 pt-3" aria-busy="true" aria-label="Loading workers">
    <div className="flex items-center justify-between gap-4"><SkeletonLine className="w-24" /><Skeleton className="h-7 w-24 rounded-sm" /></div>
    <div className="flex gap-5">{[0, 1, 2].map(value => <SkeletonLine key={value} className="w-16" />)}</div>
    {[0, 1, 2].map(value => <div key={value} className="flex flex-col gap-3 rounded-lg border border-medium p-3"><SkeletonLine className="w-28" /><div className="flex flex-col gap-2"><SkeletonLine className="w-3/4" /><SkeletonLine className="w-1/2" /></div></div>)}
  </div>} />;
}
