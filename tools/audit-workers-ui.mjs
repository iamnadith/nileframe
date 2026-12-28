import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const { build } = require('esbuild'), { chromium, webkit } = require('playwright-core');
const postcss = require('postcss'), tailwind = require('@tailwindcss/postcss');
const output = process.env.NILEFRAME_UI_AUDIT_OUTPUT || join(root, 'scratch', 'workers-ui');
await mkdir(output, { recursive: true });
async function captureMain(page, options) {
 await page.evaluate(()=>scrollTo(0,0));
 const clip=await page.locator('main').last().evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y+scrollY,width:r.width,height:Math.min(r.height,innerHeight-r.y)}});
 await page.screenshot({...options,clip});
}
const adminLayoutSource = await readFile(join(root,'app/admin/layout.tsx'),'utf8');
const adminLayoutClass = adminLayoutSource.match(/<div className="([^"]+)"/)?.[1];
assert.ok(adminLayoutClass,'Use the actual parent admin layout spacing');
const initial = { revision: 1, completed: true, values: { NEXT_PUBLIC_DOMAIN: 'https://panel.example.test', GITHUB_CLIENT_ID: '', GITHUB_CLIENT_SECRET: '' }, configuredSecrets: [], pendingBuild: [] };
const entry = `import React,{useState}from'react';import{createRoot}from'react-dom/client';import WorkersConsole from './src/admin/workers/WorkersConsole';import ProcessingConfigurationForm from './src/admin/config/ProcessingConfigurationForm';import AdminInfoNav from './src/admin/AdminInfoNav';import AppGrid from './src/components/AppGrid';import NavClient from './src/app/NavClient';import{PROCESSING_SETTINGS_DEFAULTS}from'./src/processing/settings-schema';import Insights from './src/admin/insights/AdminAppInsightsClient';import AdminUsers from './src/admin/AdminUsersClient';import MediaHeader from './src/media/MediaHeader';import AdminInfoPage from './src/admin/AdminInfoPage';import AdminPageTransition from './src/admin/AdminPageTransition';import AdminNavClient from './src/admin/AdminNavClient';import SettingsClient from './src/admin/config/AdminAppConfigurationClient';import SettingsSidebar from './src/admin/config/AdminAppConfigurationSidebar';import AdminNavigationProvider from './src/admin/AdminNavigationActions';import AdminHeaderProvider,{AdminNavigationDock} from './src/app/AdminHeaderProvider';
const users=Array.from({length:20},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),name:i===0?'Alex Morgan':i===1?'Taylor Williams':i===2?'Jordan Lee':'Panel member '+(i+1),firstName:'Alex',lastName:'Morgan',email:'member'+i+'@example.test',role:i===0?'superadmin':i===1?'admin':'user',status:i===2?'disabled':'active',registrationApproval:i===2?'pending':'approved',createdAt:new Date().toISOString()}));
function App(){
 const[pageLoading,setPageLoading]=useState(false),[glassy,setGlassy]=useState(true);window.__setPageLoading=setPageLoading;window.__setGlassy=value=>{document.documentElement.dataset.headerGlassy=String(value);setGlassy(value)};const[cfg,setCfg]=useState({...${JSON.stringify(initial)},completed:!location.search.includes('incomplete=1'),pendingBuild:location.search.includes('rebuild=1')?['NEXT_PUBLIC_META_TITLE']:[]}),[settings,setSettings]=useState({...PROCESSING_SETTINGS_DEFAULTS});
 window.__applyCfg=setCfg;window.__applySettings=setSettings;
 const current=location.pathname;
 const mediaPage=['/admin/media','/admin/uploads','/admin/processing','/admin/albums','/admin/categories','/admin/studios','/admin/performers','/admin/content-types','/admin/tags'].some(path=>current===path);
 const mediaItems=[['Media','media',1280],['Uploads','uploads',0],['Processing','processing',3],['Albums','albums',12],['Categories','categories',8],['Studios','studios',7],['Performers','performers',25],['Content types','content-types',4],['Tags','tags',84]].map(([label,slug,count])=>({label,href:'/admin/'+slug,count}));
 const settingsContent=<SettingsClient configuration={cfg} connectionErrors={{}} hasDatabase postgresProvider="neon" isPostgresSslEnabled hasDriveStorage currentStorage="drive" hasAuthSecret hasLocale locale="en-US" hasDomain domain="https://panel.example.test" isMetaTitleConfigured metaTitle="Example library" isMetaDescriptionConfigured metaDescription={'Long settings content '+('a-long-library-value-without-a-space'.repeat(20))} socialKeys={[]} pageScriptUrls={[]} areInternalToolsEnabled={false} secret="fixture-only" processingSettings={settings} applicationSettings={{staticMediaPages:false,staticMediaOgImages:false,staticMediaCategories:false,staticMediaCategoryOgImages:false}} siteAccessSettings={{}}/>;
 const details=current==='/admin/insights'?<><div className="mb-5 flex items-center justify-between gap-3"><h1 className="text-xl font-medium">Insights</h1></div><Insights nextVersion="16.5.1" codeMeta={{owner:'fixture',repo:'media-panel',branch:'main',urlBranch:'#',urlOwner:'#',urlRepo:'#',urlCommit:'#',didError:false}} insights={location.search?{noConfiguredMetaTitle:true,noConfiguredMetaDescription:true}:{}} usedDeprecatedEnvVars={[]} mediaStats={{mediaCount:1280,hiddenMediaCount:24,mediaCountNeedSync:0,categoriesCount:8,camerasCount:4,albumsCount:12,lensesCount:9,studiosCount:7,performersCount:25,tagsCount:84,filmsCount:3,focalLengthsCount:8,yearsCount:5,mediaCounts:{photos:960,videos:320,total:1280},mediaCountsHidden:{photos:20,videos:4,total:24}}}/></>:<WorkersConsole githubConfiguration={cfg} processingEnabled={settings.videoProcessingEnabled} configurationRevision={cfg.revision} configuration={<ProcessingConfigurationForm settings={settings} githubConfiguration={cfg} connectionSettings={{hasOrchestratorSecret:true,hasProcessorSecret:true,usingEnvironmentFallback:false,orchestratorBaseUrl:'https://worker.example.test'}}/>}/>;
 const content=current==='/admin/settings'?<AppGrid contentSide={<SettingsSidebar areInternalToolsEnabled={false}/>} contentMain={<main aria-label="Panel settings" className="flex min-w-0 justify-center pb-10 pt-3 text-main">{settingsContent}</main>}/>:mediaPage?<AppGrid contentMain={<main className="min-h-[1800px] pt-3"><h1>Media management</h1></main>}/>:current==='/admin/users'?<main><AdminUsers users={users} totalUsers={26} pageNumber={1} pageSize={20} currentUserId={users[0].id} currentUserRole="superadmin" creatingUser={false} approvalRequired={!location.search.includes('approval=off')}/></main>:current==='/gallery-reference'?<AppGrid contentMain={<main><MediaHeader photos={[]} entity="Video library" entityDescription="1,280 videos"/></main>}/>:current==='/admin/insights'?<main><AdminInfoPage>{details}</AdminInfoPage></main>:<AppGrid contentMain={<main className="w-full min-w-0 pb-10 pt-3 text-main">{details}</main>}/>;
 return <div data-site-layout className="mx-3 lg:mx-6"><NavClient user={{name:'Alex Morgan',email:'alex@example.test'}} animate={false} glassy={glassy}/><main data-root-main><div data-page-content className="min-h-[16rem] mb-12 sm:min-h-[30rem]">{current.startsWith('/admin')?<div className={${JSON.stringify(adminLayoutClass)}}><AdminPageTransition><div className="flex min-w-0 flex-col" data-system-layout>{mediaPage?<AdminNavClient items={mediaItems}/>:<AppGrid contentMain={<AdminNavigationDock><AdminInfoNav/></AdminNavigationDock>}/>} {pageLoading?<div className="min-h-[1200px]">Loading page</div>:content}</div></AdminPageTransition></div>:content}</div></main><footer data-fixture-footer className="h-40"/></div>
}
createRoot(document.getElementById('app')).render(<AdminHeaderProvider><AdminNavigationProvider><App/></AdminNavigationProvider></AdminHeaderProvider>);`;
const fixtures = {
  'sort-settings': "export const APP_DEFAULT_SORT_BY='createdAt';export const DEFAULT_SORT_BY_OPTIONS=[{sortBy:'createdAt',configKey:'CREATED_AT'}];",
  media: "export const formattedDateRangeForMedia=()=>({start:'2021',end:'2026',descriptionWithSpaces:'2021 - 2026'});export const titleForMedia=p=>p.title;",
  insights: "export const hasTemplateRecommendations=i=>Object.values(i).some(Boolean);",
  env: "import React from'react';export default function Env({variable}){return <code>{variable}</code>}",
  actions: "export async function setUserStatusAction(){return{}};export async function saveUserAction(){return{}};export async function deleteUserAction(){return{}}",
  approvals: "export async function getPendingRegistrationsAction(){return{users:[],total:0,reviewBefore:'2026-12-23T00:00:00.000Z'}};export async function reviewRegistrationsAction(){return{}}",
  animate: "import React from'react';export default function Animate({items,className}){return <div className={className}>{items}</div>}",
  apptext: "export const useAppText=()=>({admin:{uploadPlural:'Uploads'},photo:{photo:'Media'},utility:{paginate:(a,b)=>a+' / '+b,paginateAction:(a,b)=>a+' / '+b}})",
  none: "export default function None(){return null}",
  components: "export const GRID_GAP_CLASSNAME='gap-3'",

  router: `export const usePathname=()=>location.pathname;export const useRouter=()=>({refresh(){},push(url){window.__lastNavigation=url},replace(){},back(){}});export const useLinkStatus=()=>({pending:false});`,
  link: `import React from'react';export default function Link({children,icon,prefetch,onNavigate,onPrefetch,trackLoadingStatus,flickerThreshold,hrefRef,loader,...props}){return <a {...props} ref={hrefRef}>{icon}{typeof children==='function'?children({isLoading:false}):children}</a>}`,
  state: `export const useAppState=()=>({hasLoadedWithAnimations:true,isUserSignedIn:true,isUserSignedInEager:true,isCheckingAuth:false,isAccountIdentityPending:false,userId:'fixture-user',userEmail:'alex@example.test',userName:'Alex Morgan',canManageConfiguration:true,canManageUsers:true,signOutAndRefresh:async()=>true,uploadState:{clientUploads:[]},startUpload:()=>{window.__uploadStarted=(window.__uploadStarted||0)+1}});`,
  config: `export const GRID_HOMEPAGE_ENABLED=true,SHOULD_PREFETCH_ALL_LINKS=false,COLLAPSE_SIDEBAR_CATEGORIES=false;export const TEMPLATE_REPO_BRANCH='main',TEMPLATE_REPO_OWNER='fixture',TEMPLATE_REPO_NAME='panel',VERCEL_GIT_COMMIT_SHA_SHORT='abc1234',VERCEL_GIT_COMMIT_MESSAGE='Keep media processing reliable',TEMPLATE_REPO_URL_FORK='#',TEMPLATE_REPO_URL_README='#',USED_DEPRECATED_ENV_VARS=[];`,
  paths: `export const PATH_ADMIN_MEDIA_UPDATES='/admin/media/updates';export const PATH_ROOT='/',PATH_ADMIN_MEDIA='/admin/media',PATH_FAVORITES='/favorites',PATH_PROFILE='/profile',PATH_PANELS='/panels',PATH_SETUP='/setup',PATH_ADMIN_SETTINGS='/admin/settings',PATH_ADMIN_INSIGHTS='/admin/insights',PATH_ADMIN_WORKERS='/admin/workers',PATH_ADMIN_USERS='/admin/users';export const PATH_ADMIN_ALBUMS='/admin/albums',PATH_ADMIN_CATEGORIES='/admin/categories',PATH_ADMIN_PROCESSING='/admin/processing',PATH_ADMIN_TAGS='/admin/tags',PATH_ADMIN_UPLOADS='/admin/uploads',PATH_FEED_JSON='/feed.json',PATH_RSS_XML='/rss.xml';export const isPathTopLevelAdmin=p=>p.startsWith('/admin/');export const getCanonicalAdminMediaPath=(p='')=>p;export const isPathAdmin=p=>p.startsWith('/admin');export const isPathFull=p=>p.startsWith('/full');export const isPathGrid=p=>p.startsWith('/grid');export const isPathSignIn=p=>p.startsWith('/sign-in');export const checkPathPrefix=(p,s)=>p===s||p.startsWith(s+'/');`,
  back: `export const subscribeToHeaderBackChanges=()=>()=>{};export const getHeaderBackSnapshot=()=>location.search.includes('back=1')?'/grid':undefined;export const goBack=()=>{};export const goBackOrReplace=()=>{};`,
  views: `import React from'react';import SwitcherItem from ${JSON.stringify(join(root,'src/components/switcher/SwitcherItem.tsx'))};export default function Views({backControl,currentSelection}){return <div className="flex shrink-0 items-center"><div className="site-header-controls site-header-glass mr-1.5 flex overflow-hidden rounded-md sm:mr-2">{backControl}<SwitcherItem icon={<span>F</span>} ariaLabel="Full" href={currentSelection==='full'?undefined:'/full'} active={currentSelection==='full'} noPadding/><SwitcherItem icon={<span>G</span>} ariaLabel="Grid" onClick={()=>{}} active={currentSelection==='grid'} noPadding/><SwitcherItem icon={<span>S</span>} ariaLabel="Search" onClick={()=>{}} noPadding/><div data-active={currentSelection==='admin'||undefined} data-admin-trigger><SwitcherItem icon={<span>A</span>} ariaLabel="Admin Menu" onClick={()=>{}} active={currentSelection==='admin'} noPadding/></div><SwitcherItem icon={<span>R</span>} ariaLabel="Sort" onClick={()=>{}} noPadding/></div></div>}`,
  tooltip: `export default function Tooltip({children}){return children}`,
  toast: `export const toastSuccess=()=>{};export const toastWarning=()=>{};`,
  retry: `import React from'react';export default function Retry(){return <button>Retry upload</button>}`,
  error: `import React from'react';export default function Error(){return <button aria-label="Processing error">Details</button>}`,
  modal: `import React from'react';export default function Modal({onClose}){return <div role="dialog" aria-label="Queue fixture"><button onClick={onClose}>Close queue</button></div>}`,
  installation: `export async function createProcessorSetupAction(name){return(await fetch('/fixture/setup',{method:'POST',body:JSON.stringify({name})})).json()}export async function processorSetupStatusAction(){return(await fetch('/fixture/setup/status')).json()}`,
  processing: `import{parseProcessingSettings}from'@/processing/settings-schema';export async function saveProcessingSettingsAction(_,form){const settings=parseProcessingSettings(Object.fromEntries(form));window.__applySettings(settings);return{saved:true}}`,
  settings: `export async function saveConfigurationAction(revision,updates){const data=await(await fetch('/fixture/github-settings',{method:'POST',body:JSON.stringify({revision,updates})})).json();window.__applyCfg(data.configuration);return data}export async function checkConfigurationConnectionsAction(){return{}}`,
};
const bundle = await build({ stdin: { contents: entry, resolveDir: root, loader: 'tsx' }, bundle: true, write: false, platform: 'browser', jsx: 'automatic', tsconfig: join(root, 'tsconfig.json'), plugins: [{ name: 'isolated-fixtures', setup(builder) {
  builder.onResolve({filter:/.*/},args=>{
    const p=args.path;let fixture;
    if(/(?:SiteAccessConfigurationForm|StaticOptimizationForm|GroupSettings)$/.test(p))fixture='none';else if(p==='@/media/sort'&&args.importer.endsWith('AdminAppConfigurationClient.tsx'))fixture='sort-settings';else if(p==='@/media'||p==='.'&&args.importer.endsWith('MediaHeader.tsx'))fixture='media';else if(p==='.'&&args.importer.endsWith('AdminAppInsightsClient.tsx'))fixture='insights';else if(p==='@/components/EnvVar')fixture='env';else if(p==='@/auth/actions')fixture='actions';else if(p==='@/auth/registration-approval-actions')fixture='approvals';else if(p.endsWith('/AnimateItems'))fixture='animate';else if(p==='@/i18n/state/client')fixture='apptext';else if(p.endsWith('/MediaPrevNextActions')||p.endsWith('/ShareButton'))fixture='none';else if(p==='@/components')fixture='components';
    if(fixture)return{path:fixture,namespace:'fixture'};
    if(p==='next/navigation')fixture='router';else if(p==='next/link'||/LinkWith(?:Status|IconLoader|LoaderBackground)$/.test(p))fixture='link';
    else if(p==='@/app/AppState')fixture='state';else if(p==='@/app/path')fixture='paths';
    else if(p==='@/app/config'||p==='./config'&&args.importer.endsWith('NavClient.tsx'))fixture='config';
    else if(p==='@/utility/back-navigation')fixture='back';else if(p.endsWith('/AppViewSwitcher'))fixture='views';
    else if(p.endsWith('/Tooltip'))fixture='tooltip';else if(p==='@/toast')fixture='toast';
    else if(p.endsWith('/AdminRegistrationRetryButton'))fixture='retry';else if(p.endsWith('/AdminRegistrationErrorButton'))fixture='error';
    else if(p==='./BackendLogsModal'||p==='./BackendQueueModal')fixture='modal';
    else if(p==='@/processing/installation-actions')fixture='installation';else if(p==='@/processing/settings-actions')fixture='processing';
    else if(p==='@/configuration/actions')fixture='settings';else if(p==='./actions'&&/[\\/]configuration[\\/]ConfigurationEditor\.tsx$/.test(args.importer))fixture='settings';
    if(fixture)return{path:fixture,namespace:'fixture'};
  });
  builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:fixtures[args.path],loader:'tsx',resolveDir:root}));
} }] });
const css = await postcss([tailwind({base:root})]).process(await readFile(join(root,'tailwind.css'),'utf8'),{from:join(root,'tailwind.css')});
const now=new Date().toISOString(),requests=[];
const account={id:'22',login:'fixture-administrator-account',enabled:true,worker_limit:2,error:null,checked_at:now,provision_state:'ready',discovery_page:1,backoff_until:null,external_active:0};
const repository={id:'11',account_id:'22',full_name:account.login+'/a-long-renamed-repository',enabled:true,ready_sha:'a'.repeat(40)};
const inventory={oauthConfigured:false,accounts:[account],repositories:[repository],servers:[{id:'33333333-3333-4333-8333-333333333333',name:'Ubuntu workstation',online:true,touched_at:now,revoked_at:null},{id:'44444444-4444-4444-8444-444444444444',name:'Windows video processing server',online:false,touched_at:now,revoked_at:null}],runs:[{id:'11111111-1111-4111-8111-111111111111',account_id:'22',repository_name:repository.full_name,state:'in_progress',url:'https://github.com/fixture/repo/actions/runs/123',busy:true,conclusion:null,created_at:now}]};
const status={configured:true,connected:true,checkedAt:now,pending:3,processing:1,failed:1,storageProvider:'drive',build:'fixture-build',registrationOwner:'worker',registrationQueue:{detected:2,registering:1,error:0,total:3},deletionQueue:{pending:0,processing:0,failed:0},processors:[{processor_id:'fixture-processor',platform:'linux',state:'processing',last_seen_at:now}],activeJobs:[{id:'sample-one',title:'A video with a very long descriptive title that should wrap cleanly on narrow screens',transcode_status:'processing',transcode_error:'Generating mobile-compatible stream: 58%',updated_at:now},{id:'sample-two',title:'Another video',transcode_status:'failed',transcode_error:'Fixture processing failure',updated_at:now}],registrationJobs:[{url:'https://fixture.example.test/upload.mp4',file_name:'new-upload.mp4',status:'registering',extension:'mp4',uploaded_at:now,updated_at:now}]};
let failRead=false,setupState='waiting';
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://fixture').pathname;
 if(path==='/bundle.js'){res.setHeader('content-type','text/javascript');return res.end(bundle.outputFiles[0].text)}
 if(path==='/style.css'){res.setHeader('content-type','text/css');return res.end(css.css)}
 if(path.startsWith('/api/')||path.startsWith('/fixture/')){
  res.setHeader('content-type','application/json');let body='';for await(const chunk of req)body+=chunk;
  if(req.method==='POST')requests.push({path,...JSON.parse(body||'{}')});
  if(path==='/api/workers'){
   if(req.method==='POST'){const data=JSON.parse(body);if(data.action==='configure'){account.worker_limit=data.limit;account.enabled=data.enabled}if(data.action==='disconnect'){res.statusCode=409;return res.end(JSON.stringify({error:'Wait for its active runs to finish.'}))}if(data.action==='pause-server')inventory.servers.find(worker=>worker.id===data.id).paused=data.paused;
   if(['cancel','drain'].includes(data.action)){const run=inventory.runs.find(row=>row.id===data.run);run.state='draining';run.stop_requested=data.action==='cancel';}
   if(data.action==='revoke-server')inventory.servers.find(worker=>worker.id===data.id).revoked_at=now;}
   else if(failRead){res.statusCode=503;return res.end(JSON.stringify({error:'Temporary inventory outage'}))}
   return res.end(JSON.stringify(inventory));
  }
  if(path==='/api/processing/status')return res.end(JSON.stringify(status));
  if(path==='/fixture/setup')return res.end(JSON.stringify({code:'c'.repeat(43),instance:'55555555-5555-4555-8555-555555555555',panel:'https://panel.example.test',expiresAt:new Date(Date.now()+600000).toISOString()}));
  if(path==='/fixture/setup/status')return res.end(JSON.stringify({state:setupState}));
  if(path==='/fixture/github-settings'){const{revision,updates}=JSON.parse(body);inventory.oauthConfigured=true;return res.end(JSON.stringify({configuration:{...initial,revision:revision+1,values:{...initial.values,...updates,GITHUB_CLIENT_SECRET:''},configuredSecrets:['GITHUB_CLIENT_SECRET']}}))}
  return res.end('{}');
 }
 res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="en" data-header-glassy="true"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body style="display:block;margin:0"><div id="app"></div><script src="/bundle.js"></script></body></html>');
}).listen(0,'127.0.0.1');await once(server,'listening');const origin=`http://127.0.0.1:${server.address().port}`;
const browser=process.env.NILEFRAME_UI_AUDIT_ENGINE==='webkit'?await webkit.launch({headless:true}):await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:390,height:950}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.__copied=value}}}));
 for(const width of[320,390,768,1440])for(const theme of['light','dark']){
  await page.setViewportSize({width,height:950});await page.goto(origin+'/admin/tags');await page.getByRole('navigation',{name:'Media administration'}).waitFor();
  await page.evaluate(theme=>document.documentElement.classList.toggle('dark',theme==='dark'),theme);await page.waitForTimeout(100);
  const navigation=page.getByRole('navigation',{name:'Media administration'}),viewport=page.locator('[data-admin-media-scroll]');
  assert.equal(await navigation.getByRole('link').count(),9,'Every media section must stay reachable');
  const geometry=await navigation.evaluate(nav=>{const outer=nav.closest('.admin-header-continuation'),n=nav.getBoundingClientRect(),o=outer.getBoundingClientRect(),active=nav.querySelector('[aria-current="page"]');return{height:n.height,outerHeight:o.height,left:n.left-o.left,right:o.right-n.right,bottom:o.bottom-n.bottom,radius:getComputedStyle(active).borderRadius}});
  assert.deepEqual(geometry,{height:32,outerHeight:40,left:8,right:8,bottom:8,radius:'14px'});
  const selected=await viewport.evaluate(el=>{const a=el.querySelector('[aria-current="page"]').getBoundingClientRect(),v=el.getBoundingClientRect();return{left:a.left,right:a.right,viewportLeft:v.left,viewportRight:v.right,scroll:el.scrollLeft,overflow:el.scrollWidth>el.clientWidth}});
  assert.ok(selected.left>=selected.viewportLeft-1&&selected.right<=selected.viewportRight+1,'The selected media section must reveal itself horizontally');
  if(width<=390){assert.ok(selected.overflow);assert.ok(selected.scroll>0);}
  const upload=navigation.getByRole('button',{name:'Upload media'}),uploadX=(await upload.boundingBox()).x;
  await viewport.evaluate(el=>{el.scrollLeft=0});assert.equal((await upload.boundingBox()).x,uploadX,'Upload must remain outside the scrolling links');
  await upload.click();assert.equal(await page.evaluate(()=>window.__uploadStarted),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Media selector must not widen the document');
  await page.evaluate(()=>scrollTo(0,400));assert.equal(Math.round(await navigation.evaluate(el=>el.getBoundingClientRect().top)),64,'Media selector stays directly beneath the header');
  if(width===320&&theme==='light'){
   await page.evaluate(()=>{const footer=document.querySelector('[data-fixture-footer]');footer.style.height='1200px'});
   for(const glass of[true,false]){
    await page.evaluate(glass=>window.__setGlassy(glass),glass);
    for(const y of[0,350,1200,100000,500,0]){
     await page.evaluate(y=>scrollTo(0,y),y);
     const pinned=await page.evaluate(()=>({header:document.querySelector('[data-site-header]').getBoundingClientRect().top,selector:document.querySelector('[data-admin-navigation-content]').getBoundingClientRect().top}));
     assert.deepEqual(pinned,{header:0,selector:64},'Both navigation rows stay pinned even beyond the page container, with glass on or off');
    }
   }
   await page.evaluate(()=>{window.__setGlassy(true);document.querySelector('[data-fixture-footer]').style.height=''});
  }
  await viewport.evaluate(el=>{el.scrollLeft=el.scrollWidth});
  if([390,1440].includes(width))await page.screenshot({path:join(output,'media-navigation-'+theme+'-'+width+'.png')});

  await page.goto(origin+'/admin/settings');const settingsMain=page.getByRole('main',{name:'Panel settings'});await settingsMain.waitFor();
  await page.evaluate(theme=>document.documentElement.classList.toggle('dark',theme==='dark'),theme);
  assert.equal(await page.getByRole('heading',{name:'Settings',exact:true}).count(),0);
  assert.equal(await settingsMain.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)','Settings keeps its cards without a tinted outer container');
  assert.equal(await settingsMain.locator('a[aria-label="Manage Nileframe Access"]').getAttribute('href'),'/admin/settings/access');
  const actions=await settingsMain.locator('[data-setting-title-row]').evaluateAll(rows=>rows.flatMap(row=>[...row.querySelectorAll('button,a,[role="switch"]')].map(control=>{const r=row.getBoundingClientRect(),c=control.getBoundingClientRect(),label=control.querySelector('span.hidden');return{inside:c.left>=r.left-1&&c.right<=r.right+1,center:Math.abs((c.top+c.bottom-r.top-r.bottom)/2),icon:!!control.querySelector('svg'),label:label?getComputedStyle(label).display:null}})));
  assert.ok(actions.length>20,'Settings actions should be present in their title rows');assert.ok(actions.every(action=>action.inside),'Title actions must fit inside their rows');
  assert.ok(actions.filter(action=>action.label!==null).every(action=>action.icon&&(width<640?action.label==='none':action.label!=='none')),'Settings actions show icons on mobile and icon with text on larger screens');
  const alignment=await settingsMain.locator('[data-setting-title-row]').evaluateAll(rows=>rows.map(row=>{const title=row.firstElementChild,card=row.closest('[data-score-card-row]'),icon=card.firstElementChild.firstElementChild,t=title.getBoundingClientRect(),i=icon.getBoundingClientRect(),style=getComputedStyle(title);return Math.abs(t.top+parseFloat(style.paddingTop)+parseFloat(style.lineHeight)/2-i.top-i.height/2)}));assert.ok(alignment.every(offset=>offset<=1),'Settings titles align with their left status icons');
  for(const button of await settingsMain.locator('[data-setting-title-row] [data-slot="button"]').all()){
   const offset=await button.evaluate(el=>{const b=el.getBoundingClientRect(),icon=el.querySelector('svg').getBoundingClientRect(),label=el.querySelector('span.hidden'),visible=label&&getComputedStyle(label).display!=='none',end=visible?label.getBoundingClientRect().right:icon.right;return{x:Math.abs((icon.left+end-b.left-b.right)/2),y:Math.abs((icon.top+icon.bottom-b.top-b.bottom)/2)}});assert.ok(offset.x<=1&&offset.y<=1,'Edit and Manage button contents stay centered');
  }
  const content=await settingsMain.getByText(/^Long settings content /).evaluate(el=>({overflow:getComputedStyle(el.parentElement).overflowY,width:el.getBoundingClientRect().width,available:el.parentElement.getBoundingClientRect().width}));
  assert.equal(content.overflow,'visible','Long setting values flow with the page instead of creating nested scroll areas');assert.ok(content.width<=content.available+1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Settings must not have horizontal document overflow');
  if([390,1440].includes(width))await captureMain(page,{path:join(output,'settings-'+theme+'-'+width+'.png')});
 }
 await page.setViewportSize({width:390,height:950});await page.getByRole('button',{name:'Manage Google sign-in',exact:true}).click();
 const googleDialog=page.getByRole('dialog');await googleDialog.getByLabel('Google client ID',{exact:true}).waitFor();await page.keyboard.press('Escape');await googleDialog.waitFor({state:'hidden'});
 await page.goto(origin+'/admin/settings?rebuild=1&incomplete=1');await page.getByRole('alert').getByText('Rebuild required',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Finish setup',exact:true}).count(),0);assert.equal(await page.getByText(/Settings are saved in the database/).count(),0);
 await page.screenshot({path:join(output,'settings-rebuild-notice.png')});
 await page.addInitScript(()=>{const interval=window.setInterval.bind(window);window.setInterval=(callback,delay,...args)=>interval(callback,delay===15000?250:delay,...args)});
 await page.goto(origin+'/admin/workers');await page.getByRole('heading',{name:'Workers',exact:true}).waitFor();await page.getByRole('progressbar').waitFor();
 await page.getByRole('navigation',{name:'Administration'}).getByRole('button',{name:'Add worker',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Refresh',exact:true}).count(),0,'The old Workers header refresh button stays removed');
 for(const width of[320,390,768,1024,1440,1920])for(const theme of['light','dark']){
  await page.setViewportSize({width,height:950});await page.evaluate(theme=>document.documentElement.classList.toggle('dark',theme==='dark'),theme);
  for(const tab of['Activity','Workers','Configuration']){
   await page.getByRole('tab',{name:tab,exact:true}).click();await page.waitForTimeout(100);
   if(!await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)){
    console.log(await page.locator('body *').evaluateAll(elements=>elements.filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.right>innerWidth+1||r.left<0)}).slice(0,20).map(e=>({tag:e.tagName,class:e.className,width:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right,text:e.textContent.slice(0,80)}))));
    await page.screenshot({path:join(output,'overflow.png'),fullPage:true});
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Horizontal overflow: ${width} ${theme} ${tab}`);
   if(tab==='Workers' && await page.getByRole('spinbutton',{name:account.login+' maximum workers'}).count()){
    for(const control of [page.getByRole('spinbutton',{name:account.login+' maximum workers'}),page.getByRole('button',{name:'Save limit',exact:true})]){
     const box=await control.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.closest('section').getBoundingClientRect();return{left:a.left,right:a.right,width:a.width,cardLeft:b.left,cardRight:b.right}});
     assert.ok(box.width>=40&&box.left>=box.cardLeft&&box.right<=box.cardRight,'Worker controls must fit inside their card');
    }
   }
   if(tab==='Activity'&&width>=1280){
    const positions=await Promise.all(['Media processing','Registration intake','Deletion cleanup'].map(name=>page.getByRole('group',{name:name+' counts',exact:true}).evaluate(el=>el.querySelector('.grid > div').getBoundingClientRect().top)));
    assert.ok(Math.max(...positions)-Math.min(...positions)<=1,'Workload values must line up across desktop columns');
   }
   const admin=await page.getByRole('navigation',{name:'Administration'}).evaluate(element=>({scroll:element.scrollWidth,width:element.clientWidth,border:getComputedStyle(element).borderBottomWidth,height:element.getBoundingClientRect().height,selectedRadius:getComputedStyle(element.querySelector('[aria-current="page"]')).borderRadius}));assert.ok(admin.scroll<=admin.width);assert.equal(admin.border,'0px');assert.equal(admin.height,32,'Admin tabs must stay compact');assert.equal(admin.selectedRadius,'14px');
   if([390,1440].includes(width))await captureMain(page,{path:join(output,`${tab.toLowerCase()}-${theme}-${width}.png`)});
  }
  const positions=await page.evaluate(()=>{const group=document.querySelector('.site-header-controls').getBoundingClientRect(),avatar=document.querySelector('.site-header-avatar').getBoundingClientRect(),slot=document.querySelector('.site-header-avatar-slot').getBoundingClientRect(),arrow=document.querySelector('.site-header-avatar-chevron').getBoundingClientRect();return{groupRight:group.right,avatarLeft:avatar.left,avatarRight:avatar.right,slotRight:slot.right,arrowLeft:arrow.left}});
  assert.ok(positions.avatarLeft>=positions.groupRight);assert.ok(positions.avatarLeft-positions.groupRight<=24);if(width===390)assert.ok(positions.avatarLeft-positions.groupRight<=16,'Mobile avatar gap stays compact');assert.ok(positions.avatarRight<=width);assert.ok(positions.arrowLeft>=positions.slotRight);
  const adminFills=await page.evaluate(()=>['.site-header-controls','.site-header-avatar','[data-site-header]'].map(selector=>getComputedStyle(document.querySelector(selector)).backgroundColor));assert.equal(adminFills[0],adminFills[2],'Admin header controls must match the header background');assert.equal(adminFills[1],adminFills[2],'Admin avatar must match the header background');
 }
 await page.setViewportSize({width:390,height:950});await page.getByRole('tab',{name:'Activity',exact:true}).click();await page.getByRole('progressbar').waitFor();await page.evaluate(()=>scrollTo(0,0));
 const localGap=await page.getByRole('tablist',{name:'Worker views'}).evaluate(list=>list.getBoundingClientRect().top-document.querySelector('[data-admin-navigation-content]').getBoundingClientRect().bottom);assert.ok(localGap>=0&&localGap<=16,'Worker views should follow the main navigation without a redundant heading row');
 await page.emulateMedia({reducedMotion:'no-preference'});await page.goto(origin+'/admin/workers');await page.getByRole('progressbar').waitFor();
 const initialGap=await page.evaluate(()=>document.querySelector('nav[aria-label="Administration"]').getBoundingClientRect().top-document.querySelector('[data-site-header]').getBoundingClientRect().bottom);assert.equal(initialGap,0,'Initial admin gap must be removed from the parent layout too');
 assert.equal(await page.locator('[data-system-layout]').evaluate(el=>getComputedStyle(el).animationName),'none','The selector must not move with page entrance animation');
 await page.emulateMedia({reducedMotion:'reduce'});
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.classList.toggle('dark',theme==='dark'),theme);await page.waitForTimeout(220);await page.evaluate(()=>scrollTo(0,320));
  const glass=await page.evaluate(()=>{
   const header=document.querySelector('[data-site-header]'),nav=document.querySelector('nav[aria-label="Administration"]'),surface=nav.closest('.admin-header-continuation'),active=nav.querySelector('[aria-current="page"]'),inactive=nav.querySelector('a:not([aria-current])');
   return{headerBlur:getComputedStyle(header.closest('.admin-header-surface')).backdropFilter,selectorBlur:getComputedStyle(surface).backdropFilter,gap:nav.getBoundingClientRect().top-header.getBoundingClientRect().bottom,headerLeft:header.getBoundingClientRect().left,selectorLeft:surface.getBoundingClientRect().left,headerRight:header.getBoundingClientRect().right,selectorRight:surface.getBoundingClientRect().right,headerFill:getComputedStyle(header).backgroundColor,selectorFill:getComputedStyle(nav).backgroundColor,backgroundHeight:surface.getBoundingClientRect().height,leftInset:nav.getBoundingClientRect().left-surface.getBoundingClientRect().left,rightInset:surface.getBoundingClientRect().right-nav.getBoundingClientRect().right,bottomInset:surface.getBoundingClientRect().bottom-nav.getBoundingClientRect().bottom,separate:!header.contains(nav)&&!nav.contains(header),active:getComputedStyle(active,'::before').backgroundColor,inactive:getComputedStyle(inactive).backgroundColor};
  });assert.equal(glass.headerBlur,'blur(16px)');assert.equal(glass.selectorBlur,'none');assert.ok(glass.separate);assert.equal(glass.gap,0);assert.equal(glass.backgroundHeight,40);assert.equal(glass.leftInset,8);assert.equal(glass.rightInset,8);assert.equal(glass.bottomInset,8);assert.ok(Math.abs(glass.headerLeft-glass.selectorLeft)<=1);assert.ok(Math.abs(glass.headerRight-glass.selectorRight)<=1);assert.equal(glass.headerFill,'rgba(0, 0, 0, 0)');assert.notEqual(glass.headerFill,glass.selectorFill);assert.notEqual(glass.active,glass.inactive);
  const opposite=await page.evaluate(()=>{const selected=document.querySelector('nav[aria-label="Administration"] [aria-current="page"]'),probe=document.createElement('i');probe.style.cssText='color:var(--background);background:var(--foreground);position:absolute;visibility:hidden';document.body.append(probe);const expected=getComputedStyle(probe),actual=getComputedStyle(selected);const result={fill:getComputedStyle(selected,'::before').backgroundColor,expectedFill:expected.backgroundColor,text:actual.color,expectedText:expected.color};probe.remove();return result});assert.equal(opposite.fill,opposite.expectedFill);assert.equal(opposite.text,opposite.expectedText);
  const sharedBackdrop=await page.evaluate(()=>{const surface=document.querySelector('.admin-header-surface'),header=surface.querySelector('[data-site-header]'),tabs=surface.querySelector('[aria-label="Administration"]');return{together:!!header&&!!tabs,filters:[surface,...surface.querySelectorAll('*')].filter(el=>getComputedStyle(el).backdropFilter!=='none').length}});assert.deepEqual(sharedBackdrop,{together:true,filters:1},'The two navigation rows share exactly one continuous backdrop');
  const inactiveTab=page.getByRole('navigation',{name:'Administration'}).getByRole('link',{name:'Users',exact:true});await inactiveTab.hover();
  const hover=await inactiveTab.evaluate(el=>{const background=getComputedStyle(el,'::before'),style=getComputedStyle(el);return{top:background.top,bottom:background.bottom,left:background.left,right:background.right,fill:style.backgroundColor,radius:background.borderRadius,container:getComputedStyle(el.closest('nav')).borderRadius}});assert.deepEqual(hover,{top:'3px',bottom:'3px',left:'3px',right:'3px',fill:'rgba(0, 0, 0, 0)',radius:'14px',container:'14px'},'Hover fill stays inset and matches the container rounding');await page.mouse.move(0,0);
  await page.screenshot({path:join(output,'navigation-scrolled-'+theme+'-390.png')});
 }
 await page.evaluate(()=>{document.documentElement.dataset.headerGlassy='false';scrollTo(0,0)});
 assert.equal(await page.locator('[data-site-header]').evaluate(el=>getComputedStyle(el).backdropFilter),'none');assert.equal(await page.getByRole('navigation',{name:'Administration'}).evaluate(el=>getComputedStyle(el).backdropFilter),'none');
 await page.evaluate(()=>{document.documentElement.dataset.headerGlassy='true'});
 if(process.env.NILEFRAME_UI_AUDIT_ENGINE!=='webkit'){
  const media=await page.context().newCDPSession(page);await media.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
  assert.equal(await page.locator('[data-site-header]').evaluate(el=>getComputedStyle(el).backdropFilter),'none');assert.equal(await page.getByRole('navigation',{name:'Administration'}).evaluate(el=>getComputedStyle(el).backdropFilter),'none');
  assert.equal(await page.locator('.site-header-controls').evaluate(el=>getComputedStyle(el).backgroundColor),await page.locator('.admin-header-surface').evaluate(el=>getComputedStyle(el).backgroundColor),'Reduced transparency keeps controls solid');
  await media.send('Emulation.setEmulatedMedia',{features:[]});await media.detach();
 }
 assert.equal(requests.length,0,'Reading pages must not create enrollments, dispatches or changes');
 await page.getByRole('tab',{name:'Activity',exact:true}).click();
 await page.getByRole('progressbar').waitFor();
 assert.equal(await page.locator('dl[aria-label="Workload summary"]').count(),0,'The redundant combined summary must stay removed');
 for(const [name,expected] of [['Media processing',{Pending:'3',Processing:'1',Failed:'1'}],['Registration intake',{Detected:'2',Registering:'1',Failed:'0'}],['Deletion cleanup',{Pending:'0',Deleting:'0',Failed:'0'}]]){
  const values=await page.getByRole('group',{name:name+' counts',exact:true}).evaluate(el=>Object.fromEntries([...el.querySelector(':scope > .grid').children].map(row=>[row.lastElementChild.textContent,row.firstElementChild.textContent])));assert.deepEqual(values,expected);
 }
 await page.getByRole('tab',{name:'Workers',exact:true}).click();await page.setViewportSize({width:390,height:950});
 const limit=page.getByRole('spinbutton',{name:account.login+' maximum workers'});await limit.fill('6');assert.equal(await page.getByRole('button',{name:'Save limit',exact:true}).isDisabled(),true);await limit.fill('3');await page.getByRole('button',{name:'Save limit',exact:true}).click();await page.getByText('Worker settings updated.',{exact:true}).waitFor();assert.equal(account.worker_limit,3);
 await page.getByText('Account options',{exact:true}).click();await page.getByRole('button',{name:'Disconnect',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Keep current setup'}).click();assert.equal(requests.length,1);
 failRead=true;await page.getByText('Temporary inventory outage',{exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:account.login,exact:true}).isVisible(),true);failRead=false;
 await page.getByRole('tab',{name:'Configuration',exact:true}).click();assert.equal(await page.getByLabel('GitHub client ID',{exact:true}).count(),0);
 const processor=page.locator('section').filter({has:page.getByRole('heading',{name:'Backend processor',exact:true})});await processor.getByRole('button',{name:'Configure',exact:true}).click();
 let dialog=page.getByRole('dialog');await dialog.getByLabel('GitHub client ID',{exact:true}).fill('fixture-client');await dialog.getByLabel('GitHub client secret',{exact:true}).fill('fixture-secret');await dialog.getByRole('button',{name:'Save changes',exact:true}).click();await dialog.getByRole('button',{name:'Connect account',exact:true}).waitFor();assert.equal(await dialog.getByLabel('GitHub client ID',{exact:true}).count(),0);await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Add worker',exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByRole('tab',{name:'Local / server',exact:true}).click();await dialog.getByLabel('Worker name',{exact:true}).fill('NAS server');await dialog.getByRole('button',{name:'Create setup command',exact:true}).click();await dialog.getByRole('button',{name:'Copy command',exact:true}).waitFor();
 let command=await dialog.getByLabel('Worker setup command').textContent();assert.ok(command.includes('-Instance'));assert.ok(!command.includes('BACKEND_PROCESSOR_SHARED_SECRET'));await dialog.getByRole('button',{name:'Ubuntu / Linux',exact:true}).click();command=await dialog.getByLabel('Worker setup command').textContent();assert.ok(command.includes('sudo bash'));await dialog.getByRole('button',{name:'Copy command',exact:true}).click();assert.equal(await page.evaluate(()=>window.__copied),command);assert.equal(requests.filter(row=>row.path==='/fixture/setup').length,1);
 setupState='online';await dialog.getByText('Worker connected',{exact:true}).waitFor({timeout:12000});await page.keyboard.press('Escape');
 await page.getByRole('tab',{name:'Workers',exact:true}).click();
 await page.getByRole('button',{name:'Pause new jobs',exact:true}).first().click();
 await page.getByRole('button',{name:'Resume',exact:true}).click();
 assert.deepEqual(requests.filter(row=>row.action==='pause-server').map(row=>row.paused),[true,false]);
 await page.getByRole('button',{name:'Stop now',exact:true}).click();
 await page.getByRole('button',{name:'Keep running',exact:true}).click();
 assert.equal(requests.filter(row=>row.action==='cancel').length,0);
 await page.getByRole('button',{name:'Finish current job',exact:true}).click();
 await page.getByText('Finishing current work',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Stop now',exact:true}).click();
 await page.getByRole('button',{name:'Stop worker',exact:true}).click();
 await page.getByRole('button',{name:'Stop requested',exact:true}).waitFor();
 assert.deepEqual(requests.filter(row=>['drain','cancel'].includes(row.action)).map(row=>[row.action,row.account,row.run]),['drain','cancel'].map(action=>[action,account.id,inventory.runs[0].id]));
 await page.getByRole('button',{name:'Revoke',exact:true}).first().click();await page.getByRole('dialog').getByRole('button',{name:'Confirm',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(requests.filter(row=>row.action==='revoke-server').length,1);
 await page.getByRole('tab',{name:'Activity',exact:true}).click();
 for(const name of['Backend orchestrator','System workload','Media processing','Registration intake','Deletion cleanup','Processor workers'])assert.ok(await page.getByRole('heading',{name,exact:true}).isVisible(),name+' must remain visible inline');
 assert.ok(await page.getByRole('button',{name:'Recovery scan'}).isVisible());assert.ok(await page.getByRole('button',{name:'View logs'}).isVisible());
 assert.ok(await page.getByText(/^Last successful check:/).isVisible());assert.ok(await page.getByText(/^Registration owner:/).isVisible());
 assert.ok(await page.getByText(/Uploaded:/).isVisible());assert.ok(await page.getByText(/Last heartbeat:/).isVisible());
 const savedStatus=structuredClone(status);delete status.pending;delete status.processing;delete status.failed;delete status.registrationQueue;
 status.deletionQueue={pending:7,processing:2,failed:1};
 const cleanup=page.getByRole('group',{name:'Deletion cleanup counts',exact:true});
 await cleanup.getByText('7',{exact:true}).waitFor({timeout:6000});assert.ok(await cleanup.getByText('2',{exact:true}).isVisible());
 Object.assign(status,savedStatus);

 await page.getByRole('tab',{name:'Workers',exact:true}).click();await page.evaluate(()=>scrollTo(0,1200));await page.waitForTimeout(100);assert.equal(Math.round(await page.locator('[data-admin-navigation-content]').evaluate(e=>e.getBoundingClientRect().top)),64);
 for(const path of ['/full?back=1','/grid','/gallery-reference'])for(const theme of ['light','dark']){
  await page.goto(origin+path);await page.locator('h1').first().waitFor();await page.evaluate(theme=>document.documentElement.classList.toggle('dark',theme==='dark'),theme);
  const publicHeader=page.locator('[data-site-header]');assert.equal(await publicHeader.getAttribute('data-admin-header'),null);assert.equal(await publicHeader.evaluate(el=>getComputedStyle(el).backdropFilter),'none');assert.equal(await publicHeader.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  const publicFills=await page.evaluate(()=>{const control=document.querySelector('.site-header-controls'),probe=document.createElement('i');probe.style.backgroundColor='color-mix(in oklab,var(--background) 32%,transparent)';document.body.append(probe);const result=[getComputedStyle(control).backgroundColor,getComputedStyle(probe).backgroundColor];probe.remove();return result});assert.equal(publicFills[0],publicFills[1],'Public controls must retain their existing fill');
  if(path.startsWith('/full')){const full=page.locator('[data-switcher-control][aria-label="Full"]');assert.equal(await full.getAttribute('aria-current'),'page');assert.notEqual(await full.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');}
 }
 // The header must also switch scope during a client-side route transition.
 await page.evaluate(()=>{history.pushState({},'', '/admin/workers');window.__applyCfg(current=>({...current}))});await page.locator('[data-site-header][data-admin-header]').waitFor();assert.equal(await page.locator('.admin-header-surface').evaluate(el=>getComputedStyle(el).backdropFilter),'blur(16px)');
 await page.evaluate(()=>{history.pushState({},'', '/grid');window.__applyCfg(current=>({...current}))});await page.waitForFunction(()=>!document.querySelector('[data-site-header]').hasAttribute('data-admin-header'));assert.equal(await page.locator('[data-site-header]').evaluate(el=>getComputedStyle(el).backdropFilter),'none');


 const headingStyles=[await page.locator('h1').first().evaluate(element=>{const s=getComputedStyle(element);return{font:s.fontFamily,size:s.fontSize}})];
 for(const route of['/admin/insights','/admin/users','/gallery-reference']){
  await page.goto(origin+route);await page.locator('h1').first().waitFor();
  for(const width of[320,390,768,1440,1920])for(const theme of['light','dark']){
   await page.setViewportSize({width,height:950});await page.evaluate(theme=>document.documentElement.classList.toggle('dark',theme==='dark'),theme);await page.waitForTimeout(220);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route+' overflow at '+width+' '+theme);
   if(route==='/admin/users'){
    const labels=await page.getByRole('navigation',{name:'Administration'}).getByRole('link').evaluateAll(links=>links.map(link=>{const a=link.getBoundingClientRect(),label=link.querySelector('span').getBoundingClientRect();return label.left>=a.left-1&&label.right<=a.right+1}));assert.ok(labels.every(Boolean),'User actions must leave every admin tab label readable');
    if([320,1440].includes(width))await page.screenshot({path:join(output,'users-navigation-'+theme+'-'+width+'.png')});
   }
   if([390,1440].includes(width))await captureMain(page,{path:join(output,route.slice(1).replaceAll('/','-')+'-'+theme+'-'+width+'.png')});
  }
  if(route==='/admin/insights')for(const text of ['Configuration checks','Library Stats','Photos (960)','Videos (320)','Albums (12)','Tags (84)'])assert.ok(await page.getByText(text,{exact:true}).isVisible(),text);
  if(route==='/admin/users'){
   const userNavigation=page.getByRole('navigation',{name:'Administration'});
   assert.equal(await userNavigation.getByRole('button',{name:'Add user',exact:true}).count(),1);
   await userNavigation.getByRole('button',{name:'Pending approvals',exact:true}).click();await page.getByRole('dialog',{name:'Pending approvals'}).getByText('You are all caught up',{exact:true}).waitFor();await page.keyboard.press('Escape');
   assert.equal(await page.getByRole('button',{name:/^Manage /}).count(),20);
   assert.ok(await page.getByRole('switch',{name:'You cannot disable your own account'}).isDisabled());
   assert.ok(await page.getByRole('switch',{name:'Jordan Lee is awaiting registration approval'}).isDisabled());
   assert.ok(await page.getByRole('button',{name:'Manage Taylor Williams'}).isVisible());
   await page.getByRole('button',{name:'Manage Taylor Williams'}).click();assert.equal(await page.evaluate(()=>window.__lastNavigation),'/admin/users?user=00000000-0000-4000-8000-000000000002');
   await page.getByRole('button',{name:'Add user',exact:true}).click();assert.equal(await page.evaluate(()=>window.__lastNavigation),'/admin/users?create=true');
  }
  headingStyles.push(await page.locator('h1').first().evaluate(element=>{const s=getComputedStyle(element);return{font:s.fontFamily,size:s.fontSize}}));
 }
 for(const heading of headingStyles)assert.equal(heading.font,headingStyles.at(-1).font,'Admin headings must preserve the public gallery font');
 await page.emulateMedia({reducedMotion:'no-preference'});
 for(const [route,expected] of [['/admin/workers',['Add worker']],['/admin/users',['Add user','Pending approvals']],['/admin/insights',[]],['/admin/settings',[]],['/admin/workers',['Add worker']]]){
  await page.evaluate(route=>{history.pushState({},'',route);window.__applyCfg(current=>({...current}))},route);
  await page.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('[data-admin-navigation-actions] button')].map(button=>button.getAttribute('aria-label')))==JSON.stringify(expected),expected);
  const navigation=page.getByRole('navigation',{name:'Administration'});assert.ok(await navigation.evaluate(el=>el.scrollWidth<=el.clientWidth),'Page actions fit without overflowing the selector');
 }
 for(const [route,label] of [['/admin/users','Add user'],['/admin/workers','Add worker']]){
  await page.evaluate(route=>{window.__stablePlus=document.querySelector('[data-admin-navigation-actions] button[aria-label^="Add "]');window.__setPageLoading(true);history.pushState({},'',route);window.__applyCfg(current=>({...current}))},route);
  const pending=page.getByRole('navigation',{name:'Administration'}).getByRole('button',{name:label,exact:true});await pending.waitFor();assert.equal(await pending.isDisabled(),true,'The shared action waits for the destination page');await page.waitForTimeout(350);
  assert.equal(await pending.evaluate(el=>el===window.__stablePlus),true,'The plus button must not unmount during a delayed page handover');assert.equal(Math.round((await pending.boundingBox()).width),28);
  await page.evaluate(()=>window.__setPageLoading(false));await pending.waitFor();await page.waitForFunction(label=>!document.querySelector('[data-admin-navigation-actions] button[aria-label="'+label+'"]').disabled,label);
  assert.equal(await pending.evaluate(el=>el===window.__stablePlus),true,'The ready destination reuses the same plus button');
 }
 await page.getByRole('button',{name:'Add worker',exact:true}).click();await page.getByRole('dialog',{name:'Add worker'}).getByRole('tab',{name:'Local / server',exact:true}).waitFor();await page.keyboard.press('Escape');
 await page.evaluate(()=>window.__applySettings(current=>({...current,videoProcessingEnabled:false})));
 await page.getByRole('button',{name:'Add worker',exact:true}).waitFor({state:'hidden'});
 await page.goto(origin+'/admin/users?approval=off');await page.getByRole('button',{name:'Add user',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Pending approvals',exact:true}).count(),0,'Approval controls appear only when enabled');
 await page.goto(origin+'/admin/insights?warnings=1');await page.setViewportSize({width:320,height:950});
 const recommendation=page.getByText('Configure meta',{exact:true}).locator('../..');
 await recommendation.getByRole('button',{name:'Show details'}).click();assert.ok(await page.getByText('NEXT_PUBLIC_META_TITLE',{exact:true}).isVisible());assert.ok(await page.getByText('NEXT_PUBLIC_META_DESCRIPTION',{exact:true}).isVisible());
 await recommendation.getByRole('button',{name:'Hide details'}).click();assert.equal(await page.getByText('NEXT_PUBLIC_META_TITLE',{exact:true}).count(),0);
 assert.deepEqual(errors,[]);console.log('Admin UI passed Workers, Insights, Users, Settings and media navigation at mobile/desktop widths in both themes; verified inset header backgrounds, scrollable media sections, title-row controls, natural Settings flow, public header isolation and existing worker/user actions.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
