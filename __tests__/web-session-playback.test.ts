import { observeWebSessionPlayback } from '@/auth/web-session-playback';

const baseline = Date.parse('2026-01-01T00:00:00Z');
beforeEach(() => {
  jest.useFakeTimers(); jest.setSystemTime(baseline);
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
});
afterEach(() => { document.body.replaceChildren(); jest.useRealTimers(); });
function player() {
  const video = document.createElement('video'); video.dataset.webSessionPlayer = 'true'; video.src = '/test.mp4';
  Object.defineProperties(video, {
    paused: { configurable: true, writable: true, value: false },
    readyState: { configurable: true, writable: true, value: 3 },
    currentTime: { configurable: true, writable: true, value: 0 },
    seeking: { configurable: true, writable: true, value: false },
    ended: { configurable: true, writable: true, value: false },
  });
  video.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 200, right: 200, width: 200, height: 200 } as DOMRect);
  document.body.append(video); return video;
}
function tick(video: HTMLVideoElement, watcher: ReturnType<typeof observeWebSessionPlayback>, delta = 1) {
  jest.advanceTimersByTime(1000); video.currentTime += delta; watcher.sample();
}
it('requires actual clock progress, never just a playing/fullscreen/synthetic event', () => {
  const video = player(), activity = jest.fn(), watcher = observeWebSessionPlayback(activity);
  for (const type of ['play', 'playing', 'timeupdate', 'webkitbeginfullscreen']) video.dispatchEvent(new Event(type));
  tick(video, watcher, 0); expect(activity).not.toHaveBeenCalled();
  tick(video, watcher); expect(activity).toHaveBeenCalledTimes(1);
  watcher.dispose(); tick(video, watcher); expect(activity).toHaveBeenCalledTimes(1);
});
it.each(['webkitDisplayingFullscreen', 'webkitPresentationMode', 'document'])('recognizes %s fullscreen when the inline box is offscreen', type => {
  const video = player(); video.getBoundingClientRect = () => ({ top: -1000, bottom: -800, left: 0, right: 200, width: 200, height: 200 } as DOMRect);
  const previous = Object.getOwnPropertyDescriptor(document, 'fullscreenElement');
  if (type === 'document') Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: video });
  else Object.defineProperty(video, type, { value: type === 'webkitDisplayingFullscreen' ? true : 'fullscreen' });
  const activity = jest.fn(), watcher = observeWebSessionPlayback(activity);
  tick(video, watcher); expect(activity).toHaveBeenCalledTimes(1); watcher.dispose();
  if (type === 'document') {
    if (previous) Object.defineProperty(document, 'fullscreenElement', previous);
    else Reflect.deleteProperty(document, 'fullscreenElement');
  }
});
it.each(['paused', 'ended', 'seeking', 'hidden', 'offscreen', 'removed', 'preview', 'invisible', 'buffering'])('ignores %s players', kind => {
  const video = player();
  if (['paused', 'ended', 'seeking'].includes(kind)) Object.defineProperty(video, kind, { value: true });
  if (kind === 'hidden') Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  if (kind === 'offscreen') video.getBoundingClientRect = () => ({ top: 5000, bottom: 5200, left: 0, right: 200, width: 200, height: 200 } as DOMRect);
  if (kind === 'removed') video.remove();
  if (kind === 'preview') { delete video.dataset.webSessionPlayer; video.dataset.mediaPreviewPlayer = 'true'; }
  if (kind === 'invisible') video.style.visibility = 'hidden';
  if (kind === 'buffering') Object.defineProperty(video, 'readyState', { value: 1 });
  const activity = jest.fn(), watcher = observeWebSessionPlayback(activity);
  tick(video, watcher); expect(activity).not.toHaveBeenCalled(); watcher.dispose();
});

it.each(['standard', 'webkit'])('credits advancing %s PiP while hidden, but not paused or frozen PiP', type => {
  const video = player();
  if (type === 'standard') Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, value: video });
  else Object.defineProperty(video, 'webkitPresentationMode', { configurable: true, value: 'picture-in-picture' });
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  const activity = jest.fn(), watcher = observeWebSessionPlayback(activity);
  tick(video, watcher); expect(activity).toHaveBeenCalledWith(true);
  activity.mockClear(); tick(video, watcher, 0); expect(activity).not.toHaveBeenCalled();
  Object.defineProperty(video, 'paused', { value: true });
  tick(video, watcher); expect(activity).not.toHaveBeenCalled();
  watcher.dispose();
  Reflect.deleteProperty(document, 'pictureInPictureElement');
});

it('samples the actual Document PiP clone rather than the paused source in the background page', () => {
  const source = player(); Object.defineProperty(source, 'paused', { value: true });
  const frame = document.createElement('iframe'); document.body.append(frame);
  const pipWindow = frame.contentWindow!, clone = pipWindow.document.createElement('video');
  clone.dataset.webSessionPlayer = 'true'; clone.src = '/test.mp4';
  pipWindow.document.body.append(clone);
  Object.defineProperties(clone, { paused: { value: false }, readyState: { value: 3 },
    currentTime: { configurable: true, writable: true, value: 0 } });
  Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, value: { window: pipWindow } });
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  const activity = jest.fn(), watcher = observeWebSessionPlayback(activity);
  tick(clone, watcher); expect(activity).toHaveBeenCalledTimes(1);
  expect(activity).toHaveBeenCalledWith(true);
  watcher.dispose(); Reflect.deleteProperty(window, 'documentPictureInPicture');
});
it('rejects source switches and seek jumps instead of mistaking them for ongoing playback', () => {
  const video = player(), activity = jest.fn(), watcher = observeWebSessionPlayback(activity);
  tick(video, watcher, 100); expect(activity).not.toHaveBeenCalled();
  video.src = '/different.mp4'; tick(video, watcher); expect(activity).not.toHaveBeenCalled();
  tick(video, watcher); expect(activity).toHaveBeenCalledTimes(1); watcher.dispose();
});
it('does not credit hidden playback on returning to the tab, even with stale native fullscreen state', () => {
  const video = player(); Object.defineProperty(video, 'webkitDisplayingFullscreen', { value: true });
  const activity = jest.fn(), watcher = observeWebSessionPlayback(activity);
  Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange'));
  tick(video, watcher, 30); expect(activity).not.toHaveBeenCalled();
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  watcher.sample(); expect(activity).not.toHaveBeenCalled();
  tick(video, watcher); expect(activity).toHaveBeenCalledTimes(1); watcher.dispose();
});
