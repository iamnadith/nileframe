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

const ADMIN_INFO_PAGES = [{
  title: 'Insights',
  path: PATH_ADMIN_INSIGHTS,
}, {
  title: 'Workers',
  path: PATH_ADMIN_WORKERS,
}, {
  title: 'Users',
  path: PATH_ADMIN_USERS,
}, {
  title: 'Settings',
  path: PATH_ADMIN_SETTINGS,
}];

export default function AdminInfoNav() {
  const pathname = usePathname();
  const { canManageConfiguration, canManageUsers, insightsIndicatorStatus } = useAppState();

  const pages = ADMIN_INFO_PAGES.filter(({ path }) =>
    (path !== PATH_ADMIN_SETTINGS || canManageConfiguration) &&
    (path !== PATH_ADMIN_USERS || canManageUsers));

  return (
    <nav aria-label="Administration" className="flex min-w-0">
        <div className="flex min-w-0 items-center gap-5 sm:gap-6">
          {pages
            .map(({ title, path }) =>
              <LinkWithLoaderBackground
                key={path}
                href={path}
                className={clsx(
                  'relative inline-flex h-8 min-w-0 items-center whitespace-nowrap py-1 text-xs transition-colors after:absolute after:inset-x-0 after:bottom-1 after:h-px sm:text-sm',
                  checkPathPrefix(pathname, path)
                    ? 'text-main after:bg-current'
                    : 'text-medium hover:text-main',
                )}
                aria-current={checkPathPrefix(pathname, path) ? 'page' : undefined}
              >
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
