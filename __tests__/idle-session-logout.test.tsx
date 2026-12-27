import { act, fireEvent, render } from '@testing-library/react';
import IdleSessionLogout from '@/auth/IdleSessionLogout';
import { leaveExpiredWebSession } from '@/auth/web-session-document';
import * as policy from '@/auth/web-session-policy';
jest.mock('../src/auth/web-session-policy', () => ({ ...jest.requireActual('../src/auth/web-session-policy'),
  isWebUserActivity: jest.fn((event: Event) => event.isTrusted),
}));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({ isUserSignedIn: true, userId: 'alice' }) }));
jest.mock('../src/app/path', () => ({ PATH_SIGN_IN: '/sign-in', isPathProtected: () => false }));
jest.mock('next/navigation', () => ({ usePathname: () => '/full' }));
jest.mock('../src/auth/web-session-document', () => ({ leaveExpiredWebSession: jest.fn() }));
const base = Date.parse('2026-01-01T00:00:00Z');
const id = '00000000-0000-4000-8000-000000000001';
let lastActivity: number, expires: number, minutes: number, desktop: boolean;
let fetchMock: jest.SpyInstance;
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const state = () => ({ id, createdAt: base, lastActivityAt: lastActivity,
  expiresAt: expires, idleTimeoutMinutes: minutes, serverNow: Date.now() });
const postCount = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').length;
beforeEach(() => {
  jest.useFakeTimers(); jest.setSystemTime(base); localStorage.clear();
  lastActivity = base; expires = base+3*86400_000; minutes=15; desktop=false;
  jest.mocked(policy.isWebUserActivity).mockImplementation(event => event.isTrusted);
  Object.defineProperty(document,'hidden',{ configurable:true,value:false });
  jest.spyOn(document, 'hasFocus').mockReturnValue(true);
  jest.mocked(leaveExpiredWebSession).mockReset();
  delete document.documentElement.dataset.webSessionConcealed;
  delete document.documentElement.dataset.webSessionExpired;
  delete document.documentElement.dataset.webMediaBackgrounded;
  delete document.documentElement.dataset.desktop;
  fetchMock = jest.spyOn(globalThis,'fetch').mockImplementation(async (_url, init) => {
    if (desktop) return { ok:true,status:200,json:async()=>({kind:'desktop'}) } as Response;
    if (Date.now() >= Math.min(expires,minutes===0?Infinity:lastActivity+minutes*60_000))
      return { ok:false,status:401,json:async()=>({}) } as Response;
    if (init?.method==='POST') {
      const input=JSON.parse(String(init.body)); lastActivity=Math.max(lastActivity,Date.now()-input.elapsedMs);
    }
    return { ok:true,status:200,json:async()=>({kind:'web',session:state()}) } as Response;
  });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

it('retains the original inactivity deadline across page remounts and browser reopening', async () => {
  const first=render(<IdleSessionLogout />); await settle();
  await advance(14*60_000); first.unmount();
  const second=render(<IdleSessionLogout />); await settle();
  expect(postCount()).toBe(0); expect(localStorage.length).toBe(0);
  await advance(60_000);
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); second.unmount();
});
it('expires immediately on return from a suspended page without crediting focus as activity', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  Object.defineProperty(document,'hidden',{ configurable:true,value:true }); fireEvent(document,new Event('visibilitychange'));
  jest.setSystemTime(base+16*60_000);
  Object.defineProperty(document,'hidden',{ configurable:true,value:false }); fireEvent(document,new Event('visibilitychange'));
  await settle();
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); expect(postCount()).toBe(0); view.unmount();
});
it('conceals a known expired page immediately even when its next network check would hang', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  fetchMock.mockImplementationOnce(()=>new Promise(()=>{}));
  jest.setSystemTime(base+16*60_000); fireEvent(window,new Event('focus'));
  expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
  view.unmount();
});
it('does not let an in-flight session request delay the inactivity deadline', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  await advance(14*60_000+59_000);
  fetchMock.mockImplementationOnce(()=>new Promise(()=>{}));
  fireEvent(window,new Event('focus')); await settle();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  await advance(1000);
  expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
  view.unmount();
});
it('ignores synthetic activity and batches genuine input without renewing on polling', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  fireEvent.wheel(window); await settle(); expect(postCount()).toBe(0);
  jest.mocked(policy.isWebUserActivity).mockReturnValue(true);
  fireEvent.wheel(window); await settle(); expect(postCount()).toBe(1);
  for (let index=0;index<20;index++) { await advance(100); fireEvent.wheel(window); }
  expect(postCount()).toBe(1);
  await advance(13_000); expect(postCount()).toBe(2);
  await advance(60_000); expect(postCount()).toBe(2);
  expect(lastActivity).toBe(base+2000); view.unmount();
});
it('does not renew from hidden-page input and respects the absolute deadline during activity', async () => {
  expires=base+60_000;
  jest.mocked(policy.isWebUserActivity).mockReturnValue(true);
  const view=render(<IdleSessionLogout />); await settle();
  for(let index=0;index<5;index++){await advance(10_000);fireEvent.keyDown(window,{key:'a'});await settle();}
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  const prior=postCount(); fireEvent.wheel(window); await settle(); expect(postCount()).toBe(prior);
  await advance(10_000); expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); view.unmount();
});
it('honors recent activity from another tab while keeping sessions and accounts separate', async () => {
  const view=render(<IdleSessionLogout />); await settle();
  await advance(14*60_000); lastActivity=Date.now();
  localStorage.setItem(`media-panel:web-session-activity:${id}`,String(lastActivity));
  await advance(2*60_000); expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  localStorage.setItem('media-panel:web-session-activity:other-session',String(base+99*86400_000));
  await advance(13*60_000); expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); view.unmount();
});
it('works with blocked local storage and enforces a shortened preference on an existing tab', async () => {
  jest.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw new Error('blocked');});
  jest.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('blocked');});
  const view=render(<IdleSessionLogout />); await settle();
  await advance(6*60_000); minutes=5; fireEvent(window,new Event(policy.WEB_SESSION_POLICY_CHANGED));
  await settle(); expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); view.unmount();
});
it('leaves the expired document without waiting for another server write', async () => {
  minutes=5;
  const view=render(<IdleSessionLogout />); await settle(); await advance(5*60_000);
  expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
  await advance(15_000); expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  expect(postCount()).toBe(0); view.unmount();
});
it('leaves desktop sessions to the native app policy', async () => {
  desktop=true; const view=render(<IdleSessionLogout />); await settle();
  await advance(4*86400_000); fireEvent.wheel(window); await settle();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled(); expect(postCount()).toBe(0);
  expect(fetchMock).toHaveBeenCalledTimes(1); view.unmount();
});
it('keeps a disabled inactivity session through long idle periods but still enforces its absolute expiry', async () => {
  minutes=0;
  const view=render(<IdleSessionLogout />); await settle();
  jest.setSystemTime(base+2*86400_000); fireEvent(window,new Event('focus')); await settle();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled(); expect(postCount()).toBe(0);
  jest.setSystemTime(expires); fireEvent(window,new Event('focus')); await settle();
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); view.unmount();
});
it('does not mistake a temporary session-check failure for a logout', async () => {
  const view=render(<IdleSessionLogout />); await settle(); fetchMock.mockRejectedValueOnce(new Error('offline'));
  await advance(30_000); expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  await advance(15_000); expect(leaveExpiredWebSession).not.toHaveBeenCalled(); expect(lastActivity).toBe(base); view.unmount();
});

function fullPlayer(native = true, preview = false) {
  const video = document.createElement('video');
  if (!preview) video.dataset.webSessionPlayer = 'true';
  else video.dataset.mediaPreviewPlayer = 'true';
  video.src = '/fixture.mp4';
  Object.defineProperties(video, {
    currentTime: { configurable: true, writable: true, value: 0 },
    paused: { configurable: true, writable: true, value: false },
    readyState: { configurable: true, value: 3 },
    webkitDisplayingFullscreen: { configurable: true, value: native },
  });
  video.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 200, right: 200, width: 200, height: 200 } as DOMRect);
  document.body.append(video);
  video.pause = jest.fn(() => Object.defineProperty(video, 'paused', { value: true }));
  return video;
}

it.each([true, false])('keeps advancing full playback active without DOM input (native fullscreen: %s)', async native => {
  minutes = 3;
  const video = fullPlayer(native);
  const view = render(<IdleSessionLogout />); await settle();
  for (let index = 0; index < 20; index++) {
    video.currentTime += 30;
    await advance(30_000);
  }
  expect(postCount()).toBeGreaterThanOrEqual(19);
  expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  Object.defineProperty(video, 'paused', { value: true });
  fireEvent(video, new Event('pause'));
  await advance(3 * 60_000);
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  view.unmount(); video.remove();
});

it.each(['preview', 'frozen', 'hidden'])('does not extend inactivity for %s playback', async kind => {
  minutes = 3;
  const video = fullPlayer(true, kind === 'preview');
  const view = render(<IdleSessionLogout privateSite />); await settle();
  if (kind === 'hidden') {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    fireEvent(document, new Event('visibilitychange'));
  }
  for (let index = 0; index < 6; index++) {
    if (kind !== 'frozen') video.currentTime += 30;
    await advance(30_000);
  }
  expect(postCount()).toBe(0);
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  view.unmount(); video.remove();
});

it('keeps private content concealed on background snapshots and until a return check succeeds', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  fireEvent(document, new Event('visibilitychange'));
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  let resolve!: (response: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  fireEvent(document, new Event('visibilitychange')); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  await act(async () => resolve({ ok: true, status: 200, json: async () => ({ kind: 'web', session: state() }) } as Response));
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  expect(postCount()).toBe(0);
  view.unmount();
});

it('conceals a private tab before it expires and never reveals it on expired BFCache return', async () => {
  minutes = 3;
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('pagehide'));
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  jest.setSystemTime(base + 4 * 60_000);
  fireEvent(window, new Event('pageshow')); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  expect(postCount()).toBe(0); view.unmount();
});

it('does not reveal returning private content from a response started before the tab was hidden', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  let oldCheck!: (value: Response) => void, freshCheck!: (value: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { oldCheck = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { freshCheck = resolve; }));
  fireEvent(window, new Event('blur'));
  fireEvent(window, new Event('focus')); await settle();
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  fireEvent(document, new Event('visibilitychange'));
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  fireEvent(document, new Event('visibilitychange')); await settle();
  const valid = () => ({ ok: true, status: 200, json: async () => ({ kind: 'web', session: state() }) } as Response);
  await act(async () => oldCheck(valid())); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  await act(async () => freshCheck(valid())); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined(); view.unmount();
});

it('checks sign-out messages even in a background tab without trusting them as activity', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  fireEvent(document, new Event('visibilitychange'));
  fetchMock.mockResolvedValueOnce({ ok: false, status: 401 } as Response);
  fireEvent(window, new StorageEvent('storage', { key: 'media-panel:web-session-changed', newValue: 'changed' }));
  await settle();
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  expect(postCount()).toBe(0); view.unmount();
});

it('conceals a visible private tab immediately on a session-change message while checking the server', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  let resolve!: (value: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  fireEvent(window, new Event('media-panel:web-session-changed'));
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  await act(async () => resolve({ ok: true, status: 200, json: async () => ({ kind: 'web', session: state() }) } as Response));
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  expect(postCount()).toBe(0); expect(leaveExpiredWebSession).not.toHaveBeenCalled(); view.unmount();
});

it('does not let playback or a sign-out message revive an expired or absolute-lifetime session', async () => {
  minutes = 3; expires = base + 4 * 60_000;
  const video = fullPlayer();
  const view = render(<IdleSessionLogout />); await settle();
  for (let index = 0; index < 8; index++) { video.currentTime += 30; await advance(30_000); }
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  view.unmount(); video.remove();
});

it('discards a private cached document when another tab changes the authenticated session', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('pagehide'));
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200,
    json: async () => ({ kind: 'web', session: { ...state(), id: '00000000-0000-4000-8000-000000000099' } }) } as Response);
  fireEvent(window, new Event('focus')); await settle();
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  expect(postCount()).toBe(0); view.unmount();
});

it('keeps public browsing visible in background without extending its authenticated inactivity deadline', async () => {
  const view = render(<IdleSessionLogout />); await settle();
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  fireEvent(document, new Event('visibilitychange'));
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  await advance(15 * 60_000);
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  expect(postCount()).toBe(0); view.unmount();
});

it('conceals on window blur even while visible and stays concealed through background polling', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur'));
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  await advance(90_000);
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  expect(postCount()).toBe(0);
  fireEvent(window, new Event('focus')); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  view.unmount();
});

it('does not uncover a pagehide document from visible-state polling before pageshow', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('pagehide'));
  expect(document.hidden).toBe(false);
  await advance(30_000);
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  fireEvent(window, new Event('pageshow')); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  expect(postCount()).toBe(0); view.unmount();
});

it('does not conceal private content when focus moves between form controls', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  const input = document.createElement('input'); document.body.append(input);
  fireEvent(input, new Event('blur', { bubbles: true }));
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  input.remove(); view.unmount();
});

it('renders a verified visible page after refresh even when hasFocus remains false', async () => {
  jest.mocked(document.hasFocus).mockReturnValue(false);
  const view = render(<IdleSessionLogout privateSite />); await settle();
  await advance(30_000);
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  expect(postCount()).toBe(0); view.unmount();
});

it('keeps a frozen page concealed during polling but accepts focus as return without resume', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(document, new Event('freeze'));
  await advance(30_000);
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  fireEvent(window, new Event('focus')); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  expect(postCount()).toBe(0); view.unmount();
});

it('restores on visible return without focus/pageshow even when hasFocus is still false', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur')); fireEvent(window, new Event('pagehide'));
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  fireEvent(document, new Event('visibilitychange'));
  jest.mocked(document.hasFocus).mockReturnValue(false);
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  fireEvent(document, new Event('visibilitychange')); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  expect(postCount()).toBe(0); view.unmount();
});

it('does not let a request made while blurred uncover the page after focus returns', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur'));
  let blurredCheck!: (value: Response) => void, focusedCheck!: (value: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { blurredCheck = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { focusedCheck = resolve; }));
  fireEvent(window, new Event('online')); await settle();
  fireEvent(window, new Event('focus')); await settle();
  const valid = () => ({ ok: true, status: 200, json: async () => ({ kind: 'web', session: state() }) } as Response);
  await act(async () => blurredCheck(valid())); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  await act(async () => focusedCheck(valid())); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  view.unmount();
});

it('does not count synthetic input in a blurred page as return or activity', async () => {
  minutes = 3;
  jest.mocked(policy.isWebUserActivity).mockReturnValue(false);
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur'));
  for (let index = 0; index < 6; index++) { await advance(30_000); fireEvent.wheel(window); }
  expect(postCount()).toBe(0);
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1); view.unmount();
});

it('retains native fullscreen playback activity when only window focus moves to native controls', async () => {
  minutes = 3;
  const video = fullPlayer();
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur'));
  for (let index = 0; index < 8; index++) { video.currentTime += 30; await advance(30_000); }
  expect(postCount()).toBeGreaterThanOrEqual(7);
  expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  view.unmount(); video.remove();
});

it.each(['public', 'desktop'])('does not apply private browser concealment to %s pages', async kind => {
  if (kind === 'desktop') { desktop = true; document.documentElement.dataset.desktop = 'true'; }
  const view = render(<IdleSessionLogout privateSite={kind === 'desktop'} />); await settle();
  fireEvent(window, new Event('blur')); fireEvent(window, new Event('pagehide'));
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  expect(postCount()).toBe(0); view.unmount();
});

it('credits intentional PiP on the home screen but expires once its playback pauses', async () => {
  minutes = 3;
  const video = fullPlayer();
  Object.defineProperty(video, 'webkitPresentationMode', { value: 'picture-in-picture' });
  const view = render(<IdleSessionLogout privateSite />); await settle();
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  fireEvent(document, new Event('visibilitychange'));
  for (let index = 0; index < 12; index++) { video.currentTime += 30; await advance(30_000); }
  expect(postCount()).toBeGreaterThanOrEqual(10);
  expect(video.pause).not.toHaveBeenCalled();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  video.pause(); await advance(3 * 60_000);
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  view.unmount(); video.remove();
});

it('checks sessions without AbortSignal.any or AbortSignal.timeout', async () => {
  const any = Object.getOwnPropertyDescriptor(AbortSignal, 'any');
  const timeout = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
  Object.defineProperty(AbortSignal, 'any', { configurable: true, value: undefined });
  Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined });
  const view = render(<IdleSessionLogout privateSite />);
  try {
    await settle(); expect(fetchMock).toHaveBeenCalled();
    fireEvent(window, new Event('blur')); fireEvent(window, new Event('focus')); await settle();
    expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
    expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    if (any) Object.defineProperty(AbortSignal, 'any', any); else Reflect.deleteProperty(AbortSignal, 'any');
    if (timeout) Object.defineProperty(AbortSignal, 'timeout', timeout); else Reflect.deleteProperty(AbortSignal, 'timeout');
  }
});

it('starts a fresh return check immediately instead of waiting for an older hung request', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur'));
  fetchMock.mockImplementationOnce(() => new Promise(() => {}));
  fireEvent(window, new Event('focus')); await settle();
  const before = fetchMock.mock.calls.length;
  fireEvent(window, new Event('blur')); fireEvent(window, new Event('focus')); await settle();
  expect(fetchMock.mock.calls.length).toBeGreaterThan(before);
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled(); view.unmount();
});

it('coalesces focus/visibility/pageshow bursts into one current foreground check', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur'));
  let resolve!: (value: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const before = fetchMock.mock.calls.length;
  fireEvent(document, new Event('visibilitychange'));
  fireEvent(window, new Event('focus')); fireEvent(window, new Event('pageshow'));
  fireEvent(document, new Event('resume')); await settle();
  expect(fetchMock.mock.calls.length).toBe(before + 1);
  await act(async () => resolve({ ok: true, status: 200, json: async () => ({ kind: 'web', session: state() }) } as Response));
  await settle();
  expect(fetchMock.mock.calls.length).toBe(before + 1);
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined(); view.unmount();
});

it('deduplicates staggered return signals after the current session was verified', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  const getCount = () => fetchMock.mock.calls.filter(([, init]) => init?.method !== 'POST').length;
  const beforeReturn = getCount();
  fireEvent(window, new Event('blur'));
  fireEvent(window, new Event('focus'));
  await settle();
  expect(getCount()).toBe(beforeReturn + 1);
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();

  // Mobile lifecycle signals often arrive in separate tasks after focus.
  await advance(35);
  fireEvent(document, new Event('visibilitychange'));
  await settle();
  await advance(35);
  fireEvent(window, new Event('pageshow'));
  await settle();
  await advance(35);
  fireEvent(document, new Event('resume'));
  await settle();
  expect(getCount()).toBe(beforeReturn + 1);
  await advance(300);
  fireEvent(window, new Event('focus'));
  await settle();
  expect(getCount()).toBe(beforeReturn + 2);
  expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  view.unmount();
});

it('ignores the initial non-persisted pageshow while covered, then checks on real focus', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  const before = fetchMock.mock.calls.length;
  fireEvent(window, new Event('blur'));
  fireEvent(window, new PageTransitionEvent('pageshow', { persisted: false }));
  await settle();
  expect(fetchMock.mock.calls.length).toBe(before);
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  fireEvent(window, new Event('focus'));
  await settle();
  expect(fetchMock.mock.calls.length).toBe(before + 1);
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  view.unmount();
});

it('recovers with trusted input when no browser return events arrive', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur')); fireEvent(window, new Event('pagehide'));
  jest.mocked(document.hasFocus).mockReturnValue(false);
  jest.mocked(policy.isWebUserActivity).mockReturnValue(true);
  fireEvent.pointerDown(window); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBeUndefined();
  expect(leaveExpiredWebSession).not.toHaveBeenCalled(); view.unmount();
});

it('never reveals an expired page from trusted return input', async () => {
  minutes = 3;
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur')); fireEvent(window, new Event('pagehide'));
  jest.setSystemTime(base + 4 * 60_000);
  jest.mocked(policy.isWebUserActivity).mockReturnValue(true);
  fireEvent.pointerDown(window); await settle();
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  expect(leaveExpiredWebSession).toHaveBeenCalledTimes(1);
  expect(postCount()).toBe(0); view.unmount();
});

it('reloads for server authorization after a concealed return request or its JSON body hangs', async () => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur'));
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: () => new Promise(() => {}) } as Response);
  fireEvent(window, new Event('focus')); await settle();
  await advance(9999); expect(leaveExpiredWebSession).not.toHaveBeenCalled();
  await advance(1); expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
  expect(document.documentElement.dataset.webSessionConcealed).toBe('true');
  expect(postCount()).toBe(0); view.unmount();
});

it.each(['offline', 'server', 'invalid'])('does not leave a private return blank indefinitely after %s validation failure', async kind => {
  const view = render(<IdleSessionLogout privateSite />); await settle();
  fireEvent(window, new Event('blur'));
  if (kind === 'offline') fetchMock.mockRejectedValueOnce(new Error('offline'));
  else fetchMock.mockResolvedValueOnce({ ok: kind === 'invalid', status: kind === 'server' ? 503 : 200,
    json: async () => ({}) } as Response);
  fireEvent(window, new Event('focus')); await settle();
  expect(leaveExpiredWebSession).toHaveBeenCalledWith(window.location.href);
  expect(postCount()).toBe(0); view.unmount();
});
