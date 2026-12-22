import AppGrid from '@/components/AppGrid';
import { Skeleton, SkeletonLine } from '@/components/Skeleton';

export default function Loading() {
  return <AppGrid contentMain={<div className="flex w-full min-w-0 flex-col gap-8 px-1 pb-12 pt-5 sm:pt-8" aria-busy="true" aria-label="Loading workers">
    <div className="flex items-center justify-between gap-4"><SkeletonLine className="h-7 w-28" /><Skeleton className="h-8 w-28 rounded-lg" /></div>
    <Skeleton className="h-10 w-full rounded-xl sm:w-80" />
    <div className="grid grid-cols-3 gap-4">{[0, 1, 2].map(value => <div key={value} className="flex flex-col gap-3"><SkeletonLine className="w-20" /><Skeleton className="h-9 w-12 rounded-md" /></div>)}</div>
    {[0, 1, 2].map(value => <div key={value} className="grid gap-5 md:grid-cols-[10rem_minmax(0,1fr)] md:gap-8"><SkeletonLine className="w-28" /><div className="flex flex-col gap-4"><SkeletonLine className="w-3/4" /><SkeletonLine className="w-1/2" /></div></div>)}
  </div>} />;
}
