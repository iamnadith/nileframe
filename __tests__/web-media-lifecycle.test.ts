import { isVideoPictureInPicture, observeWebMediaLifecycle } from '@/media/web-media-lifecycle';

function video() {
  const element = document.createElement('video');
  Object.defineProperty(element, 'paused', { configurable: true, writable: true, value: false });
  element.pause = jest.fn(() => Object.defineProperty(element, 'paused', { value: true }));
  document.body.append(element);
  return element;
}
beforeEach(() => { delete document.documentElement.dataset.webSessionExpired; });
afterEach(() => {
  document.body.replaceChildren();
  Reflect.deleteProperty(document, 'pictureInPictureElement');
  Reflect.deleteProperty(window, 'documentPictureInPicture');
});

it('pauses normal and preview players and blocks late background restart attempts', () => {
  const main = video(), preview = video(); preview.dataset.mediaPreviewPlayer = 'true';
  const watcher = observeWebMediaLifecycle(() => true, () => false);
  watcher.pause();
  expect(main.pause).toHaveBeenCalledTimes(1);
  expect(preview.pause).toHaveBeenCalledTimes(1);
  Object.defineProperty(main, 'paused', { value: false });
  main.dispatchEvent(new Event('play'));
  expect(main.pause).toHaveBeenCalledTimes(2);
  watcher.dispose();
  Object.defineProperty(main, 'paused', { value: false });
  main.dispatchEvent(new Event('play'));
  expect(main.pause).toHaveBeenCalledTimes(2);
});

it('preserves fullscreen control focus changes but pauses fullscreen when the page becomes hidden', () => {
  const main = video();
  Object.defineProperty(main, 'webkitDisplayingFullscreen', { value: true });
  let preserve = true;
  const watcher = observeWebMediaLifecycle(() => true, () => preserve);
  watcher.pause(); expect(main.pause).not.toHaveBeenCalled();
  preserve = false; watcher.pause(); expect(main.pause).toHaveBeenCalledTimes(1);
  watcher.dispose();
});

it.each(['standard', 'webkit'])('preserves explicit %s PiP and pauses when it exits behind the page', type => {
  const main = video();
  if (type === 'standard') Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, value: main });
  else Object.defineProperty(main, 'webkitPresentationMode', { configurable: true, value: 'picture-in-picture' });
  const watcher = observeWebMediaLifecycle(() => true, () => false);
  watcher.pause(); expect(main.pause).not.toHaveBeenCalled();
  Reflect.deleteProperty(document, 'pictureInPictureElement');
  if (type === 'webkit') Object.defineProperty(main, 'webkitPresentationMode', { value: 'inline' });
  main.dispatchEvent(new Event(type === 'standard' ? 'leavepictureinpicture' : 'webkitpresentationmodechanged'));
  expect(main.pause).toHaveBeenCalledTimes(1); watcher.dispose();
});

it('preserves the active Document PiP video while pausing its source in the background page', () => {
  const source = video(), frame = document.createElement('iframe'); document.body.append(frame);
  const pipWindow = frame.contentWindow!;
  const pipVideo = pipWindow.document.createElement('video'); pipWindow.document.body.append(pipVideo);
  pipVideo.pause = jest.fn();
  Object.defineProperty(pipVideo, 'paused', { value: false });
  Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, value: { window: pipWindow } });
  expect(isVideoPictureInPicture(pipVideo)).toBe(true);
  const watcher = observeWebMediaLifecycle(() => true, () => false);
  watcher.pause();
  expect(source.pause).toHaveBeenCalledTimes(1);
  expect(pipVideo.pause).not.toHaveBeenCalled();
  document.documentElement.dataset.webSessionExpired = 'true';
  watcher.pause(); expect(pipVideo.pause).toHaveBeenCalledTimes(1);
  watcher.dispose();
});

it('always stops PiP on expiry even if the page otherwise permits background media', () => {
  const main = video();
  Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, value: main });
  const watcher = observeWebMediaLifecycle(() => false, () => true);
  document.documentElement.dataset.webSessionExpired = 'true';
  main.dispatchEvent(new Event('playing'));
  expect(main.pause).toHaveBeenCalledTimes(1); watcher.dispose();
});
