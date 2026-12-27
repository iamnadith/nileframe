'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { isPathProtected } from '@/app/path';
import { useAppState } from '@/app/AppState';
import { leaveExpiredWebSession } from './web-session-document';
import { observeWebSessionPlayback } from './web-session-playback';
import WebSessionShield, { concealWebSessionDocument, isWebSessionForeground, revealWebSessionDocument, webSessionConcealEpoch } from './WebSessionShield';
import { WEB_SESSION_CHANGED, WEB_SESSION_RESUME_REQUESTED } from './web-session-events';
import { isPathAllowedWithoutSessionInPrivateMode } from './site-access-routes';
import { isWebUserActivity, isWebSessionState, webSessionDeadline, WEB_ACTIVITY_INTERVAL_MS, WEB_SESSION_ENDPOINT,
  WEB_SESSION_POLICY_CHANGED, type WebSessionState } from './web-session-policy';

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel'] as const;
const RETRY_MS = 15_000;
const CHECK_MS = 30_000;
const activityKey = (id: string) => `media-panel:web-session-activity:${id}`;
const sessionChangeMarker = () => {
  try { return localStorage.getItem(WEB_SESSION_CHANGED); } catch { return undefined; }
};
export default function IdleSessionLogout({ privateSite = false }: { privateSite?: boolean }) {
  const { isUserSignedIn, userId } = useAppState();
  const pathname = usePathname();
  const privateContent = isPathProtected(pathname) ||
    privateSite && !isPathAllowedWithoutSessionInPrivateMode(pathname, true);
  useEffect(() => {
    if (!isUserSignedIn) return;
    let session: WebSessionState | undefined;
    let offset = 0, latestInput = 0, inputVersion = 0, savedVersion = 0;
    let lastPost = -Infinity, lastLocalWrite = -Infinity;
    let disposed = false, desktop = false, loggingOut = false, posting = false;
    let checkSequence = 0;
    let sessionChangeEpoch = 0;
    let verifiedAt = -Infinity;
    let verifiedChangeEpoch = -1;
    let verifiedChangeMarker: string | null | undefined;
    let verifiedForegroundEpoch = -1;
    let verifiedForegroundAt = -Infinity;
    let activeCheck: { version: number; foreground: boolean; epoch: number; abort: () => void } | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined, flushTimer: ReturnType<typeof setTimeout> | undefined;
    let playback: ReturnType<typeof observeWebSessionPlayback> | undefined;
    const controller = new AbortController();
    const requestSession = (init: RequestInit = {}) => {
      const requestController = new AbortController();
      let rejectAbort!: (error: Error) => void;
      const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
      const abort = () => {
        requestController.abort();
        rejectAbort(new Error('Session request interrupted'));
      };
      controller.signal.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, 10_000);
      // Support older Safari without AbortSignal.any/timeout. The deadline
      // covers both headers and JSON and also bounds an unresponsive fetch.
      const response = (async () => {
        const response = await fetch(WEB_SESSION_ENDPOINT, { ...init, credentials: 'same-origin',
          cache: 'no-store', signal: requestController.signal });
        return { response, data: response.ok ? await response.json() : undefined };
      })();
      return { abort, result: Promise.race([response, aborted]).finally(() => {
        clearTimeout(timeout);
        controller.signal.removeEventListener('abort', abort);
      }) };
    };
    const now = () => Date.now() - offset;
    const sharedActivity = () => {
      if (!session) return 0;
      try {
        const value = Number(localStorage.getItem(activityKey(session.id)));
        return Number.isFinite(value) && value <= now() + 2000 ? value : 0;
      } catch { return 0; }
    };
    const latest = () => Math.max(session?.lastActivityAt ?? 0, latestInput, sharedActivity());
    const flushLocal = () => {
      if (!session || !latestInput) return;
      try { localStorage.setItem(activityKey(session.id), String(Math.max(latestInput, sharedActivity()))); } catch {}
      lastLocalWrite = Date.now();
    };
    const logout = () => {
      if (disposed || loggingOut || desktop) return;
      loggingOut = true; clearTimeout(timer); clearTimeout(flushTimer);
      leaveExpiredWebSession(window.location.href);
    };
    const schedule = (retry = false) => {
      clearTimeout(timer);
      if (disposed || desktop || loggingOut) return;
      const remaining = session ? webSessionDeadline(session, latest()) - now() : RETRY_MS;
      timer = setTimeout(() => { void check(); }, retry ? RETRY_MS : Math.max(1, Math.min(CHECK_MS, remaining)));
    };
    const accept = (value: WebSessionState, reveal = false) => {
      if (disposed || loggingOut) return;
      // Another tab may have signed into a different account. Re-authorize the
      // document rather than exposing the previous account's cached page.
      if (session && session.id !== value.id) { logout(); return; }
      if (session?.id !== value.id) { latestInput = 0; inputVersion = savedVersion = 0; playback?.reset(); }
      offset = Date.now() - value.serverNow;
      session = value;
      // Successful GET and activity responses are authoritative for this
      // document. Keep their age and cross-tab change marker so an ordinary,
      // quick tab return doesn't wait for a duplicate GET and flash the cover.
      verifiedAt = Date.now();
      verifiedChangeEpoch = sessionChangeEpoch;
      verifiedChangeMarker = sessionChangeMarker();
      playback ??= observeWebSessionPlayback(recordActivity);
      if (now() >= webSessionDeadline(value, latest())) logout();
      else {
        if (reveal && isWebSessionForeground()) revealWebSessionDocument();
        schedule();
      }
    };
    async function check(force = false, returning = false) {
      if (disposed || loggingOut || desktop) return;
      // Native video controls do not generate window pointer/keyboard input.
      // The existing timer also samples clocks if media events were coalesced.
      playback?.sample();
      if (loggingOut) return;
      if (session && now() >= webSessionDeadline(session, latest())) { logout(); return; }
      const foregroundAtStart = isWebSessionForeground();
      const epoch = webSessionConcealEpoch();
      const root = document.documentElement;
      const needsReturnValidation = root.dataset.tabAway === 'true' ||
        root.dataset.webSessionConcealed === 'true' || root.dataset.webMediaBackgrounded === 'true';
      if (returning && !force && foregroundAtStart && !needsReturnValidation &&
        verifiedForegroundEpoch === epoch && Date.now() - verifiedForegroundAt < 250) return;
      if (activeCheck) {
        if (!force && (!foregroundAtStart || activeCheck.foreground && activeCheck.epoch === epoch)) {
          return;
        }
        // A current return must not wait behind a suspended/pre-hide request.
        activeCheck.abort();
      }
      const version = ++checkSequence;
      const changeEpochAtStart = sessionChangeEpoch;
      const changeMarkerAtStart = sessionChangeMarker();
      const request = requestSession();
      activeCheck = { version, foreground: foregroundAtStart, epoch, abort: request.abort };
      let retryForSessionChange = false;
      // Keep the deadline armed even while a slow request is in flight.
      schedule();
      try {
        const { response, data } = await request.result;
        if (disposed || activeCheck?.version !== version) return;
        // A response that crossed a same-browser sign-in/out signal is stale,
        // even if it raced ahead of the BroadcastChannel/storage listener.
        const changedDuringCheck = changeEpochAtStart !== sessionChangeEpoch ||
          changeMarkerAtStart !== sessionChangeMarker();
        if (changedDuringCheck) {
          retryForSessionChange = true;
          return;
        }
        if (response.status === 401) { logout(); return; }
        if (!response.ok) throw new Error();
        if (data.kind === 'desktop') { desktop = true; clearTimeout(timer); revealWebSessionDocument(); return; }
        if (!isWebSessionState(data.session)) throw new Error();
        const verifiedCurrentReturn = foregroundAtStart && epoch === webSessionConcealEpoch() &&
          (!needsReturnValidation || returning || force);
        accept(data.session, verifiedCurrentReturn);
        if (verifiedCurrentReturn && !loggingOut) {
          verifiedForegroundEpoch = epoch;
          verifiedForegroundAt = Date.now();
        }
      } catch {
        if (disposed || activeCheck?.version !== version) return;
        if (session && now() >= webSessionDeadline(session, latest())) logout();
        else if (privateContent && isWebSessionForeground() &&
          document.documentElement.dataset.webSessionConcealed === 'true') {
          // Re-authorize the document on failure instead of an endless blank
          // screen. This navigation never clears or revokes a valid cookie.
          logout();
        }
        else schedule(true);
      } finally {
        if (activeCheck?.version === version) {
          activeCheck = undefined;
        }
        if (retryForSessionChange && !disposed && !loggingOut) {
          queueMicrotask(() => { void check(true, returning); });
        }
      }
    }
    async function flush() {
      clearTimeout(flushTimer); flushTimer = undefined;
      if (!session || posting || disposed || loggingOut || desktop || inputVersion === savedVersion) return;
      if (now() >= webSessionDeadline(session, latest())) { void check(); return; }
      const version = inputVersion;
      const elapsedMs = Math.max(0, now() - latestInput);
      if (elapsedMs > 60_000) return;
      posting = true; lastPost = Date.now();
      try {
        const { response, data } = await requestSession({ method: 'POST', keepalive: true,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ elapsedMs }) }).result;
        if (response.status === 401) { logout(); return; }
        if (!response.ok) throw new Error();
        savedVersion = version;
        if (!isWebSessionState(data.session)) throw new Error();
        accept(data.session);
      } catch { schedule(true); }
      finally {
        posting = false;
        if (!disposed && !loggingOut && inputVersion !== savedVersion && !document.hidden)
          flushTimer = setTimeout(() => { void flush(); }, WEB_ACTIVITY_INTERVAL_MS);
      }
    }
    function recordActivity(pictureInPicture = false) {
      if (!session || disposed || desktop || loggingOut || document.hidden && !pictureInPicture) return;
      // Checking comes before recording: returning after expiry is never activity.
      if (now() >= webSessionDeadline(session, latest())) { logout(); return; }
      latestInput = now(); inputVersion++;
      if (Date.now() - lastLocalWrite >= 1000) flushLocal();
      if (Date.now() - lastPost >= WEB_ACTIVITY_INTERVAL_MS) void flush();
      else flushTimer ??= setTimeout(() => { flushLocal(); void flush(); }, WEB_ACTIVITY_INTERVAL_MS - (Date.now() - lastPost));
    }
    const record = (event: Event) => {
      if (isWebSessionForeground() && isWebUserActivity(event)) recordActivity();
    };
    const hide = () => {
      flushLocal();
      if (!session || desktop || loggingOut || inputVersion === savedVersion) return;
      const elapsedMs = Math.max(0, now() - latestInput);
      if (elapsedMs <= 60_000 && typeof navigator.sendBeacon === 'function') {
        try {
          if (!navigator.sendBeacon(WEB_SESSION_ENDPOINT, new Blob([JSON.stringify({ elapsedMs })], { type: 'application/json' }))) void flush();
        } catch { void flush(); }
      } else void flush();
    };
    const resume = (event?: Event) => {
      if (document.hidden || event?.type === 'pageshow' &&
        (event as PageTransitionEvent).persisted === false) return;
      if (session && now() >= webSessionDeadline(session, latest())) { logout(); return; }
      const marker = sessionChangeMarker();
      const currentTime = Date.now();
      const hasFreshSession = !!session && currentTime >= verifiedAt &&
        currentTime - verifiedAt <= CHECK_MS && verifiedChangeEpoch === sessionChangeEpoch &&
        verifiedChangeMarker === marker;
      if (hasFreshSession && isWebSessionForeground()) {
        // private-tab-startup has already installed the opaque background
        // cover. Reveal the cached, recently checked document in this event
        // turn; stale/changed sessions still wait for the server check below.
        revealWebSessionDocument();
        verifiedForegroundEpoch = webSessionConcealEpoch();
        verifiedForegroundAt = Date.now();
        return;
      }
      void check(false, true);
    };
    const online = () => { if (!document.hidden) void check(true); };
    const policyChanged = () => { if (!document.hidden) void check(true); };
    const changed = () => {
      sessionChangeEpoch++;
      if (privateContent && !desktop) concealWebSessionDocument();
      void check(true);
    };
    const storage = (event: StorageEvent) => { if (event.key === WEB_SESSION_CHANGED) changed(); };
    let channel: BroadcastChannel | undefined;
    try { channel = new BroadcastChannel(WEB_SESSION_CHANGED); channel.onmessage = changed; } catch {}
    const visibility = () => { if (document.hidden) hide(); else resume(); };
    void check();
    ACTIVITY_EVENTS.forEach(event => window.addEventListener(event, record, { passive: true }));
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('resume', resume);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', resume);
    window.addEventListener('online', online);
    window.addEventListener(WEB_SESSION_POLICY_CHANGED, policyChanged);
    window.addEventListener(WEB_SESSION_RESUME_REQUESTED, resume);
    window.addEventListener(WEB_SESSION_CHANGED, changed);
    window.addEventListener('storage', storage);
    return () => {
      playback?.dispose(); hide(); disposed = true; controller.abort(); clearTimeout(timer); clearTimeout(flushTimer);
      ACTIVITY_EVENTS.forEach(event => window.removeEventListener(event, record));
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('resume', resume);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('focus', resume);
      window.removeEventListener('online', online);
      window.removeEventListener(WEB_SESSION_POLICY_CHANGED, policyChanged);
      window.removeEventListener(WEB_SESSION_RESUME_REQUESTED, resume);
      window.removeEventListener(WEB_SESSION_CHANGED, changed);
      window.removeEventListener('storage', storage);
      channel?.close();
    };
  }, [isUserSignedIn, userId, privateContent]);
  return <WebSessionShield privateContent={privateContent} />;
}
