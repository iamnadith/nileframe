import AdminInfoNav from '@/admin/AdminInfoNav';
import AppGrid from '@/components/AppGrid';
import AdminNavigationProvider from '@/admin/AdminNavigationActions';
import { AdminNavigationDock } from '@/app/AdminHeaderProvider';

export default function AdministrationLayout({ children }: { children: React.ReactNode }) {
  return <AdminNavigationProvider><div className="flex min-w-0 flex-col">
    <AppGrid contentMain={<AdminNavigationDock><AdminInfoNav /></AdminNavigationDock>} />
    {children}
  </div></AdminNavigationProvider>;
}
