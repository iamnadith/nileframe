'use client';

import {
  PATH_ADMIN_SETTINGS,
  PATH_ADMIN_INSIGHTS,
  PATH_ADMIN_WORKERS,
  PATH_ADMIN_USERS,
  checkPathPrefix,
} from '@/app/path';
import clsx from 'clsx/lite';
import { usePathname } from 'next/navigation';
import { useAppState } from '@/app/AppState';
import InsightsIndicatorDot from './insights/InsightsIndicatorDot';
import LinkWithLoaderBackground from '@/components/LinkWithLoaderBackground';
import { Server, ChartNoAxesCombined, Settings2, UsersRound } from 'lucide-react';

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
  const { canManageConfiguration, canManageUsers, insightsIndicatorStatus } = useAppState();

  const pages = ADMIN_INFO_PAGES.filter(({ path }) =>
    (path !== PATH_ADMIN_SETTINGS || canManageConfiguration) &&
    (path !== PATH_ADMIN_USERS || canManageUsers));


  return (
    <nav aria-label="Administration" className="flex min-w-0">
        <div className={clsx(
                'flex w-full min-w-0 items-center gap-1 sm:w-auto',
        )}>
          {pages
            .map(({ title, path, icon: Icon }) =>
              <LinkWithLoaderBackground
                key={path}
                href={path}
                className={clsx(
                  'relative inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 sm:flex-none whitespace-nowrap rounded-lg px-2 py-2 text-xs transition-colors sm:px-2.5 sm:text-sm',
                  checkPathPrefix(pathname, path)
                    ? 'bg-dim text-main font-medium'
                    : 'text-dim hover:bg-extra-dim',
                  'hover:text-main active:text-dim',
                )}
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
    </nav>
  );
}
