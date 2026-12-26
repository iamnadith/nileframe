'use client';

import { useLayoutEffect } from 'react';
import { observeWebMediaLifecycle, WEB_MEDIA_BACKGROUND, WEB_MEDIA_FOREGROUND_READY } from '@/media/web-media-lifecycle';

let concealEpoch = 0;
let windowBlurred = false;
let pageSuspended = false;
export const webSessionConcealEpoch = () => concealEpoch;
export const isWebSessionForeground = () =>
  !document.hidden && !windowBlurred && !pageSuspended;
export function concealWebSessionDocument() {
  concealEpoch++;
  document.documentElement.dataset.webSessionConcealed = 'true';
}
export function revealWebSessionDocument() {
  if (document.documentElement.dataset.webSessionExpired !== 'true') {
    const concealed = document.documentElement.dataset.webSessionConcealed === 'true' ||
      document.documentElement.dataset.webMediaBackgrounded === 'true';
    delete document.documentElement.dataset.webSessionConcealed;
    delete document.documentElement.dataset.webMediaBackgrounded;
    if (concealed) window.dispatchEvent(new Event(WEB_MEDIA_FOREGROUND_READY));
  }
}

export default function WebSessionShield({ privateContent }: { privateContent: boolean }) {
  useLayoutEffect(() => {
    if (document.documentElement.dataset.desktop === 'true') return;
    windowBlurred = false;
    pageSuspended = false;
    if (!privateContent) revealWebSessionDocument();
    windowBlurred = !document.hasFocus();
    const media = observeWebMediaLifecycle(
      () => !isWebSessionForeground() || document.documentElement.dataset.webSessionConcealed === 'true',
      () => !document.hidden && !pageSuspended,
    );
    const conceal = () => {
      document.documentElement.dataset.webMediaBackgrounded = 'true';
      if (privateContent) concealWebSessionDocument();
      window.dispatchEvent(new Event(WEB_MEDIA_BACKGROUND));
      media.pause();
    };
    const revealPublic = () => {
      if (!privateContent && isWebSessionForeground()) revealWebSessionDocument();
    };
    const visibility = () => {
      if (document.hidden) conceal();
      else { windowBlurred = !document.hasFocus(); revealPublic(); }
    };
    const blur = (event: Event) => {
      // Input focus moving between controls is not a page focus loss.
      if (event.target !== window) return;
      windowBlurred = true;
      conceal();
    };
    const focus = (event: Event) => {
      if (event.target === window) { windowBlurred = false; revealPublic(); }
    };
    const suspend = () => {
      pageSuspended = true;
      conceal();
    };
    const resume = () => {
      pageSuspended = false;
      windowBlurred = !document.hasFocus();
      revealPublic();
    };
    if (!isWebSessionForeground()) conceal();
    // Capture before React/browser return listeners can start session checks.
    window.addEventListener('blur', blur, true);
    window.addEventListener('focus', focus, true);
    document.addEventListener('visibilitychange', visibility, true);
    window.addEventListener('pagehide', suspend, true);
    document.addEventListener('freeze', suspend, true);
    window.addEventListener('pageshow', resume, true);
    document.addEventListener('resume', resume, true);
    return () => {
      media.dispose();
      window.removeEventListener('blur', blur, true);
      window.removeEventListener('focus', focus, true);
      document.removeEventListener('visibilitychange', visibility, true);
      window.removeEventListener('pagehide', suspend, true);
      document.removeEventListener('freeze', suspend, true);
      window.removeEventListener('pageshow', resume, true);
      document.removeEventListener('resume', resume, true);
    };
  }, [privateContent]);
  return null;
}
