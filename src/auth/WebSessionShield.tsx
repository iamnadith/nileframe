'use client';

import { useLayoutEffect } from 'react';
import { observeWebMediaLifecycle, WEB_MEDIA_BACKGROUND, WEB_MEDIA_FOREGROUND_READY } from '@/media/web-media-lifecycle';
import { isWebUserActivity } from './web-session-policy';
import { WEB_SESSION_RESUME_REQUESTED } from './web-session-events';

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
    const concealed = document.documentElement.dataset.tabAway === 'true' ||
      document.documentElement.dataset.webSessionConcealed === 'true' ||
      document.documentElement.dataset.webMediaBackgrounded === 'true';
    delete document.documentElement.dataset.tabAway;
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
    if (!privateContent && !document.hidden) revealWebSessionDocument();
    const media = observeWebMediaLifecycle(
      () => !isWebSessionForeground() || document.documentElement.dataset.tabAway === 'true' ||
        document.documentElement.dataset.webSessionConcealed === 'true',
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
    const activate = () => {
      if (document.hidden) return;
      // A real return can omit focus/pageshow/resume, and hasFocus() can still
      // be false on a visible freshly loaded page. Do not make it a render gate.
      windowBlurred = false;
      pageSuspended = false;
      revealPublic();
    };
    const visibility = () => {
      if (document.hidden) conceal();
      else activate();
    };
    const blur = (event: Event) => {
      // Input focus moving between controls is not a page focus loss.
      if (event.target !== window) return;
      windowBlurred = true;
      conceal();
    };
    const focus = (event: Event) => {
      if (event.target === window) activate();
    };
    const suspend = () => {
      pageSuspended = true;
      conceal();
    };
    const resume = (event?: Event) => {
      if (event?.type === 'pageshow' && (event as PageTransitionEvent).persisted === false) return;
      activate();
    };
    const interact = (event: Event) => {
      if (document.hidden || !isWebUserActivity(event)) return;
      if (isWebSessionForeground() && document.documentElement.dataset.webSessionConcealed !== 'true' &&
        document.documentElement.dataset.webMediaBackgrounded !== 'true') return;
      activate();
      window.dispatchEvent(new Event(WEB_SESSION_RESUME_REQUESTED));
    };
    if (!isWebSessionForeground() || document.documentElement.dataset.tabAway === 'true') conceal();
    // Capture before React/browser return listeners can start session checks.
    window.addEventListener('blur', blur, true);
    window.addEventListener('focus', focus, true);
    document.addEventListener('visibilitychange', visibility, true);
    window.addEventListener('pagehide', suspend, true);
    document.addEventListener('freeze', suspend, true);
    window.addEventListener('pageshow', resume, true);
    document.addEventListener('resume', resume, true);
    const inputEvents = ['pointerdown', 'touchstart', 'keydown', 'wheel'];
    inputEvents.forEach(event => window.addEventListener(event, interact, { capture: true, passive: true }));
    return () => {
      media.dispose();
      window.removeEventListener('blur', blur, true);
      window.removeEventListener('focus', focus, true);
      document.removeEventListener('visibilitychange', visibility, true);
      window.removeEventListener('pagehide', suspend, true);
      document.removeEventListener('freeze', suspend, true);
      window.removeEventListener('pageshow', resume, true);
      document.removeEventListener('resume', resume, true);
      inputEvents.forEach(event => window.removeEventListener(event, interact, true));
    };
  }, [privateContent]);
  return null;
}
