import AdminInfoNav from '@/admin/AdminInfoNav';
import AppGrid from '@/components/AppGrid';
import AdminNavigationProvider from '@/admin/AdminNavigationActions';

export default function AdministrationLayout({ children }: { children: React.ReactNode }) {
  return <AdminNavigationProvider><div className="flex min-w-0 flex-col">
    <div data-admin-navigation className="sticky top-16 z-20">
      <AppGrid contentMain={<AdminInfoNav />} />
    </div>
    {children}
  </div></AdminNavigationProvider>;
}
