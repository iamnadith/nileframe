import AdminAppInsights from '@/admin/insights/AdminAppInsights';
import AdminInfoPage from '@/admin/AdminInfoPage';
import ClearCacheButton from '@/admin/ClearCacheButton';

export default async function AdminInsightsPage() {
  return <AdminInfoPage plain>
    <div className="mb-3 flex items-center justify-between gap-3">
      <h1 className="text-sm font-medium uppercase tracking-wide">Insights</h1>
      <ClearCacheButton />
    </div>
    <AdminAppInsights />
  </AdminInfoPage>;
}
