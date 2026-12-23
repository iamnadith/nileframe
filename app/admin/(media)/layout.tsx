import AdminNav from '@/admin/AdminNav';
import { Suspense } from 'react';
import { AdminNavSkeleton } from '@/components/PageSkeletons';

export default function MediaManagementLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-4">
    <div data-admin-navigation className="sticky top-16 z-20">
      <Suspense fallback={<AdminNavSkeleton />}><AdminNav /></Suspense>
    </div>
    {children}
  </div>;
}
