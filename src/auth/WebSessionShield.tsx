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
  return <div data-web-session-shield aria-hidden="true"
    className="bg-white dark:bg-black" />;
}
