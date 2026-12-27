export const WEB_MEDIA_FOREGROUND_READY = 'media-panel:web-media-foreground-ready';
export const WEB_MEDIA_BACKGROUND = 'media-panel:web-media-background';
export const isWebMediaSuppressed = () => document.hidden ||
  document.documentElement.dataset.tabAway === 'true' ||
  document.documentElement.dataset.webMediaBackgrounded === 'true' ||
  document.documentElement.dataset.webSessionConcealed === 'true' ||
  document.documentElement.dataset.webSessionExpired === 'true';

type PresentedVideo = HTMLVideoElement & {
  webkitDisplayingFullscreen?: boolean;
  webkitPresentationMode?: string;
};

export function documentPictureInPictureWindow(): Window | undefined {
  try {
    const pip = (window as Window & {
      documentPictureInPicture?: { window?: Window }
    }).documentPictureInPicture?.window;
    return pip && !pip.closed ? pip : undefined;
  } catch { return undefined; }
}

export function webVideoElements(): HTMLVideoElement[] {
  const videos = [...(document.querySelectorAll?.<HTMLVideoElement>('video') ?? [])];
  try {
    documentPictureInPictureWindow()?.document.querySelectorAll('video')
      .forEach(video => videos.push(video));
  } catch { /* A closed PiP window is no longer an active player. */ }
  return [...new Set(videos)];
}

export function isVideoPictureInPicture(video: PresentedVideo): boolean {
  return video.ownerDocument?.pictureInPictureElement === video ||
    video.webkitPresentationMode === 'picture-in-picture' ||
    Boolean(video.ownerDocument?.defaultView &&
      documentPictureInPictureWindow() === video.ownerDocument.defaultView);
}

export function isVideoFullscreen(video: PresentedVideo): boolean {
  return Boolean(video.webkitDisplayingFullscreen ||
    video.webkitPresentationMode === 'fullscreen' ||
    video.ownerDocument?.fullscreenElement?.contains(video));
}

export function observeWebMediaLifecycle(backgrounded: () => boolean,
  preserveNativeFullscreen: () => boolean) {
  const guard = (video: HTMLVideoElement) => {
    const expired = document.documentElement.dataset.webSessionExpired === 'true';
    if (!expired && (!backgrounded() || isVideoPictureInPicture(video) ||
      preserveNativeFullscreen() && isVideoFullscreen(video))) return;
    try { if (!video.paused) video.pause(); } catch {}
  };
  const pause = () => webVideoElements().forEach(guard);
  const event = (value: Event) => {
    if (value.target instanceof HTMLVideoElement) guard(value.target);
  };
  // Stop late play()/recovery attempts as well as already playing videos.
  const events = ['play', 'playing', 'leavepictureinpicture', 'webkitpresentationmodechanged'];
  events.forEach(name => document.addEventListener(name, event, true));
  return { pause, dispose: () => events.forEach(name => document.removeEventListener(name, event, true)) };
}
