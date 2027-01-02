/* 北海道冬旅行程：App Shell、圖片與已瀏覽內容離線快取 */
const CACHE_VERSION='hokkaido-trip-hk148';
const SHELL_CACHE=`hokkaido-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE=`hokkaido-runtime-${CACHE_VERSION}`;
/* 圖片快取獨立於版本：更新網站不會清掉已下載的圖片，也不必重新下載 */
const IMAGE_CACHE='hokkaido-images-persist';
const LOCAL_MEDIA_CACHE='hokkaido-local-media';
const SHELL=['./','./index.html','./app.js', './basemap.js', './routes.js', './daymap.js','./placemap.js','./now.js','./eatinfo.js','./map-base.json','./images/frienda-bird.webp','./images/soupcurry-guide-v2.webp','./storage.js','./leaflet.js','./leaflet.css','./style.css','./splash.css','./splash.js','./manifest.webmanifest','./config.js','./fonts/ChenYuluoyan-Thin-sub.woff2','./fonts/hk-line-icons.woff2','./snowbird/snowbird-widget.css','./snowbird/snowbird-widget.js','./snowbird/snowbird-content.js','./snowbird/assets/snowbird-01.webp','./snowbird/assets/snowbird-02.webp','./snowbird/assets/snowbird-03.webp','./snowbird/assets/snowbird-04.webp','./snowbird/assets/snowbird-05.webp','./snowbird/assets/snowbird-06.webp','./snowbird/assets/snowbird-07.webp','./snowbird/assets/snowbird-08.webp','./images/apple-touch-icon.png','./images/art-lodging.webp','./images/art-route.webp','./images/art-shopping.webp','./images/bird-bow.webp','./images/bird-cookie.webp','./images/bird-fly.webp','./images/bird-gondola.webp','./images/bird-onsen.webp','./images/bird-shopping.webp','./images/bird-snowball.webp','./images/bird-suitcase.webp','./images/bird-tram.webp','./images/day01.webp','./images/day02.webp','./images/day03.webp','./images/day04.webp','./images/day05.webp','./images/day06-v2.webp','./images/day07.webp','./images/day08.webp','./images/day09.webp','./images/day10.webp','./images/day11-v2.webp','./images/favicon.png','./images/header.webp','./images/icon-192.png','./images/icon-512.png','./images/icon-maskable-512.png','./images/logo.webp','./images/route-map-v3.webp','./images/nav-food.webp','./images/nav-guide.webp','./images/nav-itinerary.webp','./images/nav-lodging.webp','./images/nav-route.webp','./images/nav-shopping.webp','./images/nav-weather.webp','./images/daily-01-v2.webp','./images/daily-07-v2.webp','./images/daily-03.webp','./images/daily-04.webp','./images/daily-05.webp','./images/daily-02.webp','./images/daily-11-v2.webp','./images/daily-08.webp','./images/daily-09.webp','./images/daily-06-v2.webp','./images/daily-10.webp','./images/splash-bird-berries.webp','./images/splash-bird-gondola.webp','./images/splash-bird-suitcase.webp','./images/weather/snowbird-clear-cold.webp','./images/weather/snowbird-cloudy-cold.webp','./images/weather/snowbird-overcast-cold.webp','./images/weather/snowbird-light-snow.webp','./images/weather/snowbird-heavy-snow.webp','./images/weather/snowbird-blowing-snow.webp','./images/weather/snowbird-sleet.webp','./images/weather/snowbird-icy-path.webp','./images/mood-happy.webp','./images/mood-excited.webp','./images/mood-relaxed.webp','./images/mood-moved.webp','./images/mood-tired.webp','./images/mood-sleepy.webp','./images/mood-disappointed.webp','./images/mood-snowtired.webp','./images/mood-content.webp','./images/mood-touched.webp','./images/mood-surprised.webp','./images/mood-accomplished.webp'];

self.addEventListener('install',event=>{
  self.skipWaiting();
  event.waitUntil(caches.open(SHELL_CACHE).then(async cache=>{
    await Promise.all(SHELL.map(async path=>{
      try{const res=await fetch(path,{cache:'reload'});if(res.ok)await cache.put(path,res);}catch(e){}
    }));
  }));
});

self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys()
    .then(keys=>Promise.all(keys.filter(k=>k.startsWith('hokkaido-')&&k!==SHELL_CACHE&&k!==RUNTIME_CACHE&&k!==IMAGE_CACHE&&k!==LOCAL_MEDIA_CACHE).map(k=>caches.delete(k))))
    .then(async()=>{
      await self.clients.claim();
      /* 不強制重新載入（會打斷正在輸入的家人），改通知頁面由使用者決定 */
      const windows=await self.clients.matchAll({type:'window'});
      windows.forEach(client=>client.postMessage({type:'SW_ACTIVATED',version:CACHE_VERSION}));
    }));
});

function isWeather(url){return url.hostname.includes('api.open-meteo.com')||url.hostname.includes('api.rainviewer.com');}
function isStaticLib(url){return url.hostname.includes('fonts.googleapis.com')||url.hostname.includes('fonts.gstatic.com')||url.hostname.includes('cdnjs.cloudflare.com');}
function imageFallback(){
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700"><rect width="100%" height="100%" fill="#EEE5D2"/><text x="600" y="330" text-anchor="middle" font-size="50" font-family="sans-serif" fill="#27478C">北海道冬旅</text><text x="600" y="390" text-anchor="middle" font-size="25" font-family="sans-serif" fill="#745b49">離線圖片尚未下載</text></svg>';
  return new Response(svg,{headers:{'Content-Type':'image/svg+xml;charset=utf-8','Cache-Control':'no-store'}});
}

/* 頁面請求「把全部圖片下載到這台裝置」 */
async function precacheImages(urls){
  const cache=await caches.open(IMAGE_CACHE);
  const list=[...new Set(urls)].filter(u=>/^https?:/i.test(u));
  let done=0,failed=0;const total=list.length;
  const post=async()=>{const cs=await self.clients.matchAll({type:'window'});cs.forEach(c=>c.postMessage({type:'PRECACHE_PROGRESS',done,failed,total}));};
  const queue=list.slice();
  async function worker(){
    while(queue.length){
      const url=queue.shift();
      try{
        if(await cache.match(url)){done++;}
        else{
          let res=null;
          try{const r=await fetch(url,{mode:'cors'});if(r.ok)res=r;}catch(e){}
          if(!res){try{const r=await fetch(url,{mode:'no-cors'});if(r&&(r.ok||r.type==='opaque'))res=r;}catch(e){}}
          if(res){await cache.put(url,res);done++;}else failed++;
        }
      }catch(e){failed++;}
      if((done+failed)%4===0)await post();
    }
  }
  await Promise.all([worker(),worker(),worker(),worker()]);
  await post();
}
self.addEventListener('message',event=>{
  const d=event.data||{};
  if(d.type==='PRECACHE_IMAGES'&&Array.isArray(d.urls))event.waitUntil(precacheImages(d.urls));
});

/* 訊號很弱（火車、山上）時 fetch 可能卡很久：超過 ms 就先用快取；網路晚點回來仍會更新快取 */
function netFirst(req,opts,ms,onOk,fallback){
  return new Promise(resolve=>{
    let done=false;const finish=r=>{if(!done&&r){done=true;resolve(r);}};
    const timer=setTimeout(async()=>{const c=await fallback();if(c)finish(c);},ms);
    fetch(req,opts).then(res=>{clearTimeout(timer);if(res.ok)onOk(res.clone());finish(res);})
      .catch(async()=>{clearTimeout(timer);finish(await fallback()||new Response('',{status:504}));});
  });
}
self.addEventListener('fetch',event=>{
  const req=event.request;if(req.method!=='GET')return;
  let url;try{url=new URL(req.url);}catch(e){return;}
  if(isWeather(url))return;
  /* 單機預覽模式上傳的照片 */
  if(url.origin===self.location.origin&&url.pathname.includes('/local-media/')){
    event.respondWith(caches.open(LOCAL_MEDIA_CACHE).then(c=>c.match(url.href)).then(r=>r||new Response('',{status:404})));
    return;
  }

  if(req.mode==='navigate'){
    event.respondWith(netFirst(req,undefined,3000,copy=>caches.open(SHELL_CACHE).then(c=>c.put('./index.html',copy)),
      async()=>await caches.match('./index.html')||await caches.match('./',{ignoreSearch:true})||await caches.match(req,{ignoreSearch:true})));
    return;
  }

  if(url.origin===self.location.origin&&/\.(webp|png|jpe?g|gif|svg|ico)$/i.test(url.pathname)){
    /* 先找完全相同的網址，再忽略 ?v= 版本號找（安裝時存的是不帶版本號的檔名） */
    event.respondWith(caches.match(req).then(c=>c||caches.match(req,{ignoreSearch:true})).then(c=>c||fetch(req).then(res=>{if(res.ok){const copy=res.clone();caches.open(SHELL_CACHE).then(x=>x.put(req,copy));}return res;})).catch(()=>imageFallback()));
    return;
  }

  if(url.origin===self.location.origin){
    /* 程式碼與版面：先連網取最新版，離線才用快取 */
    /* 注意：clone 要在回傳前同步做，否則頁面讀完 body 後就無法再複製（舊版因此從沒存到帶 ?v= 的檔案，離線打不開） */
    event.respondWith(netFirst(req,{cache:'no-store'},3000,copy=>caches.open(SHELL_CACHE).then(c=>c.put(req,copy)),
      async()=>await caches.match(req)||await caches.match(req,{ignoreSearch:true})));
    return;
  }

  if(req.destination==='image'){
    /* 圖片：有快取就用快取（含「下載離線圖片」存下的），沒有才連網並順便存起來 */
    event.respondWith(caches.open(IMAGE_CACHE).then(async cache=>{
      const cached=await cache.match(req.url)||await cache.match(req);if(cached)return cached;
      try{const res=await fetch(req);if(res.ok||res.type==='opaque')await cache.put(req,res.clone()).catch(()=>{});return res;}catch(e){return /tile\.openstreetmap\.org$/.test(url.hostname)?new Response('',{status:504}):imageFallback();}
    }));
    return;
  }

  if(isStaticLib(url)){
    event.respondWith(caches.match(req).then(cached=>cached||fetch(req).then(res=>{const copy=res.clone();caches.open(RUNTIME_CACHE).then(c=>c.put(req,copy));return res;})));
  }
});

/* hk47：點通知（打烊提醒、家人走散）→ 打開／切回網站 */
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const c of all){ if('focus' in c) return c.focus(); }
    if(self.clients.openWindow) return self.clients.openWindow('./');
  })());
});
