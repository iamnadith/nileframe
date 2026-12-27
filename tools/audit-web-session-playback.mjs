import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { existsSync, statSync, createReadStream } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright-core';

const root = resolve(import.meta.dirname, '..'), require = createRequire(import.meta.url);
const folder = join(root, 'scratch', 'web-session-playback-' + randomUUID());
await mkdir(folder, { recursive: true });
const baseline = process.argv.find(arg => arg.startsWith('--baseline='))?.slice(11);
const nativePiP = process.env.NILEFRAME_TEST_NATIVE_PIP === '1';
if (baseline) assert.match(baseline, /^[a-f0-9]{7,40}$/);
const media = join(folder, 'fixture.mp4');
const ffmpeg = spawnSync(require('ffmpeg-static'), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi',
  '-i', 'testsrc2=size=320x180:rate=12', '-t', '12', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', media],
{ windowsHide: true, encoding: 'utf8' });
assert.equal(ffmpeg.status, 0, ffmpeg.stderr);
const stateModule = join(folder, 'state.ts'), pathModule = join(folder, 'path.ts'), navModule = join(folder, 'navigation.ts');
await writeFile(stateModule, "export const useAppState=()=>({isUserSignedIn:window.location.pathname!=='/sign-in',userId:'fixture-user'});");
await writeFile(pathModule, "export const isPathProtected=()=>false;");
await writeFile(navModule, "export const usePathname=()=>window.location.pathname;");
const aliases = { '@': join(root, 'src'), '@/app/AppState': stateModule, '@/app/path': pathModule, 'next/navigation': navModule };
if (baseline) {
  const original = execFileSync('git', ['show', baseline + ':src/auth/IdleSessionLogout.tsx'], { cwd: root, encoding: 'utf8' });
  const target = join(folder, 'original.tsx');
  await writeFile(target, original.replaceAll("from './", "from '@/auth/"));
  aliases['@/auth/IdleSessionLogout'] = target;
}
await build({ stdin: { contents: `
import React from 'react';import {createRoot} from 'react-dom/client';import Idle from '@/auth/IdleSessionLogout';
const realNow=Date.now.bind(Date);let offset=window.fixtureServerNow-realNow();Date.now=()=>realNow()+offset;
window.setFixtureTime=value=>{offset=value-realNow();};window.fixturePosts=0;
const realFetch=window.fetch.bind(window);window.fetch=async(input,init)=>{
 if(input==='/api/v1/account/session'){
  if(init?.method==='POST')window.fixturePosts++;
  else window.fixtureGets++;
 }
 const response=await realFetch(input,init);
 return response;
};
window.fixtureGets=0;
createRoot(document.getElementById('app')).render(<Idle privateSite/>);
document.getElementById('play')?.addEventListener('click',()=>document.querySelector('video').play());
document.getElementById('pip')?.addEventListener('click',async()=>{
 try{await document.querySelector('video').requestPictureInPicture();window.fixturePiP=true;}
 catch(error){window.fixturePiPError=error.message;}
});
`, resolveDir: root, loader: 'tsx' }, outfile: join(folder, 'fixture.js'), bundle: true, platform: 'browser',
jsx: 'automatic', alias: aliases, define: { 'process.env.NODE_ENV': '"production"' } });
const allCss = await readFile(join(root, 'tailwind.css'), 'utf8');
const cssStart = allCss.indexOf('/* Conceal before'), cssEnd = allCss.indexOf('/* A hosted', cssStart);
assert.ok(cssStart >= 0 && cssEnd > cssStart);
const css = allCss.slice(cssStart, cssEnd);
const startup = join(folder, 'startup.mjs');
await build({ entryPoints: [join(root, 'src/auth/private-tab-startup.ts')], format: 'esm', outfile: startup });
const {
  PRIVATE_TAB_COVER_STYLE,
  PRIVATE_TAB_STARTUP,
} = await import(pathToFileURL(startup).href);
const criticalHead = `<!doctype html>
<style id="private-tab-cover">
${PRIVATE_TAB_COVER_STYLE}
</style>
<script>${PRIVATE_TAB_STARTUP}</script>`;
const head = `${criticalHead}<style>${css}</style>`;
let shift = 0, revoked = false, lastActivity = 0, createdAt = 0, sessionId, checks = 0;
const now = () => Date.now() + shift;
const session = () => ({ id: sessionId, createdAt, lastActivityAt: lastActivity,
  expiresAt: createdAt + 3 * 86400_000, idleTimeoutMinutes: 3, serverNow: now() });
const valid = () => !revoked && now() < Math.min(lastActivity + 180_000, createdAt + 3 * 86400_000);
const reply = (response, data, status = 200) => {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); response.end(JSON.stringify(data));
};
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost');
  if (path.pathname === '/advance') { shift += Number(path.searchParams.get('ms')); reply(response, { now: now() }); return; }
  if (path.pathname === '/logout') { revoked = true; reply(response, {}); return; }
  if (path.pathname === '/api/v1/account/session') {
    checks++;
    if (!valid()) { reply(response, {}, 401); return; }
    if (request.method === 'POST') {
      let body = ''; for await (const chunk of request) body += chunk;
      const { elapsedMs } = JSON.parse(body);
      assert.ok(Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs <= 60_000);
      lastActivity = Math.max(lastActivity, now() - elapsedMs);
    }
    reply(response, { kind: 'web', session: session() }); return;
  }
  if (path.pathname === '/fixture.js') {
    response.writeHead(200, { 'content-type': 'application/javascript' }); response.end(await readFile(join(folder, 'fixture.js'))); return;
  }
  if (path.pathname === '/fixture.mp4') {
    const size = statSync(media).size, match = request.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = match ? Number(match[1]) : 0, end = match?.[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
    response.writeHead(match ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes',
      'content-length': end - start + 1, ...(match ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
    createReadStream(media, { start, end }).pipe(response); return;
  }
  if (path.pathname === '/start') {
    shift = 0; revoked = false; lastActivity = createdAt = now(); sessionId = randomUUID();
    response.writeHead(302, { location: '/private' }); response.end(); return;
  }
  if (path.pathname === '/private' && !valid()) { response.writeHead(302, { location: '/sign-in' }); response.end(); return; }
  response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
  if (path.pathname === '/sign-in') {
    response.end(`${head}<style>body{margin:0;background:white;color:black;font:16px sans-serif}</style>
      <h1>Sign in</h1><div id="app"></div><script>window.fixtureServerNow=${now()}</script><script src="/fixture.js"></script>`);
    return;
  }
  if (path.pathname === '/control') { response.end('<title>Other tab</title>'); return; }
  if (path.pathname === '/head-only') {
    // Deliberately omit the app stylesheet: the first paint cover must not
    // depend on Next/Tailwind CSS arriving before an early lifecycle event.
    response.end(`${criticalHead}<body><h1>Parser-time private cover</h1></body>`);
    return;
  }
  response.end(`${head}<style>body{margin:0;background:white;color:black;font:16px sans-serif}
    video{width:320px;height:180px}</style>
    <h1 id="private-content">PRIVATE FIXTURE CONTENT</h1><button id="play">Play full video</button>
    <button id="pip">Picture in Picture</button>
    <div id="private-overlay" style="visibility:visible!important;position:fixed;right:0;top:0">PRIVATE PORTAL</div>
    <dialog id="private-dialog" style="visibility:visible">PRIVATE DIALOG</dialog>
    <video data-web-session-player="true" muted playsinline controls loop src="/fixture.mp4"></video>
    <div id="app"></div><script>window.fixtureServerNow=${now()}</script><script src="/fixture.js"></script>`);
});
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const engine = process.env.NILEFRAME_SESSION_TEST_BROWSER || 'chromium';
const selected = { chromium, firefox, webkit }[engine];
assert.ok(selected, 'Select chromium, firefox or webkit');
const executablePath = process.env.NILEFRAME_SESSION_TEST_BROWSER_PATH || (existsSync(selected.executablePath())
  ? selected.executablePath() : process.platform === 'win32' && selected === chromium
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : selected.executablePath());
let browser;
try {
  browser = await selected.launch({ headless: process.env.NILEFRAME_TEST_HEADFUL !== '1', executablePath });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: selected !== firefox && !nativePiP, hasTouch: true });
  const page = await context.newPage(), errors = [];
  const assertBlank = async name => {
    const pixels = await page.screenshot({ path: join(folder, name + '.png') });
    const { channels } = await require('sharp')(pixels).removeAlpha().stats();
    assert.ok(channels.slice(0, 3).every(channel => channel.max === 0), name + ' leaked pixels ' +
      JSON.stringify(await page.evaluate(() => ({ hidden: document.hidden,
        away: document.documentElement.dataset.tabAway,
        concealed: document.documentElement.dataset.webSessionConcealed,
        media: document.documentElement.dataset.webMediaBackgrounded,
        opacity: getComputedStyle(document.body).opacity }))));
  };
  page.on('pageerror', error => errors.push(error.message));
  if (!baseline) await page.addInitScript(() => {
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
    Object.defineProperty(AbortSignal, 'any', { configurable: true, value: undefined });
    Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined });
  });
  await page.goto(origin + '/start'); await page.waitForFunction(() => typeof window.setFixtureTime === 'function');
  await page.waitForTimeout(300);
  if (!baseline) {
    assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).opacity), '1');
    await page.reload(); await page.waitForFunction(() => typeof window.setFixtureTime === 'function');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).opacity), '1');
    // A freshly validated session must reveal synchronously on every quick
    // return. Repeated blur/focus is the case that previously flashed because
    // each return waited for another network round trip.
    const getsBeforeQuickReturns = await page.evaluate(() => window.fixtureGets);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await assertBlank('quick-return-covered-while-away');
    for (let cycle = 0; cycle < 9; cycle++) {
      const state = await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        const concealed = getComputedStyle(document.body).opacity === '0';
        const started = performance.now();
        window.dispatchEvent(new Event('focus'));
        return {
          concealed,
          revealed: getComputedStyle(document.body).opacity === '1',
          elapsed: performance.now() - started,
        };
      });
      assert.equal(state.concealed, true, `quick return ${cycle + 1} must hide while away`);
      assert.equal(state.revealed, true, `quick return ${cycle + 1} must reveal without a blank flash`);
      assert.ok(state.elapsed < 100, `quick return ${cycle + 1} should reveal in the same event turn`);
    }
    await page.waitForTimeout(30);
    assert.equal(await page.evaluate(() => window.fixtureGets), getsBeforeQuickReturns,
      'fresh repeated returns must not wait for duplicate session GETs');

    // A stale cached check remains covered until the server confirms it.
    await page.evaluate(() => {
      window.setFixtureTime(Date.now() + 31_000);
      window.dispatchEvent(new Event('blur'));
    });
    let releaseStaleCheck, staleCheckStarted;
    const staleCheckGate = new Promise(resolve => { releaseStaleCheck = resolve; });
    const staleCheckSeen = new Promise(resolve => { staleCheckStarted = resolve; });
    await page.route('**/api/v1/account/session', async route => {
      if (route.request().method() === 'GET') {
        staleCheckStarted();
        await staleCheckGate;
      }
      await route.continue();
    });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await staleCheckSeen;
    assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).opacity), '0',
      'stale cached sessions must stay covered during server revalidation');
    releaseStaleCheck();
    await page.waitForFunction(() => document.documentElement.dataset.webSessionConcealed !== 'true');
    await page.unroute('**/api/v1/account/session');
    // A failed return check must re-authorize through a real document request,
    // not retain the opaque page forever or keep reloading on a fresh page.
    await page.evaluate(() => window.setFixtureTime(Date.now() + 31_000));
    await page.route('**/api/v1/account/session', route => route.fulfill({ status: 503, body: '' }), { times: 1 });
    const reloaded = page.waitForEvent('framenavigated', frame => frame === page.mainFrame());
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus'));
    });
    await reloaded; await page.waitForLoadState();
    await page.waitForFunction(() => typeof window.setFixtureTime === 'function');
    assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).opacity), '1');
    assert.equal(await page.locator('#private-content').evaluate(element => getComputedStyle(element).visibility), 'visible');
    await page.screenshot({ path: join(folder, 'visible-after-refresh.png') });
  }
  if (!baseline) {
    // A non-persisted initial pageshow is not a real return. Ignore it and
    // keep the cover until a later focus starts a fresh session check.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('pagehide'));
    });
    let releaseCheck;
    let checkStarted;
    const checkGate = new Promise(resolve => { releaseCheck = resolve; });
    const checkSeen = new Promise(resolve => { checkStarted = resolve; });
    await page.route('**/api/v1/account/session', async route => {
      if (route.request().method() === 'GET') {
        checkStarted();
        await checkGate;
      }
      await route.continue();
    });
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })));
    const prematureCheck = await Promise.race([
      checkSeen.then(() => true),
      page.waitForTimeout(100).then(() => false),
    ]);
    assert.equal(prematureCheck, false, 'Initial pageshow must not start return validation');
    assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).opacity), '0',
      'The private page must remain covered through initial pageshow');
    assert.equal(await page.locator('html').getAttribute('data-web-session-concealed'), 'true');
    await assertBlank('initial-pageshow-stays-covered');
    await page.evaluate(() => window.setFixtureTime(Date.now() + 31_000));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await checkSeen;
    assert.equal(await page.locator('html').getAttribute('data-web-session-concealed'), 'true');
    await assertBlank('foreground-auth-pending');
    releaseCheck();
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-tab-away') &&
      !document.documentElement.hasAttribute('data-web-session-concealed'));
    await page.unroute('**/api/v1/account/session');
    await page.goto(origin + '/head-only');
    await page.evaluate(() => {
      window.fixtureResumeNotifications = 0;
      window.addEventListener('media-panel:web-session-resume-requested', () => {
        window.fixtureResumeNotifications++;
      });
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    });
    await page.waitForTimeout(20);
    assert.equal(await page.locator('html').getAttribute('data-tab-away'), 'true');
    assert.equal(await page.evaluate(() => window.fixtureResumeNotifications), 0);
    const coverOpacity = await page.locator('body')
      .evaluate(element => getComputedStyle(element).opacity);
    const coverColor = await page.locator('html')
      .evaluate(element => getComputedStyle(element).backgroundColor);
    assert.equal(coverOpacity, '0');
    assert.equal(coverColor, 'rgb(0, 0, 0)');
    await assertBlank('parser-cover-ignores-initial-pageshow');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(() => window.fixtureResumeNotifications === 1);
    assert.equal(await page.locator('html').getAttribute('data-tab-away'), 'true');
    await page.goto(origin + '/start');
    await page.waitForSelector('#play');
  }
  await page.click('#play');
  await page.waitForFunction(() => document.querySelector('video').currentTime > 0.3);
  // This exercises the iOS eligibility branch with REAL trusted media progress;
  // it does not pretend a desktop browser is a physical iPhone native player.
  await page.evaluate(() => {
    const video = document.querySelector('video');
    Object.defineProperty(video, 'webkitDisplayingFullscreen', { configurable: true, value: true });
    video.style.position = 'fixed'; video.style.top = '-2000px';
  });
  const advance = async ms => {
    const value = await (await page.request.get(origin + '/advance?ms=' + ms)).json();
    await page.evaluate(value => window.setFixtureTime(value), value.now);
  };
  if (baseline) {
    const initialPosts = await page.evaluate(() => window.fixturePosts);
    await advance(120_000); await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.fixturePosts), initialPosts);
    await advance(120_000); await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForURL('**/sign-in');
    assert.equal(valid(), false);
    console.log(JSON.stringify({ reproduced: true, baseline, observedPlaybackPosts: 0, expiredWhileVideoAdvanced: true, folder }));
  } else {
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    assert.equal(await page.locator('video').evaluate(video => video.paused), false);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    for (let index = 0; index < 6; index++) {
      const previous = await page.evaluate(() => window.fixturePosts);
      await advance(120_000);
      await page.waitForFunction(previous => window.fixturePosts > previous, previous, { timeout: 5000 });
      assert.ok(valid());
    }
    // Use actual native PiP when requested, otherwise simulate presentation
    // state while keeping decoding/progress/pause real in every engine.
    await page.evaluate(() => {
      const video = document.querySelector('video');
      Object.defineProperty(video, 'webkitDisplayingFullscreen', { configurable: true, value: false });
    });
    if (nativePiP) {
      await page.click('#pip');
      await page.waitForFunction(() => window.fixturePiP || window.fixturePiPError);
      assert.equal(await page.evaluate(() => window.fixturePiPError), undefined);
      assert.equal(await page.evaluate(() => document.pictureInPictureElement === document.querySelector('video')), true);
    } else await page.evaluate(() => {
      Object.defineProperty(document.querySelector('video'), 'webkitPresentationMode', { configurable: true, value: 'picture-in-picture' });
    });
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    for (let index = 0; index < 3; index++) {
      const previous = await page.evaluate(() => window.fixturePosts);
      await advance(120_000);
      await page.waitForFunction(previous => window.fixturePosts > previous, previous, { timeout: 5000 });
      assert.ok(valid());
      assert.equal(await page.locator('video').evaluate(video => video.paused), false);
    }
    if (nativePiP) await page.evaluate(() => document.exitPictureInPicture());
    else await page.evaluate(() => {
      Object.defineProperty(document.querySelector('video'), 'webkitPresentationMode', { value: 'inline' });
      document.querySelector('video').dispatchEvent(new Event('webkitpresentationmodechanged'));
    });
    assert.equal(await page.locator('video').evaluate(video => video.paused), true);
    await page.screenshot({ path: join(folder, 'playing-session.png') });
    await page.goto(origin + '/start'); await page.waitForTimeout(300);
    await page.click('#play');
    await page.waitForFunction(() => !document.querySelector('video').paused);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    assert.equal(await page.locator('video').evaluate(video => video.paused), true);
    await page.evaluate(() => document.querySelector('video').play().catch(() => undefined));
    assert.equal(await page.locator('video').evaluate(video => video.paused), true);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(() => document.documentElement.dataset.webSessionConcealed !== 'true');
    // Exercise early window blur while the document STILL reports visible.
    // Polling must not uncover it. Browser chrome/tab-switcher UI itself is not
    // controllable by Playwright; these lifecycle orderings are explicit.
    const hideTimes = [], revealTimes = [];
    await page.evaluate(() => {
      const grid = document.body.appendChild(document.createElement('section'));
      grid.id = 'stress-grid';
      grid.innerHTML = '<div><a><div><span>Private</span><span>data</span></div></a></div>'.repeat(1600);
      const popover = document.body.appendChild(document.createElement('div'));
      popover.id = 'private-popover';
      popover.setAttribute('popover', 'manual');
      popover.innerHTML = '<b style="visibility:visible!important;background:white">PRIVATE POPOVER</b>';
    });
    for (let cycle = 0; cycle < 9; cycle++) {
      if (cycle === 1) await page.evaluate(() => document.querySelector('[popover]').showPopover?.());
      hideTimes.push(await page.evaluate(() => {
        const start = performance.now(); window.dispatchEvent(new Event('blur'));
        if (getComputedStyle(document.body).opacity !== '0') throw new Error('Hide was not synchronous');
        return performance.now() - start;
      }));
      assert.equal(await page.evaluate(() => document.hidden), false);
      await advance(10_000);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.waitForTimeout(100);
      assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).opacity), '0');
      if (cycle === 0) {
        await page.evaluate(() => document.querySelector('dialog').showModal());
        assert.equal(await page.locator('dialog').evaluate(element => getComputedStyle(element).visibility), 'hidden');
        await assertBlank('private-blurred-portals');
        await page.evaluate(() => document.querySelector('dialog').close());
      }
      if (cycle === 1) {
        await assertBlank('private-blurred-popover');
        await page.evaluate(() => document.querySelector('[popover]').hidePopover?.());
      }
      if (cycle === 8) await assertBlank('private-blurred-last-cycle');
      const event = ['focus', 'visibilitychange', 'pageshow'][cycle % 3];
      revealTimes.push(await page.evaluate(event => new Promise((resolve, reject) => {
        const start = performance.now();
        const timer = setTimeout(() => reject(new Error('Return did not reveal')), 3000);
        window.addEventListener('media-panel:web-media-foreground-ready', () => {
          clearTimeout(timer); resolve(performance.now() - start);
        }, { once: true });
        (event === 'visibilitychange' ? document : window).dispatchEvent(new Event(event));
      }), event));
      await page.waitForFunction(() => document.documentElement.dataset.webSessionConcealed !== 'true');
      assert.equal(await page.locator('html').getAttribute('data-tab-away'), null);
      assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).opacity), '1');
    }
    await page.evaluate(() => document.querySelector('#stress-grid').remove());
    assert.ok(Math.max(...hideTimes) < 100, 'Fixture hide must remain synchronous');
    assert.ok(Math.max(...revealTimes) < 1000, 'Fixture reveal must not add an artificial wait');
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(100);
    assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).opacity), '0');
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await page.waitForFunction(() => document.documentElement.dataset.webSessionConcealed !== 'true');
    await page.evaluate(() => document.dispatchEvent(new Event('freeze')));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(100);
    assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).opacity), '0');
    await page.evaluate(() => document.dispatchEvent(new Event('resume')));
    await page.waitForFunction(() => document.documentElement.dataset.webSessionConcealed !== 'true');
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('pagehide'));
    });
    await page.locator('html').click({ position: { x: 2, y: 2 } });
    await page.waitForFunction(() => document.documentElement.dataset.webSessionConcealed !== 'true');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await page.locator('#private-content').evaluate(element => getComputedStyle(element).visibility), 'hidden');
    await page.screenshot({ path: join(folder, 'private-background-shield.png') });
    const other = await context.newPage(); await other.goto(origin + '/control');
    await other.evaluate(async () => {
      await fetch('/logout'); localStorage.setItem('media-panel:web-session-changed', crypto.randomUUID());
    });
    // Engines may freeze a real background tab's event loop. Its content was
    // already concealed; bringing it forward must process revocation first.
    await page.bringToFront();
    await page.waitForURL('**/sign-in'); assert.equal(await page.locator('#private-content').count(), 0);
    await page.goto(origin + '/start'); await page.waitForTimeout(300); await page.goto(origin + '/private');
    await page.waitForTimeout(300); await advance(181_000);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForURL('**/sign-in');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ passed: true, browser: selected.name(), nativeEligibilitySimulated: true,
      nativeMediaEventsReal: true, playbackMinutesSimulated: 12, backgroundShield: true,
      blurWhileVisible: true, backgroundPollingConcealed: true, privatePortalsConcealed: true,
      pagehideAndFreeze: true, lifecycleOrderingsSimulated: true,
      refreshedWithHasFocusFalse: true, missingAbortSignalStatics: true,
      visibleReturnWithoutFocus: true, failedReturnReloads: true, trustedInputRecovery: true,
      hideMilliseconds: hideTimes, revealMilliseconds: revealTimes,
      normalVideoPaused: true, lateRestartBlocked: true, pictureInPictureMinutesSimulated: 6,
      pictureInPictureEligibilitySimulated: !nativePiP, nativePictureInPictureReal: nativePiP,
      crossTabSignOut: true, inactivityAfterPlayback: true, checks, folder }));
  }
} catch (error) {
  console.error('Web session playback audit failed:', error);
  throw error;
} finally {
  server.closeAllConnections?.();
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await new Promise(resolve => setTimeout(resolve, 200));
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      break;
    }
    catch (error) {
      if (!existsSync(folder)) break;
      try { await rmdir(folder); break; }
      catch (directoryError) {
        if (directoryError?.code === 'ENOENT') break;
      }
      if (attempt >= 4 || !['ENOTEMPTY', 'EBUSY', 'EPERM'].includes(error?.code)) throw error;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
}
