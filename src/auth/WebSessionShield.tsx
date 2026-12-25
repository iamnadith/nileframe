'use client';

import { useLayoutEffect } from 'react';

let concealEpoch = 0;
export const webSessionConcealEpoch = () => concealEpoch;
export function concealWebSessionDocument() {
  concealEpoch++;
  document.documentElement.dataset.webSessionConcealed = 'true';
}
export function revealWebSessionDocument() {
  if (document.documentElement.dataset.webSessionExpired !== 'true') {
    delete document.documentElement.dataset.webSessionConcealed;
  }
}

export default function WebSessionShield({ privateContent }: { privateContent: boolean }) {
  useLayoutEffect(() => {
    if (document.documentElement.dataset.desktop === 'true') return;
    if (!privateContent) { revealWebSessionDocument(); return; }
    const hide = () => { if (document.hidden) concealWebSessionDocument(); };
    const freeze = () => concealWebSessionDocument();
    hide();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', freeze);
    document.addEventListener('freeze', freeze);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', freeze);
      document.removeEventListener('freeze', freeze);
    };
  }, [privateContent]);
  return <div data-web-session-shield role="status" className="bg-white text-neutral-950 dark:bg-black dark:text-neutral-50">
    <div className="flex max-w-xs flex-col items-center gap-3 px-6 text-center">
      <p className="text-xs text-neutral-500">Private session</p>
      <p className="text-lg font-medium">Sign in to continue</p>
      <p className="text-sm text-neutral-500">Your private content is hidden.</p>
      <button type="button" onClick={() => window.location.replace('/sign-in')}
        className="mt-1 rounded-lg bg-neutral-950 px-4 py-2 text-sm text-white dark:bg-white dark:text-black">Open sign-in</button>
    </div>
  </div>;
}
