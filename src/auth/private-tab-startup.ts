// Runs in the head of every private-site document, including the new sign-in
// document after expiry. Keep this visual flag independent of React and auth.
// Clearing it must never clear a pending session check or an expired session.
export const PRIVATE_TAB_STARTUP = `(() => {
  const root = document.documentElement;
  const hide = () => {
    if (root.dataset.desktop !== 'true') root.dataset.tabAway = 'true';
  };
  const show = () => {
    if (document.hidden || root.dataset.tabAway !== 'true') return;
    // Keep the parser-time cover until the mounted session manager validates
    // the current cookie. Removing it here exposes stale private HTML while
    // the asynchronous foreground check is still in flight. Defer notification
    // until every capture listener has updated the lifecycle state first.
    Promise.resolve().then(() => {
      if (!document.hidden && root.dataset.tabAway === 'true') {
        window.dispatchEvent(new Event('media-panel:web-session-resume-requested'));
      }
    });
  };
  const visibility = () => document.hidden ? hide() : show();
  document.addEventListener('DOMContentLoaded', () => {
    if (root.dataset.desktop === 'true') delete root.dataset.tabAway;
  }, { once: true });
  window.addEventListener('blur', event => {
    if (event.target === window) hide();
  }, true);
  window.addEventListener('focus', event => {
    if (event.target === window) show();
  }, true);
  window.addEventListener('pagehide', hide, true);
  window.addEventListener('pageshow', show, true);
  document.addEventListener('visibilitychange', visibility, true);
  document.addEventListener('freeze', hide, true);
  document.addEventListener('resume', show, true);
  const interact = event => {
    if (event.isTrusted && root.dataset.tabAway) show();
  };
  for (const type of ['pointerdown', 'touchstart', 'keydown', 'wheel']) {
    window.addEventListener(type, interact, { capture: true, passive: true });
  }
  visibility();
})();`;
