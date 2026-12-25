// Only deliberately opened full players opt in. Automatic previews must never
// keep an unattended web session alive.
export const WEB_SESSION_PLAYER_ATTRIBUTE = 'data-web-session-player';
const PLAYER_SELECTOR = `video[${WEB_SESSION_PLAYER_ATTRIBUTE}]:not([data-media-preview-player])`;
const SAMPLE_INTERVAL_MS = 1000;
type Sample = { time: number; at: number; source: string };
type NativeVideo = HTMLVideoElement & {
  webkitDisplayingFullscreen?: boolean;
  webkitPresentationMode?: string;
};

export function observeWebSessionPlayback(activity: () => void) {
  let disposed = false;
  let samples = new WeakMap<HTMLVideoElement, Sample>();
  let nativeFullscreen = new WeakSet<HTMLVideoElement>();
  const reset = () => { samples = new WeakMap(); };
  const isPlayer = (target: EventTarget | null): target is HTMLVideoElement =>
    target instanceof HTMLVideoElement && target.matches(PLAYER_SELECTOR);
  const isVisible = (video: NativeVideo) => {
    // iOS native fullscreen can leave the inline box outside the viewport.
    // A hidden page still cannot renew, even with a stale fullscreen flag.
    if (document.hidden || !video.isConnected) return false;
    if (video.webkitDisplayingFullscreen || video.webkitPresentationMode === 'fullscreen' ||
      nativeFullscreen.has(video) || document.fullscreenElement?.contains(video)) return true;
    if (video.webkitPresentationMode === 'picture-in-picture') return false;
    const rect = video.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.right <= 0 ||
      rect.top >= window.innerHeight || rect.left >= window.innerWidth) return false;
    const style = getComputedStyle(video);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  };
  const sampleVideo = (video: HTMLVideoElement) => {
    if (!isVisible(video) || video.paused || video.ended || video.seeking || video.error ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.playbackRate <= 0 ||
      !Number.isFinite(video.currentTime)) {
      samples.delete(video);
      return;
    }
    const at = Date.now();
    const source = video.currentSrc || video.src;
    const previous = samples.get(video);
    if (previous && previous.source === source && at - previous.at < SAMPLE_INTERVAL_MS) return;
    samples.set(video, { time: video.currentTime, at, source });
    if (!previous || previous.source !== source) return;
    const advanced = video.currentTime - previous.time;
    // A seek is not continuous playback, including a missed seeking event.
    const possibleAdvance = Math.max(2, (at - previous.at) / 1000 * Math.max(1, video.playbackRate) * 1.5 + 0.5);
    if (advanced > 0 && advanced <= possibleAdvance) activity();
  };
  const sample = () => {
    if (disposed) return;
    if (document.hidden) { reset(); return; }
    document.querySelectorAll<HTMLVideoElement>(PLAYER_SELECTOR).forEach(sampleVideo);
  };
  const progress = (event: Event) => {
    if (event.isTrusted && isPlayer(event.target)) sampleVideo(event.target);
  };
  const clear = (event: Event) => {
    if (isPlayer(event.target)) samples.delete(event.target);
  };
  const beginFullscreen = (event: Event) => {
    if (!event.isTrusted || !isPlayer(event.target)) return;
    nativeFullscreen.add(event.target);
    sampleVideo(event.target);
  };
  const endFullscreen = (event: Event) => {
    if (!isPlayer(event.target)) return;
    nativeFullscreen.delete(event.target);
    samples.delete(event.target);
  };
  const visibility = () => { if (document.hidden) reset(); };
  const stopEvents = ['pause', 'ended', 'emptied', 'loadstart', 'error', 'seeking'] as const;
  document.addEventListener('timeupdate', progress, true);
  stopEvents.forEach(event => document.addEventListener(event, clear, true));
  document.addEventListener('webkitbeginfullscreen', beginFullscreen, true);
  document.addEventListener('webkitendfullscreen', endFullscreen, true);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', reset);
  document.addEventListener('freeze', reset);
  sample();
  return {
    sample,
    reset,
    dispose: () => {
      disposed = true;
      reset(); nativeFullscreen = new WeakSet();
      document.removeEventListener('timeupdate', progress, true);
      stopEvents.forEach(event => document.removeEventListener(event, clear, true));
      document.removeEventListener('webkitbeginfullscreen', beginFullscreen, true);
      document.removeEventListener('webkitendfullscreen', endFullscreen, true);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', reset);
      document.removeEventListener('freeze', reset);
    },
  };
}
