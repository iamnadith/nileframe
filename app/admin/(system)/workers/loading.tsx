import AppGrid from '@/components/AppGrid';
import { Skeleton, SkeletonLine } from '@/components/Skeleton';

export default function Loading() {
  return <AppGrid contentMain={
    <div className="flex w-full min-w-0 flex-col gap-3 pb-10 pt-3"
      aria-busy="true" aria-label="Loading workers">
      <div className="flex items-center justify-between gap-3">
        <SkeletonLine className="w-24" />
        <Skeleton className="h-7 w-32 rounded-md" />
      </div>
      <Skeleton className="h-10 w-full rounded-lg sm:w-80" />
      {[0, 1].map(value => <div key={value}
        className="flex flex-col gap-3 pt-3">
        <SkeletonLine className="ml-3 w-36" />
        <Skeleton className="h-40 w-full rounded-lg" />
      </div>)}
    </div>
  } />;
}
