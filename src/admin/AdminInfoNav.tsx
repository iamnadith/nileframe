'use client';

import {
  PATH_ADMIN_SETTINGS,
  PATH_ADMIN_INSIGHTS,
  PATH_ADMIN_WORKERS,
  PATH_ADMIN_USERS,
  checkPathPrefix,
} from '@/app/path';
import { usePathname } from 'next/navigation';
import { useAppState } from '@/app/AppState';
import InsightsIndicatorDot from './insights/InsightsIndicatorDot';
import LinkWithLoaderBackground from '@/components/LinkWithLoaderBackground';
import { Server, ChartNoAxesCombined, Settings2, UsersRound } from 'lucide-react';
import { AdminNavigationButtons, useAdminNavigationActions } from './AdminNavigationActions';

const ADMIN_INFO_PAGES = [{
  title: 'Insights',
  path: PATH_ADMIN_INSIGHTS,
  icon: ChartNoAxesCombined,
}, {
  title: 'Workers',
  path: PATH_ADMIN_WORKERS,
  icon: Server,
}, {
  title: 'Users',
  path: PATH_ADMIN_USERS,
  icon: UsersRound,
}, {
  title: 'Settings',
  path: PATH_ADMIN_SETTINGS,
  icon: Settings2,
}];

export default function AdminInfoNav() {
  const pathname = usePathname();
  const actions = useAdminNavigationActions();
  const { canManageConfiguration, canManageUsers, insightsIndicatorStatus } = useAppState();

  const pages = ADMIN_INFO_PAGES.filter(({ path }) =>
    (path !== PATH_ADMIN_SETTINGS || canManageConfiguration) &&
    (path !== PATH_ADMIN_USERS || canManageUsers));


  return (
    <div className="admin-header-continuation navigation-glass -mx-3 w-[calc(100%+1.5rem)] px-2 pb-2 lg:-mx-6 lg:w-[calc(100%+3rem)]">
      <nav aria-label="Administration" className="admin-navigation flex min-w-0 items-center rounded-xl">
        <div className="flex min-w-0 flex-1 items-center">
          {pages
            .map(({ title, path, icon: Icon }) =>
              <LinkWithLoaderBackground
                key={path}
                href={path}
                className="navigation-item relative inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap border-0 px-0 py-1 text-xs transition-colors sm:px-3 sm:text-sm"
                aria-current={checkPathPrefix(pathname, path) ? 'page' : undefined}
              >
                <Icon size={15} aria-hidden="true" className="max-sm:hidden" />
                <span>{title}</span>
                {path === PATH_ADMIN_INSIGHTS && insightsIndicatorStatus &&
                  <InsightsIndicatorDot
                    size="small"
                    top={4}
                    right={-2}
                  />}
              </LinkWithLoaderBackground>)}
        </div>
        <AdminNavigationButtons actions={actions} />
      </nav>
    </div>
  );
}
