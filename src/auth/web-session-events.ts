export const WEB_SESSION_CHANGED = 'media-panel:web-session-changed';
export const WEB_SESSION_RESUME_REQUESTED = 'media-panel:web-session-resume-requested';

// These messages request a server check; they never assert which account is
// signed in or tell another tab to clear its cookies.
export function publishWebSessionChange() {
  window.dispatchEvent(new Event(WEB_SESSION_CHANGED));
  try { localStorage.setItem(WEB_SESSION_CHANGED, crypto.randomUUID()); } catch {}
  try {
    const channel = new BroadcastChannel(WEB_SESSION_CHANGED);
    channel.postMessage('check');
    channel.close();
  } catch {}
}
