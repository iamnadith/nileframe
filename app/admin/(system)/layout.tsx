import AdminInfoNav from '@/admin/AdminInfoNav';
import AppGrid from '@/components/AppGrid';

export default function AdministrationLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-3">
    <div data-admin-navigation className="sticky top-16 z-20 bg-background/95 py-2 backdrop-blur-sm">
      <AppGrid contentMain={<AdminInfoNav />} />
    </div>
    {children}
  </div>;
}
