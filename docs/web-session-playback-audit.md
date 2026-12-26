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

Paused, ended, seeking, errored, frozen, background, offscreen-inline and
Picture-in-Picture WebKit players do not renew activity. Merely opening a video,
synthetic events, downloads and polling do not count. No server policy, database
expiry, timeout preference, absolute lifetime, revocation check or expired-session
rejection was relaxed. Desktop sessions retain their separate policy.

Private documents and protected pages conceal their content synchronously on
visibility loss, pagehide and freeze. The opaque session shield is rendered in
advance, so the page can paint it instead of private content for a subsequent tab
snapshot. This is an empty, noninteractive background cover, with no additional
sign-in screen, menu or button. Expiry uses the existing sign-in route.
Returning content is revealed only by a successful foreground session
check begun after the latest concealment. Late pre-hide responses and activity
POST responses cannot reveal it. An expired or changed session discards the old
document; native full playback is stopped before navigation.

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

A physical iPhone is not exercised by desktop WebKit/Chromium emulation. Browser/OS tab
thumbnails are browser-owned: web code cannot replace an already cached native
snapshot or execute while the OS has suspended it. Concealing before background
capture and guarding return prevents the page from intentionally displaying old
private content; this is not a promise to erase every pre-existing browser/OS
snapshot.

References: [WebKit native-video fullscreen events](https://bugs.webkit.org/show_bug.cgi?id=189052),
[Apple media events](https://developer.apple.com/documentation/webkitjs/htmlmediaelement).

Run `node tools/audit-web-session-playback.mjs --baseline=213a37c9` for the prior
failure and `node tools/audit-web-session-playback.mjs` for the corrected browser
fixture. Set NILEFRAME_SESSION_TEST_BROWSER=webkit for installed Playwright
WebKit, or NILEFRAME_SESSION_TEST_BROWSER_PATH for an existing browser executable.
The audit uses a generated silent test-pattern video and a disposable loopback
server; it does not access production accounts, settings or media.
