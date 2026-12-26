/** @jest-environment node */
import { leaveExpiredWebSession } from '@/auth/web-session-document';
it('conceals an expired document and redirects it again if restored from BFCache',()=>{
  const replace=jest.fn();let resume!:()=>void;
  const root={style:{visibility:''},dataset:{} as Record<string,string>};
  Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{replace},
    addEventListener:(name:string,listener:()=>void)=>{expect(name).toBe('pageshow');resume=listener;}}});
  Object.defineProperty(globalThis,'document',{configurable:true,value:{documentElement:root}});
  try{
    leaveExpiredWebSession('/sign-in');
    leaveExpiredWebSession('/sign-in');
    expect(replace).toHaveBeenCalledTimes(1);
    expect(root.style.visibility).toBe('hidden');expect(root.dataset.webSessionExpired).toBe('true');
    expect(replace).toHaveBeenCalledWith('/sign-in');resume();
    expect(replace).toHaveBeenCalledTimes(2);expect(root.style.visibility).toBe('hidden');
  }finally{Reflect.deleteProperty(globalThis,'window');Reflect.deleteProperty(globalThis,'document');}
});
it('reloads the selected current entry, including a different URL restored from BFCache',()=>{
  const reload=jest.fn(),replace=jest.fn();let resume!:()=>void;
  const location={href:'https://panel.test/media-one#details',reload,replace};
  Object.defineProperty(globalThis,'window',{configurable:true,value:{location,
    addEventListener:(_name:string,listener:()=>void)=>{resume=listener;}}});
  Object.defineProperty(globalThis,'document',{configurable:true,value:{documentElement:{style:{visibility:''},dataset:{}}}});
  try{
    leaveExpiredWebSession(location.href);
    expect(reload).toHaveBeenCalledTimes(1);expect(replace).not.toHaveBeenCalled();
    location.href='https://panel.test/media-earlier';resume();
    expect(reload).toHaveBeenCalledTimes(2);expect(replace).not.toHaveBeenCalled();
  }finally{Reflect.deleteProperty(globalThis,'window');Reflect.deleteProperty(globalThis,'document');}
});

it('stops native fullscreen playback and keeps the sign-in shield visible while a background navigation is deferred', () => {
  const pause=jest.fn(),exitNative=jest.fn(),reload=jest.fn();
  const root={style:{visibility:''},dataset:{} as Record<string,string>};
  Object.defineProperty(globalThis,'document',{configurable:true,value:{documentElement:root,
    querySelectorAll:()=>[{pause,webkitExitFullscreen:exitNative}],exitFullscreen:()=>Promise.reject(new Error('not fullscreen'))}});
  Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{href:'https://panel.test/full',reload},addEventListener:jest.fn()}});
  try {
    leaveExpiredWebSession('https://panel.test/full');
    expect(pause).toHaveBeenCalledTimes(1);expect(exitNative).toHaveBeenCalledTimes(1);
    expect(root.dataset).toMatchObject({webSessionExpired:'true',webSessionConcealed:'true'});
    expect(reload).toHaveBeenCalledTimes(1);
  } finally { Reflect.deleteProperty(globalThis,'window');Reflect.deleteProperty(globalThis,'document'); }
});

it('stops every normal and preview player and exits Safari PiP before background navigation', () => {
  const pauseMain=jest.fn(),pausePreview=jest.fn(),pausePiP=jest.fn(),exitPiP=jest.fn(),reload=jest.fn();
  const root={style:{visibility:''},dataset:{} as Record<string,string>};
  Object.defineProperty(globalThis,'document',{configurable:true,value:{documentElement:root,
    querySelectorAll:()=>[{pause:pauseMain},{pause:pausePreview},{pause:pausePiP,
      webkitPresentationMode:'picture-in-picture',webkitSetPresentationMode:exitPiP}]}});
  Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{href:'https://panel.test/full',reload},addEventListener:jest.fn()}});
  try {
    leaveExpiredWebSession('https://panel.test/full');
    expect(pauseMain).toHaveBeenCalledTimes(1);expect(pausePreview).toHaveBeenCalledTimes(1);
    expect(pausePiP).toHaveBeenCalledTimes(1);expect(exitPiP).toHaveBeenCalledWith('inline');
    expect(reload).toHaveBeenCalledTimes(1);
  } finally { Reflect.deleteProperty(globalThis,'window');Reflect.deleteProperty(globalThis,'document'); }
});
