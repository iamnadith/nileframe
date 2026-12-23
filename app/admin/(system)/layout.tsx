import AdminInfoNav from '@/admin/AdminInfoNav';
import AppGrid from '@/components/AppGrid';

export default function AdministrationLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex min-w-0 flex-col">
    <div data-admin-navigation className="sticky top-16 z-20 pb-0.5 pt-0.5">
      <AppGrid contentMain={<AdminInfoNav />} />
    </div>
    {children}
  </div>;
}
