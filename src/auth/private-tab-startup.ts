// Runs in the head of every private-site document, including the new sign-in
// document after expiry. Keep this visual flag independent of React and auth.
// Clearing it must never clear a pending session check or an expired session.
export const PRIVATE_TAB_COVER_STYLE = `
html[data-tab-away='true'] {
  background: #000 !important;
}
html[data-tab-away='true'] body,
html[data-tab-away='true'] dialog[open],
html[data-tab-away='true'] [popover] {
  opacity: 0 !important;
  pointer-events: none !important;
  transition: none !important;
  visibility: hidden !important;
}
html[data-tab-away='true'] dialog[open]::backdrop,
html[data-tab-away='true'] [popover]::backdrop {
  opacity: 0 !important;
  visibility: hidden !important;
}
html[data-tab-away='true'] :fullscreen {
  opacity: 0 !important;
  pointer-events: none !important;
  transition: none !important;
  visibility: hidden !important;
}
html[data-tab-away='true'] :-webkit-full-screen {
  opacity: 0 !important;
  pointer-events: none !important;
  transition: none !important;
  visibility: hidden !important;
}`;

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
    // until the current browser event has finished dispatching.
    setTimeout(() => {
      if (!document.hidden && root.dataset.tabAway === 'true') {
        window.dispatchEvent(new Event('media-panel:web-session-resume-requested'));
      }
    }, 0);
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
  window.addEventListener('pageshow', event => {
    if (event.persisted !== false) show();
  }, true);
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
