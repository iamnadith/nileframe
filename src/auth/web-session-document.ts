'use client';

import { concealWebSessionDocument } from './WebSessionShield';
import { VideoPlaybackManager } from '@/utility/VideoPlaybackManager';
import { webVideoElements } from '@/media/web-media-lifecycle';

// Discard stale/unverified content without a cookie-clearing request. The fresh
// document authorizes the current cookie (or redirects to sign-in); a late
// sign-out response could otherwise clear a subsequent sign-in in another tab.
export function leaveExpiredWebSession(destination: string) {
  if (document.documentElement.dataset.webSessionExpired === 'true') return;
  const reloadCurrentEntry = destination === window.location.href;
  document.documentElement.style.visibility = 'hidden';
  document.documentElement.dataset.webSessionExpired = 'true';
  concealWebSessionDocument();
  // Native iPhone playback is outside the page's normal paint tree.
  webVideoElements().forEach(video => {
    try { video.pause(); } catch {}
    try { (video as HTMLVideoElement & { webkitExitFullscreen?: () => void }).webkitExitFullscreen?.(); } catch {}
    const native = video as HTMLVideoElement & {
      webkitPresentationMode?: string;
      webkitSetPresentationMode?: (mode: string) => void;
    };
    try {
      if (native.webkitPresentationMode === 'picture-in-picture') native.webkitSetPresentationMode?.('inline');
    } catch {}
  });
  void VideoPlaybackManager.exitPiP({ resumeSource: false });
  try { document.exitFullscreen?.()?.catch(() => undefined); } catch {}
  // Reload also works for hash URLs. On BFCache return, use the entry the
  // browser selected, rather than overwriting it with the old expired URL.
  const leave = () => reloadCurrentEntry
    ? window.location.reload() : window.location.replace(destination);
  // An expired document can return from BFCache without React mounting again.
  // Keep it concealed and replace it again before it becomes interactive.
  window.addEventListener('pageshow', leave);
  leave();
}
