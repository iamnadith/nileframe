# Playback activity and private-tab privacy

The web idle watcher previously recognized pointer, touch, wheel and keyboard
input only. Watching a full video through native controls did not report activity.
The browser audit reproduces this on baseline 213a37c9: the media clock advances,
no playback activity POST occurs, and the three-minute fixture session expires.

Full players now explicitly opt into session activity. Trusted media progress,
with an advancing clock, uses the existing throttled activity POST. The existing
session check also samples those clocks if media events were coalesced. WebKit
native fullscreen properties/events are recognized independently of document
fullscreen and inline element geometry. Preview players are excluded.

Paused, ended, seeking, errored, frozen, normal background and offscreen-inline
players do not renew activity. A full player confirmed by the standard PiP,
WebKit presentation-mode or Document PiP API may renew while backgrounded, only
while its clock actually advances. Document PiP samples the real clone, not its
paused source. Pausing PiP stops renewal; absolute expiry and revocation still
apply. Merely opening a video,
synthetic events, downloads and polling do not count. No server policy, database
expiry, timeout preference, absolute lifetime, revocation check or expired-session
rejection was relaxed. Desktop sessions retain their separate policy.

Private documents and protected pages conceal their content synchronously on
window blur, visibility loss, pagehide and freeze. Concealment sets whole-body
opacity to zero and forces descendants hidden, including portals and dialogs
which explicitly override inherited visibility. It retains layout/scroll state
and creates no screen, menu, button or overlay DOM. Expiry uses the existing
sign-in route.
Returning content is revealed only by a successful foreground session
check begun after the latest concealment. Late pre-hide responses and activity
POST responses cannot reveal it. An expired or changed session discards the old
document; native full playback is stopped before navigation.

Focus and page suspension are tracked separately from `document.hidden`.
Background polling cannot reveal a blurred, page-hidden or frozen document
which the browser still reports visible. A fresh check after focus/pageshow/
resume is required. Tests first reproduced both missing blur concealment and
the pagehide/polling uncover race on 553f6fe4.

The return regression reported after 0d2d0419 was reproduced separately:
`hasFocus()` could remain false on a visible refresh; focus could arrive without
resume; visibility could return without focus/pageshow. None of these may leave
the render gate latched shut. Startup now trusts the fresh server-authorized
document. Positive visible/focus/pageshow/resume signals clear stale lifecycle
latches before validation; trusted input can recover a return with missing
events. Focus/visibility alone still do not renew activity.

Session checks no longer require AbortSignal.any/timeout. Per-request manual
abort/deadline handling bounds both fetch and JSON parsing. A fresh foreground
check cancels an obsolete pre-hide/background check immediately; stale responses
cannot reveal or discard the current document. A failed/hung private return
check re-authorizes with a full document request instead of keeping an endless
blank page. That request never clears a valid session cookie. Hide is synchronous
and normal reveal has no artificial delay beyond authorization.
Duplicate focus/visibility/pageshow bursts share the current check instead of
queuing another request; explicit session/policy changes still force fresh
authorization.

Normal videos and previews pause on visibility loss or suspension; visible
inline players also pause on window blur. Capture-phase play/playing listeners
stop late background restart attempts. Visible native fullscreen is preserved
when only native controls take focus. Confirmed PiP continues in the background.
Leaving PiP there pauses playback. Session expiry pauses every player and closes
PiP without its close handler restarting the original video. After valid
foreground authorization the preview lifecycle reconciles its current selection.
This lifecycle does not automatically restart the main video.

Successful web sign-out performs a document navigation before publishing
anonymous client state. Storage/BroadcastChannel notifications request server
checks in other tabs, including background tabs. Messages never authorize a
session, select an account or clear cookies. Public pages keep their existing
anonymous behavior, and desktop sign-out retains its previous flow.

Local validation includes the existing inactivity, maximum-lifetime, revocation,
disabled-timeout, cross-account, private/public page and player regressions, plus
new native eligibility, paused/frozen/background exclusion, concealed return,
late response, BFCache and cross-tab sign-out tests. TypeScript and scoped ESLint
pass. The Chromium fixture uses real decoded video and trusted native media events
while simulating the native fullscreen property; a twelve-minute accelerated
watch remains authenticated, private background content is hidden, cross-tab
revocation reaches sign-in, and inactivity still expires afterward.

[Final isolated CI validation](https://github.com/iamnadith/nileframe/actions/runs/51832392210)
passed all 154 tests across ten suites, the complete production build with a
disposable PostgreSQL database, the baseline failure reproduction, and the
corrected Chromium and WebKit browser audits. Both browser audits use real
decoded video and native media events with the native fullscreen eligibility
property simulated; they also verify background concealment, cross-tab sign-out
and inactivity expiry after playback stops. No production data or credentials
are used. That validation covers the original session fix in 90d2e923, whose
runtime sources match candidate 9cd18bc4a325534e67a8f4f37f8d1b19ffd05533.
The subsequent presentation-only correction removes the fallback text and
sign-in button, leaving an empty background cover. Its 28 focused session tests,
scoped ESLint and Chromium playback/privacy audit pass; the captured concealed
page is blank. The session and redirect logic is unchanged by that correction.

The subsequent lifecycle and media follow-up passed [CI run 51943215596](https://github.com/iamnadith/nileframe/actions/runs/51943215596):
342 tests across twenty suites, the complete production build, Chromium,
WebKit and Firefox browser audits, and a separate actual Chromium native PiP
API audit. Runtime/test/tool sources match candidate
c0e7093e20831dbf6a312b6973f2a38ec5923d83. The browser fixtures use real decoding,
trusted media progress and pause/restart checks, but explicitly simulate page
lifecycle orderings and native fullscreen presentation. PiP presentation is
simulated for WebKit/Firefox; the separate Chromium pass uses the actual native
PiP API. Browser chrome/tab-overview capture and a physical iPhone home screen
are not exercised by these fixtures. No production data or credentials are used.

The updated browser audit additionally disables the newer AbortSignal static
APIs and forces hasFocus() false across reloads. It exercises real refresh and
failed-check document navigation, trusted-input recovery and nine repeated
hide/return cycles with only focus, visibility or pageshow. It reports hide and
reveal timings measured with performance.now(); fixture timing is not production
latency or a native tab-preview guarantee.

The return/startup correction passed [CI run 51952399322](https://github.com/iamnadith/nileframe/actions/runs/51952399322):
352 tests across twenty suites, the production build and all four browser audits
(Chromium, WebKit, actual Chromium native PiP, Firefox). Runtime/test/tool sources
match candidate acf82ab8af8e2dd9e1123e72eaaae30e8c6588b0. Across the nine-cycle
fixtures, hiding took 0-2 ms and authorized reveal approximately 1.6-4 ms on the
loopback fixture. These measurements exclude production network/database cost
and do not establish physical iPhone behavior.

A physical iPhone is not exercised by desktop WebKit/Chromium emulation. Browser/OS tab
thumbnails are browser-owned: web code cannot replace an already cached native
snapshot or execute while the OS has suspended it. Concealing before background
capture and guarding return prevents the page from intentionally displaying old
private content; this is not a promise to erase every pre-existing browser/OS
snapshot.

References: [WebKit native-video fullscreen events](https://bugs.webkit.org/show_bug.cgi?id=189052),
[Apple media events](https://developer.apple.com/documentation/webkitjs/htmlmediaelement).

Browser-owned tab overview captures do not have a standardized pre-capture hook.
The [Page Visibility working-group discussion](https://github.com/w3c/page-visibility/issues/59)
documents why tab/app switchers can capture before a page gets a visibility
event; the [Page Lifecycle guide](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
also separates focus, visibility and frozen execution. No website can guarantee
instant replacement of a browser-owned capture before receiving any event.
Firefox's own PiP is [not exposed as the same web API](https://github.com/w3c/picture-in-picture/blob/main/implementation-status.md).
The implementation uses confirmed standard/WebKit/Document PiP state rather
than guessing that every hidden, playing video is PiP. Consequently Firefox's
browser-only PiP cannot be promised the same hidden-playback exemption.

Run `node tools/audit-web-session-playback.mjs --baseline=213a37c9` for the prior
failure and `node tools/audit-web-session-playback.mjs` for the corrected browser
fixture. Set NILEFRAME_SESSION_TEST_BROWSER=webkit for installed Playwright
WebKit, firefox for Firefox, or NILEFRAME_SESSION_TEST_BROWSER_PATH for an existing browser executable.
The audit uses a generated silent test-pattern video and a disposable loopback
server; it does not access production accounts, settings or media.
