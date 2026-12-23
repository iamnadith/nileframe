import AdminAppConfiguration from '@/admin/config/AdminAppConfiguration';
import AppGrid from '@/components/AppGrid';
import AdminInfoContentReady from '@/admin/AdminInfoContentReady';
import { auth } from '@/auth/server';
import { hasCapability } from '@/auth/permissions';
import { notFound } from 'next/navigation';
import AdminAppConfigurationSidebar from '@/admin/config/AdminAppConfigurationSidebar';
import { APP_CONFIGURATION } from '@/app/config';

export default async function AdminAppConfigurationPage() {
  const session = await auth();
  if (!hasCapability(session?.user?.role, 'manage-configuration')) {
    notFound();
  }
  return (
    <AppGrid contentSide={<AdminAppConfigurationSidebar
      areInternalToolsEnabled={APP_CONFIGURATION.areInternalToolsEnabled}
    />} contentMain={
      <main aria-label="Panel settings" className="flex min-w-0 justify-center pb-10 pt-3 text-main">
        <AdminAppConfiguration />
        <AdminInfoContentReady />
      </main>
    } />
  );
}
