'use client';

import { useGroups } from '@/groups/GroupProvider';


import Note from '@/components/Note';
import AppGrid from '@/components/AppGrid';
import {
  PATH_ADMIN_ALBUMS,
  PATH_ADMIN_CATEGORIES,
  PATH_ADMIN_MEDIA,
  PATH_ADMIN_MEDIA_UPDATES,
  PATH_ADMIN_PROCESSING,

  PATH_ADMIN_TAGS,
  PATH_ADMIN_UPLOADS,
  checkPathPrefix,
  getCanonicalAdminMediaPath,
  isPathTopLevelAdmin,
} from '@/app/path';
import { useAppState } from '@/app/AppState';
import { clsx } from 'clsx/lite';
import { differenceInMinutes } from 'date-fns';
import { usePathname } from 'next/navigation';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { FaRegClock } from 'react-icons/fa';
import LinkWithLoaderBackground from '@/components/LinkWithLoaderBackground';
import MaskedScroll from '@/components/MaskedScroll';
import { useAppText } from '@/i18n/state/client';

// Updates from past 5 minutes considered recent
const areTimesRecent = (dates: Date[]) => dates
  .some(date => differenceInMinutes(new Date(), date) < 5);
const ACTIVE_ADMIN_REFRESH_INTERVAL_MS = 30_000;
const IDLE_ADMIN_REFRESH_INTERVAL_MS = 180_000;

export default function AdminNavClient({
  items,
  mostRecentMediaUpdateTime,
}: {
  items: {
    label: string,
    href: string,
    count?: number,
  }[]
  mostRecentMediaUpdateTime?: Date
}) {
  const pathname = getCanonicalAdminMediaPath(usePathname());
  const appText = useAppText();
  const {
    adminUpdateTimes = [],
    startUpload,
    photosCountTotal,
    mediaCounts,
    albumsCount,
    categoriesCount,
    tagsCount,

    refreshAdminData,
    setShouldLoadAdminData,
    uploadState: {
      clientUploads,
    },
  } = useAppState();

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setShouldLoadAdminData?.(true),
      250,
    );
    return () => window.clearTimeout(timeout);
  }, [setShouldLoadAdminData]);

  const updateTimes = useMemo(() =>
    (mostRecentMediaUpdateTime ? [mostRecentMediaUpdateTime] : [])
      .concat(adminUpdateTimes)
  , [mostRecentMediaUpdateTime, adminUpdateTimes]);

  const [hasRecentUpdates, setHasRecentUpdates] =
    useState(areTimesRecent(updateTimes));

  useEffect(() => {
    // Check every 1 second if update times are recent
    const interval = setInterval(() =>
      setHasRecentUpdates(areTimesRecent(updateTimes))
    , 1_000);
    return () => clearInterval(interval);
  }, [updateTimes]);

  const shouldShowBanner =
    hasRecentUpdates &&
    isPathTopLevelAdmin(pathname) &&
    pathname !== PATH_ADMIN_MEDIA_UPDATES;
  const activeUploadCountFromClient = useMemo(() => {
    const uploadKeys = new Set<string>();
    clientUploads
      .filter(upload =>
        upload.status === 'queued' ||
        upload.status === 'uploading')
      .forEach(upload => uploadKeys.add(upload.id));
    return uploadKeys.size;
  }, [clientUploads]);
  const hasLiveAdminWork = hasRecentUpdates ||
    activeUploadCountFromClient > 0;

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      void refreshAdminData?.();
    };

    const interval = window.setInterval(
      refresh,
      hasLiveAdminWork
        ? ACTIVE_ADMIN_REFRESH_INTERVAL_MS
        : IDLE_ADMIN_REFRESH_INTERVAL_MS,
    );
    return () => window.clearInterval(interval);
  }, [hasLiveAdminWork, refreshAdminData]);

  const { label: groupLabel } = useGroups();
  const navItems = useMemo(() => {
    const processingCount = items.find(item =>
      item.href === PATH_ADMIN_PROCESSING)?.count;
    const liveCountsByHref = new Map<string, number | undefined>([
      [PATH_ADMIN_MEDIA, photosCountTotal ?? mediaCounts?.total],
      [PATH_ADMIN_UPLOADS, activeUploadCountFromClient],
      [PATH_ADMIN_PROCESSING, processingCount],
      [PATH_ADMIN_ALBUMS, albumsCount],
      [PATH_ADMIN_CATEGORIES, categoriesCount],
      [PATH_ADMIN_TAGS, tagsCount],
    ]);
    const itemsWithLiveCounts = items
      .map(item => ({
        ...item,
        label: groupLabel(item.href.split('/')[2], item.label),
        count: liveCountsByHref.get(item.href) ?? item.count,
      }));
    const hasUploadsLink = itemsWithLiveCounts.some(({ href }) =>
      href === PATH_ADMIN_UPLOADS);
    if (
      hasUploadsLink ||
      (
        activeUploadCountFromClient === 0 &&
        !checkPathPrefix(pathname, PATH_ADMIN_UPLOADS)
      )
    ) {
      return itemsWithLiveCounts;
    }
    const uploadsItem = {
      label: appText.admin.uploadPlural,
      href: PATH_ADMIN_UPLOADS,
      count: activeUploadCountFromClient,
    };
    return [
      ...itemsWithLiveCounts.slice(0, 1),
      uploadsItem,
      ...itemsWithLiveCounts.slice(1),
    ];
  }, [
    groupLabel,
    activeUploadCountFromClient,
    albumsCount,
    categoriesCount,
    appText.admin.uploadPlural,
    items,
    mediaCounts?.total,
    pathname,
    photosCountTotal,
    tagsCount,
  ]);

  const viewportRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const revealSelection = () => {
      const active = viewport.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active) return;
      const bounds = viewport.getBoundingClientRect();
      const target = active.getBoundingClientRect();
      if (target.left < bounds.left + 12) {
        viewport.scrollLeft += target.left - bounds.left - 12;
      } else if (target.right > bounds.right - 12) {
        viewport.scrollLeft += target.right - bounds.right + 12;
      }
    };
    revealSelection();
    const observer = typeof ResizeObserver === 'undefined'
      ? undefined : new ResizeObserver(revealSelection);
    observer?.observe(viewport);
    return () => observer?.disconnect();
  }, [pathname]);

  return (
    <AppGrid data-admin-media-navigation
      contentMain={
        <div className="space-y-4">
          <div className="admin-header-continuation navigation-glass -mx-3 w-[calc(100%+1.5rem)] px-1 pb-1 lg:-mx-6 lg:w-[calc(100%+3rem)]">
          <nav aria-label="Media administration" className="admin-navigation flex min-w-0 items-center rounded-md">
            <MaskedScroll
              ref={viewportRef}
              data-admin-media-scroll
              className="h-7 min-w-0 flex-1 overscroll-x-contain [&::-webkit-scrollbar]:hidden"
              hideScrollbar
              fadeSize={12}
              direction="horizontal"
            >
              <div className="flex min-w-max items-center">
                {navItems.map(({ label, href, count }) =>
                  <LinkWithLoaderBackground
                    key={href}
                    href={href}
                    className="navigation-item relative inline-flex h-7 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-0 px-2 py-1 text-xs transition-colors sm:px-3 sm:text-sm"
                    aria-current={checkPathPrefix(pathname, href) ? 'page' : undefined}
                    prefetch={false}
                  >
                    <span>{label}</span>
                    {count !== undefined && count > 0 &&
                      <span>({count})</span>}
                  </LinkWithLoaderBackground>)}
              </div>
            </MaskedScroll>
            <button
              type="button"
              onClick={() => {
                void startUpload?.();
              }}
              aria-label="Upload media"
              title="Upload media"
              className="relative inline-flex size-7! min-h-0 shrink-0 items-center justify-center rounded-[4px] border-0 bg-transparent p-0 text-main shadow-none transition-colors hover:bg-dim focus-visible:bg-dim"
            >
              <span
                aria-hidden="true"
                className={clsx(
                  'absolute left-1/2 top-1/2 block h-[2px] w-2.5',
                  '-translate-x-1/2 -translate-y-1/2 rounded-full',
                  'bg-current',
                )}
              />
              <span
                aria-hidden="true"
                className={clsx(
                  'absolute left-1/2 top-1/2 block h-2.5 w-[2px]',
                  '-translate-x-1/2 -translate-y-1/2 rounded-full',
                  'bg-current',
                )}
              />
            </button>

          </nav>
          </div>
          {shouldShowBanner &&
            <Note icon={<FaRegClock className="shrink-0" />}>
              Media updates detected - they may take several minutes to show up
              for visitors
            </Note>}
        </div>
      }
    />
  );
}
