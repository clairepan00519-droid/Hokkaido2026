
/* ============ 家人帳號入口（Supabase Authentication） ============ */
const FAMILY_SESSION_KEY = 'hokkaido_auth_session_v2';
const FAMILY_TRUSTED_DEVICE_KEY = 'hokkaido_trusted_device_v1';
let familyAuthSession = null;
function readAuthSession(){
  try{const v=JSON.parse(localStorage.getItem(FAMILY_SESSION_KEY)||'null');if(v)return v;}catch(e){}
  try{return JSON.parse(sessionStorage.getItem(FAMILY_SESSION_KEY)||'null');}catch(e){return null;}
}
/* 登入資料寫不進 localStorage（空間滿）時，改放 sessionStorage 與 IndexedDB，照樣登入 */
function clearSessionFallback(){try{sessionStorage.removeItem(FAMILY_SESSION_KEY);}catch(e){}return TripStore.del(FAMILY_SESSION_KEY).catch(()=>{});}
function storeSession(json){
  try{
    try{localStorage.setItem(FAMILY_SESSION_KEY,json);}
    catch(e){localStorage.removeItem(FAMILY_SESSION_KEY);localStorage.setItem(FAMILY_SESSION_KEY,json);}
    localStorage.setItem(FAMILY_TRUSTED_DEVICE_KEY,'1');clearSessionFallback();
  }catch(e){
    try{localStorage.removeItem(FAMILY_SESSION_KEY);}catch(_){}
    try{sessionStorage.setItem(FAMILY_SESSION_KEY,json);}catch(_){}
    TripStore.set(FAMILY_SESSION_KEY,json).catch(()=>{});
    storageFull();
  }
}
function saveAuthSession(session){
  familyAuthSession=session?{access_token:session.access_token,refresh_token:session.refresh_token,expires_at:session.expires_at||Math.floor(Date.now()/1000)+(session.expires_in||3600),email:session.user?.email||session.email||''}:null;
  if(familyAuthSession)storeSession(JSON.stringify(familyAuthSession));
  else{localStorage.removeItem(FAMILY_SESSION_KEY);clearSessionFallback();}
}
function accessToken(){return familyAuthSession?.access_token||'';}
/* Supabase 的 refresh token 只能用一次。上傳照片時常常會同時觸發好幾個
   請求（上傳本身＋背景同步／輪詢），如果 token 快過期，每個請求都會各自
   想換新 token，其中只有第一個換得到，其餘會收到「Invalid Refresh Token:
   Already Used」。這裡讓所有同時發生的請求共用同一次換新，並在真的撞到
   「已被用掉」時，先看看是不是別的請求已經換好了，是的話就直接沿用，
   避免把這個技術性錯誤原封不動地丟給使用者看。 */
let _refreshInFlight=null;
function sessionFresh(sess){return !!sess && Number(sess.expires_at||0)*1000>Date.now()+60000;}
async function refreshAuthSession(){
  /* 先看本機硬碟（localStorage）有沒有更新版本：同一台裝置可能同時開著好幾個分頁／
     背景還留著舊分頁的程式在跑，其中一個換到新 token 後會寫進 localStorage，
     其他分頁若只看自己記憶體裡的舊物件就會白白再換一次，撞上 Supabase「refresh token
     只能用一次」的限制。所以每次要換之前，先信任 localStorage 目前寫的內容。 */
  const onDisk=readAuthSession();
  if(sessionFresh(onDisk)){familyAuthSession=onDisk;return familyAuthSession;}
  if(!familyAuthSession?.refresh_token||!navigator.onLine)return familyAuthSession;
  if(_refreshInFlight)return _refreshInFlight;
  const rt=familyAuthSession.refresh_token;
  _refreshInFlight=(async()=>{
    try{
      const r=await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,{method:'POST',headers:{apikey:SUPABASE_ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:rt})});
      const data=await r.json().catch(()=>({}));
      if(!r.ok){
        const msg=data.error_description||data.msg||(r.status===402?'HTTP 402':data.message)||'';
        if(/already used|invalid refresh token/i.test(msg)){
          /* 「已經用掉了」通常代表別的分頁／背景任務剛好搶先換過。
             重新讀一次 localStorage（而不只是記憶體裡可能過期的物件），
             有換到新的就直接沿用，避免把這個技術性錯誤丟給使用者看。 */
          const latest=readAuthSession();
          if(sessionFresh(latest)&&latest.refresh_token!==rt){familyAuthSession=latest;return familyAuthSession;}
          saveAuthSession(null);
          throw new Error('登入已過期，請重新整理頁面再登入一次。');
        }
        throw new Error(msg||'登入已過期');
      }
      saveAuthSession(data);
      return familyAuthSession;
    }finally{ _refreshInFlight=null; }
  })();
  return _refreshInFlight;
}
async function ensureAuthToken(retry){
  const onDisk=readAuthSession();
  if(sessionFresh(onDisk))familyAuthSession=onDisk;
  else if(!familyAuthSession) familyAuthSession=onDisk;
  if(sessionFresh(familyAuthSession))return familyAuthSession.access_token;
  try{
    await refreshAuthSession();
    if(sessionFresh(familyAuthSession))return familyAuthSession.access_token;
    throw new Error('登入已過期，請重新整理頁面再登入一次。');
  }catch(err){
    /* 最後一次機會：稍等一下，可能是另一個分頁的換新請求正在路上，等它寫進 localStorage 再看一次。
       真的還是沒有才把錯誤丟出去。 */
    if(!retry){
      await new Promise(res=>setTimeout(res,900));
      const again=readAuthSession();
      if(sessionFresh(again)){familyAuthSession=again;return again.access_token;}
      return ensureAuthToken(true);
    }
    throw err;
  }
}
function unlockFamilySite({offline=false}={}){
  document.body.classList.remove('family-locked');
  const gate=document.getElementById('familyGate');
  if(gate){ gate.hidden=true; gate.setAttribute('aria-hidden','true'); }
  if(!offline) startFamilyCloud();
  setTimeout(()=>{try{checkLostAlerts();}catch(e){}},1500);
}
/* hk11：只看模式（登入過期／暫不同步）時的頂端提示 */
function showReloginBanner(){
  if(document.getElementById('reloginBanner'))return;
  const el=document.createElement('div');el.id='reloginBanner';el.className='relogin-banner';
  el.innerHTML='<span>需要重新登入，才能和家人同步。<br>行程都還在，可以照常看；這段時間的修改會先存在這支手機，登入後自動合併。</span><button type="button">重新登入</button>';
  el.querySelector('button').onclick=()=>{const g=document.getElementById('familyGate');if(g){g.hidden=false;g.setAttribute('aria-hidden','false');}const ob=document.getElementById('offlineGateButton');if(ob){ob.hidden=false;ob.textContent='先不要，繼續看行程';ob.onclick=()=>{g.hidden=true;g.setAttribute('aria-hidden','true');};}setTimeout(()=>document.getElementById('familyGateEmail')?.focus(),80);};
  document.querySelector('.app')?.prepend(el);
}
function hideReloginBanner(){document.getElementById('reloginBanner')?.remove();}
function loginErrorText(e,status){
  const m=String(e&&e.message||e||'');
  if(status===402||overQuota(m))return 'Supabase 的免費額度用完了，雲端暫停中，不是密碼錯。額度會在下一個計費週期恢復。';
  if(/Invalid login credentials/i.test(m))return 'Email 或密碼不正確。請確認是在「這個」Supabase 專案的 Authentication → Users 建立的帳號，密碼大小寫也要一致。';
  if(/Email not confirmed/i.test(m))return '這個帳號還沒驗證。請到 Supabase → Authentication → Users，點該帳號選「Confirm user」，或刪掉重建時勾選 Auto Confirm User。';
  if(/Invalid API key|No API key|apikey/i.test(m)||status===401)return 'Supabase 金鑰不正確。請確認 config.js 裡貼的是 Project Settings → API 的「anon public」key（不是 service_role），而且整串完整沒有斷行。';
  if(status===404||/not found/i.test(m))return '找不到這個 Supabase 專案。請確認 config.js 的網址是 https://xxxx.supabase.co，最後不要多加路徑。';
  if(/timeout|Abort/i.test(m))return '連線逾時。Supabase 專案可能被暫停（免費方案一週沒用會自動暫停），請到 Supabase 首頁按「Restore project」，等幾分鐘再試。';
  if(e instanceof TypeError||/Failed to fetch|Load failed|NetworkError/i.test(m))return '連不到 Supabase。請確認網路正常、config.js 的網址正確，以及專案沒有被暫停。';
  return m||'登入失敗，請稍後再試。';
}
async function submitFamilyGate(){
  const email=document.getElementById('familyGateEmail');
  const input=document.getElementById('familyGateInput');
  const err=document.getElementById('familyGateError');
  const btn=document.getElementById('familyGateButton');
  if(!input||!btn) return;
  const label=btn.textContent; btn.disabled=true; btn.textContent='登入中…';
  if(err) err.textContent='';
  let status=0;
  try{
    if(!navigator.onLine)throw new Error('目前離線；若這台裝置曾登入，可使用下方離線查看。');
    const ctrl=new AbortController(); const t=setTimeout(()=>ctrl.abort(),15000);
    let r;
    try{ r=await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:'POST',signal:ctrl.signal,headers:{apikey:SUPABASE_ANON_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:(email?.value||'').trim(),password:input.value})}); }
    catch(fe){ throw (fe&&fe.name==='AbortError')?new Error('timeout'):fe; }
    finally{ clearTimeout(t); }
    status=r.status;
    let data={}; try{data=await r.json();}catch(_){}
    if(!r.ok)throw new Error(data.error_description||data.msg||data.message||data.error||`HTTP ${r.status}`);
    if(!data.access_token)throw new Error('登入回應不完整，請按下方「檢查連線」');
    saveAuthSession(data);hideReloginBanner();unlockFamilySite();input.value='';
  }catch(e){ if(err) err.textContent=loginErrorText(e,status); input.select(); }
  finally{ btn.disabled=false; btn.textContent=label; }
}
async function initAuthGate(){
  if(!CLOUD_CONFIGURED){ unlockFamilySite({offline:true}); document.body.classList.add('cloud-unconfigured'); return; }
  familyAuthSession=readAuthSession();
  let keptInDb=false;
  if(!familyAuthSession){try{familyAuthSession=JSON.parse(await TripStore.get(FAMILY_SESSION_KEY)||'null');keptInDb=!!familyAuthSession;if(keptInDb)storeSession(JSON.stringify(familyAuthSession));}catch(e){}}
  const input=document.getElementById('familyGateInput');
  const btn=document.getElementById('familyGateButton');
  const offlineBtn=document.getElementById('offlineGateButton');
  const trusted=keptInDb||localStorage.getItem(FAMILY_TRUSTED_DEVICE_KEY)==='1';
  /* hk11：這支手機只要登入過，就一律提供「先看行程」，不會因為登入過期或網路怪怪的就整個打不開 */
  if(offlineBtn){offlineBtn.hidden=!trusted;offlineBtn.onclick=()=>{unlockFamilySite({offline:true});if(navigator.onLine)showReloginBanner();};}
  if(btn) btn.addEventListener('click',submitFamilyGate);
  if(input) input.addEventListener('keydown',e=>{ if(e.key==='Enter') submitFamilyGate(); });
  if(familyAuthSession){
    /* hk43：訊號很弱時換 token 可能卡很久——最多等 4 秒就先打開，token 在背景繼續換 */
    try{if(navigator.onLine){let slow=false;await Promise.race([ensureAuthToken(),new Promise(r=>setTimeout(()=>{slow=true;r();},4000))]);
        if(slow){unlockFamilySite({offline:true});ensureAuthToken().then(()=>{try{if(!cloudSync.enabled)startFamilyCloud();}catch(e){}}).catch(()=>{});return;}}
      unlockFamilySite({offline:!navigator.onLine});return;}
    catch(e){
      /* 只是網路不通（例如連上 Wi-Fi 但沒網路）時，不能把登入清掉，否則離線就進不去 */
      const msg=String(e&&e.message||e);
      const netFail=e instanceof TypeError||/Failed to fetch|NetworkError|Load failed|network|timeout|Abort/i.test(msg)||overQuota(msg);
      if(netFail&&trusted){unlockFamilySite({offline:true});return;}
      saveAuthSession(null);
      /* 登入過期：行程資料都還在這支手機上，先讓人照常看行程，頂端提示「重新登入」即可同步 */
      if(trusted){unlockFamilySite({offline:true});showReloginBanner();return;}
    }
  }
  setTimeout(()=>document.getElementById('familyGateEmail')?.focus(),80);
}
document.addEventListener('DOMContentLoaded',initAuthGate);
/* hk12：登入畫面的「檢查連線」，一步步告訴使用者卡在哪裡 */
async function runConnectionCheck(){
  const box=document.getElementById('gateCheckResult');if(!box)return;
  box.hidden=false;box.innerHTML='檢查中…';
  const rows=[];const add=(ok,t)=>{rows.push(`<li class="${ok?'ok':'bad'}">${ok?'✅':'❌'} ${t}</li>`);box.innerHTML=`<ul>${rows.join('')}</ul>`;};
  add(true,'網站版本：'+(typeof APP_VERSION!=='undefined'?APP_VERSION:'?'));
  if(!CLOUD_CONFIGURED){add(false,'config.js 沒有填 Supabase 網址或金鑰');return;}
  add(true,'Supabase 網址：'+SUPABASE_URL.replace(/^https:\/\//,''));
  if(!navigator.onLine){add(false,'這支手機目前沒有網路');return;}
  try{
    const ctrl=new AbortController();const t=setTimeout(()=>ctrl.abort(),12000);
    const r=await fetch(`${SUPABASE_URL}/auth/v1/settings`,{headers:{apikey:SUPABASE_ANON_KEY},signal:ctrl.signal});clearTimeout(t);
    if(r.ok)add(true,'連得到 Supabase，金鑰正確');
    else if(r.status===401||r.status===403)add(false,'Supabase 金鑰不正確（config.js 的 anon / publishable key）');
    else add(false,'Supabase 回應異常（HTTP '+r.status+'），專案可能被暫停：請到 Supabase 首頁按 Restore project');
  }catch(e){add(false,(e&&e.name==='AbortError')?'連線逾時：Supabase 專案可能被暫停（免費方案一週沒用會暫停）':'連不到 Supabase：請確認網路，或換 Wi-Fi／行動網路再試');return;}
  const sess=readAuthSession();
  add(!!sess,sess?'這支手機已登入過（'+(sess.email||'家人帳號')+'）':'這支手機還沒登入過：請輸入 Email 與密碼');
}
document.addEventListener('DOMContentLoaded',()=>{const v=document.getElementById('gateVersion');if(v&&typeof APP_VERSION!=='undefined')v.textContent='版本 '+APP_VERSION;});
/* 清除 v40 曾放在標頭中央的提示列；即使舊 HTML 被瀏覽器短暫還原也不會再顯示。 */
function removeLegacyHeaderStatus(){
  document.querySelectorAll('.header-action-row,#offlineReadyStatus,#todayModeButton').forEach(el=>el.remove());
}
removeLegacyHeaderStatus();
document.addEventListener('DOMContentLoaded',removeLegacyHeaderStatus);

/* 環線交通改為日期索引＋單張展開，避免手機一次捲過所有詳細內容。 */
function compactRouteTransportCards(){
  const grid=document.querySelector('.transport-grid'),nav=document.getElementById('transportQuickNav');
  if(!grid||!nav||grid.dataset.compacted)return;grid.dataset.compacted='1';
  const cards=[...grid.querySelectorAll('.transport-card')];
  cards.forEach((card,i)=>{
    const day=card.querySelector('.transport-day')?.textContent.trim()||`D${i+1}`;
    const body=card.querySelector(':scope > div:last-child');
    const title=body?.querySelector('h4')?.textContent.trim()||'交通提醒';
    const detail=document.createElement('details');detail.className='transport-card transport-card-compact';detail.id=`route-transport-${i}`;
    const summary=document.createElement('summary');summary.innerHTML=`<span class="transport-day">${escHtml(day)}</span><span class="transport-compact-title"><strong>${escHtml(title)}</strong><small>點擊查看提醒與官方連結</small></span><em>＋</em>`;
    const content=document.createElement('div');content.className='transport-card-body';while(body?.firstChild)content.appendChild(body.firstChild);
    detail.append(summary,content);card.replaceWith(detail);
    const chip=document.createElement('button');chip.type='button';chip.textContent=day;chip.onclick=()=>openRouteTransportCard(i);nav.appendChild(chip);
  });
}
function openRouteTransportCard(i){
  const target=document.getElementById(`route-transport-${i}`);if(!target)return;
  const sec=target.closest('details.transport-section');if(sec)sec.open=true;
  target.open=true;target.scrollIntoView({behavior:'smooth',block:'center'});
}
document.addEventListener('DOMContentLoaded',initTransportCards);

/* ============ 桌機編輯／手機旅行雙模式 ============ */
const UI_MODE_KEY='hokkaido_ui_mode_v1';
const PREVIEW_WIDTH_KEY='hokkaido_preview_width_v1';
function defaultUiMode(){return 'travel';}   /* hk80：電腦也先鎖定，按 ✎ 才能改 */
/* hk80：每次重新打開都從「只能看」開始；同一個分頁重新整理才會記住編輯模式 */
function initialUiMode(){let v=null;try{v=sessionStorage.getItem(UI_MODE_KEY);}catch(e){}return v||defaultUiMode();}
function setUiMode(mode,{persist=true}={}){
  const next=mode==='edit'?'edit':'travel';
  document.body.classList.toggle('mode-edit',next==='edit');
  document.body.classList.toggle('mode-travel',next==='travel');
  document.querySelectorAll('[data-ui-mode]').forEach(btn=>btn.classList.toggle('active',btn.dataset.uiMode===next));
  if(persist)try{sessionStorage.setItem(UI_MODE_KEY,next);}catch(e){}
  if(typeof syncHeaderControls==='function')syncHeaderControls();
  if(persist&&window.__appReady){safeRenderDayContent();showToast(next==='edit'?'✎ 已進入編輯模式，改完請按「完成編輯」':'🔒 已鎖定，現在只能看');}
}
/* hk34：除了手機寬度預覽，再加「桌機寬版」編輯模式（只在 1050px 以上的螢幕生效；手機不受影響） */
function setPreviewWidth(width,{persist=true}={}){
  const wide=width==='wide';
  const next=wide?'wide':(Number(width)===390?390:430);
  if(!wide)document.documentElement.style.setProperty('--phone-preview-width',next+'px');
  const wasWide=document.body&&document.body.classList.contains('layout-wide');
  if(document.body)document.body.classList.toggle('layout-wide',wide);
  document.querySelectorAll('[data-preview-width]').forEach(btn=>btn.classList.toggle('active',String(btn.dataset.previewWidth)===String(next)));
  if(persist){try{localStorage.setItem(PREVIEW_WIDTH_KEY,String(next));}catch(e){}
    }
  if(persist&&wasWide!==wide){window.dispatchEvent(new Event('resize'));if(typeof mapUI!=='undefined'&&mapUI.map)setTimeout(()=>{try{mapUI.map.invalidateSize();}catch(e){}},80);}
}
setUiMode(initialUiMode(),{persist:false});
setPreviewWidth(localStorage.getItem(PREVIEW_WIDTH_KEY)||430,{persist:false});
document.addEventListener('DOMContentLoaded',()=>{
  setUiMode(initialUiMode(),{persist:false});
  setPreviewWidth(localStorage.getItem(PREVIEW_WIDTH_KEY)||430,{persist:false});
});


/* ============ 家人共用同步（Supabase REST） ============
   不依賴外部 Supabase SDK 或 Realtime WebSocket，避免 CDN／WebSocket
   在手機、公司或醫院網路被攔截。畫面開著時每 20 秒檢查一次家人更新。 */
/* ▼▼▼ 新 Supabase 專案建立後，把下面兩行換成「Project Settings → API」裡的 URL 與 anon public key ▼▼▼ */
/* 只取 https://xxxx.supabase.co 這一段：就算貼成 …/rest/v1/ 或 …/auth/v1 也能正常登入 */
const SUPABASE_URL = ((window.HOKKAIDO_CONFIG||{}).SUPABASE_URL||"").trim().replace(/\/+$/,"").replace(/\/(rest|auth|storage)\/v1(\/.*)?$/i,"").replace(/\/+$/,"");
const SUPABASE_ANON_KEY = ((window.HOKKAIDO_CONFIG||{}).SUPABASE_ANON_KEY||"").trim();
/* ▲▲▲ 兩行都留空時，網站以「單機預覽模式」運作：不需登入、資料只存在這台裝置 ▲▲▲ */
const CLOUD_CONFIGURED = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

const SYNC_META_KEY = 'hokkaido_sync_meta_v3';
const SYNC_KEYS = ['hokkaido_meet','hokkaido_backplan','hokkaido_notes','hokkaido_info_overrides','hokkaido_field_overrides','hokkaido_photos','hokkaido_covers','hokkaido_custom_spots','hokkaido_order','hokkaido_block_order','hokkaido_route_maps','hokkaido_transport_extras','hokkaido_foliage_maps','hokkaido_pack','hokkaido_shop','hokkaido_rules','hokkaido_docs','hokkaido_hidden_fixed_spots','hokkaido_transport_cards','hokkaido_eatshop','hokkaido_photo_pos','hokkaido_marks','hokkaido_livelinks','hokkaido_mama','hokkaido_surprises','hokkaido_tips_seen','hokkaido_eat_area','hokkaido_eat_plan','hokkaido_detail_covers','hokkaido_hidden_orig','hokkaido_transport_custom','hokkaido_eat_area_custom','hokkaido_sub_spots','hokkaido_spot_day','hokkaido_eat_area_order','hokkaido_todos','hokkaido_reviews','hokkaido_place_pos','hokkaido_place_ug','hokkaido_timeline','hokkaido_board','hokkaido_visited','hokkaido_locs'];
const MEDIA_SYNC_KEYS = new Set(['hokkaido_photos','hokkaido_covers','hokkaido_route_maps','hokkaido_transport_extras','hokkaido_foliage_maps']);
const STRUCTURED_LIST_KEYS = new Set(['hokkaido_shop','hokkaido_rules','hokkaido_todos','hokkaido_docs','hokkaido_transport_cards','hokkaido_eatshop','hokkaido_livelinks','hokkaido_surprises']);
const cloudSync = {enabled:false, starting:false, applyingRemote:false, pending:{}, timer:null, pollTimer:null, lastError:null, ready:false};
const MEDIA_BUCKET = 'trip-media';

function makeMediaPath(folder, ext='jpg'){
  const id = (crypto.randomUUID ? crypto.randomUUID() : Date.now()+'-'+Math.random().toString(36).slice(2));
  return `${folder}/${new Date().toISOString().slice(0,10)}/${id}.${ext}`;
}
function publicMediaUrl(path){
  return `${SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;
}
function storageHeaders(contentType){
  /* hk70：每張照片網址都不重複、不會改，讓瀏覽器與 CDN 長期快取，少算流量 */
  return {'apikey':SUPABASE_ANON_KEY,'Authorization':'Bearer '+accessToken(),'Content-Type':contentType,'x-upsert':'false','cache-control':'max-age=31536000'};
}
async function compressImageToBlob(file){
  if(!file.type.startsWith('image/')) return file;
  /* hk16：用 objectURL 讀圖（不再把整張大照片轉成超長文字），手機記憶體吃緊時比較不會卡住；
     讀不出來的格式（例如部分 HEIC）就直接上傳原檔 */
  const objUrl=URL.createObjectURL(file);
  let img;
  try{ img = await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=objUrl;}); }
  catch(e){ URL.revokeObjectURL(objUrl); return file; }
  setTimeout(()=>URL.revokeObjectURL(objUrl),0);
  const MAX_DIM=1600; let w=img.naturalWidth,h=img.naturalHeight;
  if(w>MAX_DIM||h>MAX_DIM){if(w>h){h=Math.round(h*MAX_DIM/w);w=MAX_DIM;}else{w=Math.round(w*MAX_DIM/h);h=MAX_DIM;}}
  const canvas=document.createElement('canvas'); canvas.width=w; canvas.height=h; canvas.getContext('2d').drawImage(img,0,0,w,h);
  return await new Promise(resolve=>canvas.toBlob(b=>resolve(b||file),'image/jpeg',0.84));
}
async function uploadMediaBlob(blob, folder='uploads'){
  /* 單機預覽模式：圖片先以 Base64 存在這台裝置，接上 Supabase 後會自動搬到雲端 */
  if(!CLOUD_CONFIGURED) return await saveLocalMedia(blob);
  if(!navigator.onLine) throw new Error('目前離線，照片會在恢復網路後才能上傳');
  await ensureAuthToken();
  const ext=blob.type==='image/png'?'png':blob.type==='image/webp'?'webp':'jpg';
  const path=makeMediaPath(folder,ext);
  /* hk16：上傳最多等 90 秒，網路卡住時不會永遠停在「同步中」 */
  const ctrl=new AbortController();const tmo=setTimeout(()=>ctrl.abort(),90000);
  let r;
  try{ r=await fetch(`${SUPABASE_URL}/storage/v1/object/${MEDIA_BUCKET}/${path}`,{method:'POST',headers:storageHeaders(blob.type||'application/octet-stream'),body:blob,signal:ctrl.signal}); }
  catch(e){ throw (e&&e.name==='AbortError')?new Error('照片上傳逾時（網路太慢），請換個網路再試'):e; }
  finally{ clearTimeout(tmo); }
  const text=await r.text();
  if(!r.ok){
    if(/Bucket not found|not found/i.test(text)) throw new Error('Supabase Storage 尚未設定，請執行 SUPABASE_SETUP.sql');
    if(/row-level security|permission denied|Unauthorized/i.test(text)) throw new Error('Supabase Storage 上傳權限尚未設定');
    throw Object.assign(new Error(text||`圖片上傳失敗 HTTP ${r.status}`),{status:r.status});
  }
  return publicMediaUrl(path);
}
async function uploadMediaFile(file, folder){
  /* hk16：任何地方上傳照片都會在畫面下方顯示「上傳中」，完成才消失 */
  window._upPending=(window._upPending||0)+1;window._upDone=window._upDone||0;
  const show=()=>{const bt=window._upBatch;const t=bt?`第 ${bt.i+1}／${bt.total} 張`:`完成 ${window._upDone}／${window._upDone+window._upPending}`;if(typeof showUploadProgress==='function')showUploadProgress(`📷 照片上傳中（${t}），請先不要關掉`);};
  show();
  try{
    const blob=await compressImageToBlob(file);
    try{ return await uploadMediaBlob(blob,folder); }
    catch(err){
      /* hk69：雲端暫停（免費額度用完 HTTP 402）、離線、網路斷掉時，照片不再直接失敗消失：
         先存在這支手機（local-media），雲端恢復後開網站會自動搬上去（migrateLegacyMediaToCloud）。
         權限、格式等設定問題照舊報錯。 */
      if(!CLOUD_CONFIGURED||!mediaFallbackOk(err))throw err;
      const url=await saveLocalMedia(blob);
      if(typeof showToast==='function'){const now=Date.now();if(now-(window._localPhotoToastAt||0)>20000){window._localPhotoToastAt=now;showToast(overQuota(err)?'雲端暫停中：照片先存在這支手機，雲端恢復後會自動上傳 📱':'網路不穩：照片先存在這支手機，之後會自動上傳 📱');}}
      return url;
    }
  }
  finally{ window._upPending--;window._upDone++; if(window._upPending<=0){window._upPending=0;window._upDone=0;if(typeof hideUploadProgress==='function')hideUploadProgress();} else show(); }
}
async function uploadLegacyDataUrl(dataUrl, folder){
  /* hk12：先確認這台裝置上真的找得到原檔；找不到（例如換了手機、清過瀏覽器）就不要上傳空檔案 */
  const res=await fetch(dataUrl);
  if(!res.ok)throw Object.assign(new Error('這台裝置上找不到這張舊照片的原檔'),{missingLocal:true});
  let blob=await res.blob();
  if(!blob||!blob.size)throw Object.assign(new Error('這台裝置上找不到這張舊照片的原檔'),{missingLocal:true});
  if(!/^image\//.test(blob.type||'')){
    const m=String(dataUrl).match(/^data:(image\/[a-z+.-]+)/i)||String(dataUrl).match(/\.(png|webp|jpe?g|heic|heif)(\?|$)/i);
    const t=m?(m[1].includes('/')?m[1]:'image/'+m[1].toLowerCase().replace('jpg','jpeg')):'image/jpeg';
    blob=new Blob([blob],{type:t});
  }
  return uploadMediaBlob(blob,folder);
}
function mediaFallbackOk(err){const m=String(err&&err.message||err||'');const st=err&&err.status;return overQuota(err)||overQuota(m)||st===429||st>=500||!navigator.onLine||/目前離線|Failed to fetch|NetworkError|Load failed|逾時|timeout|HTTP 5\d\d|HTTP 429/i.test(m);}
function isLegacyDataUrl(v){ return typeof v==='string' && (/^data:image\//i.test(v) || (CLOUD_CONFIGURED && /(^|\/)local-media\//.test(v))); }
/* 單機預覽模式的照片：存進瀏覽器的 Cache Storage（容量比 localStorage 大很多），
   由 Service Worker 以 local-media/<id> 網址提供。接上 Supabase 後會自動搬到雲端。 */
const LOCAL_MEDIA_CACHE='hokkaido-local-media';
async function saveLocalMedia(blob){
  if(!('caches' in window)) return await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(blob);});
  const id=(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2));
  const ext=blob.type==='image/png'?'png':blob.type==='image/webp'?'webp':'jpg';
  const path=`local-media/${id}.${ext}`;
  const cache=await caches.open(LOCAL_MEDIA_CACHE);
  await cache.put(new URL(path,location.href).href,new Response(blob,{headers:{'Content-Type':blob.type||'image/jpeg'}}));
  return path;
}

/* 將任何深度的舊 Base64 圖片遞迴搬到 Storage。
   這同時處理景點照片、封面、路線圖、購物、規範及憑證。 */
async function migrateMediaTree(value, folder='legacy', progress=null){
  if(isLegacyDataUrl(value)){
    if(progress) progress.total++;
    /* hk12：單張失敗不會讓整個同步停住；保留原本的值（不刪除），之後還可以再試 */
    try{
      const url=await uploadLegacyDataUrl(value,folder);
      if(progress){ progress.done++; updateMigrationStatus(progress); }
      return url;
    }catch(e){
      console.warn('舊照片搬到雲端失敗，先保留原本的資料',e);
      /* hk47：原檔在別台裝置（這台找不到）不算失敗，不提醒；那台打開網站時會自己補上傳 */
      if(progress){ if(e&&e.missingLocal) progress.missing=(progress.missing||0)+1; else { progress.failed=(progress.failed||0)+1; progress.lastError=e; } }
      return value;
    }
  }
  if(Array.isArray(value)){
    const out=[];
    for(let i=0;i<value.length;i++) out.push(await migrateMediaTree(value[i],`${folder}/${i}`,progress));
    return out;
  }
  if(value && typeof value==='object'){
    const out={};
    for(const [k,v] of Object.entries(value)){
      const safe=String(k).replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80)||'item';
      out[k]=await migrateMediaTree(v,`${folder}/${safe}`,progress);
    }
    return out;
  }
  return value;
}
function updateMigrationStatus(progress){
  const el=document.getElementById('cloudSyncStatus');
  if(!el)return;
  el.style.display='inline-flex';
  el.classList.add('sync-saving');
  el.textContent=`☁️ 正在搬移舊圖片 ${progress.done}/${progress.total}`;
}
function replaceLocalJson(key,value){
  const json=JSON.stringify(value);
  try{
    localStorage.removeItem(key);
    localStorage.setItem(key,json);
    return true;
  }catch(e){
    /* 本機快取滿不應阻止雲端共用；資料仍保留在記憶體與 Supabase。 */
    console.warn('本機快取空間不足，略過快取：',key,e);
    try{ localStorage.removeItem(key); }catch(_e){}
    storageFull();
    return false;
  }
}

function syncHeaders(extra={}){ return {'apikey':SUPABASE_ANON_KEY,'Authorization':'Bearer '+accessToken(),'Content-Type':'application/json',...extra}; }
function getSyncMeta(){ try{return JSON.parse(localStorage.getItem(SYNC_META_KEY))||{};}catch(e){return {};} }
function setSyncMeta(key,timestamp){const m=getSyncMeta();m[key]=timestamp||new Date().toISOString();try{localStorage.setItem(SYNC_META_KEY,JSON.stringify(m));}catch(e){}}
function localValueForKey(key){const raw=localStorage.getItem(key);if(raw==null)return null;try{return JSON.parse(raw);}catch(e){return null;}}
function isBlankSyncValue(v){if(v==null||v==='')return true;if(Array.isArray(v))return v.length===0;if(typeof v==='object')return Object.keys(v).length===0;return false;}
function mergePreservingLocal(local,remote){
  if(isBlankSyncValue(local)) return remote;
  if(isBlankSyncValue(remote)) return local;
  if(Array.isArray(local)&&Array.isArray(remote)){
    const out=[];[...local,...remote].forEach(v=>{const sig=typeof v==='string'?v:JSON.stringify(v);if(!out.some(x=>(typeof x==='string'?x:JSON.stringify(x))===sig))out.push(v);});return out;
  }
  if(typeof local==='object'&&typeof remote==='object'){
    const out={...remote};Object.keys(local).forEach(k=>{out[k]=k in remote?mergePreservingLocal(local[k],remote[k]):local[k];});return out;
  }
  return local;
}

/* ===== 三方合併（v47）=====
   v46 的「聯集合併」會讓刪除被還原：刪掉的項目、清空的欄位，會被雲端舊資料補回來。
   改成三方合併：記住「上次同步完成時的內容（base）」，再比較 本機／雲端 各自相對 base 改了什麼——
   只有一邊改就採用那一邊（包含刪除）；兩邊改不同項目就都保留；同一項目兩邊都改則以本機為準。 */
const SYNC_BASE_KEY='hokkaido_sync_base_v1';
/* hk71：換了 Supabase 專案（舊的流量用完，搬到新組織）：舊專案的登入與同步紀錄不能沿用，
   清掉讓大家重新登入一次；手機上的資料本身完全不動，登入後會整包合併到新雲端。 */
(function(){try{if(!CLOUD_CONFIGURED)return;const PK='hokkaido_cloud_project';const prev=localStorage.getItem(PK);
  if(prev!==SUPABASE_URL){
    if(prev||localStorage.getItem(SYNC_META_KEY)){localStorage.removeItem(SYNC_META_KEY);localStorage.removeItem(SYNC_BASE_KEY);localStorage.removeItem(FAMILY_SESSION_KEY);try{sessionStorage.removeItem(FAMILY_SESSION_KEY);}catch(e){}familyAuthSession=null;}
    localStorage.setItem(PK,SUPABASE_URL);}}catch(e){console.warn(e);}})();
function getSyncBase(){try{return JSON.parse(localStorage.getItem(SYNC_BASE_KEY))||{};}catch(e){return {};}}
function setSyncBase(key,value){
  const b=getSyncBase();b[key]=value;
  try{localStorage.setItem(SYNC_BASE_KEY,JSON.stringify(b));}
  catch(e){delete b[key];try{localStorage.setItem(SYNC_BASE_KEY,JSON.stringify(b));}catch(_e){}}
}
function sameJSON(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function elemKey(e){return (e&&typeof e==='object'&&!Array.isArray(e)&&e.id!=null)?'id:'+e.id:'j:'+JSON.stringify(e);}
function threeWayMerge(base,local,remote){
  if(sameJSON(local,remote))return local;
  if(sameJSON(local,base))return remote;
  if(sameJSON(remote,base))return local;
  const isObj=v=>v&&typeof v==='object'&&!Array.isArray(v);
  if(Array.isArray(local)&&Array.isArray(remote)){
    const mapOf=arr=>{const m=new Map();(arr||[]).forEach(e=>m.set(elemKey(e),e));return m;};
    const bm=mapOf(Array.isArray(base)?base:[]),lm=mapOf(local),rm=mapOf(remote);
    const out=[],seen=new Set();
    const consider=k=>{
      if(seen.has(k))return;seen.add(k);
      const inB=bm.has(k),inL=lm.has(k),inR=rm.has(k);
      if(inL&&inR)out.push(threeWayMerge(bm.get(k),lm.get(k),rm.get(k)));
      else if(inL){if(!inB||!sameJSON(bm.get(k),lm.get(k)))out.push(lm.get(k));}
      else if(inR){if(!inB||!sameJSON(bm.get(k),rm.get(k)))out.push(rm.get(k));}
    };
    local.forEach(e=>consider(elemKey(e)));remote.forEach(e=>consider(elemKey(e)));
    return out;
  }
  if(isObj(local)&&isObj(remote)){
    const b=isObj(base)?base:{},out={};
    new Set([...Object.keys(local),...Object.keys(remote)]).forEach(k=>{
      const inL=k in local,inR=k in remote,inB=k in b;
      if(inL&&inR)out[k]=threeWayMerge(b[k],local[k],remote[k]);
      else if(inL){if(!inB||!sameJSON(b[k],local[k]))out[k]=local[k];}
      else if(inR){if(!inB||!sameJSON(b[k],remote[k]))out[k]=remote[k];}
    });
    return out;
  }
  return local;
}
function mergeForSync(key,local,remote){
  const base=getSyncBase()[key];
  const merged=(base===undefined)?mergePreservingLocal(local,remote):threeWayMerge(base,local,remote);
  return normalizeSyncValue(key,merged);
}

function stableItemId(prefix, parts){
  const text=parts.map(v=>String(v??'').trim().toLowerCase()).join('|');
  let h=2166136261;
  for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}
  return `${prefix}-${(h>>>0).toString(36)}`;
}
function mergeUniqueUrls(a,b){
  return [...new Set([...(Array.isArray(a)?a:[]),...(Array.isArray(b)?b:[])].filter(Boolean))];
}
function normalizeStructuredList(key,value){
  if(!Array.isArray(value)) return value;
  const map=new Map();
  value.forEach((raw,index)=>{
    if(!raw||typeof raw!=='object') return;
    const item={...raw};
    if(key==='hokkaido_shop'){
      item.cat=item.cat||'supermarket';
      item.imgs=mergeUniqueUrls(item.imgs,item.img?[item.img]:[]);
      item.img=null;
      item.id=item.id||stableItemId('shop',[item.cat,item.name,item.location]);
    }else if(key==='hokkaido_rules'){
      item.id=item.id||stableItemId('rule',[item.title,item.text]);
      item.imgs=mergeUniqueUrls(item.imgs,item.img?[item.img]:[]);
      item.img=null;
    }else if(key==='hokkaido_docs'){
      item.id=item.id||stableItemId('doc',[item.ic,item.t,item.s]);
    }
    const fallback=`${key}-${index}`;
    const id=item.id||fallback;
    if(!map.has(id)){ map.set(id,item); return; }
    const prev=map.get(id);
    if(key==='hokkaido_rules'){
      map.set(id,{...prev,...item,imgs:mergeUniqueUrls(prev.imgs,item.imgs),img:null});
    }else if(key==='hokkaido_shop'){
      map.set(id,{...prev,...item,imgs:mergeUniqueUrls(prev.imgs,item.imgs),qty:Math.max(Number(prev.qty)||1,Number(item.qty)||1),checked:Boolean(prev.checked||item.checked)});
    }else{
      map.set(id,{...prev,...item,img:item.img||prev.img||null});
    }
  });
  return [...map.values()];
}
function normalizeSyncValue(key,value){
  return STRUCTURED_LIST_KEYS.has(key)?normalizeStructuredList(key,value):value;
}
function reportUploadError(err){
  const msg=friendlySyncError(err);
  if(/登入已過期/.test(msg)){
    if(confirm('⚠️ '+msg+'\n\n這台裝置上的資料都已經存好，不會遺失；重新整理後，請再重新做一次剛剛的操作。要現在重新整理嗎？'))location.reload();
    return;
  }
  alert('⚠️ '+msg+'\n'+String((err&&err.message)||err||''));
}
function overQuota(m){if(m&&m.status===402)return true;return /Payment Required|exceed_\w*quota|service for this project is restricted|HTTP 402/i.test(String(m&&m.message||m||''));}
function friendlySyncError(e){
  let msg=String(e&&e.message||e||'未知錯誤');
  if(overQuota(msg))return '雲端免費額度用完，暫停中';
  /* hk12：Supabase 回傳的 JSON 錯誤（{"statusCode":...,"error":...,"message":...}）轉成看得懂的中文，不再直接顯示原始碼 */
  try{const j=JSON.parse(msg);if(j&&typeof j==='object'){const code=String(j.statusCode||j.code||j.status||'');const t=[j.error,j.message,j.msg,j.error_description,j.hint].filter(Boolean).join(' ');
    if(/mime|content type/i.test(t)||code==='415')return '照片格式不被雲端接受（請改用 JPG／PNG）';
    if(/too large|exceed|size/i.test(t)||code==='413')return '照片太大，雲端拒收';
    if(/bucket not found/i.test(t))return '圖片雲端空間尚未設定（請在 Supabase 執行 SUPABASE_SETUP.sql）';
    if(/row-level security|unauthorized|permission/i.test(t)||code==='403'||code==='42501')return '雲端權限尚未設定（請在 Supabase 執行 SUPABASE_SETUP.sql）';
    if(/jwt|token|expired/i.test(t)||code==='401')return '登入已過期，請重新登入';
    if(/does not exist|PGRST205|42P01/i.test(t+code))return '尚未建立 hokkaido_sync 資料表（請在 Supabase 執行 SUPABASE_SETUP.sql）';
    msg=(t||('錯誤代碼 '+code)).slice(0,60);}}catch(_){}
  if(/Failed to fetch|NetworkError/i.test(msg)) return '無法連上雲端資料庫';
  if(/relation.*hokkaido_sync.*does not exist|PGRST205/i.test(msg)) return '尚未建立 hokkaido_sync 資料表';
  if(/row-level security|permission denied|42501/i.test(msg)) return 'Supabase 權限尚未設定';
  if(/Storage 尚未設定|Bucket not found/i.test(msg)) return '圖片雲端空間尚未設定';
  if(/Storage 上傳權限/i.test(msg)) return '圖片雲端上傳權限尚未設定';
  if(/quota|exceed/i.test(msg)) return '本機快取空間不足，但雲端同步仍會繼續';
  if(/already used|invalid refresh token/i.test(msg)) return '登入資訊過期，請重新整理頁面；剛剛的內容請重新操作一次。';
  if(/JWT|apikey|401|403/i.test(msg)) return 'Supabase 金鑰或權限錯誤';
  return msg.slice(0,80);
}
async function restGetRows(){
  await ensureAuthToken();
  /* hk70 省流量：開網站時先只問各類的更新時間；和這台上次同步時一模一樣的（時間相同、本機留有當時的雲端內容），
     直接用本機留存的那份，不再整包重新下載；只有變過的才下載內容 */
  const get=async q=>{const r=await fetch(`${SUPABASE_URL}/rest/v1/hokkaido_sync?${q}`,{headers:syncHeaders(),cache:'no-store'});const t=await r.text();if(!r.ok)throw Object.assign(new Error(t||`HTTP ${r.status}`),{status:r.status});return t?JSON.parse(t):[];};
  const heads=await get('select=key,updated_at');
  const meta=getSyncMeta(),base=getSyncBase(),same=(a,b)=>!!a&&!!b&&Date.parse(a)===Date.parse(b);
  const out=[],need=[];
  heads.forEach(h=>{if(same(h.updated_at,meta[h.key])&&Object.prototype.hasOwnProperty.call(base,h.key))out.push({key:h.key,value:JSON.stringify(base[h.key]),updated_at:h.updated_at});else need.push(h.key);});
  for(let i=0;i<need.length;i+=20){const part=need.slice(i,i+20);(await get(`select=key,value,updated_at&key=in.(${part.map(k=>encodeURIComponent(`"${k}"`)).join(',')})`)).forEach(r=>out.push(r));}
  return out;
}
/* 省流量：平常只問「哪幾類有更新」，有變動的才下載內容 */
async function restGetChanged(){
  await ensureAuthToken();
  const get=async q=>{const r=await fetch(`${SUPABASE_URL}/rest/v1/hokkaido_sync?${q}`,{headers:syncHeaders(),cache:'no-store'});const t=await r.text();if(!r.ok)throw new Error(t||`HTTP ${r.status}`);return t?JSON.parse(t):[];};
  const meta=getSyncMeta(),newer=(at,than)=>!than||Date.parse(at)>Date.parse(than);
  const keys=(await get('select=key,updated_at')).filter(r=>newer(r.updated_at,meta[r.key])&&newer(r.updated_at,deferredRemoteRows.get(r.key)?.updated_at)&&!Object.prototype.hasOwnProperty.call(cloudSync.pending,r.key)).map(r=>r.key);
  return keys.length?get(`select=key,value,updated_at&key=in.(${keys.map(k=>encodeURIComponent(`"${k}"`)).join(',')})`):[];
}
async function restGetRow(key){
  await ensureAuthToken();
  /* hk70 省流量：送出修改前先只問更新時間；雲端沒被別人改過就用本機留存的那份合併，不再下載整包 */
  try{const meta=getSyncMeta(),base=getSyncBase();
    if(meta[key]&&Object.prototype.hasOwnProperty.call(base,key)){
      const r0=await fetch(`${SUPABASE_URL}/rest/v1/hokkaido_sync?key=eq.${encodeURIComponent(key)}&select=key,updated_at`,{headers:syncHeaders(),cache:'no-store'});
      const t0=await r0.text();if(!r0.ok)throw Object.assign(new Error(t0||`HTTP ${r0.status}`),{status:r0.status});
      const h=(t0?JSON.parse(t0):[])[0];if(!h)return null;
      if(Date.parse(h.updated_at)===Date.parse(meta[key]))return {key,value:JSON.stringify(base[key]),updated_at:h.updated_at};
    }}catch(e){if(e&&e.status)throw e;}
  const r=await fetch(`${SUPABASE_URL}/rest/v1/hokkaido_sync?key=eq.${encodeURIComponent(key)}&select=key,value,updated_at`,{headers:syncHeaders(),cache:'no-store'});
  const text=await r.text(); if(!r.ok) throw new Error(text||`HTTP ${r.status}`);
  const rows=text?JSON.parse(text):[]; return rows[0]||null;
}
/* 改為讓資料庫（而非各裝置的時鐘）決定 updated_at：
   1) 這裡不再送出用戶端時間，改由資料庫觸發器 hokkaido_sync_touch_updated_at 蓋掉；
   2) 用 return=representation 讀回資料庫真正寫入的 updated_at，回傳給呼叫端記錄，
   避免手機時鐘不準（快、慢或時區設定錯誤）造成「明明比較新卻被判定成舊資料而被覆蓋／消失」。
   舊的 updatedAt 參數仍接受，但只作為找不到觸發器時的備援，不影響有安裝 SUPABASE_SETUP.sql 的家人。 */
async function restUpsert(key,valueObj,updatedAt){
  await ensureAuthToken();
  const r=await fetch(`${SUPABASE_URL}/rest/v1/hokkaido_sync?on_conflict=key&select=key,updated_at`,{method:'POST',headers:syncHeaders({'Prefer':'resolution=merge-duplicates,return=representation'}),body:JSON.stringify({key,value:JSON.stringify(valueObj),updated_at:updatedAt||new Date().toISOString()})});
  const text=await r.text(); if(!r.ok) throw new Error(text||`HTTP ${r.status}`);
  const rows=text?JSON.parse(text):[];
  return rows[0]?.updated_at || updatedAt || new Date().toISOString();
}
/* hk77：替家人自己新增的項目補簡介（2026/12 網路搜尋整理）。
   只補「簡介還是自動產生文字」或「吃逛附註空白」的；自己寫過、改過的一律不動。
   雲端同步完成後才做，並在項目上記 introV，之後就算清空也不會再補回來。 */
const CUSTOM_INTRO={
  '水之謌日式晚餐':{desc:'在水之謌的料理茶屋吃日式會席，一道一道上菜，不用出門。',hours:'18:00–21:00（最後點餐 20:30）',fullDesc:'水之謌的日式晚餐在館內的料理茶屋「天の謌」，是會席料理，慢慢上菜，適合這天沒有移動、可以放鬆吃的晚上。館內另一個選擇是「アマム」的自助餐，用北海道當季食材，少油少鹽。',note:'吃會席還是自助餐，要看訂房方案；有的方案是在房間用餐。入住時先跟櫃台確認 2/5 晚餐的地點和時間，有不吃的食材也一起說。'},
  '大丸札幌店':{desc:'和札幌站相連的百貨公司，地下樓買甜點、便當和伴手禮最方便。',hours:'10:00–20:00；8 樓餐廳街 11:00–22:00',fullDesc:'就在 JR 札幌站南口旁，離日航札幌很近，下雪天也方便。地下 1 樓是食品樓層，可以一次買齊甜點、熟食和伴手禮；8 樓有餐廳街，走累了可以直接上去吃飯。',note:'2/10 很適合排在 12:00 回飯店拿行李、13:30 搭 JR 往錢函之間，順便買晚上在 Villa 吃的東西。想買免稅的話記得帶護照。'},
  '小樽住吉神社':{desc:'小樽的總鎮守，穿過一座座紅色鳥居上坡，可以回頭看港口和海。',hours:'參拜全天可以；社務所約 9:00–17:30（各來源不一）',fullDesc:'小樽最具代表性的神社，參道上連著朱紅色鳥居，下雪時紅白對比很漂亮，往上走可以看到海港。社務所是小樽市指定的歷史建築，可以求御朱印，也有鯡魚造型的北海道限定籤。',note:'離 JR 南小樽站走路約 8–15 分，2/12 早上去完雷除志ん古可以順路過去。有坡道和石階，結冰很滑，長輩可以搭計程車到上面。有名的花手水只有 4–10 月，冬天看不到。',mapQuery:'住吉神社 小樽市住ノ江'},
  'KINOTOYA BAKE ポールタウン店':{desc:'札幌甜點店 KINOTOYA 的現烤起司塔，在地下街裡，不用走雪地。',hours:'10:00–21:00',fullDesc:'招牌是現烤起司塔，趁熱吃外皮酥脆、內餡濃郁；牛奶霜淇淋也很受歡迎。店在大通站和薄野站之間的地下街「ポールタウン」，逛街時可以當點心。電話 011-219-6161。'},
  'Baristart coffee':{desc:'可以挑北海道牛奶的拿鐵小店，不同牛奶喝起來味道不一樣。',hours:'10:00–18:00',fullDesc:'特色是拿鐵可以選北海道產的牛奶和咖啡豆，例如味道濃厚的娟姍牛奶（ジャージー），適合喜歡喝牛奶咖啡的人。店在南 3 條西 5 丁目 三条美松ビル 2 樓，狸小路旁。電話 011-211-1784。'}
};
/* hk119：家人提供的查證版簡介 */
Object.assign(CUSTOM_INTRO,{
  "さっぽろ東急百貨店":{desc:"札幌站南口附近的百貨，設有地下食品樓層及餐廳街。",fullDesc:"位在北四條西二丁目，地下一樓為東急 Food Show 食品賣場，十樓有餐廳街。可在札幌站周邊行程安排購物、採買及用餐。"},
  "東急百貨店":{desc:"札幌站南口附近的百貨，設有地下食品樓層及餐廳街。",fullDesc:"位在北四條西二丁目，地下一樓為東急 Food Show 食品賣場，十樓有餐廳街。可在札幌站周邊行程安排購物、採買及用餐。"},
  "札幌東急":{desc:"札幌站南口附近的百貨，設有地下食品樓層及餐廳街。",fullDesc:"位在北四條西二丁目，地下一樓為東急 Food Show 食品賣場，十樓有餐廳街。可在札幌站周邊行程安排購物、採買及用餐。"},
  "東急百貨":{desc:"札幌站南口附近的百貨，設有地下食品樓層及餐廳街。",fullDesc:"位在北四條西二丁目，地下一樓為東急 Food Show 食品賣場，十樓有餐廳街。可在札幌站周邊行程安排購物、採買及用餐。"},
  "札幌PARCO":{desc:"大通商圈的潮流服飾、生活雜貨與餐飲商場。",fullDesc:"位於南一條西三丁目，店內有各式服飾品牌、流行雜貨、咖啡和餐廳，也不定期舉辦快閃活動，逛大通與狸小路時可順道停留。"},
  "PARCO":{desc:"大通商圈的潮流服飾、生活雜貨與餐飲商場。",fullDesc:"位於南一條西三丁目，店內有各式服飾品牌、流行雜貨、咖啡和餐廳，也不定期舉辦快閃活動，逛大通與狸小路時可順道停留。"},
  "札幌三越":{desc:"大通商圈的百貨公司，提供品牌商品及地下食品賣場。",fullDesc:"位於大通站、札幌市中心一帶，館內販售化妝品、服飾、居家用品與食品等，地下樓層適合採買糕點及日式食品。"},
  "三越":{desc:"大通商圈的百貨公司，提供品牌商品及地下食品賣場。",fullDesc:"位於大通站、札幌市中心一帶，館內販售化妝品、服飾、居家用品與食品等，地下樓層適合採買糕點及日式食品。"},
  "丸井今井札幌本店":{desc:"大通商圈的百貨，大通館地下一、二樓提供食品及甜點採買。",fullDesc:"位在南一條西二丁目，是札幌市中心的百貨購物據點，除品牌與食品賣場外，也會舉辦物產展等活動。適合安排在大通公園及附近購物行程中。"},
  "丸井今井":{desc:"大通商圈的百貨，大通館地下一、二樓提供食品及甜點採買。",fullDesc:"位在南一條西二丁目，是札幌市中心的百貨購物據點，除品牌與食品賣場外，也會舉辦物產展等活動。適合安排在大通公園及附近購物行程中。"},
  "サツドラ 狸小路5丁目店":{desc:"狸小路五丁目的札幌藥妝店，提供免稅服務。",fullDesc:"位於南三條西五丁目，販售藥妝、食品等日常用品，可在商店街行程中集中採買。官方標示為免稅對應店，免稅資格及品項以店家規定為準。"},
  "サツドラ":{desc:"狸小路五丁目的札幌藥妝店，提供免稅服務。",fullDesc:"位於南三條西五丁目，販售藥妝、食品等日常用品，可在商店街行程中集中採買。官方標示為免稅對應店，免稅資格及品項以店家規定為準。"},
  "Aurora Town":{desc:"由大通站向東延伸的地下購物街。",fullDesc:"Aurora Town 從大通站附近朝電視塔方向延伸，全長約 312 公尺，沿途有商店、餐飲及休息廣場。冬天可利用地下通道在大通公園東側與市中心之間移動。"},
  "オーロラタウン":{desc:"由大通站向東延伸的地下購物街。",fullDesc:"Aurora Town 從大通站附近朝電視塔方向延伸，全長約 312 公尺，沿途有商店、餐飲及休息廣場。冬天可利用地下通道在大通公園東側與市中心之間移動。"},
  "Pole Town":{desc:"連接大通站與薄野站的南北向地下購物街。",fullDesc:"全長約 400 公尺，沿途有服飾、藥妝、甜點及餐飲店，也可往狸小路商店街方向移動。冬季不想走在雪地上時，是大通與薄野之間的實用步行路線。"},
  "ポールタウン":{desc:"連接大通站與薄野站的南北向地下購物街。",fullDesc:"全長約 400 公尺，沿途有服飾、藥妝、甜點及餐飲店，也可往狸小路商店街方向移動。冬季不想走在雪地上時，是大通與薄野之間的實用步行路線。"},
  "チ・カ・ホ":{desc:"連接地下鐵札幌站與大通站的約 520 公尺地下步行通道。",fullDesc:"這條地下走廊讓旅客能從札幌站方向步行到大通，多座沿線大樓也設有連接口及不同地面出入口，並設置休憩與活動空間。可再銜接大通地下街，減少冬天在地面行走的時間。"},
  "札幌駅前通地下歩行空間":{desc:"連接地下鐵札幌站與大通站的約 520 公尺地下步行通道。",fullDesc:"這條地下走廊讓旅客能從札幌站方向步行到大通，多座沿線大樓也設有連接口及不同地面出入口，並設置休憩與活動空間。可再銜接大通地下街，減少冬天在地面行走的時間。"},
  "二條市場":{desc:"札幌市中心的傳統市場，集結海鮮、加工品及海鮮丼食堂。",fullDesc:"位於創成川旁，市場自明治時代逐漸形成，現在仍有多家水產與飲食店。早晨可來吃海鮮早餐或挑選螃蟹、鮭魚卵等特產，各店品項與營業時間不同。"},
  "二条市場":{desc:"札幌市中心的傳統市場，集結海鮮、加工品及海鮮丼食堂。",fullDesc:"位於創成川旁，市場自明治時代逐漸形成，現在仍有多家水產與飲食店。早晨可來吃海鮮早餐或挑選螃蟹、鮭魚卵等特產，各店品項與營業時間不同。"},
  "小樽運河":{desc:"石造倉庫與煤氣燈沿岸排列，傍晚可欣賞燈影與水景。",fullDesc:"1923 年完工的小樽運河，曾是港口貨物運輸的重要設施。石造倉庫群保存至今，部分已作為商店、餐廳或咖啡館；入夜後沿岸煤氣燈與倉庫照明呈現不同於白天的港都風景。"},
  "JR Tower 展望室 T38":{desc:"JR Tower 地上約 160 公尺的 360 度展望室。",fullDesc:"從 Stellar Place East 六樓展望室入口前往，抵達 JR Tower 高處的展望空間，可一覽札幌市區的街廓及遠方景色，入夜後亦能欣賞城市燈火。"},
  "JRタワー展望室 T38":{desc:"JR Tower 地上約 160 公尺的 360 度展望室。",fullDesc:"從 Stellar Place East 六樓展望室入口前往，抵達 JR Tower 高處的展望空間，可一覽札幌市區的街廓及遠方景色，入夜後亦能欣賞城市燈火。"},
  "JR塔 T38":{desc:"JR Tower 地上約 160 公尺的 360 度展望室。",fullDesc:"從 Stellar Place East 六樓展望室入口前往，抵達 JR Tower 高處的展望空間，可一覽札幌市區的街廓及遠方景色，入夜後亦能欣賞城市燈火。"},
  "T38展望室":{desc:"JR Tower 地上約 160 公尺的 360 度展望室。",fullDesc:"從 Stellar Place East 六樓展望室入口前往，抵達 JR Tower 高處的展望空間，可一覽札幌市區的街廓及遠方景色，入夜後亦能欣賞城市燈火。"},
  "札幌電視塔":{desc:"大通公園東端的地標，展望台可俯瞰大通公園。",fullDesc:"電視塔位在大通西一丁目，地上約 90 公尺的展望台可從高處觀賞札幌市景。雪祭期間，可從不同高度觀看大通公園雪像會場，傍晚也能欣賞市區燈光。"},
  "さっぽろテレビ塔":{desc:"大通公園東端的地標，展望台可俯瞰大通公園。",fullDesc:"電視塔位在大通西一丁目，地上約 90 公尺的展望台可從高處觀賞札幌市景。雪祭期間，可從不同高度觀看大通公園雪像會場，傍晚也能欣賞市區燈光。"},
});
Object.assign(CUSTOM_INTRO,{   /* hk138 */
  "料理茶屋「風之謌」":{desc:"水之謌飯店裡的日本料理餐廳，吃會席料理。",fullDesc:"2/4–2/6 住的水之謌裡面，不用出門。館內的料理茶屋叫「天の謌」，「風の謌会席」是那裡的會席套餐，到現場找「天の謌」。會席用北海道當季食材，一道一道上菜。",hours:"18:00–21:00（L.O. 20:30）",note:"晚餐是會席還是自助餐，要看訂房方案，先對一下訂房內容。"},
  "鮨処 なごやか亭 発寒店":{desc:"北海道在地的迴轉壽司，料新鮮、份量大。",fullDesc:"釧路起家的連鎖迴轉壽司，招牌是灑到滿出來的鮭魚卵軍艦，還有當季海鮮的限定菜單。離地下鐵「宮の沢」站走路約 3 分，可以和白色戀人公園、AEON 發寒排在一起。",hours:"11:00–21:00；週五、週六 11:00–21:30",note:"不能預約，晚餐時間常要等，早點到比較好。有的網站寫開到 22:00，但平日常提早打烊，晚上 8 點前到比較保險。電話 011-661-2233。"},
  "札幌東急百貨店":{desc:"札幌站南口的百貨，地下有食品賣場，樓上有餐廳。",fullDesc:"地下 1 樓是東急 Food Show，可以買熟食、便當和甜點；10 樓是餐廳街。從札幌站走地下就到，不用走雪地。",hours:"10:00–20:00；10 樓餐廳 11:00–22:00"},
  "札幌地下街":{desc:"大通站地下的商店街，下雪天也能逛。",fullDesc:"分成兩條：オーロラタウン從大通站往電視塔走，ポールタウン往薄野走，可以一路通到狸小路附近。有服飾、雜貨、藥妝、甜點和咖啡店，下雪或很冷時適合走這裡。",hours:"10:00–20:00；各店不同",note:"每年 2 月有一天全館檢修休息，照前幾年推算是 2/15（一），在你們回家之後；官方日期還沒查到。"},
  "ODORI BISSE":{desc:"大通公園旁的商場，1 樓有北海道甜點店。",fullDesc:"1 樓的甜點區有 KINOTOYA、町村農場等店，可以買起司塔、霜淇淋、蛋糕，也有座位。就在大通公園雪祭會場旁邊，逛累了可以進來休息。",hours:"商店 10:00–20:00；餐廳各店不同"},
  "牛しゃぶ 牛すき 禅 Zen":{desc:"牛肉涮涮鍋和壽喜燒專門店，有吃到飽和包廂。",fullDesc:"可以選涮涮鍋或壽喜燒，有單點套餐，也有吃到飽。有包廂，適合全家一起慢慢吃。在二條市場和狸小路附近的地下 1 樓。",hours:"17:00–23:00（L.O. 22:30）",note:"只有晚上營業，可以線上預約。從大通站 36 號出口出來；離店最近的 35 號，有網站寫封閉中。電話 011-219-6522。"},
  "cafe BAAL カフェバール":{desc:"小樽站附近的小餐館，招牌是牛排丼。",fullDesc:"店面不大，只有 14 個位子。最多人點的是牛排丼，也有義大利麵、披薩和戈貢佐拉起司漢堡排。從小樽站走路約 3–5 分。",hours:"午 11:30–14:30、晚 17:30–20:00；週一公休",note:"只收現金。晚上最後點餐約 19:30，賣完可能提早關。線上訂位要在 3 天前。電話 0134-22-2282。"},
  "北大 Marche Café & Labo":{desc:"北海道大學裡的咖啡店，喝得到北大農場的牛奶。",fullDesc:"在北大校園的百年記念會館 1 樓，從札幌站北口走過去。用北大農場的牛奶做菜、做義式冰淇淋和布丁，也有午餐。",hours:"10:00–16:00（L.O. 15:30）；午餐 11:00–14:00",note:"下大雪時可能只賣外帶。電話 011-706-3213。"},
  "円山教授。北円山店":{desc:"加了滿滿海鮮的日式咖哩，招牌是「浜カレー」。",fullDesc:"積丹海膽丼店開的咖哩專門店，是濃稠的日式咖哩，不是湯咖哩。最有名的是鋪滿烤海鮮的「浜カレー」。這間比本店好排，離地下鐵「西28丁目」站走路約 3 分，在住宅區的巷子裡。",hours:"11:00–22:00（L.O. 21:30）；不定期休",note:"店裡樓梯多，想坐 1 樓可以先跟店員說。電話 011-215-8778。"},
  "厚鬆餅 円山Pancake 円山ぱんけーき":{desc:"口感像舒芙蕾的厚鬆餅專門店。",fullDesc:"鬆餅又厚又軟，有瑞可塔起司口味的「天使」、舒芙蕾口感的「惡魔」，還有季節限定。現點現做，要等一下。離地下鐵「西18丁目」站走路約 7–8 分。",hours:"11:00–18:30（L.O. 18:00）；週三公休",note:"只收現金。人多時要在門口寫名字排隊，限定口味下午可能就賣完。"},
  "MarieLaurencin 喫茶店 マリーローランサン喫茶店":{desc:"小樽站旁的老牌喫茶店，藍莓塔最有名。",fullDesc:"小樽人常去的蛋糕咖啡店，招牌是藍莓塔，洋梨塔也很受歡迎。在 Dormy Inn 小樽那棟樓的 1 樓，等車或剛到小樽時很方便。",hours:"9:00–19:00（L.O. 18:30）；週二公休",note:"2/11 是日本國定假日，可能休息，去之前先打電話。電話 0134-32-4222。"},
  "Donguriどんぐり 大通店":{desc:"札幌人從小吃到大的麵包店，必買竹輪麵包。",fullDesc:"招牌「ちくわパン」是整根竹輪塞鮪魚沙拉再包進麵包烤。種類很多，不停有剛出爐的，適合當早餐或點心。在 Le Trois 1 樓，從地下鐵大通站地下直接進去。",hours:"10:00–21:00",note:"電話 011-210-5252。"},
  "22%MARKET":{desc:"白色戀人的 ISHIYA 開的咖啡店和麵包甜點店，在大通站地下。",fullDesc:"從地下步行空間直接進去，不用走雪地。裡面有兩家：喫茶店「SIROYA」可以坐下來吃鬆餅、白色戀人霜淇淋芭菲、義大利麵和漢堡排，平日早上有可頌配咖啡的早餐；烘焙店「Over the moon」賣麵包、蛋糕和鮮奶油甜點，可以外帶。「22%」是北海道占日本國土面積的比例。",hours:"平日 8:00–19:00；週六、週日、假日 10:00–19:00（L.O. 18:30）",note:"麵包甜點店每天 10:00 才開。SIROYA 不能訂位。這裡不賣白色戀人餅乾。電話 080-8286-3289。"},
});
Object.assign(CUSTOM_INTRO,{   /* hk145 */
  "SoupCurry HLAHAL-ハラハル-":{desc:"洞爺湖邊的湯咖哩店，可以看著湖吃。",fullDesc:"在洞爺湖溫泉街，萬世閣飯店旁邊。湯頭濃，可以自己選辣度，份量大，配料有雞腿、牛排等。窗邊座位看得到洞爺湖。",hours:"11:00–15:00（L.O. 14:00）",note:"觀光協會寫冬天開到 16:00，飯店公告寫到 15:00，照早的比較保險。有的網站寫週三公休；2/8 是週一，不受影響。偶爾臨時休息，去之前先打電話 0142-82-8003。"},
  "市場食堂 味処たけだ":{desc:"小樽三角市場裡的海鮮丼食堂，魚店自己開的。",fullDesc:"三角市場裡「武田鮮魚店」直營的食堂，就在小樽站旁邊。有海膽、鮭魚卵、螃蟹等各種海鮮丼，也有烤魚和定食。",hours:"7:00–16:00（L.O. 15:30）；1/1 休息",note:"人多時要排隊。2/12 早餐排的三角市場就是這裡，兩天選一天吃就好。電話 0134-22-9652。"},
  "Un délice アンデリス":{desc:"小樽的布丁專賣甜點店，招牌是濃滑的白色布丁。",fullDesc:"用北海道的雞蛋和牛奶做布丁，口味約 10 種，口感濃、很滑。還有把布丁包進麻糬的「プリン大福」。離 JR 南小樽站走路約 5 分，離住吉神社不遠，可以順路買。",hours:"10:00–17:00；週三公休",note:"賣完就提早關。主要是外帶，查不到有沒有座位。電話 0134-34-1616。"},
  "北菓楼 小樽本館":{desc:"堺町通的甜點店，泡芙、年輪蛋糕和米果最有名。",fullDesc:"在堺町通的石造倉庫裡，北海道人常買的伴手禮店。可以現場吃泡芙和霜淇淋，年輪蛋糕「妖精の森」和海鮮口味的米果「開拓おかき」適合帶回家。隔壁就是六花亭。",hours:"10:00–18:00；1/1 休息",note:"有的網站寫 9:00 開門，照 10:00 到比較保險。電話 0134-31-3464。"},
  "いか太郎本舗":{desc:"現烤現撕的魷魚絲專門店，店門口就聞得到香味。",fullDesc:"在堺町通，只賣手烤魷魚絲「さきいか」，有原味和一味辣椒。剛烤好時又軟又香，可以邊走邊吃，也可以買袋裝帶回家。辣的那種滿辣的。",hours:"10:00–17:00；週三公休",note:"剛烤好時常要排隊。2026 年 2 月曾因保養機器臨時休息，今年的日期還沒查到。電話 0134-22-7100。"},
  "Fromage Danish Dani LeTAO":{desc:"LeTAO 的起司丹麥麵包甜點店，現烤現吃。",fullDesc:"在 LeTAO 本店對面，賣現烤的起司丹麥麵包，裡面是和雙層起司蛋糕一樣的起司，外皮很酥。蘋果派也有很多人推薦。店裡有座位，本店人多時可以來這裡。",hours:"10:00–18:00",note:"有的網站寫 9:00 開門。熱門口味可能賣完，早點去。電話 0134-31-5580。"},
  "Nouvelle Vague LeTAO Chocolatier":{desc:"LeTAO 的巧克力甜點專門店，可以試吃。",fullDesc:"在堺町通，離 LeTAO 本店不遠。招牌是金字塔形的紅茶巧克力「ロイヤルモンターニュ」，白巧克力「ナイアガラ」也很受歡迎。店裡也賣霜淇淋，座位不多。適合買伴手禮。",hours:"9:00–18:00",note:"2 月中情人節前後人可能比較多。新千歲機場也有分店，來不及買可以回程再買。電話 0134-31-4511。"},
  "AOAO SAPPORO":{desc:"狸小路旁大樓裡的水族館，看得到企鵝，下雪天也能逛。",fullDesc:"在 moyuk SAPPORO 的 4–6 樓，全程室內。有小藍企鵝、跳岩企鵝和水草造景的大水槽，可以買飲料坐著慢慢看。2/21 前有企鵝與雪的特展；雪初音的活動到 3/15。",hours:"10:00–22:00（最後入館 21:00）",note:"大人約 ¥2,000–2,200、中小學生約 ¥1,000–1,100、3 歲以上約 ¥200，每天票價不同，以官網為準。開到很晚，晚餐後再去也可以。"},
});
['SIROYA','菓子と喫茶 SIROYA','ISHIYA 菓子と喫茶 SIROYA'].forEach(n=>CUSTOM_INTRO[n]={desc:"白色戀人的 ISHIYA 開的喫茶店，有鬆餅和芭菲。",fullDesc:"在大通站地下的「22%MARKET」裡面。可以吃 ISHIYA 鬆餅、用白色戀人霜淇淋做的芭菲，也有義大利麵和漢堡排。平日早上有可頌配咖啡的早餐。從地下步行空間直接進去，不用走雪地。",hours:"平日 8:00–19:00；週六、週日、假日 10:00–19:00（L.O. 18:30）",note:"早餐 8:00 開始，週末和假日 10:00 才開門。不能訂位。電話 080-8286-3289。"});
['22%MARKET SIROYA','SIROYA 22%MARKET'].forEach(n=>CUSTOM_INTRO[n]=CUSTOM_INTRO['22%MARKET']);
/* hk139：上一版填進去的文字，一字不差的才換成新版；家人改過的不動 */
const INTRO_OLD={"Fromage Danish Dani LeTAO": {"desc": "LeTAO 的起司丹麥麵包甜點店，冬天整季休息。", "fullDesc": "在 LeTAO 本店對面，賣現烤的起司丹麥麵包，裡面是和雙層起司蛋糕一樣的起司，外皮很酥。店裡有座位。", "hours": "冬季休業（10/21–4/20）；4/21 起 9:00–18:00", "note": "⚠️ LeTAO 的店舖頁寫 10/21–4/20 休業，2/12 應該沒開。想吃 LeTAO 可以改去對面的本店。想確認就打 0134-31-5580。"}, "料理茶屋「風之謌」": {"desc": "水之謌飯店裡的日本料理餐廳，吃會席料理。", "fullDesc": "2/4–2/6 住的水之謌裡面，不用出門。查到的餐廳名稱是「天の謌」，「風の謌」是它的會席套餐名稱，到現場先問一下櫃台。會席用北海道當季食材，一道一道上菜。", "hours": "18:00–21:00（L.O. 20:30）", "note": "晚餐是會席還是自助餐，要看訂房方案，先對一下訂房內容。"}, "鮨処 なごやか亭 発寒店": {"desc": "北海道在地的迴轉壽司，料新鮮、份量大。", "fullDesc": "釧路起家的連鎖迴轉壽司，招牌是灑到滿出來的鮭魚卵軍艦，還有當季海鮮的限定菜單。離地下鐵「宮の沢」站走路約 3 分，可以和白色戀人公園、AEON 發寒排在一起。", "hours": "11:00–22:00（最後點餐依當天）", "note": "不能預約，晚餐時間常要等，早點到比較好。電話 011-661-2233。"}, "札幌東急百貨店": {"desc": "札幌站南口的百貨，地下有食品賣場，樓上有餐廳。", "fullDesc": "地下 1 樓是東急 Food Show，可以買熟食、便當和甜點；10 樓是餐廳街。從札幌站走地下就到，不用走雪地。", "hours": "10:00–20:00；餐廳各店不同"}, "ODORI BISSE": {"desc": "大通公園旁的商場，1 樓有北海道甜點店。", "fullDesc": "1 樓的甜點區有 KINOTOYA、町村農場等店，可以買霜淇淋、蛋糕，也有座位。就在大通公園雪祭會場旁邊，逛累了可以進來休息。", "hours": "商店 10:00–20:00；餐廳各店不同"}, "牛しゃぶ 牛すき 禅 Zen": {"desc": "牛肉涮涮鍋和壽喜燒專門店，有吃到飽和包廂。", "fullDesc": "可以選涮涮鍋或壽喜燒，有單點套餐，也有吃到飽。有包廂，適合全家一起慢慢吃。在二條市場和狸小路附近的地下 1 樓。", "hours": "17:00–23:00（L.O. 22:30）", "note": "只有晚上營業。電話 011-219-6522。"}, "cafe BAAL カフェバール": {"desc": "小樽站附近的小餐館，招牌是牛排丼。", "fullDesc": "店面不大，只有 14 個位子。最多人點的是牛排丼，也有義大利麵和戈貢佐拉起司漢堡排。從小樽站走路約 3–5 分。", "hours": "午 11:30–14:30、晚 17:30–20:00；週一公休", "note": "只收現金。晚上最後點餐約 19:30，賣完可能提早關。電話 0134-22-2282。"}, "22%MARKET": [{"desc": "白色戀人的 ISHIYA 開的咖啡店和麵包甜點店。", "fullDesc": "在大通站地下，從地下步行空間直接進去。有喫茶店「SIROYA」和烘焙店「Over the moon」，賣麵包、蛋糕和鮮奶油甜點，平日也有早餐。2026 年 2 月重新裝修，座位變多；這裡不賣白色戀人餅乾。", "hours": "平日 8:00–19:00；週六、週日、假日 10:00–19:00（L.O. 18:30）", "note": "麵包甜點店每天 10:00 才開。"}, {"desc": "白色戀人的 ISHIYA 開的咖啡店和麵包甜點店。", "fullDesc": "「22%」是北海道占日本國土面積的比例。在大通站地下，從地下步行空間直接進去。有喫茶店「SIROYA」和烘焙店「Over the moon」，賣麵包、蛋糕和鮮奶油甜點，平日也有早餐。2026 年 2 月重新裝修，座位變多；這裡不賣白色戀人餅乾。", "hours": "平日 8:00–19:00；週六、週日、假日 10:00–19:00（L.O. 18:30）", "note": "麵包甜點店每天 10:00 才開。"}]};
function upgradeIntros(){
  let a=0,b=0;const up=(o,n,f)=>{const now=CUSTOM_INTRO[n];if(!o||o.deleted||!o.introV||!INTRO_OLD[n]||!now)return 0;let c=0;f.forEach(([k,w,v])=>{if([].concat(INTRO_OLD[n]).some(was=>o[k]===w(was)&&w(was)!==v(now))){o[k]=v(now);c=1;}});return c;};
  const g=k=>x=>x[k],full=x=>x.fullDesc+(x.note?'\n'+x.note:'');
  Object.values(customSpotsStore||{}).forEach(l=>(Array.isArray(l)?l:[]).forEach(s=>{a+=up(s,s&&s.name,['desc','fullDesc','hours','note'].map(k=>[k,g(k),g(k)]));}));
  eatShopStore.forEach(c=>{b+=up(c,c&&c.name,[['note',g('desc'),g('desc')],['fullDesc',full,full],['hours',g('hours'),g('hours')]]);});
  if(a)persistCustomSpots();if(b)persistEatShop();return !!(a||b);
}
function applyCustomIntros(){
  const nz=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/\(.*?\)|[\s・]/g,'');
  const find=n=>{const q=nz(n);const k=q&&Object.keys(CUSTOM_INTRO).find(x=>nz(x)===q);return k?CUSTOM_INTRO[k]:/^(?!.*(空港|機場|千歳|千歲)).*(Nouvelle ?Vague|ヌーベルバーグ)/i.test(n||'')?CUSTOM_INTRO['Nouvelle Vague LeTAO Chocolatier']:undefined;};
  let spotCh=false,shopCh=false;
  Object.entries(customSpotsStore||{}).forEach(([i,arr])=>(Array.isArray(arr)?arr:[]).forEach((sp,j)=>{
    if(!sp||sp.deleted||sp.introV)return;const k=`d${i}-c${j}`,it=find(currentFieldValue(k,'name',sp.name));
    if(!it||!/^您親自新增的/.test(String(currentFieldValue(k,'desc',sp.desc)||'')))return;
    sp.desc=it.desc;sp.fullDesc=it.fullDesc;['hours','note','mapQuery'].forEach(f=>{if(it[f]&&!sp[f])sp[f]=it[f];});
    sp.introV=1;spotCh=true;
  }));
  eatShopStore.forEach(c=>{
    if(!c||c.introV||String(c.note||'').trim()||fieldOverrideStore[fieldOverrideKey('es:'+c.id,'desc')])return;
    const it=find(currentFieldValue('es:'+c.id,'name',c.name));if(!it)return;
    c.note=it.desc;c.fullDesc=it.fullDesc+(it.note&&!it.fullDesc.includes(it.note)?'\n'+it.note:'');if(it.hours&&!c.hours)c.hours=it.hours;c.introV=1;shopCh=true;
  });
  if(spotCh)persistCustomSpots();if(shopCh)persistEatShop();
  return spotCh||shopCh;
}
/* hk80：家人輸入的文字裡的錯字「札榥」→「札幌」、雪祭薄野會場範圍統一成官方公布的南 4–6 條（留言板和每日回顧不動） */
const TEXT_FIX_KEYS=['hokkaido_meet','hokkaido_notes','hokkaido_info_overrides','hokkaido_field_overrides','hokkaido_custom_spots','hokkaido_transport_extras','hokkaido_pack','hokkaido_shop','hokkaido_rules','hokkaido_docs','hokkaido_transport_cards','hokkaido_eatshop','hokkaido_marks','hokkaido_livelinks','hokkaido_mama','hokkaido_surprises','hokkaido_transport_custom','hokkaido_sub_spots','hokkaido_todos','hokkaido_timeline'];
function fixUserText(s){
  if(/^(https?:|data:)/.test(s))return s;
  let o=s.replace(/札榥/g,'札幌');
  if(/薄野|すすきの|雪祭|雪まつり/.test(o))o=o.replace(/南\s*4\s*(?:條|条)?\s*(?:通)?\s*(?:到|至|–|—|-|~|～|〜)\s*南?\s*7(?!\d)\s*(?:條|条)?/g,'南 4–6 條');
  return o;
}
function fixUserTexts(){
  const walk=v=>typeof v==='string'?fixUserText(v):Array.isArray(v)?v.map(walk):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,walk(x)])):v;
  let n=0;
  TEXT_FIX_KEYS.forEach(k=>{
    const raw=localStorage.getItem(k);if(!raw||!/札榥|南\s*4/.test(raw))return;
    let v;try{v=JSON.parse(raw);}catch(e){return;}
    const nv=walk(v),s=JSON.stringify(nv);if(s===JSON.stringify(v))return;
    safeSetItem(k,nv);applyStoreUpdate(k,s);n++;
  });
  return n;
}
/* hk82：以前按儲存會把沒改的網站舊文字也存進去；一字不差的才清掉，家人自己改過的不動 */
const OLD_BUILTIN_TEXTS=new Set([
 "南 3 條西 7 丁目 F-DRESS7 2 樓，ポールタウン「南3西3側」出口步行約 6–7 分；或市電「資生館小学校前」約 3 分。",
 "南 3 條西 2 丁目。從地下街ポールタウン「南3西3側」出口上來，地面約 2 分。舊資料寫週一休。電話 011-281-2929。",
 "午 11:00–15:00、晚 17:00–20:30；週一公休",
 "南 1 條西 5 丁目 プレジデント松井ビル100 地下 1 樓。有資料只寫中午營業，晚上去之前先打電話確認。",
 "11:00–15:00；週四公休（出發前確認）",
 "兩個來源的地址、時間不同，出發前要確認。食べログ：宮の森 1 條 10 丁目 7-20，只開中午，電話 011-688-6454。另一個來源：宮の森 3 條 1 丁目 5-35，晚上也開，電話 011-618-3980。",
 "約 11:00–21:30（依 APIA 餐廳街，出發前確認）",
 "網路上查不到叫 Kuruku 的湯咖哩店，可能是店名拼法不同。知道地址後可以在編輯模式補上。",
 "晚上營業，平日約到 3:00、週日約到 23:00（出發前確認）",
 "南 5 條西 3 丁目 グランド桂和ビル 1 樓。電話 011-522-2622。",
 "11:00–23:00（出發前確認）",
 "Stellar Place 6 樓。",
 "7:30–15:30（晚上 17:00–21:00，日期不一定）；週三公休",
 "2/10（三）公休。晚上有沒有開各網站說法不同，先打電話 011-219-5252。",
 "8:00–16:30（L.O. 16:00）",
 "二條市場裡吃螃蟹的店，早上 8 點就開。",
 "南 2 條東 1 丁目 1-4。食べログ寫 7:00–14:30，和這裡不同，下午去之前先打電話 011-219-5999。",
 "10:30–21:30（出發前確認）",
 "午 11:00–15:00、晚 17:00–19:00",
 "週二各網站說法不同（只開中午，或整天休），2/9（二）去之前先確認。ホクレンビル地下 1 樓。電話 011-219-3199。",
 "南 3 條西 3 丁目 6 深井ビル 1 樓。電話 050-5448-0402，建議請飯店幫忙訂位。",
 "可能週日休息，要先訂位。南 5 條西 5 丁目 11 モモヤビル 6 樓。電話 011-596-6627 或 050-5487-0640。",
 "南 5 條西 4 丁目，附近還有分店。電話 011-552-6013。關門時間有資料寫 3:00。",
 "16:00–23:00（L.O. 22:00）；週六、週日也開中午",
 "筆記上寫「美八」，查到的是「羊八」，同樣是店員代烤，應該是同一家。南 6 條西 6 丁目，薄野站 4 號出口走路約 5–7 分。只有 17 個吧檯座位，要先訂位。電話 050-5592-1740。",
 "9:00–19:00（L.O. 18:30）",
 "南 2 條西 26 丁目 2-18，地下鐵「圓山公園」站走路約 4 分。早上開門時間各網站不同。",
 "約 6:00–17:00；餐廳約 7:00–17:00（各店不同）",
 "小樽站出來左手邊，走路約 2 分。市場裡的路有斜度，地面濕要小心。",
 "約 10:00–20:00（各店不同，出發前確認）",
 "雪靴有沒有現貨、尺寸要到店裡看。在市電「狸小路」站旁邊。",
 "想買的東西列在「指南」的購物清單，可以邊買邊打勾。不是每家都有 Hot Chef。泡麵裡有肉塊的不能帶回台灣。",
 "午 11:30–15:00、晚 17:30–20:30；不定休",
 "南 3 條西 7 丁目 F-DRESS7 2 樓，ポールタウン「南3西3側」出口步行約 6–7 分；或市電「資生館小学校前」約 3 分。資料只有一個來源，去之前確認。",
 "約 10:00–21:00（官網寫 11:00–22:00）",
 "原本的 PASEO 店已經結束營業，現在在札幌站 Stellar Place 地下。四葉乳業的牛奶芭菲。新千歲機場也有分店（8:00–20:00），最後一天可以在機場吃。",
 "18:00–24:00（週五、六到 1:00；深夜時間各網站不一致，出發前確認）；週二休",
 "約 9:00–18:00（這次沒查到最新時間，出發前確認）",
 "離南小樽站比較近，從住吉神社過來會先到這一頭。",
 "開門前約 8:40 到門口等，點燈大約 9:00–9:30。地址：堺町 7-26。這是 2/12 早上的 B 計畫，和先去志ん古二選一，前一天再決定。",
 "約 10:00–21:00（官網寫 11:00–22:00）；休息日跟著 PASEO",
 "在札幌站 PASEO WEST 地下 1 樓，四葉乳業的牛奶芭菲。新千歲機場也有分店（8:00–20:00），最後一天可以在機場吃。",
 "南 3 條西 7 丁目 F-DRESS7 2 樓，ポールタウン「南3西3側」出口步行約 6–7 分；或市電「資生館小学校前」約 1–2 分。資料只有一個來源，去之前確認。",
 "南 3 條西 2 丁目。從地下街ポールタウン的狸小路 3 丁目側出口上來，地面約 2 分。舊資料寫週一休。電話 011-281-2929。",
 "⚠️ 2/9（二）公休，2/6、2/13（六）晚上可以。南 2 條西 1 丁目 アスカビル 地下 1 樓，大通站 34 號出口步行約 3 分。電話 011-212-1375。",
 "南 3 條西 7 丁目 F-DRESS7 2 樓，大通站步行約 8 分。資料只有一個來源，去之前確認。",
 "南 4 條西 10 丁目（コンフォモール札幌南 4 條 1 樓），市電「中央區役所前」或地下鐵「西 11 丁目」步行約 6 分。人氣店常排隊。電話 011-211-0697。",
 "⚠️ 2/10（三）、2/11（四）公休。1930 年創業的老牌洋菓子店，中島店在南 9 條西 4 丁目，地下鐵「中島公園」站步行 1 分，2/13 逛中島公園可以順路。琴似另有分店。電話 011-511-5920。",

 "上山看洞爺湖和昭和新山。⚠️ 冬季可能停駛。",
 "冬季 9:00–16:00（下山末班）；2027/1/12–3/7 可能整備停駛",
 "⚠️ 有旅遊業者公告：纜車 2027/1/12–3/7 整備停駛，會涵蓋我們的 2/8（官網尚未查到正式公告）。請先打電話確認：0142-75-2401。往返約 大人 ¥2,000、小學生 ¥1,000（以官網為準）。強風也會停駛。",
 "單程約 6 分鐘，山頂展望台可同時看到洞爺湖、噴火灣與 1943 年才隆起的昭和新山。天氣晴朗時視野最好。冬季每年都有一段整備停駛期，2027 年可能是 1/12–3/7；如果停駛，時間表切到「B 纜車停駛」：上午看昭和新山和熊牧場，下午泡湯休息，晚上照樣看燈光隧道和煙火。",
 "午 12:00–15:30、晚 18:00–22:00；休息日各來源不一（官網：週一、週二休）",
 "⚠️ 2/9（二）可能休息。南 3 條西 12 丁目，近地下鐵「西 11 丁目」。各網站時間差很多，一定要先打電話：011-522-6655。",
 "11:00–20:00（L.O. 19:30）；週四休，每月有 1–2 個週三也休",
 "南 4 條西 9 丁目 栄輪ビル 1 樓，喫茶店風格，有蛋包飯、硬布丁。2/10（三）可能遇到公休，看 Instagram 或打 011-596-0380。",
 "週一休（遇假日改隔天）；午 11:00–約 15:00；晚上只有週五到週日（約 18:00–19:45）",
 "2/9（二）只能吃中午；2/6、2/13（六）晚上也有開。札幌站步行約 10–15 分，沒有停車場。時間各來源不一，電話 011-722-5511。",
 "10:00–18:00（付費區最後入場 16:30）",
 "冬季（11–4 月）10:00–16:00（閉館前 30 分停止入館）；週三休（遇假日改隔天）",
 "平日 午 11:00–15:00、晚 17:00–22:00（L.O. 21:30）；週六約 11:00–22:00；週日／假日 11:00–21:00（L.O. 20:30）；大致無休",
 "午 11:30–15:30（L.O. 15:00）、晚 17:00–21:00（L.O. 20:30）；不定休，湯賣完就打烊",
 "午 約 11:00–15:00（L.O. 14:30）、晚 16:00–23:00；不定休（官網寫 10:00–23:00）",
 "11:00–21:00；週三、週四休（中島店）",
 "18:00–24:00（週五、六到 1:00）；週二休",
 "9:00–16:00（L.O. 15:30）；週三休",
 "⚠️ 2/10（三）公休。二條市場旁（南 2 條東 1 丁目），2025 年 7 月開幕，早上 9 點就開，適合當早午餐。電話 011-215-0808。",
 "約 10:00–20:00（有資料寫到 21:00）",
 "約 10:00–18:00（各來源不一，出發前確認）",
 "特色是拿鐵可以選北海道產的牛奶和咖啡豆，例如味道濃厚的娟姍牛奶（ジャージー），適合喜歡喝牛奶咖啡的人。店不大，在南 1 條西 4 丁目，大通站附近。⚠️ 多數資料寫無休，但有網站寫週二休，2/9（二）想去的話先打 011-215-1775 確認。",
 "在高處一眼看到整個洞爺湖和中島，有伴手禮店。",
 '石屋製菓的觀光工廠。2026 年 7 月整修後，製造線參觀路線全面翻新，新增「しあわせを届ける白い恋人ファクトリー」體驗區。冬天歐風庭園有點燈裝飾。上午去，之後直接前往機場。',
 '公園免費。冬天園內只有玻璃金字塔和棒球場兩處廁所可用。2025–26 冬季在玻璃金字塔 1 樓有出借雪橇、雪靴、越野滑雪板（10:00–16:00，視積雪而定），2027 年的出借日程以官網為準。我們去的 2/9 是週二，有開。',
 "札幌中央批發市場旁的市場街，海鮮丼與帝王蟹。",
 "2027/1/12–3/7 定期檢修，全線停駛，這次搭不到。2/8 改去山腳的昭和新山熊牧場。",
 "官方公告 2027/1/12–3/7 定期檢修，全線停駛，涵蓋我們整趟行程。2/8 改成：上午到山腳看昭和新山和熊牧場（8:30–16:30 照常），下午泡湯休息，晚上照樣看燈光隧道和煙火。",
 "纜車停駛時的備案：在山腳看 1943 年才隆起的昭和新山，旁邊就是熊牧場。",
 "昭和新山是私有地，不能爬，在山腳的停車場就看得很清楚。有珠山纜車的山麓站也在這裡；纜車停駛時，附近的伴手禮店可能也沒開。主要在戶外，風雪大就不要去。",
 "在洞爺湖北邊的高處，一眼看到整個湖、中島和遠方的山，有伴手禮店。",
 "展望台在湖北側的坡上，視野是整個洞爺湖的全景，天氣好可以看到羊蹄山。室內有伴手禮賣場，可以避風。",
 "場外市場的鮮魚店，可現場挑活蟹請店家處理；附設食堂「まるさん亭」。",
 "小樽藝術村 ステンドグラス美術館，在運河旁的舊倉庫裡展示英國教堂花窗。",
 "美術館位在色內大通、運河旁的舊高橋倉庫，室內光線透過花窗非常漂亮。小樽藝術村有多館套票，想多看幾館的話買套票較划算。",
 "2/4 晚上用旅泊者限定券 20:15–21:15 進場，2/5 上午 10:00–12:00 憑同一張票再看白天的「支笏湖藍」。",
 "2027 第 77 屆札幌雪祭：2/4（四）–2/11（四・假日）。大通公園整排大型雪像，入夜點燈。",
 "搭纜車上山，俯瞰洞爺湖、昭和新山與噴火灣。⚠️ 2027 冬季可能停駛整備。",
 "單程約 6 分鐘，山頂展望台可同時看到洞爺湖與 1943 年才隆起的昭和新山。天氣晴朗時視野最好。冬季每年都有一段整備停駛期，2027 年可能是 1/12–3/7；如果停駛，時間表切到「B 纜車停駛」：上午看昭和新山和熊牧場，下午泡湯休息，晚上照樣看燈光隧道和煙火。",
 "洞爺湖溫泉「にぎわい廣場」的冬季燈飾：40 萬顆燈泡、長 70 公尺的燈光隧道與直徑 9 公尺的圓頂。",
 "就在溫泉街上，晚餐後散步過去即可，可以和 20:30 的冬季煙火排在一起。"
]);
function dropOldBuiltinTexts(){
  const hit=Object.keys(fieldOverrideStore).filter(k=>typeof fieldOverrideStore[k]==='string'&&OLD_BUILTIN_TEXTS.has(fieldOverrideStore[k].trim()));
  if(!hit.length)return 0;
  hit.forEach(k=>delete fieldOverrideStore[k]);persistFieldOverrides();return hit.length;
}
/* hk100：家人 2026/12/30 複檢後指定的營業時間。這幾家以前改過、存在家人資料裡的舊時間會蓋掉網站的，全部換成這份。
   做過會在同步資料裡記一筆，之後家人再改就照家人的 */
const HK100_HOURS=[
  [/KUJIRA|クジラ/i,'12:00–15:30／18:00–22:00；週一、週二公休'],
  [/シハチ/,'10:00–23:00；不定休'],
  [/(四季花まる|四季花丸).*北口|北口.*(四季花まる|四季花丸)/,'週一到週四 午 11:00–15:00、晚 17:00–22:00（L.O. 21:30）；週五 午 11:00–15:00、晚 17:00–23:00（L.O. 22:30）；週六 11:00–23:00；週日／假日 11:00–21:00（L.O. 20:30）；大致無休'],
  [/GARAKU.*sitatte|sitatte.*GARAKU/i,'午 11:30–15:30 關門（最後點餐 15:00）、晚 17:00–21:00 關門（最後點餐 20:30）；不定休，湯賣完就打烊'],
  [/(KINOTOYA|きのとや).*(BAKE|ポール|Pole)/i,'10:00–21:00'],
  [/Baristart/i,'10:00–18:00'],
  [/世[壱壹一]屋.*小樽|小樽.*世[壱壹一]屋/,'10:00–17:00（沒有晚市）'],
  [/世[壱壹一]屋/,'週一、週二、週三、週五、週六 9:00–16:00（L.O. 15:30）、晚 18:00–23:00（L.O. 22:00）；週四、週日 9:00–16:00（L.O. 15:30）']
];
function fixHours100(){
  const FLAG='mig::hk100';if(fieldOverrideStore[FLAG])return false;
  const want=n=>(HK100_HOURS.find(x=>x[0].test(n||''))||[])[1];
  let fo=false,cu=false,es=false,inf=false;
  /* KUJIRA 的說明文字裡如果也寫了舊時間、舊公休日，一起換掉 */
  const kj=t=>typeof t==='string'?t.replace(/11[:：]00\s*[-–—~～〜至到]\s*16[:：]00/g,'12:00–15:30／18:00–22:00').replace(/(?:每)?週二\s*[、,，與和]?\s*(?:週)?三\s*(?:公|定)?休/g,'週一、週二公休'):t;
  const one=(key,name,item)=>{
    const w=want(name);if(!w)return 0;const hk=fieldOverrideKey(key,'hours');let c=0;
    if(Object.prototype.hasOwnProperty.call(fieldOverrideStore,hk)){delete fieldOverrideStore[hk];fo=true;}
    if(item&&item.hours!==w){item.hours=w;c=1;}
    if(/KUJIRA/i.test(name)){
      ['note','desc','fullDesc'].forEach(f=>{const k=fieldOverrideKey(key,f),v=kj(fieldOverrideStore[k]);if(typeof v==='string'&&v!==fieldOverrideStore[k]){fieldOverrideStore[k]=v;fo=true;}
        if(item&&kj(item[f])!==item[f]){item[f]=kj(item[f]);c=1;}});
      if(typeof infoOverrideStore[key]==='string'&&kj(infoOverrideStore[key])!==infoOverrideStore[key]){infoOverrideStore[key]=kj(infoOverrideStore[key]);inf=true;}
    }
    return c;
  };
  days.forEach((d,i)=>{(d.spots||[]).forEach((sp,j)=>sp&&one(`d${i}-m${j}`,sp.name));(d.moreSpots||[]).forEach((sp,j)=>sp&&one(`d${i}-s${j}`,sp.name));});
  Object.entries(customSpotsStore||{}).forEach(([i,l])=>(Array.isArray(l)?l:[]).forEach((sp,j)=>{const k=`d${i}-c${j}`;if(sp&&!sp.deleted&&one(k,currentFieldValue(k,'name',sp.name)||sp.name,sp))cu=true;}));
  eatShopStore.forEach(c=>{const k='es:'+c.id;if(c&&one(k,currentFieldValue(k,'name',c.name)||c.name,c))es=true;});
  fieldOverrideStore[FLAG]='1';persistFieldOverrides();
  if(cu)persistCustomSpots();if(es)persistEatShop();if(inf)persistInfoOverrides();
  return true;
}
/* hk105：航班時間改成 CI130 13:20 到、CI131 14:40 起飛，2/14 提早出發；2/10 加 14:20 接駁。家人存過的時間表只改這幾行，做一次 */
function fixTimes105(){
  const FLAG='mig::hk105';if(fieldOverrideStore[FLAG])return false;let ch=false;
  [['0',/^13:35(?=.*抵達)/,'13:20'],['10',/^10:30(?=\s*計程車回)/,'10:05'],['10',/^11:20(?=.*拿行李)/,'10:55'],['10',/^12:00(?=\s*JR)/,'11:30'],['10',/^12:50(?=.*機場)/,'12:15'],['10',/^15:05(?=.*起飛)/,'14:40'],['6',/^13:30 JR 往錢函站｜再搭住宿接駁車$/,'13:30 JR 往錢函站｜約 25–30 分\n14:20 錢函站搭住宿接駁車']].forEach(([k,re,v])=>{
    const t=timelineStore[k];if(typeof t!=='string')return;
    const n=t.split('\n').map(x=>x.trim().replace(re,v)).join('\n');if(n!==t.split('\n').map(x=>x.trim()).join('\n')){timelineStore[k]=n;ch=true;}});
  if(ch)persistTimeline();fieldOverrideStore[FLAG]='1';persistFieldOverrides();return ch;
}
/* hk101：退房時間改成飯店規定的（2/6 水之謌 10:00、2/10 日航 11:00）。家人存過的時間表只改退房那一行，做一次 */
function fixCheckout101(){
  const FLAG='mig::hk101';if(fieldOverrideStore[FLAG])return false;let ch=false;
  [['2','11:00','10:00'],['6','12:00','11:00']].forEach(([k,a,b])=>{const t=timelineStore[k];if(typeof t!=='string')return;
    const l=t.split('\n'),i=l.findIndex(x=>x.trim().startsWith(a)&&/退房/.test(x));if(i<0)return;
    const row=l.splice(i,1)[0].replace(a,b);let j=l.findIndex(x=>/^\s*\d\d:\d\d/.test(x)&&x.trim().slice(0,5)>b);if(j<0||j>i)j=i;
    l.splice(j,0,row);timelineStore[k]=l.join('\n');ch=true;});
  if(ch)persistTimeline();fieldOverrideStore[FLAG]='1';persistFieldOverrides();return ch;
}
/* hk100：2/8 不排熊牧場了，改成在洞爺湖泡湯休息。家人改過的時間表只拿掉熊牧場和去那裡的計程車，其他留著 */
function dropBearPark(){
  let ch=false;
  ['4','4_A','4_B'].forEach(k=>{const t=timelineStore[k];if(typeof t!=='string'||!/熊牧場|昭和新山/.test(t))return;
    if(k==='4_B'&&/熊牧場 8:30–16:30；大雪或強風就不去/.test(t)&&t.split('\n').length===10){delete timelineStore[k];}
    else timelineStore[k]=t.split('\n').filter(l=>!/熊牧場|昭和新山|計程車回溫泉街/.test(l)).join('\n');ch=true;});
  if(ch)persistTimeline();
  let sc=false;surprisesData.forEach(x=>{if(!x)return;if(x.id==='sd-u08'&&(x.text||'').startsWith('在昭和新山的山腳，可以近距離看到還在冒白煙的火山。這座山')){x.text=x.text.replace('在昭和新山的山腳，可以近距離看到還在冒白煙的火山。這座山','洞爺湖旁邊的昭和新山，到現在還在冒白煙。這座山');sc=true;}else if(x.id==='sd-u64'&&x.text==='昭和新山還在冒煙，熊牧場的熊在等點心，我決定站在你們後面。'){x.text='今天的行程是泡湯、睡覺、再泡湯，我決定認真執行。';sc=true;}});
  if(sc){persistSurprises();ch=true;}
  const x=todoData.find(x=>x&&x.id==='todo-usuzan'),sd=TODO_SEED.find(t=>t.id==='todo-usuzan');
  if(x&&!x.done&&/熊牧場/.test(x.text||'')){x.text=sd.text;persistTodos();if(typeof renderTodos==='function')renderTodos();ch=true;}
  return ch;
}
/* hk91：家人自己加的店，營業時間還是網站當初代填的舊文字才換成查證後的；自己改過的不動 */
const HK91_FIX={"約 10:00–20:00（有資料寫到 21:00）": "10:00–21:00", "約 10:00–18:00（各來源不一，出發前確認）": "10:00–18:00", "特色是拿鐵可以選北海道產的牛奶和咖啡豆，例如味道濃厚的娟姍牛奶（ジャージー），適合喜歡喝牛奶咖啡的人。店不大，在南 1 條西 4 丁目，大通站附近。⚠️ 多數資料寫無休，但有網站寫週二休，2/9（二）想去的話先打 011-215-1775 確認。": "特色是拿鐵可以選北海道產的牛奶和咖啡豆，例如味道濃厚的娟姍牛奶（ジャージー），適合喜歡喝牛奶咖啡的人。店不大，在南 1 條西 4 丁目，大通站附近。⚠️ 多數資料寫無休，但有網站寫週二休，2/9（二）想去的話先打 011-215-1775 確認。 店曾經臨時搬遷，出發前確認地址。"};
function fixIntroHours(){
  const fix=o=>{let c=false;['hours','fullDesc'].forEach(f=>{if(o&&HK91_FIX[o[f]]){o[f]=HK91_FIX[o[f]];c=true;}});return c;};
  let a=false,b=false;Object.values(customSpotsStore||{}).forEach(l=>(Array.isArray(l)?l:[]).forEach(o=>{if(fix(o))a=true;}));
  eatShopStore.forEach(o=>{if(fix(o))b=true;});
  if(a)persistCustomSpots();if(b)persistEatShop();return a||b;
}
/* hk119：2/12 早餐改在飯店吃。家人存過的時間表只加早餐那行、改掉原本寫在市場吃早餐的字，做一次 */
function fixBreakfast119(){
  const FLAG='mig::hk119';if(fieldOverrideStore[FLAG])return false;let ch=false;
  ['8','8_A','8_B'].forEach(k=>{const t=timelineStore[k];if(typeof t!=='string'||!t.trim())return;
    let l=t.split('\n').map(x=>x.replace(/；(?:飯店早餐 6:30 開始，想先吃一點再出門也可以|還沒吃早餐，麻糬可以先墊肚子|早餐先在飯店吃或簡單墊肚子)/,'').replace('到まんまる食堂吃海鮮早餐，再逛市場','逛市場、買點小吃').replace('到まんまる食堂吃早午餐，再逛市場','逛市場、買點小吃'));
    if(!l.some(x=>/^\s*0\d:\d\d.*早餐/.test(x))){const j=l.findIndex(x=>/^\s*\d\d:\d\d/.test(x)&&x.trim().slice(0,5)>'07:30');l.splice(j<0?l.length:j,0,'07:30 飯店早餐｜6:30–10:00 供應，吃飽再出門');}
    const n=l.join('\n');if(n!==t){timelineStore[k]=n;ch=true;}});
  if(ch)persistTimeline();fieldOverrideStore[FLAG]='1';persistFieldOverrides();return ch;
}
/* hk124：2/12 早餐加三角市場。家人存過的時間表只換「07:30 飯店早餐」那一行，做一次 */
function addSankaku124(){
  const FLAG='mig::hk124';if(fieldOverrideStore[FLAG])return false;let ch=false;
  ['8','8_A','8_B'].forEach(k=>{const t=timelineStore[k];if(typeof t!=='string'||/三角市場/.test(t))return;
    const n=t.replace(/^07:30 飯店早餐.*$/m,()=>timelineSeed(8).split('\n').slice(0,3).join('\n'));if(n!==t){timelineStore[k]=n;ch=true;}});
  if(ch)persistTimeline();fieldOverrideStore[FLAG]='1';persistFieldOverrides();return ch;
}
/* hk131：2/10 早上改去二條市場。家人存過的時間表只動早上市場那一段，做一次 */
const NIJO131='09:00 計程車往二條市場｜約 10 分；走地下也可以，約 25 分，從大通站 34 號出口出來\n09:15 二條市場｜海鮮丼、看螃蟹和海產；大磯本店週三公休，可以吃丼兵衛或蟹工船。10:30 前往回走，趕 11:00 退房。想改去札幌場外市場也可以，二選一'.split('\n');
function addNijo131(){
  const FLAG='mig::hk131nijo';if(fieldOverrideStore[FLAG])return false;let ch=false;const t=timelineStore['6'];
  if(typeof t==='string'&&t.trim()&&!/二[條条]市場/.test(t)){
    const l=t.split('\n'),m=l.findIndex(x=>/^\s*(0[89]|10):\d\d\s*札幌場外市場/.test(x));
    if(m>=0)l.splice(m,1,...NIJO131);else{const j=l.findIndex(x=>/^\s*\d\d:\d\d/.test(x)&&x.trim().slice(0,5)>'09:00');l.splice(j<0?l.length:j,0,...NIJO131);}
    timelineStore['6']=l.join('\n');persistTimeline();ch=true;}
  fieldOverrideStore[FLAG]='1';persistFieldOverrides();return ch;
}
/* hk131、hk132：同一天同一個地方有兩張家人加的卡時，收掉沒放照片、沒人寫過的那張（家人要求：諏訪神社、大丸、住吉神社）。
   只標記刪除，編號不變；每個地方只做一次，復原後不會再收。兩張都有家人內容就都留著 */
const DUP_PLACES=[['諏訪神社',/諏訪神社/,'mig::hk131suwa'],['大丸',{test:isDaimaru},'mig::hk132daimaru'],['住吉神社',/住吉神社/,'mig::hk132sumiyoshi']];
function spotHasFamilyData(key,sp){
  const re=new RegExp('^'+key+'(?!\\d)'),full=v=>Array.isArray(v)?v.length>0:v&&typeof v==='object'?Object.keys(v).length>0:!!v;
  /* introV＝簡介、提醒、導航都是網站套上去的，不算家人寫的 */
  if(sp.genSource==='edited')return true;
  if(!sp.introV&&(sp.note||(sp.mapQuery&&sp.mapQuery!==sp.name)||!/^您親自新增的/.test(String(sp.desc||''))))return true;
  if(Object.keys(fieldOverrideStore).some(k=>re.test(k)&&!/::(name|hours)$/.test(k)&&full(fieldOverrideStore[k])))return true;
  return [photoStore,coverStore,detailCoverStore,notesStore,infoOverrideStore,reviewStore,subSpotStore,marksStore,visitStore,eatPlanStore,routeMapStore].some(s=>Object.keys(s||{}).some(k=>re.test(k)&&full(s[k])));
}
function dropBlankDups(){
  const gone=[],done=[];
  DUP_PLACES.forEach(([label,re,flag])=>{
    if(fieldOverrideStore[flag])return;const by={};let hit=false;
    Object.entries(customSpotsStore||{}).forEach(([i,l])=>(Array.isArray(l)?l:[]).forEach((sp,j)=>{
      const k=`d${i}-c${j}`;if(!sp||sp.deleted||!re.test(currentFieldValue(k,'name',sp.name)||''))return;
      (by[spotDayOf(k)]=by[spotDayOf(k)]||[]).push({i,j,blank:!spotHasFamilyData(k,sp)});}));
    Object.values(by).forEach(g=>{if(g.length<2)return;const keep=g.find(x=>!x.blank)||g[0],out=g.filter(x=>x.blank&&x!==keep);if(out.length){gone.push(...out);hit=true;}});
    if(hit){done.push(label);fieldOverrideStore[flag]='1';}
  });
  if(!gone.length)return false;
  gone.forEach(({i,j})=>{customSpotsStore[i][j]={...customSpotsStore[i][j],deleted:true};});
  persistFieldOverrides();persistCustomSpots();
  offerUndo(`已收掉重複的卡片：${done.join('、')}`,()=>{gone.forEach(({i,j})=>{const a=customSpotsStore[i];if(!a||!a[j])return;const r={...a[j]};delete r.deleted;a[j]=r;});persistCustomSpots();renderDayContent();updateSpotCount();});
  return true;
}
/* hk132：諏訪神社移到 2/13（家人要求）。卡片改日期一次，之後家人再改就照家人的；存過的時間表只插入兩行 */
const SUWA132='11:15 計程車往諏訪神社｜約 5 分；走路約 15–20 分，路滑慢慢走\n11:25 札幌諏訪神社｜參拜、求御朱印；社務所 9:00–17:00'.split('\n');
function moveSuwa132(){
  let ch=false,fo=false;const F1='mig::hk132suwaDay',F2='mig::hk132suwaTl';
  if(!fieldOverrideStore[F1]){
    let n=0;Object.entries(customSpotsStore||{}).forEach(([i,l])=>(Array.isArray(l)?l:[]).forEach((sp,j)=>{
      const k=`d${i}-c${j}`;if(!sp||sp.deleted||!/諏訪神社/.test(currentFieldValue(k,'name',sp.name)||''))return;
      n++;if(naturalDayOf(k)===9)delete spotDayStore[k];else spotDayStore[k]=9;}));
    if(n){persistSpotDay();fieldOverrideStore[F1]='1';fo=ch=true;}
  }
  if(!fieldOverrideStore[F2]){
    let tl=false;['9','9_A','9_B'].forEach(k=>{const t=timelineStore[k];if(typeof t!=='string'||!t.trim()||/諏訪神社/.test(t))return;
      const l=t.split('\n'),j=l.findIndex(x=>/^\s*\d\d:\d\d/.test(x)&&x.trim().slice(0,5)>'11:15');l.splice(j<0?l.length:j,0,...SUWA132);timelineStore[k]=l.join('\n');tl=true;});
    if(tl){persistTimeline();ch=true;}fieldOverrideStore[F2]='1';fo=true;
  }
  if(fo)persistFieldOverrides();return ch;
}
/* hk148：三家成吉思汗移出「吃·北海道」（家人要求）。資料都留著，頁面最下方「已移出的店家」可以加回；只做一次，加回後不會再被移走 */
const HIDE148=['成吉思汗だるま 本店','極厚ジンギスカン 羊庭','ジンギスカン羊八 札幌本店'];
function hideLamb148(){
  const F='mig::hk148lamb';if(fieldOverrideStore[F])return false;
  days[2].moreSpots.forEach((s,i)=>{if(s&&s.pool&&HIDE148.includes(s.name))eatAreaStore[`d2-s${i}`]='none';});
  persistEatArea();fieldOverrideStore[F]='1';persistFieldOverrides();return true;
}
/* 名稱是不是「大丸百貨」本身；「寶可夢中心（大丸 8F）」這種不算 */
function isDaimaru(name){
  const s=String(name||'').normalize('NFKC').toLowerCase().replace(/\([^)]*\)/g,'');if(!/大丸|daimaru/.test(s))return false;
  const r=s.replace(/大丸|daimaru|札幌|sapporo|百貨|公司|店|[\s・·\-]/g,'');return !r||/^(b?\d{1,2}[f樓]?|地下.{0,3}|食品.*|伴手禮.*|甜點.*|購物)$/.test(r);
}
function isSumiyoshi(name){
  const s=String(name||'').normalize('NFKC').toLowerCase().replace(/\([^)]*\)/g,'');
  return /住吉神社|住吉大社|^(小樽)?\s*住吉$|sumiyoshi/.test(s)&&s.replace(/小樽|住吉|神社|大社|sumiyoshi|shrine|otaru|總鎮守|[\s・·\-]/g,'').length<=2;
}
/* hk147：22%MARKET 和裡面的喫茶店 SIROYA */
function is22Market(name){
  const s=String(name||'').normalize('NFKC').toLowerCase().replace(/\([^)]*\)/g,'');
  return /^22 ?(%|percent)|siroya/.test(s)&&s.replace(/22|%|percent|market|マーケット|siroya|シロヤ|菓子と喫茶|喫茶店?|ishiya|石屋製菓|札幌|大通|店|[\s・·\-&+]/g,'').length<=2;
}
/* 合併後改名；介紹還是網站寫的那份才換成合併版，家人改過的不動 */
function name22(keep){
  const it=keep.sp||keep.c,now=CUSTOM_INTRO['22%MARKET'],was=[...[].concat(INTRO_OLD['22%MARKET']),now,CUSTOM_INTRO.SIROYA],full=x=>x.fullDesc+(x.note?'\n'+x.note:'');
  const N='22%MARKET SIROYA';it.name=N;delete fieldOverrideStore[keep.key+'::name'];if(!it.introV)return;
  (keep.sp?['desc','fullDesc','hours','note'].map(k=>[k,x=>x[k]]):[['note',x=>x.desc],['fullDesc',full],['hours',x=>x.hours]]).forEach(([k,g])=>{if(was.some(w=>it[k]===g(w)))it[k]=g(now);});
}
/* hk134、hk135：同一個地方合併成一張（家人要求：大丸、住吉神社）。行程卡、吃逛卡、內建卡都算；照片、筆記搬到留下的那張，兩邊寫得不一樣的文字另存成筆記。做一次，可復原 */
const MERGE_PLACES=[{label:'大丸',flag:'mig::hk134daimaru',match:isDaimaru,day:6,shop:true},{label:'住吉神社',flag:'mig::hk135sumiyoshi',match:isSumiyoshi,day:8},{label:'22%MARKET 和 SIROYA',flag:'mig::hk147siroya',match:is22Market,day:-1,prefer:/22/,after:name22}];
function mergeDupPlaces(){
  const done=MERGE_PLACES.map(m=>{try{const undo=mergeDupPlace(m);return undo&&{label:m.label,undo};}catch(e){console.warn(e);return null;}}).filter(Boolean);
  if(!done.length)return false;
  offerUndo(`${done.map(x=>x.label).join('、')}合併成一張，照片和筆記都搬過去了`,()=>{done.reverse().forEach(x=>x.undo());renderDayContent();updateSpotCount();});
  return true;
}
function mergeDupPlace({flag:FLAG,match,day:DAY,shop,prefer,after}){
  if(fieldOverrideStore[FLAG])return null;
  const nm=(k,n)=>currentFieldValue(k,'name',n)||n,own=[];
  Object.entries(customSpotsStore||{}).forEach(([i,l])=>(Array.isArray(l)?l:[]).forEach((sp,j)=>{
    const key=`d${i}-c${j}`;if(!sp||sp.deleted||!match(nm(key,sp.name)))return;const day=spotDayOf(key);
    if((hiddenFixedSpotsStore[day]||[]).includes(key))return;
    own.push({key,i,j,sp,score:(day===DAY?4:0)+(spotHasFamilyData(key,sp)?2:0)+10});}));
  eatShopStore.forEach(c=>{const key='es:'+c.id;if(!c.deleted&&match(nm(key,c.name)))own.push({key,c,score:planOf(key)===DAY?4:0});});
  const b='d2-s'+days[2].moreSpots.findIndex(s=>s&&s.builtinDaimaru),builtin=!!shop&&!hasOwnDaimaru();
  if(!own.length||(own.length===1&&!builtin))return null;
  if(prefer)own.forEach(x=>{if(prefer.test(nm(x.key,(x.sp||x.c).name)))x.score+=6;});
  const keep=own.reduce((x,y)=>y.score>x.score?y:x),src=own.filter(x=>x!==keep),K=keep.key;
  /* 先記下留下的那張原本的內容，復原用 */
  const stores=[photoStore,coverStore,notesStore,infoOverrideStore,fieldOverrideStore,detailCoverStore,marksStore,mamaStore,subSpotStore,hiddenOrigStore,placePosStore,placeUgStore,blockOrderStore,eatAreaStore,eatPlanStore];
  const re=new RegExp('^'+K.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?!\\d)'),snap=stores.map(s=>JSON.stringify(Object.entries(s||{}).filter(([k])=>re.test(k))));
  const snapItem=JSON.stringify(keep.sp||keep.c),snapEs=eatShopStore.slice();
  const save=()=>{persistPhotos();persistCover();persistNotes();persistInfoOverrides();persistFieldOverrides();persistDetailCovers();persistMarks();persistMama();persistSubSpots();persistHiddenOrig();persistPlacePos();persistPlaceUg();persistBlockOrder();persistEatArea();persistEatPlan();persistCustomSpots();persistEatShop();};
  const keepDesc=keep.sp?spotHasFamilyData(K,{...keep.sp}):!!(keep.c.note&&!keep.c.introV),say=[];
  const add=x=>{x=String(x||'').trim();if(x&&!/^您親自新增的/.test(x)&&!OLD_BUILTIN_TEXTS.has(x)&&!say.includes(x))say.push(x);};
  const sources=[...src.map(x=>x.key),...(builtin?[b]:[])];
  sources.forEach(k=>{
    ['desc','fullDesc','note'].forEach(f=>{const v=fieldOverrideStore[k+'::'+f];if(v&&v!==fieldOverrideStore[K+'::'+f]&&(f==='desc'||fieldOverrideStore[K+'::'+f]))add(v);});
    const v=infoOverrideStore[k];if(v&&infoOverrideStore[K]&&v!==infoOverrideStore[K])add(typeof v==='string'?v:'');
  });
  src.forEach(x=>{if(x.sp&&x.sp.genSource==='edited'){add(x.sp.desc);if(x.sp.fullDesc!==x.sp.desc)add(x.sp.fullDesc);}if(x.c&&!x.c.introV)add(x.c.note);});
  /* 筆記、照片陣列先複製一份，原本那張的資料不動 */
  [photoStore,notesStore].forEach(s=>{if(Array.isArray(s[K]))s[K]=s[K].slice();});
  sources.forEach(k=>mergeAliasData({[k]:K}));
  if(say.length){const n=Array.isArray(notesStore[K])?notesStore[K]:[];say.forEach(x=>{if(!n.includes(x))n.push(x);});notesStore[K]=n;}
  if(shop){if(keep.sp)keep.sp.cat='shopping';else keep.c.kind='shop';}
  if(keep.c){const p=src.map(x=>eatPlanStore[x.key]).find(v=>typeof v==='number');if(planOf(K)==null&&p!=null)eatPlanStore[K]=p;}
  if(shop&&eatAreaStore[K]==='none')delete eatAreaStore[K];
  src.forEach(x=>{if(x.sp)customSpotsStore[x.i][x.j]={...customSpotsStore[x.i][x.j],deleted:true};});
  const drop=new Set(src.filter(x=>x.c).map(x=>x.c.id));if(drop.size)eatShopStore=eatShopStore.filter(c=>!drop.has(c.id));
  if(after)after(keep);
  fieldOverrideStore[FLAG]='1';save();
  return ()=>{
    stores.forEach((s,n)=>{Object.keys(s||{}).forEach(k=>{if(re.test(k))delete s[k];});JSON.parse(snap[n]).forEach(([k,v])=>{s[k]=v;});});
    if(keep.sp)customSpotsStore[keep.i][keep.j]=JSON.parse(snapItem);
    src.forEach(x=>{if(x.sp){const r={...customSpotsStore[x.i][x.j]};delete r.deleted;customSpotsStore[x.i][x.j]=r;}});
    eatShopStore=snapEs.map(c=>keep.c&&c.id===keep.c.id?JSON.parse(snapItem):c);
    save();};
}
async function initCloudSync(){
  updateSyncStatus(null,'connecting');
  try{
    cloudSync.enabled=true;
    await reconcileInitialCloudData();
    cloudSync.ready=true; cloudSync.lastError=null; updateSyncStatus();
    try{if(mergeHotelAliasData()&&typeof safeRenderDayContent==='function')safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(dropOldBuiltinTexts())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(fixIntroHours())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(fixHours100())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(fixCheckout101())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(fixTimes105())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(fixBreakfast119())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(addSankaku124())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(fixFacts126())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(fixHours130())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(addNijo131())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(mergeDupPlaces()){safeRenderDayContent();updateSpotCount();}}catch(e){console.warn(e);}
    try{if(dropBlankDups()){safeRenderDayContent();updateSpotCount();}}catch(e){console.warn(e);}
    try{if(hideLamb148()){safeRenderDayContent();if(typeof placeMapRefresh==='function')placeMapRefresh();}}catch(e){console.warn(e);}
    try{if(moveSuwa132())safeRenderDayContent();}catch(e){console.warn(e);}
    try{addSeico107();fixSeicoNotes();}catch(e){console.warn(e);}
    try{if(dropBearPark())safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(fixUserTexts())safeRenderDayContent();}catch(e){console.warn(e);}
    try{const up9=upgradeIntros();if((applyCustomIntros()||up9)&&typeof safeRenderDayContent==='function')safeRenderDayContent();}catch(e){console.warn(e);}
    try{if(hideRetiredSpotsOnce()&&typeof safeRenderDayContent==='function')safeRenderDayContent();}catch(e){console.warn(e);}
    setTimeout(()=>{migrateLocalMediaEverywhere().catch(e=>console.warn(e)).then(()=>migrateOldProjectMedia()).catch(e=>console.warn(e));},1500);
    clearInterval(cloudSync.pollTimer); cloudSync.pollTimer=setInterval(pollCloudChanges,20000);
  }catch(e){cloudSync.enabled=false;cloudSync.lastError=e;console.error('家人同步初始化失敗：',e);updateSyncStatus(e);throw e;}
}
/* 開啟網站時的第一次對帳。
   舊版邏輯是「時間比較新的整包蓋掉舊的」，只要某台裝置離線編輯過、或系統時間不準，
   就可能讓一整個分類（例如所有筆記、所有自訂景點）被另一台裝置的舊資料整包蓋掉，
   使用者會覺得「資料同步後消失了」。
   新版一律採用「合併」而非「整包覆蓋」：物件／陣列類的資料會把本機與雲端內容聯集起來，
   再把合併結果同時寫回本機與雲端，兩邊就會收斂成同一份、且不會平白遺失任一邊獨有的內容。
   時間戳也一律以資料庫寫回的時間為準，不再用各裝置自己的時鐘互相比較。 */
async function reconcileInitialCloudData(){
  const rows=await restGetRows();
  const remoteMap=new Map(rows.map(r=>[r.key,r]));
  for(const key of SYNC_KEYS){
    const remote=remoteMap.get(key);
    const localRaw=localStorage.getItem(key);
    let localValue=null, remoteValue=null;
    try{ if(localRaw!=null) localValue=JSON.parse(localRaw); }catch(e){}
    try{ if(remote) remoteValue=JSON.parse(remote.value); }catch(e){}

    if(MEDIA_SYNC_KEYS.has(key)){
      const progress={done:0,total:0};
      if(localValue!=null) localValue=await migrateMediaTree(localValue,`legacy/local/${key}`,progress);
      if(remoteValue!=null) remoteValue=await migrateMediaTree(remoteValue,`legacy/cloud/${key}`,progress);
    }

    let merged;
    if(localValue!=null && remoteValue!=null) merged=mergeForSync(key,localValue,remoteValue);
    else if(localValue!=null) merged=normalizeSyncValue(key,localValue);
    else if(remoteValue!=null) merged=normalizeSyncValue(key,remoteValue);
    else continue;

    cloudSync.applyingRemote=true;
    try{ replaceLocalJson(key,merged); applyStoreUpdate(key,JSON.stringify(merged)); }
    finally{ cloudSync.applyingRemote=false; }
    /* hk12：某一類寫入失敗時不讓整個同步停住，先放進待送清單稍後重試 */
    try{
      /* 和雲端一樣就不用再寫一次，否則每次開網站都會害家人的手機全部重新下載 */
      if(remote&&remoteValue!=null&&stableStr(merged)===stableStr(JSON.parse(remote.value))){setSyncMeta(key,remote.updated_at);setSyncBase(key,merged);continue;}
      const serverTime=await restUpsert(key,merged);
      setSyncMeta(key,serverTime);setSyncBase(key,merged);
    }catch(e){console.warn('初次同步寫入失敗，稍後重試',key,e);cloudSync.pending[key]=merged;cloudSync.lastError=e;}
  }
  if(hasPendingCloudPush()){clearTimeout(cloudSync.timer);cloudSync.timer=setTimeout(flushCloudPush,3000);}
}

document.addEventListener('visibilitychange',()=>{if(!document.hidden&&cloudSync.ready)pollCloudChanges();});
async function pollCloudChanges(){
  if(!navigator.onLine||cloudSync.applyingRemote||document.hidden)return; /* 畫面沒開著就不查 */
  try{const rows=await restGetChanged();rows.forEach(r=>applyRemoteRow(r));cloudSync.lastError=null;cloudSync.lastOk=Date.now();updateSyncStatus();
    if(Date.now()-(window._lmSweepAt||0)>300000){window._lmSweepAt=Date.now();migrateLocalMediaEverywhere().catch(()=>{}).then(()=>migrateOldProjectMedia()).catch(()=>{});}}
  catch(e){cloudSync.lastError=e;updateSyncStatus(e);}
}

/* 背景同步不得打斷任何正在輸入的表單。
   遠端資料會先排隊，等輸入框失焦後再一次套用。 */
const deferredRemoteRows = new Map();
let deferredRemoteTimer = null;
function isUserEditingForm(){
  const a=document.activeElement;
  if(!a) return false;
  if(a.matches && a.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select, [contenteditable="true"]')) return true;
  return false;
}
/* 除了「目前正聚焦」的欄位外，任何還開著、尚未送出的表單（例如「評論與資訊」新增框、
   景點編輯框、打包清單新增框）也算「使用者正在編輯」，即使手機鍵盤造成短暫失焦，
   也不能被背景同步強制重繪清空。 */
function isAnyComposerOpen(){
  if(isUserEditingForm()) return true;
  if(document.querySelector('.note-edit-area[style*="display: block"], .note-edit-area[style*="display:block"]')) return true;
  if(document.querySelector('[id^="spot-edit-short-"], [id^="spot-edit-full-"], .transport-extra-form:focus-within')) return true;
  if(document.getElementById('spotEditModal')?.classList.contains('active')) return true;
  if(document.getElementById('formModal')||document.getElementById('photoPosModal')||document.getElementById('mamaModal')) return true;
  if(typeof isPackComposerEditing==='function' && isPackComposerEditing()) return true;
  return false;
}
function queueRemoteRow(row){
  if(!row||!row.key)return;
  const prev=deferredRemoteRows.get(row.key);
  if(!prev || Date.parse(prev.updated_at||0)<=Date.parse(row.updated_at||0)) deferredRemoteRows.set(row.key,row);
}
function flushDeferredRemoteRows(){
  clearTimeout(deferredRemoteTimer);
  deferredRemoteTimer=setTimeout(()=>{
    if(isAnyComposerOpen()||!deferredRemoteRows.size)return;
    const rows=[...deferredRemoteRows.values()];
    deferredRemoteRows.clear();
    rows.forEach(r=>applyRemoteRow(r,true));
  },280);
}
document.addEventListener('focusout',flushDeferredRemoteRows,true);
document.addEventListener('keydown',e=>{if(e.key==='Escape')flushDeferredRemoteRows();},true);

function applyRemoteRow(row, forceApply=false){
  if(!row||typeof row.value==='undefined')return;
  if(!forceApply && isAnyComposerOpen()){ queueRemoteRow(row); return; }
  if(cloudSync.pending&&Object.prototype.hasOwnProperty.call(cloudSync.pending,row.key))return; /* 本機有尚未送出的變更，等推送時再合併 */
  const rt=row.updated_at||new Date().toISOString(), lt=getSyncMeta()[row.key];
  /* 用 >= 而非 >：自己剛推送出去、又被下一次輪詢讀回來的「回聲」時間戳會完全相同，
     不需要（也不應該）再觸發一次整區重繪。 */
  if(lt&&Date.parse(lt)>=Date.parse(rt))return;
  let pushBack=null;
  cloudSync.applyingRemote=true;
  try{
    let remote;try{remote=JSON.parse(row.value);}catch(e){remote=null;}
    if(remote==null)return; /* 雲端內容壞掉／空白時，絕不拿來覆蓋本機資料 */
    const remoteN=normalizeSyncValue(row.key,remote);
    let value=remoteN;
    /* hk11：本機若有「還沒同步上去」的變更（和上次同步完成時的內容不同），
       先和雲端版本合併，再把合併結果送回雲端，而不是直接用雲端版本整包蓋掉。 */
    const local=localValueForKey(row.key);
    if(local!=null){
      const localN=normalizeSyncValue(row.key,local),base=getSyncBase()[row.key];
      if(!sameJSON(localN,base)&&!sameJSON(localN,remoteN)){
        value=mergeForSync(row.key,localN,remoteN);
        if(!sameJSON(value,remoteN))pushBack=value;
      }
    }
    replaceLocalJson(row.key,value);setSyncMeta(row.key,rt);setSyncBase(row.key,remoteN);applyStoreUpdate(row.key,JSON.stringify(value));
  }catch(e){console.error('套用家人資料失敗',e);pushBack=null;}finally{cloudSync.applyingRemote=false;}
  if(pushBack)scheduleCloudPush(row.key,pushBack);
}
/* 若目前有任何未送出的編輯表單開著，先記下「稍後要重繪」，
   等表單關閉／送出後再統一補畫一次，避免蓋掉使用者還沒儲存的內容。 */
window._dayRemoteRenderPending = false;
function safeRenderDayContent(){
  if(isAnyComposerOpen()){ window._dayRemoteRenderPending=true; return; }
  window._dayRemoteRenderPending=false;
  if(typeof renderDayContent==='function') renderDayContent();
}
function flushPendingDayRender(){
  if(window._dayRemoteRenderPending && !isAnyComposerOpen()){
    window._dayRemoteRenderPending=false;
    if(typeof renderDayContent==='function') renderDayContent();
  }
}
function applyStoreUpdate(key,jsonStr){
  let parsed;try{parsed=JSON.parse(jsonStr);}catch(e){return;}
  switch(key){case'hokkaido_locs':onLocRemote(parsed);return;case'hokkaido_visited':visitStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};pmRefresh();return;case'hokkaido_notes':notesStore=parsed;break;case'hokkaido_info_overrides':infoOverrideStore=parsed||{};break;case'hokkaido_field_overrides':fieldOverrideStore=parsed||{};break;case'hokkaido_photos':photoStore=parsed;break;case'hokkaido_covers':coverStore=parsed;break;case'hokkaido_custom_spots':customSpotsStore=parsed;break;case'hokkaido_order':orderStore=parsed;break;case'hokkaido_block_order':blockOrderStore=parsed;break;case'hokkaido_route_maps':routeMapStore=parsed;break;case'hokkaido_transport_extras':transportExtrasStore=parsed||{};break;case'hokkaido_foliage_maps':foliageMapStore=Array.isArray(parsed)?parsed:[];renderFoliageMaps();return;case'hokkaido_pack':packData=migratePackCategoryNames(parsed);window._packLive=packData;if(isPackComposerEditing()){window._packRemoteRenderPending=true;}else{renderPackList();}return;case'hokkaido_shop':shopData=normalizeStructuredList('hokkaido_shop',parsed);renderShopList();return;case'hokkaido_rules':rulesData=normalizeStructuredList('hokkaido_rules',parsed);renderRulesList();return;case'hokkaido_docs':docsData=mergeDocsWithDefaults(parsed);persistDocs();renderDocsList();return;case'hokkaido_transport_cards':transportCardsData=normalizeStructuredList('hokkaido_transport_cards',parsed);renderTransportCards();return;case'hokkaido_eatshop':eatShopStore=normalizeStructuredList('hokkaido_eatshop',parsed);if(typeof activeDay==='string')renderDayContent();return;case'hokkaido_photo_pos':photoPosStore=parsed||{};safeRenderDayContent();return;case'hokkaido_marks':marksStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};renderMarksBar();safeRenderDayContent();return;case'hokkaido_livelinks':liveData=normalizeStructuredList('hokkaido_livelinks',parsed);renderLive();return;case'hokkaido_surprises':surprisesData=normalizeStructuredList('hokkaido_surprises',parsed);renderSurpriseAdmin();return;case'hokkaido_tips_seen':tipsSeen=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};return;case'hokkaido_transport_custom':transportCustomStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};safeRenderDayContent();return;case'hokkaido_detail_covers':detailCoverStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};safeRenderDayContent();return;case'hokkaido_hidden_orig':hiddenOrigStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};safeRenderDayContent();return;case'hokkaido_eat_plan':eatPlanStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};safeRenderDayContent();return;case'hokkaido_eat_area':eatAreaStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};if(typeof activeDay==='string')safeRenderDayContent();return;case'hokkaido_mama':mamaStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};refreshMamaButtons(null);if(document.getElementById('mamaModal'))renderMamaList();return;case'hokkaido_hidden_fixed_spots':hiddenFixedSpotsStore=parsed||{};safeRenderDayContent();if(typeof updateSpotCount==='function')updateSpotCount();return;case'hokkaido_sub_spots':subSpotStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};safeRenderDayContent();return;case'hokkaido_eat_area_custom':eatAreaCustom=Array.isArray(parsed)?parsed:[];safeRenderDayContent();return;case'hokkaido_spot_day':spotDayStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};renderDayChips();safeRenderDayContent();return;case'hokkaido_place_pos':placePosStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};if(typeof activeDay==='string')safeRenderDayContent();return;case'hokkaido_place_ug':placeUgStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};if(typeof activeDay==='string')safeRenderDayContent();return;case'hokkaido_board':{const prev=boardStore;boardStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};onBoardRemote(prev);return;}case'hokkaido_meet':meetStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};safeRenderDayContent();break;case'hokkaido_backplan':backplanStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};safeRenderDayContent();break;case'hokkaido_timeline':timelineStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};safeRenderDayContent();return;case'hokkaido_reviews':reviewStore=(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))?parsed:{};safeRenderDayContent();return;case'hokkaido_todos':todoData=normalizeStructuredList('hokkaido_todos',parsed);renderTodos();return;case'hokkaido_eat_area_order':eatAreaOrder=Array.isArray(parsed)?parsed:[];safeRenderDayContent();return;default:return;}
  safeRenderDayContent();if(typeof updateSpotCount==='function')updateSpotCount();
}
function scheduleCloudPush(key,valueObj){
  /* 注意：這裡不再提前把 syncMeta 設成「現在」的用戶端時間。
     舊版一按下編輯就先寫入本機時間戳，若這台裝置的時鐘比家人的快，
     之後家人真正較新的更新反而會被誤判成「比較舊」而被忽略，
     於是這台裝置就會停在自己剛剛的版本、看起來跟家人的不一樣。
     現在改成：真正寫入資料庫成功、拿到資料庫回傳的時間後，才更新 syncMeta（見 flushCloudPush）。 */
  if(!cloudSync.enabled||cloudSync.applyingRemote)return;
  cloudSync.pending[key]=valueObj;
  clearTimeout(cloudSync.timer);cloudSync.timer=setTimeout(flushCloudPush,700);updateSyncStatus(null,'saving');
}
async function flushCloudPush(){
  if(cloudSync.flushing){clearTimeout(cloudSync.timer);cloudSync.timer=setTimeout(flushCloudPush,800);return;}
  const entries=Object.entries(cloudSync.pending);cloudSync.pending={};
  if(!entries.length)return;
  cloudSync.flushing=true;
  try{
  for(let ei=0;ei<entries.length;ei++){const[key,localSnapshot]=entries[ei];
    try{
      /* 推送前先讀一次雲端目前的版本，和這台裝置要送出的內容做合併（聯集），
         而不是直接整包覆蓋過去。這樣就算家人在你按下儲存前的一兩秒內，
         剛好也改了同一分類裡的「不同項目」，兩邊的變更都會保留，
         不會有一邊的資料在同步後憑空消失。 */
      let mergedValue=localSnapshot;
      /* hk11：讀不到雲端目前版本時不再「直接用本機版本蓋過去」（那樣可能把家人剛加的資料蓋掉），
         改成整批保留、稍後自動重試。 */
      const remoteRow=await restGetRow(key);
      if(remoteRow){
        let remoteValue=null; try{remoteValue=JSON.parse(remoteRow.value);}catch(e){}
        if(remoteValue!=null) mergedValue=mergeForSync(key,localSnapshot,remoteValue);
      }
      const serverTime=await restUpsert(key,mergedValue);
      if(staleLocal.has(key)&&!Object.prototype.hasOwnProperty.call(cloudSync.pending,key)){replaceLocalJson(key,mergedValue);staleLocal.delete(key);}
      if(JSON.stringify(mergedValue)!==JSON.stringify(localSnapshot)){
        /* 合併後比本機原本的內容多了家人那邊的東西，寫回本機讓這台裝置也看得到 */
        cloudSync.applyingRemote=true;
        try{ replaceLocalJson(key,mergedValue); applyStoreUpdate(key,JSON.stringify(mergedValue)); }
        finally{ cloudSync.applyingRemote=false; }
      }
      setSyncMeta(key,serverTime);setSyncBase(key,mergedValue);
      cloudSync.lastError=null;
    }catch(e){
      cloudSync.lastError=e;console.error('同步寫入失敗',e);updateSyncStatus(e);
      /* hk11：寫入失敗（離線、網路不穩、登入過期）時，把這一筆與後面還沒送出的全部放回待送清單，
         之後自動重試；期間背景輪詢不會用雲端舊資料蓋掉這些尚未送出的變更。 */
      entries.slice(ei).forEach(([k,v])=>{if(!Object.prototype.hasOwnProperty.call(cloudSync.pending,k))cloudSync.pending[k]=v;});
      cloudSync.retryDelay=Math.min((cloudSync.retryDelay||2500)*2,60000);
      clearTimeout(cloudSync.timer);cloudSync.timer=setTimeout(flushCloudPush,cloudSync.retryDelay);
      return;
    }
  }
  }finally{cloudSync.flushing=false;}
  cloudSync.retryDelay=0;
  cloudSync.lastOk=Date.now();updateSyncStatus();setTimeout(pollCloudChanges,500);
}
function hasPendingCloudPush(){return Object.keys(cloudSync.pending||{}).length>0;}
/* 切到背景、關閉 App 或恢復網路時，馬上把還沒送出的變更送出去 */
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&cloudSync.enabled&&hasPendingCloudPush()){clearTimeout(cloudSync.timer);flushCloudPush();}});
window.addEventListener('pagehide',()=>{if(cloudSync.enabled&&hasPendingCloudPush()){clearTimeout(cloudSync.timer);flushCloudPush();}});
window.addEventListener('online',()=>{if(cloudSync.enabled&&hasPendingCloudPush()){cloudSync.retryDelay=0;clearTimeout(cloudSync.timer);cloudSync.timer=setTimeout(flushCloudPush,800);}});
function updateSyncStatus(err,state){
  const el=document.getElementById('cloudSyncStatus');if(!el)return;el.style.display='inline-flex';document.body.classList.add('has-sync');el.classList.toggle('sync-error',!!err);el.classList.toggle('sync-saving',state==='saving'||state==='connecting');
  if(err){el.textContent='⚠️ '+friendlySyncError(err);el.title=String(err&&err.message||err);el.onclick=()=>{if(confirm('⚠️ 同步遇到問題：\n'+friendlySyncError(err)+'\n\n你的資料都還存在這支手機上，不會遺失。\n要現在重新連線嗎？')){cloudSync.ready=false;cloudSync.enabled=false;startFamilyCloud();}};}
  else if(state==='connecting')el.textContent='☁️ 連線中';else if(state==='saving')el.textContent='☁️ 同步中';else el.textContent='☁️ 已同步';
  if(!err)el.onclick=null;
}
/* ============ HEADER IMAGES ============ */
const headerBgs = [];
/* 標頭改用專屬插畫（images/header.webp），不再隨機載入外部圖片 */

function loadLocalMap(e){
  const f = e.target.files[0];
  if(f){
    document.getElementById('handDrawnMapImg').src = URL.createObjectURL(f);
    document.getElementById('handDrawnMapImg').style.display = 'block';
    document.getElementById('mapFallback').style.display = 'none';
  }
}

/* ============ DATA ============ */
const CAT_SCRIM={food:'64,48,24',attraction:'22,34,70',shopping:'52,44,70',hotel:'40,40,78',activity:'20,44,82',transport:'26,40,74'};
const CAT = {
  food:{label:'美食', cls:'cat-food', emoji:'🍽️'},
  activity:{label:'活動／步道', cls:'cat-activity', emoji:'🥾'},
  shopping:{label:'購物', cls:'cat-shopping', emoji:'🛍️'},
  attraction:{label:'景點', cls:'cat-attraction', emoji:'🏞️'},
  hotel:{label:'住宿', cls:'cat-hotel', emoji:'🏨'},
  transport:{label:'交通', cls:'cat-transport', emoji:'✈️'},
};

function S(name, cat, desc, opts={}){
  return Object.assign({name, cat, desc, tags:[], park:null, tip:null, dur:null, note:null, link:null, linkLabel:'查看網頁', img:null, hours:null, docMap:null, customInfo:null, recDishes:null, fullDesc:null}, opts);
}

/* ============ 北海道冬旅：每日行程（hk2，依正式行程） ============
   營業時間、交通班次與車程為規劃參考，出發前請再確認。 */
const SCENE={
  airport:'images/daily-01-v2.webp', ice:'images/daily-02.webp', doucho:'images/daily-03.webp',
  fireworks:'images/daily-04.webp', gondola:'images/daily-05.webp', moerenuma:'images/daily-11-v2.webp',
  crab:'images/daily-07-v2.webp', cheesecake:'images/daily-08.webp', market:'images/daily-09.webp',
  shrine:'images/daily-10.webp', koibito:'images/daily-06-v2.webp'
};
const H_MIZU='支笏湖 水之謌 MIZU NO UTA', H_NIKKO='JRタワーホテル 日航札幌', H_TOYA='洞爺湖 ザ・レイクスイート 湖の栖', H_SHUN='錢函 山鄉春 Villa -SHUN', H_OMO='OMO5小樽（星野リゾート）';
const hotel=(name,desc,img,opts={})=>S(name,'hotel',desc,Object.assign({img},opts));
const days = [
{dayNum:"1",date:"2/4",weekday:"四",region:"啟程・新千歲 → 支笏湖",enRegion:"桃園 → 新千歲 → 支笏湖",drive:"✈️ CI130 抵達後，16:30 前往支笏湖",title:"降落在冬天",dayDesc:"新千歲初見，夜訪冰濤祭",wear:"機上薄外套；落地換上羽絨、毛帽與防滑鞋",weatherIco:"✈️",spots:[
    S("08:35 TPE → 13:20 CTS","transport","中華航空 CI130，桃園飛新千歲。",{dur:"約4小時",fullDesc:"抵達後依序入境、領行李。新千歲機場離支笏湖不遠，這天的重點是放慢步調、平安抵達旅館。",img:SCENE.airport}),
    S("新千歲機場逛逛","attraction","國內線航廈的美食街、甜點店與伴手禮區，等車前慢慢逛。",{listNotes:true,tags:["輕鬆"],dur:"約2–2.5小時",fullDesc:"國內線航廈集合北海道各地的拉麵、甜點與伴手禮品牌，也有可以看飛機起降的空間。16:30 出發前往支笏湖，行李不必拖著到處走，可先找寄物處。",img:SCENE.airport}),
    S("16:30 機場 → 17:10 水之謌","transport","從新千歲機場前往支笏湖畔的旅館。",{removed:true,dur:"約40分鐘",fullDesc:"冬季傍晚天色暗得早，車程沿途多為森林與雪地。交通方式依預約內容為準。",img:SCENE.ice})
  ],moreSpots:[
    hotel(H_MIZU,"支笏湖畔溫泉旅館，連住兩晚。",SCENE.ice,{tags:["連住2晚"]})
  ]},
{dayNum:"2",date:"2/5",weekday:"五",region:"支笏湖冰濤祭",enRegion:"支笏湖冰濤祭",drive:"🚶 上午冰濤祭白天重遊（同一張旅泊者限定券）",title:"把冬天泡暖",dayDesc:"冰瀑祭的藍，水之謌的暖",wear:"全身防寒：發熱衣、羽絨、毛帽、手套、暖暖包",weatherIco:"❄️",spots:[
    S("千歲・支笏湖冰濤祭","attraction","以支笏湖湖水噴灑凍成的冰柱與冰雕，入夜後點燈。",{alsoDays:[0],tags:["祭典","夜間點燈","旅泊者限定券"],dur:"約1–2小時",fullDesc:"冰濤祭的冰柱透出支笏湖特有的「支笏湖藍」，白天看得到冰的色澤，夜間點燈後氣氛完全不同。會場在湖畔溫泉街旁，可以白天、晚上各去一次。",img:SCENE.ice}),
    S("支笏湖溫泉街散步","activity","湖畔小小的溫泉街，泡湯、吃點熱食，在旅館休息也很好。",{tags:["慢活"],fullDesc:"這天沒有移動，冰濤祭以外的時間可以留給旅館與溫泉。湖邊風大，散步不要停留太久。",img:SCENE.ice})
  ],moreSpots:[
    hotel(H_MIZU,"第二晚，續住。",SCENE.ice)
  ]},
{dayNum:"3",date:"2/6",weekday:"六",region:"支笏湖 → 千歲 → 札幌",enRegion:"支笏湖 → 千歲 → 札幌",drive:"🚌 13:35 支笏湖出發，千歲站轉 JR 往札幌",title:"城市開始飄香",dayDesc:"紅磚廳舍與札幌的第一餐",wear:"市區洋蔥式穿搭，室內暖氣強",weatherIco:"🚃",spots:[
    S("13:35 支笏湖 → 14:10 千歲站","transport","離開支笏湖，前往 JR 千歲站。",{removed:true,dur:"約35分鐘",fullDesc:"上午可在旅館悠閒退房，中午後出發。",img:SCENE.ice}),
    S("千歲站 → 札幌","transport","JR 往札幌，約 30–40 分鐘。",{removed:true,dur:"約30–40分鐘",fullDesc:"千歲線往札幌班次多，有行李時可選快速 Airport 停靠的班次。抵達後飯店就在札幌站上方。",img:SCENE.doucho}),
    S("北海道廳舊本廳舍（紅磚廳舍）","attraction","1888 年完工的美式新巴洛克紅磚建築，雪中最上相。",{dur:"約30–60分鐘",fullDesc:"紅磚廳舍是札幌的代表建築，前庭在冬天積滿雪。建築目前有整修計畫，內部是否開放請出發前確認；即使只在外面拍照也很值得。離札幌站步行約 8 分鐘。",img:SCENE.doucho})
  ],moreSpots:[
    hotel(H_NIKKO,"札幌站正上方的飯店，交通最方便。",SCENE.doucho,{tags:["札幌站直結"]})
  ]},
{dayNum:"4",date:"2/7",weekday:"日",region:"札幌 → 洞爺湖・溫泉花火",enRegion:"札幌 → 洞爺湖",drive:"🚌 搭湖の栖接駁車前往洞爺湖",title:"湖上開了一夜的花",dayDesc:"洞爺湖畔，等冬夜花火",wear:"湖邊夜間風冷，加圍巾、厚襪與暖暖包",weatherIco:"🎆",spots:[
    S("洞爺湖溫泉街","attraction","湖畔溫泉街，入住後泡湯、散步。",{fullDesc:"抵達後先入住休息，晚餐後再到湖邊看煙火。",img:SCENE.fireworks}),
    S("洞爺湖溫泉花火 20:30～","activity","冬季夜間在湖上施放的煙火。",{tags:["夜間","20:30"],dur:"約20分鐘",fullDesc:"冬季煙火時間短，建議 20:15 前到湖邊找位置，或確認旅館房間能否看到。湖邊夜間非常冷，看完就回旅館泡湯。",img:SCENE.fireworks})
  ],moreSpots:[
    hotel(H_TOYA,"湖畔旅館，連住兩晚。",SCENE.fireworks,{tags:["連住2晚"]})
  ]},
{dayNum:"5",date:"2/8",weekday:"一",region:"洞爺湖泡湯・燈光隧道",enRegion:"洞爺湖泡湯・燈光隧道",drive:"🚶 整天在溫泉街，走路就到",title:"湖畔泡湯，往光裡",dayDesc:"湖畔泡湯與光廊",wear:"湖邊風大，防風外套必備；帶小毛巾泡足湯",weatherIco:"🏔️",spots:[
    S("有珠山纜車","activity","搭纜車上山，俯瞰洞爺湖、昭和新山與噴火灣。",{hours:"全線停駛（2027/1/12–3/7 定期檢修）",fullDesc:"山頂有展望台可同時看到洞爺湖與昭和新山。天氣晴朗時視野最好；強風時纜車可能停駛，出發前先查營運。",img:SCENE.gondola}),
    S("洞爺湖溫泉 燈光隧道","attraction","Lake Toya Onsen Illumination Tunnel，冬季夜間的燈光隧道。",{tags:["夜間"],fullDesc:"溫泉街上的冬季點燈，晚餐後散步過去即可。點燈期間與時間請出發前確認。",img:SCENE.fireworks}),
    S("昭和新山・熊牧場","attraction","這次不去了。",{removed:true,tags:["2/8 上午"],dur:"約1–1.5小時",hours:"熊牧場 8:30–16:30",note:"熊牧場大人約 ¥1,000、6 歲以上小孩約 ¥500，票價是 2026/12 從旅遊網站查到的；電話 0142-75-2290。回程的計程車先跟司機約好時間。",fullDesc:"昭和新山是 1943 年才隆起的火山。這裡是私有地，不能爬，在山腳的停車場就看得很清楚。有珠山纜車的山麓站也在這裡；纜車停駛時，附近的伴手禮店可能也沒開。主要在戶外，風雪大就不要去。",mapQuery:"昭和新山熊牧場",img:SCENE.gondola})
  ],moreSpots:[
    hotel(H_TOYA,"第二晚，續住。",SCENE.gondola)
  ]},
{dayNum:"6",date:"2/9",weekday:"二",region:"洞爺湖 → 札幌・白色戀人公園",enRegion:"洞爺湖 → 札幌・白色戀人公園",drive:"🚌 12:40 在東町搭道南巴士直達札幌（要預約）",title:"甜進雪裡・白色戀人的午後",dayDesc:"在雪中的紅磚庭園，收藏一口北海道的甜。",wear:"傍晚的庭園很冷，帽子手套圍巾；穿防滑鞋",weatherIco:"🍪",spots:[
    S("モエレ沼公園（莫埃來沼公園）","attraction","雕塑家野口勇設計的公園，玻璃金字塔與冬季雪原。",{dur:"約1.5–2小時",fullDesc:"整座公園被當成一件雕塑作品來設計，冬天開放玩雪區域，玻璃金字塔「HIDAMARI」室內可以取暖。公園在札幌東北郊，回程車次較少，留意時間。",img:SCENE.moerenuma}),
    S("洞爺湖遊覽船（洞爺湖汽船）","activity","在湖上繞一圈看中島和羊蹄山，約 45 分。",{dur:"約45分",hours:"冬季 9:00–16:00 每小時一班（最後一班依日落時間可能提早）",note:"冬天不能下船上中島，只坐船繞湖。大人 ¥1,800、小學生 ¥900（官網）。碼頭在溫泉街，電話 0142-75-2137。",fullDesc:"洞爺湖汽船的中島遊覽船，冬季只繞湖不靠岸。天氣好可以看到中島和遠方的羊蹄山；船艙有暖氣，長輩坐室內看就好。"}),
    S("洞爺湖遊客中心・火山科學館","attraction","了解有珠山、昭和新山火山爆發的展示館，室內，下雪也能逛。",{dur:"約45分–1小時",hours:"9:00–17:00；年末年始休館，另有臨時休館",note:"遊客中心免費；火山科學館大人約 ¥600–800（各來源不一）。在溫泉街裡，電話 0142-75-2555。",fullDesc:"有 2000 年有珠山爆發的影像與實物展示，也有洞爺湖周邊的自然介紹。全程室內，適合大雪天或等巴士前的空檔。"}),
    S("サイロ展望台（Silo 展望台）","attraction","備選（這次沒排）：在高處看整個洞爺湖和中島。",{dur:"約45分–1小時",hours:"冬季（11–4 月）8:30–17:00；年中無休",note:"1–3 月中庭有「雪遊廣場」可以玩雪（項目以現場為準）；外帶咖啡店冬天可能沒開。地址 洞爺湖町成香 3-5，電話 0142-87-2221。從溫泉街計程車約 10–15 分（道南巴士同一段約 11 分）。",fullDesc:"展望台在湖北側的坡上，視野是整個洞爺湖、中島和遠方的山，天氣好可以看到羊蹄山。室內有伴手禮賣場，可以避風。"}),
    S("洞爺湖溫泉 足湯・手湯","attraction","溫泉街裡有免費的足湯、手湯，散步時可以泡一下暖暖身子。",{dur:"約20–30分",hours:"免費；開放時間依各處而定",note:"帶一條小毛巾。地點可以問飯店櫃台或洞爺湖溫泉觀光協會。",fullDesc:"在湖邊溫泉街散步時順路泡，長輩走累了可以坐下來休息。"}),
    S("岡田屋（白いおしるこ）","food","洞爺湖溫泉的老字號甜品店，名物是白色的紅豆湯「白いおしるこ」。",{dur:"約30分",hours:"約 10:00–15:00（週末到 16:00，各來源不一）；不定休",note:"白いおしるこ約 ¥440–500。地址 洞爺湖町洞爺湖溫泉 36。去之前可以請飯店幫忙確認有沒有開。",fullDesc:"用白豆沙做的紅豆湯，配白玉湯圓，是洞爺湖溫泉的名物。也有其他和風甜點。"})
  ],moreSpots:[
    hotel(H_NIKKO,"回到札幌站的飯店。")
  ]},
{dayNum:"7",date:"2/10",weekday:"三",region:"札幌 → 錢函",enRegion:"札幌 → 錢函",drive:"🚆 JR 往錢函站，再搭住宿接駁車",title:"吃飽，住進山鄉",dayDesc:"二條市場、大丸逛逛，錢函小住",wear:"早晨冷，海邊風大",weatherIco:"🦀",spots:[
    S("札幌場外市場","attraction","時間夠再去：海鮮丼與帝王蟹的市場街。",{hours:"多數店家約 6:00–14:00（出發前確認）",tags:["早餐"],dur:"約1–1.5小時",fullDesc:"一早來吃海鮮丼最划算，許多店家下午就收攤。螃蟹可以請店家現場處理。",img:SCENE.crab}),
    S("マルサン三上商店","attraction","可現場挑活蟹請店家處理的鮮魚店，附設食堂。",{tags:["活蟹"],dur:"約1小時",hours:"打烊約 15:00（出發前確認）",fullDesc:"可以在水槽挑選活螃蟹，請店家幫忙剪殼方便食用。附設的まるさん亭可以吃市場定食，評論常推薦加價升級半隻蟹的味噌湯。下午 3 點左右打烊，早點去選擇較多。",mapQuery:"マルサン三上商店",img:SCENE.crab})
  ],moreSpots:[
    hotel(H_SHUN,"錢函海邊的獨棟別墅。",SCENE.crab)
  ]},
{dayNum:"8",date:"2/11",weekday:"四",region:"錢函 → 小樽運河",enRegion:"錢函 → 小樽運河",drive:"🚆 錢函站搭 JR 往小樽",title:"光有顏色，冬天有甜",dayDesc:"小樽花窗、運河與甜點",wear:"坡道結冰，防滑鞋＋冰爪",weatherIco:"🏮",spots:[
    S("元祖雷除志ん古","food","南小樽的麻糬、和菓子老店，一早開門、賣完就收。",{alsoDays:[7],tags:["和菓子","賣完為止"],dur:"約20分",hours:"約 5:30 起，賣完為止（有資料寫 7:30 起）；週日、國定假日休",note:"⚠️ 2/11 是日本國定假日，很可能休息，所以時間表排在 2/12（五）早上。地址 小樽市若松 1-5-13，離 JR 南小樽站約 200 公尺。資料是 2026/12 從旅遊網站查到的，出發前請再確認。",fullDesc:"小樽在地的老字號麻糬店，賣各式麻糬、和菓子，外帶為主。早點去選擇比較多。新光 2 丁目另有水果大福專門店（約 10:00–17:00，週四、五休），我們 2/11、2/12 剛好都遇到公休。",mapQuery:"雷除志ん古 小樽市若松1-5-13",img:SCENE.cheesecake}),
    S("花窗玻璃美術館（舊高橋倉庫）","attraction","運河旁的舊倉庫裡，展示英國教堂的彩色花窗。",{dur:"約1小時",hours:"2 月 10:00–17:00；週三休",fullDesc:"屬於小樽藝術村，日文是 ステンドグラス美術館。位在色內大通、運河旁的舊高橋倉庫，室內光線透過花窗非常漂亮。小樽藝術村有多館套票，想多看幾館的話買套票較划算。",mapQuery:"小樽芸術村 ステンドグラス美術館",img:SCENE.cheesecake}),
    S("LeTAO 運河店","food","小樽代表性的起司蛋糕品牌。",{tags:["甜點"],fullDesc:"招牌是雙層起司蛋糕，可以內用也能買伴手禮。",img:SCENE.cheesecake})
  ],moreSpots:[
    hotel(H_OMO,"小樽運河附近，連住兩晚。",SCENE.cheesecake,{tags:["連住2晚"]})
  ]},
{dayNum:"9",date:"2/12",weekday:"五",region:"小樽・南樽市場 → 住吉神社 → 堺町通",enRegion:"南樽市場 → 堺町通",drive:"🚶 小樽市區步行",title:"喜歡的，再逛一次",dayDesc:"南樽市場、住吉神社與堺町的小店",wear:"注意結冰路面，手套方便拿東西",weatherIco:"🛍️",spots:[
    S("鱗友朝市","attraction","小樽在地人也會去的朝市，海鮮早餐。",{hours:"約 4:00–14:00，週日公休（出發前確認）",tags:["早餐"],fullDesc:"朝市一早開門、中午前後就陸續收攤，早點出門。",img:SCENE.market}),
    S("小樽堺町通り商店街","shopping","玻璃工藝、音樂盒、甜點與伴手禮集中的街道。",{hours:"多數店家約 9:00–18:00（出發前確認）",dur:"半天",fullDesc:"街道不長但店家密集，慢慢逛很容易就半天。坡道與人行道可能結冰。",img:SCENE.market})
  ],moreSpots:[
    hotel(H_OMO,"第二晚，續住。",SCENE.market)
  ]},
{dayNum:"10",date:"2/13",weekday:"六",region:"小樽 → 札幌・圓山 → 藻岩山",enRegion:"小樽 → 圓山 → 藻岩山",drive:"🚆 小樽回札幌，市內地下鐵／市電",title:"許個願，等城亮起",dayDesc:"北海道神宮到藻岩山夜景",wear:"夜景展望台極冷，全副武裝",weatherIco:"⛩️",spots:[
    S("圓山公園","attraction","北海道神宮旁的公園，冬天是安靜的雪林。",{fullDesc:"從地下鐵圓山公園站步行即到，可順路走到北海道神宮。",img:SCENE.shrine}),
    S("北海道神宮","attraction","札幌最重要的神社，雪中參拜。",{hours:"冬季約 9:00–16:00（出發前確認）",dur:"約1小時",fullDesc:"參道兩旁的樹林積雪很美。境內有六花亭的茶屋，可以吃剛烤好的判官餅。",img:SCENE.shrine}),
    S("中島公園","attraction","市中心的公園，冬季雪景與豐平館。",{fullDesc:"有時間再去，前往藻岩山纜車前的順路一站。",img:SCENE.shrine}),
    S("藻岩山 山頂展望台","activity","搭纜車與迷你纜車上山，看札幌夜景。",{hours:"纜車約 10:30–22:00，上山末班約 21:30（出發前確認）",tags:["夜間"],dur:"約1.5小時",fullDesc:"札幌夜景名所，可以看到整片城市燈海。山頂非常冷，看完夜景就下山。強風時纜車可能停駛。",img:SCENE.shrine})
  ],moreSpots:[
    hotel(H_NIKKO,"最後一晚，回到札幌站。",SCENE.shrine)
  ]},
{dayNum:"11",date:"2/14",weekday:"日",region:"莫埃來沼公園 → 返程",enRegion:"莫埃來沼公園 → 新千歲 → 桃園",drive:"✈️ CI131 14:40 起飛，預留大雪緩衝",title:"留白給雪・莫埃來沼的告別",dayDesc:"走過玻璃金字塔與雪原，把冬日回憶帶回家。",wear:"公園風大，雪靴先穿著；機艙備薄外套",weatherIco:"💌",spots:[
    S("白い恋人パーク（白色戀人公園）","attraction","石屋製菓的觀光工廠與歐風庭園。",{hours:"10:00–19:00（冬季點燈期；付費區最後入場 16:30）",dur:"約1小時10分",fullDesc:"可以參觀白色戀人的生產線與巧克力工廠，冬天庭園有點燈裝飾。",img:SCENE.koibito}),
    S("14:40 CTS → 18:15 TPE","transport","中華航空 CI131，新千歲飛桃園。",{dur:"約4小時10分",fullDesc:"國際線建議 2 小時前抵達機場。大雪可能影響機場交通，回程日不要排太緊。",img:SCENE.airport})
  ],moreSpots:[]}
];

/* 吃·札幌：這些店不屬於某一天，放在「吃·北海道」，想吃時再按「排入日期」 */
const SAPPORO_EATS=[
  ['スープカレーGARAKU sitatte sapporo店','湯咖哩名店 GARAKU 的 sitatte sapporo 分店。','大通・狸小路',['湯咖哩']],
  ['極上だしスープカレー おだし食堂 札幌大通狸小路 本店','以和風高湯為底的湯咖哩。','大通・狸小路',['湯咖哩']],
  ['Soul Store Sapporo Odori','招牌是大片炸牛蒡的湯咖哩名店。','大通・狸小路',['湯咖哩']],
  ['ラマイ 札幌中央店','印尼峇里島風的湯咖哩店，份量大、座位多。','札幌其他',['湯咖哩']],
  ['スープカレー奥芝商店 駅前創成寺','以蝦湯為特色的湯咖哩，札幌站前分店。','札幌站周邊',['湯咖哩']],
  ['シハチ鮮魚店 狸COMICHI店','狸小路 COMICHI 裡的海鮮店。','大通・狸小路',['海鮮']],
  ['海膽專門店 世壱屋 札幌南二條店','二條市場旁的海膽丼專門店，冬天也有螃蟹丼。','大通・狸小路',['海膽']],
  ['とんかつ檍 札幌すすきの店','東京蒲田起家的炸豬排名店，沾鹽吃是特色。','札幌其他',['炸豬排']],
  ['Trattoria KUJIRA sapporo','西 11 丁目站附近的義式小餐館。','札幌其他',['義式']],
  ['雨は、やさしく NO,2','雞白肝醬拉麵人氣店（東區，札幌站北東步行約 15 分）。','札幌其他',['拉麵']],
  ['春楡珈琲','喫茶店風格的人氣咖啡店，有蛋包飯和硬布丁。','札幌其他',['咖啡']],
  ['寿司と炉端焼 四季花まる 北口店','迴轉壽司「花まる」的壽司與爐端燒店，札幌站北口。','札幌站周邊',['壽司']],
  ['GELATERIA La Giostra','義式冰淇淋。','札幌其他',['甜點']],
  ['Milk & Parfait White Cosy','牛奶與芭菲甜點。','札幌其他',['芭菲']],
  ['パフェ、珈琲、酒、佐々木','札幌「夜芭菲」文化的人氣店。','札幌其他',['夜芭菲']],
  ['MÓNT・JÉLI. CAKE SHOP','中島公園站旁的老牌洋菓子店。','札幌其他',['甜點']]
];
days[2].moreSpots.push(...SAPPORO_EATS.map(([n,d,area,tags])=>S(n,'food',d,{tags,pool:true,eatArea:area,fullDesc:'細節待補，可在編輯模式補上營業時間與導航位置。'})));
/* hk80：逛·北海道的候選（2026/12 網路搜尋整理），預設不排入任何一天；只能加在最後面，順序不要動 */
const TAX_NOTE='2026/11 起日本免稅改成先付含稅價、之後再退稅，要帶護照，辦法以店家說明為準。';
const HOKKAIDO_SHOPS=[
  ['狸小路商店街','大通和薄野之間、有屋頂的商店街，藥妝、伴手禮和小吃都有。','大通・狸小路',['藥妝','有屋頂'],'多數店家約 10:00–20:00，藥妝店常開到 22:00','從 1 丁目到 7 丁目連在一起，大部分有屋頂，下雪天也好逛。藥妝店和伴手禮店集中，營業到比較晚，晚餐後順路逛最剛好。',TAX_NOTE,'狸小路商店街'],
  ['MEGA 唐吉訶德 札幌狸小路本店','24 小時營業，藥妝、零食、伴手禮一次買齊。','大通・狸小路',['藥妝','零食'],'24 小時，全年無休','在南 3 條西 4 丁目，就在狸小路旁。官網寫 24 小時營業、可以免稅，適合晚上行程結束後補貨。',TAX_NOTE,'MEGAドン・キホーテ札幌狸小路本店'],
  ['札幌 Stellar Place（ステラプレイス）','和札幌站相連的購物中心，衣服、雜貨、餐廳都在室內。','札幌站周邊',['室內','不用走雪地'],'商店 10:00–21:00；6 樓餐廳 11:00–23:00','就在 JR 札幌站，從日航札幌不用走到戶外就能到。風雪大的時候很適合當備案。休息日不固定。','部分店家時間不同。','札幌ステラプレイス'],
  ['六花亭 札幌本店','奶油葡萄夾心餅乾的老店，2 樓喫茶室可以坐下來吃甜點。','札幌站周邊',['伴手禮','甜點'],'店鋪 10:00–17:30；喫茶室 10:30–16:30（最後點餐 16:00），喫茶室週三休','在北 4 條西 6 丁目，從札幌站南口走約 5 分。伴手禮很多可以單顆買，適合每種買一點嘗。','⚠️ 2/10 是週三，喫茶室公休，店鋪照常。電話 0120-12-6666。','六花亭 札幌本店'],
  ['北菓樓 札幌本館','老建築改裝的甜點店，泡芙和米果有名。','大通・狸小路',['伴手禮','甜點'],'店鋪 10:00–18:00；2 樓咖啡廳 11:00–16:00，週二休','在北 1 條西 5 丁目，離紅磚廳舍和大通公園都很近，2/6 去紅磚廳舍時可以順路。','⚠️ 2/9 是週二，2 樓咖啡廳公休，店鋪照常。電話 0800-500-0318。','北菓楼 札幌本館'],
  ['北一硝子 三號館','小樽最有名的玻璃店，店裡有點滿煤油燈的喫茶廳。','小樽',['玻璃','伴手禮'],'9:00–17:30','在堺町通商店街上，玻璃杯、燈飾、小擺飾種類很多，煤油燈喫茶廳很有氣氛。','玻璃易碎，請店家包好放手提行李。','北一硝子三号館 小樽'],
  ['小樽音樂盒堂 本館','堺町通尾端的紅磚老建築，裡面滿滿都是音樂盒。','小樽',['音樂盒','伴手禮'],'9:00–18:00；2、3 樓到 17:45；無休','門口的蒸氣鐘是小樽的地標。店裡可以慢慢聽、慢慢挑，也適合進來取暖。','2、3 月手作體驗暫停。離南小樽站比較近，從住吉神社過來會先到這一頭。','小樽オルゴール堂 本館'],
  ['新千歲機場 國內線伴手禮區','回家前最後補貨，北海道有名的甜點幾乎都買得到。','千歲・支笏湖',['伴手禮','機場'],'各店不同，出發前看機場官網','伴手禮區在國內線航廈 2 樓，和國際線有室內通道相連。白色戀人、六花亭、ROYCE 等都有。','2/14 要留時間走回國際線報到，建議先逛完再過去。','新千歳空港 国内線ターミナル']
];
days[2].moreSpots.push(...HOKKAIDO_SHOPS.map(([n,d,area,tags,hours,fullDesc,note,mapQuery])=>S(n,'shopping',d,{tags,pool:true,eatArea:area,hours,fullDesc,note,mapQuery})));
/* hk56：札幌餐廳營業時間（2026/12 依各大美食網站整理；來源矛盾的寫範圍，出發前打電話確認）
   我們在札幌的時段：2/6(六)晚、2/7(日)上午、2/9(二)中午後、2/10(三)上午、2/13(六)整天、2/14(日)上午 */
const EAT_FACTS={
  'スープカレーGARAKU sitatte sapporo店':{hours:'午 11:30–15:30 關門（最後點餐 15:00）、晚 17:00–21:00 關門（最後點餐 20:30）；不定休，湯賣完就打烊',note:'在 sitatte sapporo 地下 1 樓，和地下步道「チ・カ・ホ」相連，從札幌站走地下約 2 分，不用走雪地。電話 011-215-1717。午晚中間會休息。'},
  '極上だしスープカレー おだし食堂 札幌大通狸小路 本店':{hours:'午 11:00–15:00（L.O. 14:30）、晚 17:30–21:00（L.O. 20:30）；無定休（官網）',note:'地址是南 2 條西 1 丁目（第 21 広和ビル 3 樓）。舊資料寫週四休、不定休，以官網為準。'},
  'Soul Store Sapporo Odori':{hours:'午 11:30–15:00、晚 17:30–20:30；不定休（看當月 IG 公告）',note:'南 3 條西 7 丁目 F-DRESS7 2 樓，ポールタウン 南3西3側（無編號）出口步行約 6–7 分；或市電「資生館小学校前」約 3 分。'},
  'ラマイ 札幌中央店':{hours:'11:30–23:00（L.O. 22:00）；多數資料寫無休',note:'南 4 條西 10 丁目（コンフォモール札幌南 4 條 1 樓），地下鐵「西11丁目」或市電「資生館小学校前」步行約 7–9 分。人氣店常排隊。電話 011-211-0697。'},
  'スープカレー奥芝商店 駅前創成寺':{hours:'11:00–15:00（只有中午）；資料寫每天營業',note:'北 4 條西 1 丁目 ホクレンビル 地下 1 樓（パールタウン）。只開中午，晚上去不了。'},
  'シハチ鮮魚店 狸COMICHI店':{hours:'10:00–23:00；不定休',note:'中午海鮮丼、晚上居酒屋；只有晚上能電話訂位（011-590-4899），中午常排隊。'},
  '海膽專門店 世壱屋 札幌南二條店':{hours:'9:00–16:00（L.O. 15:30）／18:00–23:00；週三公休',note:'⚠️ 2/10（三）公休。二條市場旁（南 2 條東 1 丁目），2025 年 7 月開幕，早上 9 點就開，適合當早午餐。電話 011-215-0808。'},
  'とんかつ檍 札幌すすきの店':{hours:'午 11:00–15:00（L.O. 14:50）、晚 17:00–約 21:00；多數資料寫無休',note:'南 3 條西 2 丁目。從地下街ポールタウン 南3西3側（無編號）出口上來，地面約 2 分。舊資料寫週一休。電話 011-281-2929。'},
  'Trattoria KUJIRA sapporo':{hours:'12:00–15:30／18:00–22:00；週一、週二公休',note:'⚠️ 2/9（二）公休。南 3 條西 12 丁目，近地下鐵「西 11 丁目」。去之前先打電話：011-522-6655。'},
  '雨は、やさしく NO,2':{hours:'週二到週四 午 11:00–14:30；週五、週六 午 11:00–14:30、晚 17:30–19:30；週日、週一休',note:'2/9（二）只能吃中午；2/6、2/13（六）晚上也有開。札幌站步行約 10–15 分，沒有停車場。電話 011-722-5511。'},
  '春楡珈琲':{hours:'11:00–17:00；週五 14:00–20:00；週三、週四休',note:'⚠️ 2/10（三）、2/11（四）公休。南 4 條西 9 丁目 栄輪ビル 1 樓，喫茶店風格，有蛋包飯、硬布丁。電話 011-596-0380。'},
  '寿司と炉端焼 四季花まる 北口店':{hours:'週一到週四 午 11:00–15:00、晚 17:00–22:00（L.O. 21:30）；週五、週六 午 11:00–15:00、晚 17:00–23:00；週日／假日 午 11:00–15:30、晚 17:00–21:00（L.O. 20:30）；大致無休',note:'北 7 條西 1 丁目 NCO 札幌 地下 1 樓，JR 札幌站北口步行約 3 分。可以訂位：011-726-0870。'},
  'GELATERIA La Giostra':{hours:'只有週五、週六 20:00–24:00',note:'⚠️ 只能 2/6（六）或 2/13（六）晚上去。狸小路 7 丁目，國際比賽得獎的義式冰淇淋，常排隊。電話 011-206-9877。'},
  'Milk & Parfait White Cosy':{hours:'10:00–20:00',note:'在札幌站 Stellar Place CENTER 地下 1 樓（原本的 PASEO 店已經結束營業）。2026/4 起改成開到 20:00。四葉乳業的牛奶芭菲。新千歲機場也有分店（8:00–20:00），最後一天可以在機場吃。'},
  'パフェ、珈琲、酒、佐々木':{hours:'18:00–24:00；週五、週六 18:00–1:00（假日前一天也是）；週二休',note:'⚠️ 2/9（二）公休，2/6、2/13（六）晚上可以。南 2 條西 1 丁目 アスカビル 地下 1 樓，大通站 36 號出口步行約 3–4 分。電話 011-212-1375。'},
  'MÓNT・JÉLI. CAKE SHOP':{hours:'平日 11:00–21:00；週六、週日 12:00–21:00；週三、週四休（中島店）',note:'⚠️ 2/10（三）、2/11（四）公休。1930 年創業的老牌洋菓子店，中島店在南 9 條西 4 丁目，地下鐵「中島公園」或「幌平橋」站步行約 5–8 分，2/13 逛中島公園可以順路。琴似另有分店。電話 011-511-5920。'}
};
/* hk76：札幌 16 家店的詳細介紹（2026/12 網路搜尋整理；使用者自己改過的以使用者版本為主） */
const EAT_INTRO={
 "スープカレーGARAKU sitatte sapporo店": "札幌很有人氣的湯咖哩店。湯底以豚骨和雞熬成，再加和風高湯與 21 種香料，味道濃但有層次。第一次來可以點軟嫩的帶骨雞腿配蔬菜；喜歡豬肉就選炙燒角煮。",
 "極上だしスープカレー おだし食堂 札幌大通狸小路 本店": "重點在「高湯」的湯咖哩，用羅臼的鮭魚節和昆布熬湯，配北海道食材與自家農園蔬菜。基本款是「梅」極上高湯湯咖哩，附焙茶煮的飯；也有十勝牛、昆布絲等套餐。有資料寫每天只接 12 組，想去建議先訂位。",
 "Soul Store Sapporo Odori": "曾多次入選食べログ咖哩百名店。最有名的是插在湯裡的大片炸牛蒡；想多吃蔬菜可以點「季節の旬菜カリー」，有 15–20 種當季蔬菜，多半來自北海道長沼。湯底和辣度都能選，怕辣就選低一點。",
 "ラマイ 札幌中央店": "店裡是峇里島風的裝潢，座位約 110 席，一家人比較好坐。招牌是份量很足的雞肉湯咖哩，雞肉可選酥炸或燉煮；飯是帶椰香的薑黃飯，大小可以選。辣度也能調整。",
 "スープカレー奥芝商店 駅前創成寺": "以甜蝦熬出的濃郁蝦湯出名，也可以改選雞湯或牡蠣湯。人氣第一是「宗谷岬おくしばーぐ」，有北海道牛肉漢堡排、當季蔬菜和蛋；也有軟嫩的雞腿和羊肉口味。用餐時間常要等。",
 "シハチ鮮魚店 狸COMICHI店": "中午是海鮮丼專門店，晚上變成居酒屋。招牌是「10 種海鮮丼」，生魚片切得很厚，堆到看不見飯。白飯有分小碗和一般；可以加點魚高湯，最後倒進碗裡做成茶泡飯。",
 "海膽專門店 世壱屋 札幌南二條店": "主打海膽丼，在小樽也有分店。冬天另有「三大螃蟹比較丼」，可以一次吃到鱈場蟹（帝王蟹）、松葉蟹和イバラガニ（帝王蟹的近親），查到的價格約 ¥6,600–7,700。海膽丼價格依產地差很多，點餐前先看清楚菜單。",
 "とんかつ檍 札幌すすきの店": "來自東京蒲田的炸豬排店，使用林 SPF 豬肉，麵衣、炸油和米飯也很講究。先不沾醬，撒一點岩鹽最能吃出豬肉的甜味。用餐時間可能要排隊。",
 "Trattoria KUJIRA sapporo": "位在南 3 條西 12 丁目、離觀光區稍遠的義式餐館，適合想換口味、坐下來慢慢吃的晚上。目前查不到可靠的菜單介紹，訂位時可以順便問當天推薦。",
 "雨は、やさしく NO,2": "2017 年開的二號店，外觀像小酒館。特色是碗裡放了一球雞白肝醬，先喝原味湯，再慢慢把醬拌開，味道會越來越濃；也有帆立貝醬的版本。牛蒡天婦羅很多人推薦。只有 8 個吧台座位，有資料寫不收信用卡，記得帶現金。",
 "春楡珈琲": "南 4 條西 9 丁目的人氣咖啡店，走老派喫茶店風格，可以吃蛋包飯，也可以只點硬布丁配咖啡。適合下雪天進來坐著休息；假日人多，可能要等。",
 "寿司と炉端焼 四季花まる 北口店": "根室起家的迴轉壽司「花まる」的姊妹店，這家不是迴轉台，可以坐下來慢慢吃壽司和爐端燒。食材以根室海鮮為主，帆立貝很受歡迎，冬天可以找找鱈魚白子。也有根室的日本酒「北の勝」。",
 "GELATERIA La Giostra": "狸小路 7 丁目的義式冰淇淋店，只在週五、週六晚上開，常常大排長龍。很適合當晚餐後的「結尾甜點」。每天的口味以現場為準，隊伍長的時候請長輩先在有屋頂的地方等。",
 "Milk & Parfait White Cosy": "北海道乳品品牌「四葉」（よつ葉）的甜點店。招牌是「よつ葉の白いパフェ」，用十勝牛奶做的霜淇淋和鮮奶油，奶味很濃；份量不小，兩個人分一杯剛好。也有鬆餅。",
 "パフェ、珈琲、酒、佐々木": "帶動札幌「夜芭菲」風潮的名店「佐藤」開的二號店。晚餐後來一杯做工細緻的芭菲，配手沖咖啡或酒，是札幌人的收尾方式。口味會換，熱門時段要排隊。",
 "MÓNT・JÉLI. CAKE SHOP": "1930 年創業的老牌洋菓子店，可以買蛋糕帶回飯店吃。離地下鐵中島公園站步行約 1 分鐘，逛完中島公園順路就到。每天的品項以現場櫥窗為準。"
};
/* hk100：世壱屋 小樽店自己一張卡（加在最後面，原本的編號不變） */
days[2].moreSpots.push(S('海膽專門店 世壱屋 小樽店','food','堺町通上的海膽丼專門店，只開到下午 5 點。',{tags:['海膽'],pool:true,eatArea:'小樽',hours:'10:00–17:00（沒有晚市）',note:'2027/1/13 起在堺町 5-1，我們 2/11、2/12 去時是新地址。和札幌南二條店是不同店，時間不一樣。',fullDesc:'世壱屋的小樽店，主打海膽丼。想吃要排在中午或下午，晚餐時間沒有開。海膽丼價格依產地差很多，點餐前先看清楚菜單。',mapQuery:'うに専門店 世壱屋 小樽市堺町5-1'}));
/* hk105：家人 Word 檔裡的餐廳、商店（2026/12/30 查營業時間；查不到的寫「出發前確認」）。加在最後面，原本的編號不變 */
const EATS105=[
  ["奥芝商店 実家店", "蝦湯出名的湯咖哩，實家店在地下 1 樓。", "狸小路西側・西11丁目", ["湯咖哩"], "午 11:00–15:00、晚 17:00–20:30（都是最後點餐時間）；週一公休", "湯頭用大量甜蝦熬成，味道很濃，是奥芝商店的招牌。喜歡蝦味可以優先選這家；另一家「駅前創成寺」只開中午，想晚上吃就來這裡。", "晚上有開。南 1 條西 5 丁目 プレジデント松井ビル100 地下 1 樓。"],
  ["奥芝商店 おくしばぁちゃん", "奥芝商店的宮之森店，可以訂位。", "圓山・場外市場・發寒", ["湯咖哩", "可訂位"], "11:00–15:00（L.O.）；週日晚上 17:00–20:00（L.O.）也開；週四公休", "奥芝商店的分店，一樣是濃郁蝦湯。離市中心較遠，適合排在場外市場或圓山附近的行程。", "宮の森 1 條 10 丁目 7-20，地下鐵「西28丁目」站走路約 11 分。平常只開中午，只有週日有晚上。電話 011-688-6454。"],
  ["Hiri hiri 2號店", "札幌站北口附近的湯咖哩，中午到晚上不休息。", "札幌站～大通", ["湯咖哩"], "11:30–21:30（L.O. 21:00）；無休", "曾在《北海道 Walker》札幌篇被選為湯咖哩第一名。下午也有開，適合錯開用餐人潮。", "北 6 條西 6 丁目 WEST6。"],
  ["Hiri hiri OH! Do-Ri", "大通站旁的湯咖哩，和 Hiri hiri 2 號店同一家。", "狸小路・二條市場", ["湯咖哩"], "11:00–21:00（L.O. 20:30）；無休", "離三越、PARCO、丸井今井都很近，逛百貨時順路。", "南 1 條西 2 丁目 南 1 條 K 大樓地下 1 樓，大通站 17 號出口走路約 2 分。不接受訂位。"],
  ["Rojiura Curry SAMURAI. アピア店", "蔬菜很多的湯咖哩，在札幌站地下街。", "札幌站～大通", ["湯咖哩", "不用走雪地"], "11:00–21:30（L.O. 21:00）", "以一次吃到很多種蔬菜出名。店在札幌站地下街 APIA，從飯店走過去不用到戶外。", "APIA WEST 地下 1 樓。電話 011-209-1450。"],
  ["スープカレーGARAKU 札幌本店", "札幌最有名的湯咖哩之一，人氣高、常排隊。", "狸小路・二條市場", ["湯咖哩"], "午 11:30–15:30（L.O. 15:00）、晚 17:00–21:00（L.O. 20:30）；不定休", "湯底用和風高湯加多種香料，味道濃但不膩，蔬菜給得多。2025/10 搬到新店面，約 70 個座位，比以前好等。", "筆記上的「Kuruku」應該就是這家。不接受訂位，11:00 起在門口平板登記，拿有 QR 碼的號碼牌。想少走雪地、少排隊，改去 sitatte sapporo 分店，湯頭一樣，從札幌站走地下就到。南 3 條東 2 丁目 6-1 プレサント南3東2 地下 1 樓，在二條市場附近。"],
  ["Curry YA! CONG", "湯頭比較清爽的湯咖哩，只開中午。", "薄野・中島公園", ["湯咖哩"], "11:00–14:00；週三公休", "湯頭比較清爽，不喜歡太濃蝦湯的人可以選這家。賣完就提早關門。", "2/10（三）公休。南 16 條西 6 丁目 2-10，離市中心較遠，建議搭計程車。電話 011-211-0019。"],
  ["Tiger Curry 赤れんがテラス店", "紅磚廳舍前面的湯咖哩，看完紅磚廳舍順路。", "札幌站～大通", ["湯咖哩"], "11:00–22:00", "在赤れんがテラス 3 樓，離飯店和紅磚廳舍都近。本店在北 23 條，moyuk SAPPORO 也有分店。", "北 2 條西 4 丁目 赤れんがテラス 3 樓。"],
  ["Soup Curry SHO-RIN", "薄野的湯咖哩，羊肉口味是重點，開到很晚。", "薄野・中島公園", ["湯咖哩", "羊肉"], "平日 11:00–15:00、17:00–3:00（L.O. 2:15）；週六 11:00–3:00；週日、假日 11:00–24:00（L.O. 23:15）；不定休", "家人推薦的是羊肉湯咖哩。適合晚餐吃得晚、或看完薄野冰雕之後去。", "湯賣完會提早打烊。南 5 條西 3 丁目 グランド桂和ビル 1 樓。電話 011-522-2622。"],
  ["シハチ鮮魚店 北24条本店", "シハチ的本店，在北 24 條。", "札幌站～大通", ["海鮮"], "午 11:00–15:00（L.O. 14:30）、晚 16:00–22:00；週五、週六到 23:00；週三公休", "和狸 COMICHI 店同一家，海鮮丼料很厚。本店離觀光區遠一點。", "2/10（三）公休。北 24 條西 2 丁目 1-13，地下鐵「北24条」站附近。"],
  ["できたて屋 Stellar Place店", "根室花丸開的一夜干定食店，烤魚肉厚刺少。", "札幌站～大通", ["一夜干", "定食", "不用走雪地"], "11:00–22:00（L.O. 21:30）", "招牌是一夜干定食，也有海鮮丼。最後可以倒入高湯做成茶泡飯。要先抽號碼牌。", "Stellar Place 6 樓。10:00 起可以在店門口抽號碼牌，不接受訂位。"],
  ["根室花まる Stellar Place店", "根室來的人氣迴轉壽司，幾乎一定要排隊。", "札幌站～大通", ["迴轉壽司", "不用走雪地"], "11:00–22:00（L.O. 21:30）", "食材從根室漁港直送，價格實在。先抽號碼牌，再去逛 Stellar Place。", "Stellar Place 6 樓。"],
  ["札幌かに家 本店", "螃蟹套餐專門店，有火鍋、烤帝王蟹。", "薄野・中島公園", ["螃蟹", "火鍋", "可訂位"], "午 11:00–15:00（L.O. 14:00）、晚 17:00–22:00（L.O. 21:30）；無休", "可以吃松葉蟹火鍋、蟹肉豆腐、烤帝王蟹，有套餐，適合一家人坐下來慢慢吃。", "南 4 條西 2 丁目 11。電話 011-222-1117。"],
  ["二條市場 大磯", "二條市場最有名的海鮮丼店之一，早上就開。", "狸小路・二條市場", ["海鮮丼", "早餐"], "7:30–15:30、17:00–21:00（L.O. 20:30）；週日、假日 7:30–15:30；週三公休", "招牌「大磯丼」有蟹肉、牡丹蝦、鮪魚和鮭魚卵；「三色丼」是海膽、鮭魚卵和鱈場蟹。", "2/10（三）公休。2 號店、3 號店是週二休，只開 8:00–15:00。電話 011-219-5252。"],
  ["二條市場 丼兵衛", "二條市場的豪華海鮮丼，早上 7 點開。", "狸小路・二條市場", ["海鮮丼", "早餐"], "7:00–20:00（L.O. 19:30）；有些日子提早關", "海鮮料很滿的丼飯。限量的便宜丼很快賣完，想吃要早到。", "電話 011-200-9630。場外市場也有同名的店。"],
  ["二條市場 DONBURI茶屋", "二條市場裡座位較多的海鮮丼店。", "狸小路・二條市場", ["海鮮丼", "早餐"], "7:30–16:30（L.O. 16:00）；無休", "丼飯種類多，可以自己配料，適合一家人口味不同時去。", "電話 011-200-2223。"],
  ["二條市場 寿司処けいらん", "老海產店「近藤昇商店」附設的壽司店。", "狸小路・二條市場", ["壽司", "海鮮丼"], "8:00–16:30（有資料寫到 16:00）；不定休", "名物是 14 種料的「けいらん丼」，海鮮新鮮，醋飯也處理得好。近藤昇商店創業於 1922 年。", "在二條市場東邊。不接受訂位。電話 011-241-3376。"],
  ["二條市場 蟹工船", "可以吃螃蟹的市場餐廳，早上就開。", "狸小路・二條市場", ["螃蟹"], "7:00–14:30（有資料寫到 15:00）", "二條市場裡吃螃蟹的店，早上 7 點就開。", "下午很早關，14:00 前到比較保險。南 2 條東 1 丁目 1-4。電話 011-219-5999。"],
  ["場外市場 根室杉山水產 うめぇ堂", "場外市場的螃蟹店，可以現選現烤。", "圓山・場外市場・發寒", ["螃蟹", "海鮮丼", "早餐"], "7:00–15:00（L.O. 14:30）", "可以在水槽選螃蟹、帆立貝，請店家烤或做成刺身。家人推薦烤長腳蟹。", "平常無休，只有過年休息。電話 0120-788-776。"],
  ["場外市場 北の漁場 3號店", "場外市場的海鮮丼店，早上 7 點開。", "圓山・場外市場・發寒", ["海鮮丼", "早餐"], "7:00–15:00", "場外市場的大型海鮮餐廳，適合 2/10 早上去市場時吃早餐。", "離地下鐵「二十四軒」站走路約 7 分。"],
  ["拉麵寳龍 アピア店", "創業超過 65 年的札幌味噌拉麵，在札幌站地下街。", "札幌站～大通", ["拉麵", "不用走雪地"], "10:30–21:30（L.O. 21:00）；無休", "味噌湯頭鮮甜、不會太重。人氣有「黑帶味噌拉麵」、「極旨味噌拉麵」和加了羊肉的辛味噌拉麵。", "札幌站地下街 APIA 地下 1 樓。電話 011-209-3519。"],
  ["ラーメン札幌 一粒庵", "札幌站旁的味噌拉麵，湯賣完就關。", "札幌站～大通", ["拉麵"], "午 11:00–15:00、晚 17:00–19:00；週一只開中午 11:00–16:00；週二公休", "用北海道食材做的味噌拉麵。晚上只開兩小時，中午去比較保險。", "2/9（二）公休。ホクレンビル地下 1 樓。電話 011-219-3199。"],
  ["札幌沾麵 風來堂", "薄野站上面的沾麵，開到半夜。", "薄野・中島公園", ["沾麵", "拉麵"], "11:00–24:00（L.O. 23:00）", "沾麵和拉麵都有。適合看完薄野冰雕後吃宵夜。", "COCONO SUSUKINO 4 樓。電話 011-205-0201。"],
  ["十勝豚丼いっぴん Stellar Place店", "炭烤豬肉蓋在飯上的十勝豚丼。", "札幌站～大通", ["豚丼", "不用走雪地"], "11:00–23:00（L.O. 22:30）", "十勝帶廣的名物，豬肉刷甜鹹醬汁炭烤，長輩和小孩都好入口。", "Stellar Place 6 樓。"],
  ["味覺園 南3条店", "精肉店直營的燒肉，日本國產牛價格較親民。", "薄野・中島公園", ["燒肉", "可訂位"], "17:00–23:00（L.O. 22:30）；無休", "肉店自己開的燒肉店，單點品質不錯。札幌市區還有南 2 條店和薄野店。", "南 3 條西 3 丁目 6 深井ビル 1 樓。電話 050-5448-0402，或在 HotPepper 網路訂位。"],
  ["焼肉徳寿 しんら亭", "札幌連鎖燒肉，推薦白老牛カルビ。", "狸小路・二條市場", ["燒肉"], "11:30–23:00（L.O. 22:30）；週日、假日 11:30–22:30（L.O. 22:00）", "家人的導遊推薦的連鎖燒肉，推薦點白老牛カルビ。", "在狸小路 5 丁目附近（南 3 條西 5 丁目 三条美松ビル 2 樓），可以訂位、有包廂。電話 011-221-1910。"],
  ["炭や徳寿 南2条店", "徳寿的炭火燒肉店，在二條市場附近。", "狸小路・二條市場", ["燒肉"], "17:00–23:00（L.O. 22:30）", "和「しんら亭」同一家，這家是炭火燒肉。", "南 2 條西 1 丁目 1-5，可以訂位。電話 011-233-1981。"],
  ["個室焼肉 むらさわ", "全包廂的白老牛燒肉。", "薄野・中島公園", ["燒肉", "包廂", "可訂位"], "17:00–23:00（L.O. 22:00）；週日公休", "全部是包廂，吃的是白老牛，適合一家人聚餐。2 到 18 人都可以。", "2/7（日）公休，要先訂位。南 5 條西 5 丁目 11 モモヤビル 6 樓。電話 011-596-6627 或 050-5487-0640。"],
  ["焼肉bar 田村 赤れんがテラス店", "紅磚廳舍對面的燒肉，晚上可以看景。", "札幌站～大通", ["燒肉", "可訂位"], "午 11:00–14:30（L.O. 14:00）、晚 17:00–22:00（L.O. 21:30）", "在紅磚廳舍對面。看完紅磚廳舍直接過去最順，建議先訂窗邊座位。", "赤れんがテラス 3 樓。電話 011-215-1129。"],
  ["成吉思汗だるま 本店", "札幌最有名的成吉思汗烤羊肉，要排隊。", "薄野・中島公園", ["成吉思汗"], "17:00–5:00（L.O. 4:30）；無休", "1954 年創業的老店，圍著吧檯用炭火烤羊肉。座位少，開店前先去排比較快。衣服會有味道，外套先收好。", "南 5 條西 4 丁目，附近還有分店。電話 011-552-6013。"],
  ["極厚ジンギスカン 羊庭", "羊肉切得很厚（至少 8mm）的成吉思汗。", "薄野・中島公園", ["成吉思汗", "可訂位"], "17:30–24:00（週日到 23:00）；週二公休", "工藤羊肉店開的店，肉很厚、有嚼勁，和蔬菜一起放在圓鐵盤上烤。", "2/9（二）公休。店內可以吸菸，會介意的話先問座位。南 6 條西 4 丁目 4-5 ライトビル 1 樓。電話 050-5452-1282。"],
  ["ジンギスカン羊八 札幌本店", "店員幫忙烤的成吉思汗，蓮藕好吃。", "薄野・中島公園", ["成吉思汗"], "16:00–23:00（L.O. 22:00）；平常無休", "店員會在面前幫每位客人烤好，不用自己動手。家人推薦蓮藕。", "就是筆記上的「美八」。南 6 條西 6 丁目 7-2，薄野站 4 號出口走路約 5–7 分。只有 17 個吧檯座位，可以網路訂位。有資料寫週六、週日中午也開。電話 050-5592-1740。"],
  ["KINOTOYA cafe 大通公園店", "歐姆蛋糕聖代和極上牛奶霜淇淋。", "札幌站～大通", ["甜點", "霜淇淋"], "10:00–20:00", "這家店限定的「オムパフェ」，用鬆軟蛋糕包卡士達、香蕉和水果。半熟起司塔和牛奶霜淇淋也有名。可以坐在窗邊看大通公園。", "大通ビッセ 1 樓，大通站 13 號出口旁。"],
  ["La Maison ensoleille table Stellar Place店", "草莓塔專門，冬天是草莓季。", "札幌站～大通", ["甜點", "草莓塔", "不用走雪地"], "11:00–22:00（L.O. 21:00）", "有季節限定的草莓塔，適合逛 Stellar Place 時坐下來休息。", "Stellar Place 6 樓。電話 011-209-5106。"],
  ["森彦 本店", "木造老屋改的咖啡店，在圓山公園附近。", "圓山・場外市場・發寒", ["咖啡"], "9:00–19:00（有資料寫到 20:00，L.O. 19:00）；平常無休", "札幌很有名的老屋咖啡，2/13 去北海道神宮、圓山公園時可以順路。店很小，可能要等。", "南 2 條西 26 丁目 2-18，地下鐵「圓山公園」站走路約 4 分。"],
  ["小樽 三角市場", "小樽站旁邊的市場，有海鮮丼和活螃蟹。", "小樽", ["海鮮丼", "螃蟹", "早餐"], "約 6:00–17:00；武田 6:00–17:00、滝波食堂 8:00–17:00", "想吃海鮮丼可以選「滝波食堂」或「武田鮮魚店」；「恵比寿桜」可以吃螃蟹火烤和火鍋兩吃。也是少數買得到活帝王蟹的市場，買之前先問清楚代煮費用。", "滝波食堂人多，早點去抽號碼牌。小樽站出來左手邊，走路約 2 分。市場裡的路有斜度，地面濕要小心。"],
  ["小樽 若鶏時代なると 本店", "小樽名物炸半雞，皮脆肉多汁。", "小樽", ["炸雞"], "11:00–21:00（L.O. 20:30）；不定休", "招牌是整塊「若鶏半身揚げ」。現炸要等一下，也可以外帶回飯店。", "離小樽站走路約 5 分。"]
];
const MAPQ105={"奥芝商店 実家店": "スープカレー 奥芝商店 実家 札幌", "奥芝商店 おくしばぁちゃん": "奥芝商店 おくしばぁちゃん 宮の森", "Hiri hiri 2號店": "スープカレー ヒリヒリ2号 札幌", "Hiri hiri OH! Do-Ri": "スープカレー hirihiri OH! Do-Ri 札幌", "Rojiura Curry SAMURAI. アピア店": "Rojiura Curry SAMURAI. 札幌アピア店", "スープカレーGARAKU 札幌本店": "スープカレーGARAKU 札幌本店 南3条東2丁目", "Curry YA! CONG": "Curry YA! CONG 札幌", "Tiger Curry 赤れんがテラス店": "タイガーカレー 赤れんがテラス店", "Soup Curry SHO-RIN": "スープカレー SHO-RIN 札幌", "シハチ鮮魚店 北24条本店": "シハチ鮮魚店 北24条本店", "できたて屋 Stellar Place店": "一夜干しと海鮮丼 できたて屋 札幌ステラプレイス", "根室花まる Stellar Place店": "根室花まる JRタワーステラプレイス店", "二條市場 大磯": "二条市場 大磯 札幌", "二條市場 丼兵衛": "丼兵衛 二条市場店", "二條市場 DONBURI茶屋": "どんぶり茶屋 さっぽろ二条市場店", "二條市場 寿司処けいらん": "寿司処けいらん 二条市場", "二條市場 蟹工船": "蟹工船 二条市場店", "場外市場 根室杉山水產 うめぇ堂": "うめぇ堂 札幌場外市場", "場外市場 北の漁場 3號店": "北の漁場 3号店 札幌場外市場", "拉麵寳龍 アピア店": "ラーメン寳龍 アピア店", "札幌沾麵 風來堂": "風来堂 COCONO SUSUKINO", "十勝豚丼いっぴん Stellar Place店": "十勝豚丼いっぴん 札幌ステラプレイス店", "味覺園 南3条店": "個室焼肉 味覚園 南3条店", "焼肉bar 田村 赤れんがテラス店": "YAKINIKU BAR TAMURA 赤れんがテラス店", "極厚ジンギスカン 羊庭": "極厚ジンギスカン専門 羊庭 札幌", "La Maison ensoleille table Stellar Place店": "ラ・メゾン アンソレイユターブル 札幌ステラプレイス店", "森彦 本店": "森彦 本店 札幌", "小樽 三角市場": "小樽 三角市場", "小樽 若鶏時代なると 本店": "若鶏時代なると 本店", "moyuk SAPPORO": "moyuk SAPPORO", "Seicomart 必買清單": "セイコーマート 日本生命札幌ビル店"};
const SHOPS105=[
  ["moyuk SAPPORO", "狸小路旁的新商場，有平價雜貨和麵包店。", "狸小路・二條市場", ["室內", "雜貨", "麵包"], "商店約 10:00–21:00（各店不同）；地下 2 樓餐廳 11:00–22:00；AOAO 水族館 10:00–22:00（最後入館 21:00）", "2023 年開幕，水族館 AOAO SAPPORO 就在樓上。可以逛 Donguri 麵包店、Standard Products（大創的質感雜貨）。", "2 樓也有 Tiger Curry 湯咖哩。"],
  ["TNOC THE STORE SAPPORO T4", "北海道品牌 TNOC，有雪靴和外套。", "狸小路・二條市場", ["雪靴", "服飾"], "10:00–21:00；不定休", "標誌是一隻麋鹿，賣北海道生活用得到的衣服和雪靴。隔壁有同品牌的咖啡店。", "有賣雪靴「THE WINTER SHOES DAY」，防水防滑，尺寸 23–28cm；小於 23cm 的要到別家找。在市電「狸小路」站旁邊。"],
  ["Seicomart 必買清單", "北海道限定的橘色便利商店，熟食和自家牛奶很有名。", "札幌站～大通", ["便利商店", "零食"], "各店不同", "有「Hot Chef」熟食區的店可以買現做大飯糰、烤肉串、炸雞。其他推薦：自家牛奶、霜淇淋、山葵口味泡麵。離飯店近的一家在日本生命札幌大樓，大通ビッセ地下 2 樓也有。", "想買的東西列在「指南」的購物清單，可以邊買邊打勾。不是每家都有 Hot Chef。山葵鹽味泡麵含雞肉、豬肉，不能帶回台灣，在當地吃完。"]
];
[[EATS105,'food'],[SHOPS105,'shopping']].forEach(([l,c])=>days[2].moreSpots.push(...l.map(([n,d,area,tags,hours,fullDesc,note])=>S(n,c,d,{tags,pool:true,eatArea:area,hours,fullDesc,note,mapQuery:MAPQ105[n]||n}))));
days[5].spots.push(S("AEON Mall 札幌發寒店","shopping","白色戀人公園附近的大型商場，全部在室內。",{tags:["室內","免稅"],mapQuery:"イオンモール札幌発寒",eatArea:'圓山・場外市場・發寒',dur:"約2小時",hours:"專門店 10:00–21:00；1 樓餐廳 11:00–21:00；食品超市 8:00–23:00",note:"離白色戀人公園約 15 分。走路：JR「發寒」站約 5 分，地下鐵「宮の沢」站約 15 分，雪天抓 20 分；也可以搭中央巴士「西44」或「麻67」約 6–8 分（¥240），沒有接駁車。"+TAX_NOTE+"",fullDesc:"1 樓有無印良品、niko and…、Flying Tiger 和多家餐廳；2 樓有 Uniqlo、3COINS；3 樓有 ABC-MART、mont-bell、百元店 Seria 和美食街。用餐時間以外通常不太用排隊。2/9 從白色戀人公園出來，還有體力可以來這裡逛和吃晚餐。"}));
days[9].spots.push(S("北海道神宮頓宮","attraction","市區裡的小神社，以求良緣、求子出名。",{tags:["神社","良緣"],mapQuery:"北海道神宮頓宮",dur:"約20分",note:"南 2 條東 3 丁目，離二條市場走路約 5 分，和圓山的北海道神宮不在同一個地方。",fullDesc:"北海道神宮的分社，1878 年設在現在的位置。門口有兩對狛犬：新的一對求戀愛，舊的一對是札幌最古老的狛犬，求安產和得子。逛二條市場時順路。"}));
/* hk107：大丸。家人自己加過大丸就用那一張（照片、日期都在），沒有才用這張 */
days[2].moreSpots.push(S('大丸札幌店','shopping','和札幌站相連的百貨公司，地下樓買甜點、便當和伴手禮最方便。',{tags:['百貨','伴手禮','不用走雪地'],pool:true,eatArea:'札幌站～大通',builtinDaimaru:true,hours:'10:00–20:00；8 樓餐廳街 11:00–22:00',mapQuery:'大丸札幌店',fullDesc:'就在 JR 札幌站南口旁，離日航札幌很近，下雪天也方便。地下 1 樓是食品樓層，可以一次買齊甜點、熟食和伴手禮；8 樓有餐廳街和寶可夢中心。',note:'想買免稅的話記得帶護照。'+TAX_NOTE}));
/* hk122：一定要接在大丸後面，前面的編號才不會變 */
days[2].moreSpots.push(S('スープカレーKING セントラル店','food','濃厚湯頭的代表店，動物系與海鮮系雙湯頭，在地下 1 樓。',{tags:['湯咖哩'],pool:true,eatArea:'狸小路・二條市場',hours:'午 11:30–15:30、晚 17:30–21:30',mapQuery:'SOUP CURRY KING セントラル店 札幌',fullDesc:'濃厚湯頭的代表店，用動物系與海鮮系的雙湯頭，雞腿、角煮、蔬菜都穩，第一次吃可以選這家。\nGoogle 4.5／食べログ 3.67，百名店（2026/12 的分數）。',note:'只收現金，不接受預約。南 2 條西 3 丁目 13-4 カタオカビル 地下 1 樓。電話 011-213-1230。'}));
/* hk122：湯咖哩的備選店：卡片標「備選」，「幫我選」排在核心店後面 */
const BACKUP_SHOPS=new Set(['Rojiura Curry SAMURAI. アピア店','Tiger Curry 赤れんがテラス店','Soup Curry SHO-RIN','Hiri hiri 2號店','スープカレーGARAKU 札幌本店']);
function isBackupShop(key){const s=spotByKey(key);return !!s&&BACKUP_SHOPS.has(s.name);}
function hasOwnDaimaru(){
  const hit=(n,k)=>/大丸/.test(currentFieldValue(k,'name',n)||n||'')&&eatAreaStore[k]!=='none';
  return Object.entries(customSpotsStore||{}).some(([i,a])=>(Array.isArray(a)?a:[]).some((s,j)=>s&&!s.deleted&&s.cat==='shopping'&&hit(s.name,`d${i}-c${j}`)&&!(hiddenFixedSpotsStore[i]||[]).includes(`d${i}-c${j}`)))||eatShopStore.some(c=>c&&!c.deleted&&c.kind==='shop'&&hit(c.name,'es:'+c.id));
}
/* hk108：風来堂 すすきの店 2026/5/22 歇業。位置要留著（編號不變），只是不顯示 */
days[2].moreSpots.forEach(sp=>{if(sp.name==='札幌沾麵 風來堂')sp.closed=true;});
function spotGone(sp){return !!sp&&(sp.closed||(sp.builtinDaimaru&&hasOwnDaimaru()));}
days[2].moreSpots.forEach(sp=>{if(sp&&EAT_INTRO[sp.name])sp.fullDesc=EAT_INTRO[sp.name];});
days[2].moreSpots.forEach(sp=>{const f=sp&&EAT_FACTS[sp.name];if(f){Object.assign(sp,f);if(/細節待補/.test(sp.fullDesc||''))sp.fullDesc=sp.desc;}});
/* hk19：冬季祭典（加在各天景點最後面，原本景點的編號不變，筆記照片不會錯位）。2027 年日期待官方公布。 */
days[2].spots.push(S("さっぽろ雪まつり（札幌雪祭）大通會場","attraction","大通公園一整排大型雪像，入夜點燈；通常在 2 月上旬舉辦約一週。",{tags:["祭典","夜間點燈"],dur:"約1–2小時",fullDesc:"札幌雪祭通常在 2 月上旬舉辦約一週，大通會場有大型雪像與雪雕，晚上點燈最漂亮；薄野會場是冰雕。2027 年的日期請以官方公布為準：如果 2/6 有舉辦，晚餐後從札幌站搭地下鐵或步行到大通即可；2/9、2/13 晚上也住札幌，可以再去。會場人多、地面結冰，穿防滑鞋。",mapQuery:"大通公園",link:"https://www.snowfes.com/",linkLabel:"雪祭官網",img:SCENE.doucho}));
/* hk79：2/12 鱗友朝市改成南樽市場。新項目加在最後面，原本的用隱藏保留，照片筆記才不會對錯 */
OLD_BUILTIN_TEXTS.add('小樽在地人買菜的市場，早餐到場內的「まんまる食堂」吃海鮮丼。');
days[8].spots.push(S("南樽市場","attraction","小樽在地人買菜的市場，可以逛一逛、買點小吃。",{tags:["在地市場"],dur:"約1小時",hours:"約 9:00–18:00；週日休（まんまる食堂約 9:00–16:30）",note:"9:00 才開門，不能太早去。有店家賣完就提早收。資料是 2026/12 從網路查到的，出發前可打 0134-23-0722（市場）或 0134-24-8212（まんまる食堂）確認。",fullDesc:"被稱為「小樽市民的廚房」的市場，有鮮魚、乾物和熟食。場內的「市場のめしや まんまる食堂」有海鮮丼、生魚片定食和拉麵；在市場買的海膽或生魚片，也可以帶去請店家做成丼（有資料寫加 500 圓）。離 JR 南小樽站走路約 5–15 分。我們去的 2/12 是週五，有開。",mapQuery:"南樽市場 小樽市新富町12-1",img:SCENE.market}));
/* hk107：一定要排在南樽市場後面（編號 d8-m3）。hk105 放在前面，南樽市場的照片筆記就跑到這張來了 */
days[8].spots.push(S("北一硝子三號館 煤油燈點燈","attraction","早上開門時，店員把 167 盞煤油燈一盞一盞點亮。",{tags:["煤油燈","早上限定"],mapQuery:"北一ホール 小樽",dur:"約1小時",hours:"9:00–17:30（L.O. 17:00）",note:"8:40 前到門口等。約 8:45 開門開始點燈，到 9:00–9:30 之間點完。一般客人可以進去看，不用門票也不能訂位，看完點杯飲料就好；拍照不要開閃光燈。地址：堺町 7-26。這是 2/12 早上的 B 計畫，和先去志ん古二選一，前一天再決定。",fullDesc:"點燈的地方是館內的喫茶廳「北一ホール」，由石造倉庫改成。點燈後可以坐下來喝飲料，甜點推薦栗子蒙布朗。"}));
/* hk124：三角市場排進 2/12 早餐；家人自己改過日期的優先 */
days[2].moreSpots.find(sp=>sp&&sp.name==='小樽 三角市場').planDay=8;
days[7].spots.push(S("小樽雪あかりの路（雪燈之路）","attraction","運河與手宮線舊鐵道沿線點滿雪燈籠與蠟燭，2027 年是 2/6–2/13。",{tags:["祭典","夜間點燈"],dur:"約1小時",fullDesc:"小樽冬季的燭光活動，小樽運河與手宮線舊鐵道沿線擺滿雪燈籠，傍晚點燈後非常安靜美麗。2027 年第 29 屆是 2/6（六）–2/13（六），我們 2/11、2/12 住小樽都在會期內，從 OMO5 散步過去即可。運河邊路面容易結冰。",mapQuery:"小樽運河",link:"https://yukiakarinomichi.org/",linkLabel:"雪燈之路官網",img:SCENE.cheesecake}));
/* hk123：二條市場（hk132 起只放 2/10，見 SPOT_DAY_DEFAULT）。五家店是它的副景點：不列在吃·北海道，但編號不變，照片、筆記、地圖都照舊 */
days[2].spots.push(S("二條市場","attraction","札幌市中心的老市場，可以吃海鮮丼、看螃蟹和海產。",{alsoDays:[6],tags:["市場","海鮮丼","螃蟹"],dur:"約1小時",hours:"約 7:00–17:00；各店不同",mapQuery:"札幌二条市場",img:"images/daily-07-v2.webp",fullDesc:"明治初期，石狩的漁夫到這一帶賣魚，後來慢慢變成市場。現在有海產店、乾貨店和海鮮丼店，在創成川旁邊，走路就能逛完。想吃的店放在下面的副景點，點一下就能看時間和出口。",note:"南 3 條東 1～2 丁目。海產店大多下午 5 點前收，想看海產、挑螃蟹要早點去；晚一點只剩部分餐廳有開。"}));
const SUB_SHOPS={'二條市場':['二條市場 大磯','二條市場 丼兵衛','二條市場 DONBURI茶屋','二條市場 寿司処けいらん','二條市場 蟹工船']};
const NIJO_KEY='d2-m'+(days[2].spots.length-1),SUB_OF={};
SUB_SHOPS['二條市場'].forEach(n=>{const x=days[2].moreSpots.findIndex(sp=>sp&&sp.name===n);if(x>=0)SUB_OF['d2-s'+x]=NIJO_KEY;});
function parentOf(key){return SUB_OF[key]||null;}

/* =====================================================================
   hk49：景點／住宿資料查核（2026/12 依官方公告與觀光協會、各大旅遊資訊整理）
   只補查得到出處的內容；來源互相矛盾的寫「以官網為準」。使用者自己改過的欄位仍以使用者版本為主。
   ===================================================================== */
const SPOT_FACTS={
  '新千歲機場逛逛':{fullDesc:'國內線航廈 3 樓是逛的重點：「北海道拉麵道場」集合道內多家拉麵名店，可以比較口味；「ROYCE' + "'" + ' 巧克力世界」有玻璃窗可看巧克力生產線；往國際線的連絡通道「Smile Road」上有哆啦A夢主題的「わくわくスカイパーク」等設施。2 樓是伴手禮區（白色戀人、六花亭、ROYCE' + "'" + ' 等都有）。16:30 出發前往支笏湖，大件行李可先寄放。',note:'各店營業時間不同，詳見新千歲機場官網。',link:'https://www.hokkaido-airports.com/ja/new-chitose/',linkLabel:'新千歲機場官網'},
  '千歲・支笏湖冰濤祭':{desc:'2/4 晚上看點燈，2/5 上午再看白天的「支笏湖藍」。',hours:'旅泊者限定券：住宿當晚 20:15–21:15、隔天 10:00–12:00｜一般：10:00–20:00（點燈 16:30–20:00）',note:'🎫 旅泊者限定券（Premium Time Ticket）：每人 ¥1,500（含入場費）。只在 2027/2/1–2/18 的平日販售與開放，週六日與國定假日（例如 2/11 建國紀念日）沒有。當晚 20:15–21:15 是一般閉場後 15 分鐘才開放、共 1 小時；隔天 10:00–12:00 憑同一張票退房後再入場。2/4（四）晚＋2/5（五）上午剛好都是平日。怎麼買要問水之謌（2026 年是附在住宿方案裡）。\n一般門票：國中以上 平日 ¥1,000、週六日與假日 ¥3,000，小學生以下免費。可用現金、信用卡、PayPay。會場內沒有販賣部。冰況會受天氣影響，出發前看官網。',fullDesc:'2027 年主題是「冰之美術館」，以造型簡單的冰像呈現冰本身的美。冰柱透出支笏湖特有的「支笏湖藍」，白天看得到冰的色澤，16:30 點燈後氣氛完全不同。會場就在湖畔溫泉街旁，住水之謌可以用旅泊者限定券：2/4 晚上人少時看點燈、2/5 上午再看白天的冰。2027 年沒有煙火。',link:'https://hyoutou-special.asia/',linkLabel:'冰濤祭官網'},
  '支笏湖溫泉街散步':{fullDesc:'溫泉街旁的「支笏湖遊客中心」（ビジターセンター，免費）可以近看支笏湖名產姬鱒的水槽、看介紹支笏湖四季的影片，冬天也能進去取暖。這天沒有移動，冰濤祭以外的時間留給旅館與溫泉。湖邊風大，散步不要停留太久。',hours:'遊客中心 12–3 月 9:30–16:30，週二休（遇假日改隔天）',note:'遊客中心免費入館。'},
  '北海道廳舊本廳舍（紅磚廳舍）':{desc:'1888 年完工的美式新巴洛克紅磚建築，2025 年整修完成重新開放。',hours:'8:45–21:00（12/29–1/3 休館）',note:'入館：一般 ¥300、大學生／高中生 ¥200、國中生以下免費。前庭可免費拍照。',fullDesc:'紅磚廳舍是札幌的代表建築，經過多年整修，2025 年 7 月 25 日重新開館，由「北海道赤れんが未來機構」營運。前庭冬天積滿雪，晚上也開到 21:00，可以順路進去取暖參觀。離札幌站步行約 8 分鐘。',link:'https://www.hokkaido-redbrick.jp/',linkLabel:'紅磚廳舍官網'},
  'さっぽろ雪まつり（札幌雪祭）大通會場':{desc:'2/4–2/11，大通公園整排大型雪像，入夜點燈。',hours:'2027/2/4–2/11，大通會場點燈到 22:00',note:'免費。我們 2/6、2/9 晚上在札幌，兩天都在會期內；2/13 已經結束。薄野會場（冰雕，約 60 座）點燈到 23:00，最後一天到 22:00。',fullDesc:'2027 年是第 77 屆，2/4–2/11 共 8 天，有大通、薄野、つどーむ三個會場，都免費。大通會場有大型雪像與雪雕，晚上點燈最漂亮；薄野會場在札幌站前通（南 4 條到南 6 條，2026 年是到南 7 條）是冰雕。從 2027 年起，陸上自衛隊製作的大雪像從 2 座減為 1 座。2/6 晚餐後從札幌站搭地下鐵或走地下街到大通即可，2/9 晚餐後想再看，時間表也排了可選的薄野冰雕。會場人多、地面結冰，穿防滑鞋。',link:'https://www.snowfes.com/',linkLabel:'札幌雪祭官網'},
  'JRタワーホテル 日航札幌':{fullDesc:'就在 JR 札幌站正上方，下雨下雪都不用出門就能進出車站、地下街與百貨。22 樓有天然溫泉 SPA「プラウブラン」（鈉－氯化物泉），可以邊泡邊看札幌市景。',note:'SPA 限 18 歲以上、要另外付費（住客有優惠價）；營業時間與價格以飯店公告為準。2027/5/10 SPA 全日休館（不影響我們）。'},
  '洞爺湖溫泉花火 20:30～':{desc:'冬季在湖上施放的煙火，20:30 起約 8 分鐘。',hours:'20:30 起約 8 分鐘，天候不佳取消',note:'2027 年多個活動網站寫 2/3–2/12（官方正式公告以洞爺湖溫泉觀光協會為準）；我們 2/7、2/8 都在洞爺湖。免費。',fullDesc:'從洞爺湖汽船本社前的棧橋附近施放，溫泉街湖畔都看得到。只有約 8 分鐘，建議 20:15 前到湖邊，或先問旅館房間看不看得到。湖邊夜間非常冷，看完就回旅館泡湯。'},
  '洞爺湖 ザ・レイクスイート 湖の栖':{fullDesc:'洞爺湖溫泉街的湖畔旅館，每間客房都有溫泉露天浴池與露台。大浴場「湖上の湯」在 8 樓，設計成往湖面突出的無邊際浴池；另有三溫暖與室內游泳池。',hours:'退房 11:00',note:'8 樓大浴場不能包場（客房都有自己的露天溫泉）。從 JR 洞爺站搭計程車約 20 分。'},
  '有珠山纜車':{desc:'2027/1/12–3/7 定期檢修，全線停駛，這次搭不到。2/8 改成在洞爺湖放鬆泡湯。',hours:'全線停駛（2027/1/12–3/7 定期檢修）',note:'⚠️ 我們 2/8 去的時候停駛，不要專程上山搭。電話 0142-75-2401。',fullDesc:'官方公告 2027/1/12–3/7 定期檢修，全線停駛，涵蓋我們整趟行程。2/8 改成在飯店和溫泉街放鬆泡湯，晚上照樣看燈光隧道和煙火。',link:'https://usuzan.hokkaido.jp/',linkLabel:'有珠山纜車官網'},
  '洞爺湖溫泉 燈光隧道':{desc:'溫泉街廣場的冬季燈飾，有 70 公尺長的燈光隧道。',hours:'2026/11/1–2027/4/27，17:00–22:00（3/1 起 18:00 開始）',note:'免費。',fullDesc:'在「にぎわい廣場」，用了 40 萬顆燈泡，有長 70 公尺的燈光隧道和直徑 9 公尺的圓頂。就在溫泉街上，晚餐後散步過去即可，可以和 20:30 的冬季煙火排在一起。'},
  'モエレ沼公園（莫埃來沼公園）':{hours:'冬季（11/4–4/28）玻璃金字塔 9:00–17:00；週一休（遇假日改隔天）',note:'公園免費。冬天園內只有玻璃金字塔和棒球場兩處廁所可用。2025–26 冬季在玻璃金字塔 1 樓有出借雪橇、雪靴、越野滑雪板（10:00–16:00，視積雪而定），2027 年的出借日程以官網為準。我們去的 2/14 是週日，有開。2/14 下午要搭飛機，下大雪就不去。',fullDesc:'雕塑家野口勇（Isamu Noguchi）設計的公園，整座公園被當成一件雕塑作品。冬天是一大片雪原，可以玩雪、滑雪橇；玻璃金字塔「HIDAMARI」室內可以取暖休息。公園在札幌東北郊，回程班次較少，留意時間。',link:'https://moerenumapark.jp/',linkLabel:'莫埃來沼公園官網'},
  '札幌場外市場':{hours:'約 6:00–17:00（飲食店約 7:00 起，各店不同，部分店 15:00 收）',note:'地下鐵東西線「二十四軒」站步行約 7 分。11 點以後商品變少，早點去。',fullDesc:'在札幌中央批發市場旁，約 60 家海鮮、蔬果與食堂。一早來吃海鮮丼最划算，螃蟹可以請店家現場處理。'},
  'マルサン三上商店':{note:'附設食堂「まるさん亭」早上 7:00 起營業（打烊時間各來源不同，以店家公告為準）。入口在建物進去左手邊。'},
  '錢函 山鄉春 Villa -SHUN':{desc:'小樽春香町山邊的獨棟別墅，吹拔大窗看雪景。',fullDesc:'「山鄉」共有 5 棟獨棟 Villa，「春 -SHUN-」的特色是挑高整面落地窗，把外面的森林雪景帶進室內。約 145 平方公尺，最多可住 6 人。在春香山腳，步行 5 分鐘內就到滑雪場。',note:'位置在小樽市春香町，從 JR 錢函站開車約 6 分（不是在海邊）。接駁時間要先跟 Villa 約好。'},
  '花窗玻璃美術館（舊高橋倉庫）':{hours:'2 月 10:00–17:00（閉館前 30 分停止入館）；週三休（遇假日改隔天）',note:'小樽藝術村 3 館共通券：一般 ¥2,000、學生 ¥1,500、高中生 ¥1,000。單館票價各來源不一，以官網為準。我們去的 2/11 是週四，有開。',link:'https://www.otaru-art-base.com/',linkLabel:'小樽藝術村官網'},
  '小樽雪あかりの路（雪燈之路）':{hours:'2027/2/6–2/13，約 17:00–21:00',note:'免費。日期已公布；點燈時間各來源說法不一（2026 年是 17:00–21:00），出發前看官網。今年主會場多了おたるポートスクエア，共 4 處。'},
  'OMO5小樽（星野リゾート）':{fullDesc:'由小樽市指定歷史建造物「舊小樽商工會議所」改裝的飯店，窗戶挑高、空間開闊。晚上有點煤油燈的「灯る小樽ナイトラウンジ」。走到小樽運河約 3 分鐘，JR 小樽站步行約 9 分。',note:'入住 15:00、退房 11:00（依訂房內容為準）。'},
  '鱗友朝市':{hours:'4:00–14:00；週日休',note:'位置在小樽市色內 3-10-15，靠近小樽站這一側（不是南小樽站旁的「南樽市場」）。年初 1/1–1/10 休市。',fullDesc:'小樽在地人也會去的朝市，有海鮮丼食堂與鮮魚店。中午前後就陸續收攤，早點出門。我們去的 2/12 是週五。'},
  '北海道神宮':{hours:'2 月 7:00–16:00（3 月到 17:00）',fullDesc:'札幌最重要的神社，參道兩旁的樹林積雪很美。境內有六花亭經營的「神宮茶屋」，名物是現烤的「判官さま」（判官餅）。我們去的 2/13 是週六，人會比較多。',note:'神宮茶屋營業時間未查到官方資料，可能比神宮早收，想吃判官餅早點去。'},
  '中島公園':{fullDesc:'市中心的公園，冬天是一片雪原，園內會設越野滑雪道（往年有免費出借器材）。園內的「豐平館」是 1880 年開拓使蓋的洋式飯店，國家重要文化財，1958 年移到這裡。往藻岩山纜車前順路一站。',note:'豐平館的開館時間與門票請看官網（s-hoheikan.jp）。'},
  '藻岩山 山頂展望台':{hours:'冬季（12–3 月）11:00–22:00，上山末班 21:30',note:'纜車＋迷你纜車來回票價各來源不一，以官網為準。強風會停駛，出發前看官網「運行狀況」。地下鐵或市電到「ロープウェイ入口」再轉免費接駁車。',link:'https://mt-moiwa.jp/',linkLabel:'藻岩山纜車官網'},
  '白い恋人パーク（白色戀人公園）':{hours:'10:00–19:00（冬季點燈期；付費區最後入場 16:30）',note:'2026/7/30 整修後重新開幕：付費區 高中生以上 ¥1,200、4 歲到國中 ¥600、3 歲以下免費。官網建議事前網路預約，旺季可能不賣當日票。',fullDesc:'石屋製菓的觀光工廠。2026 年 7 月整修後，製造線參觀路線全面翻新，新增「しあわせを届ける白い恋人ファクトリー」體驗區。冬天歐風庭園有點燈（公告 2026/12/1–2027/3/31）。2/9 巴士 15:30 到札幌，行李放飯店就過去，要趕在 16:30 前進付費區；來不及就逛商店、咖啡和庭園燈飾。',link:'https://www.shiroikoibitopark.jp/',linkLabel:'白色戀人公園官網'},
  '支笏湖 水之謌 MIZU NO UTA':{fullDesc:'正式名稱「しこつ湖鶴雅リゾートスパ 水の謌」，在支笏湖溫泉街湖畔，走到冰濤祭會場很近。溫泉是碳酸氫鹽泉（小蘇打泉），被稱為「美人湯」；大浴場有躺湯、按摩池、站立湯，另有每小時自動澆水的芬蘭式三溫暖（22:30 後停到隔天 5:00）。',note:'新千歲機場有免費接駁車，約 50 分，要事先預約。'}
};
function applySpotFacts(list){(list||[]).forEach(sp=>{const f=sp&&SPOT_FACTS[sp.name];if(f)Object.assign(sp,f);});}
days.forEach(d=>{applySpotFacts(d.spots);applySpotFacts(d.moreSpots);});

/* hk105：Word 檔裡的補充，接在原本介紹後面。家人自己改過的以家人版本為主 */
[
 [/札幌雪祭）大通會場/,'各丁目看什麼：4・5・7・8・10 丁目是大型雪雕，2・9 丁目是市民做的雪雕，11 丁目是國際比賽，1 丁目有體驗活動。2 丁目還有札幌國際藝術祭 2027。'],
 [/日航札幌/,'大廳對面的停車場電梯可以直接上到 Stellar Place 的餐廳樓層，要注意兩邊的樓層數字不一樣。22 樓大浴池住客 ¥2,150：當天 12:00–23:00、隔天 6:00–9:00 可以重複進出，不用預約，滿 18 歲才能進。'],
 [/湖の栖/,'早餐、晚餐在隔壁的洞爺 Sun Palace，走室內通道過去；那邊的大浴場、露天風呂和泳池，住客可以免費用。每人 ¥500 館內券可能是一休鑽石會員的特典，入住時問櫃台有沒有。'],
 [/OMO5小樽/,'早餐只有第一晚有含：2/12 早上 6:30–10:00 可以吃；2/13 早上沒有，前一晚先買好。館內有免費飲料和微波爐可以用。'],
 [/LeTAO 運河店/,'堺町通的 LeTAO 本店有展望塔，可以上去看小樽街景。'],
 [/^北海道神宮$/,'神宮茶屋可以吃「福かしわ」和福餅；六花亭的店有現烤「判官さま」，附免費熱茶。'],
 [/^新千歲機場 國內線伴手禮區$/,'「かま栄」在 2 樓（8:00–20:00），魚板可以當點心。3 樓拉麵道場的「えびそば一幻」（9:00–21:00，L.O. 20:30）是濃厚蝦味拉麵。還有時間可以看大空博物館和機場歷史館。']
].forEach(([re,t])=>days.forEach(d=>[...d.spots,...(d.moreSpots||[])].forEach(sp=>{if(!sp||!re.test(sp.name))return;const o=sp.fullDesc||'';if(o)OLD_BUILTIN_TEXTS.add(o.trim());if(/OMO5/.test(sp.name))OLD_BUILTIN_TEXTS.add(o+'\n早餐 6:30–10:00。館內有免費飲料和微波爐可以用。');sp.fullDesc=o?o+'\n'+t:t;})));
/* hk119：家人提供的查證版簡介 [短, 長]；原本文字裡有用的提醒接在長版後面。家人自己改過的仍以家人版本為主 */
const INTRO119={
  "スープカレーGARAKU sitatte sapporo店":["和風高湯與香料交織的札幌湯咖哩，地下步行空間直通分店。","位在 sitatte sapporo 地下一樓，GARAKU 以日式高湯搭配香料製作湯咖哩，菜單有燉雞腿蔬菜、炙燒豬角煮等選擇。商場直通地下步行空間チ・カ・ホ，冬天不必特地走到戶外。"],
  "スープカレー奥芝商店 駅前創成寺":["以甜蝦蝦頭熬製高湯的湯咖哩，位於札幌站旁地下餐廳街。","奥芝商店以蝦高湯搭配多種香料為特色，與常見的雞骨或蔬菜湯底不同。駅前創成寺位在ホクレン大樓地下 Pearl Town，從札幌站步行約 2 分鐘，喜歡海鮮風味湯咖哩的人可以列入清單。\n人氣第一是「宗谷岬おくしばーぐ」，有北海道牛肉漢堡排和蛋。只開中午。"],
  "雨は、やさしく NO,2":["雞白湯與干貝泥搭配炸牛蒡的創意拉麵。","這間位於札幌站東北側的拉麵店，特色是把干貝泥慢慢拌入雞白湯中，邊吃邊感受湯頭的變化，另搭配牛蒡等配料。距 JR 札幌站約 10 分鐘路程，與經典札幌味噌拉麵是不同的風格。\n只有 8 個吧台座位。"],
  "寿司と炉端焼 四季花まる 北口店":["根室花まる旗下的壽司與爐端燒餐廳，提供午間餐點。","位在札幌站北口附近 NCO 札幌地下一樓，是根室花まる集團的非迴轉式餐廳。除了握壽司，也能搭配爐端燒料理；想與同行者分享不同的海鮮餐點時很適合。官方提供網路預約。\n冬天可以找找鱈魚白子。"],
  "Milk & Parfait White Cosy":["四葉乳業直營的牛奶甜點店，以霜淇淋和各式聖代為特色。","位於札幌 Stellar Place 地下一樓，主打以四葉乳品製作的甜點。可以選擇招牌白色聖代，或水果、焙茶等不同口味的聖代，逛車站商場時適合安排一段下午茶時間。\n份量不小，兩個人分一杯剛好。"],
  "Hiri hiri 2號店":["札幌站西口高架下的湯咖哩店，可自選辣度與配料。","從 JR 札幌站西口改札走約 2 分鐘，便可抵達位於 WEST6 高架下的 hirihiri 2号。除了辣度，也可依喜好增添配料，搭車前後用餐方便。\n中午到晚上不休息，可以錯開用餐人潮。"],
  "Rojiura Curry SAMURAI. アピア店":["以多種蔬菜搭配湯咖哩，位於札幌站地下街 APiA。","SAMURAI 的特色是將不同種類的蔬菜融入湯咖哩，菜單有蔬菜、雞肉及豬肉等組合，也能選擇不同湯底與配料。札幌站 APiA 地下街內即可抵達，是冬天購物或轉車時的便利選擇。"],
  "Tiger Curry 赤れんがテラス店":["以土鍋盛裝湯咖哩，位於赤れんがテラス三樓。","Tiger Curry 以熱騰騰的土鍋湯咖哩為特色，赤れんがテラス分店提供不同湯底，也有咖哩飯等餐點。商場與チ・カ・ホ相通，安排紅磚廳舍或大通周邊行程時可順道用餐。"],
  "シハチ鮮魚店 北24条本店":["結合鮮魚販售、海鮮丼與居酒屋的北24条魚店。","以當地居民日常採買為出發點的鮮魚店，從漁業相關通路採購海產，店內也供應海鮮丼及魚料理。位於札幌市北區，距北24条站步行約 2–3 分鐘，與市中心的狸COMICHI分店不同。"],
  "できたて屋 Stellar Place店":["花まる集團的烤魚一夜干與海鮮丼專門店。","位於 Stellar Place 六樓，與根室花まる同屬一個集團，主打烤魚一夜干定食和海鮮丼，適合想吃熟食魚料理的人。客滿時可在店前取號，透過號碼單上的 QR Code 查看候位進度。\n最後可以倒入高湯做成茶泡飯。"],
  "根室花まる Stellar Place店":["札幌站內的根室系迴轉壽司，採現場取號候位。","位於 Stellar Place 六樓，可品嚐海鮮握壽司及不同季節供應的魚貝類餐點。店家不受理座位預約，並提醒候位人數過多時可能提早停止取號；建議先到店前取號，再利用等待時間逛商場。"],
  "拉麵寳龍 アピア店":["1957 年創業的札幌拉麵品牌，APiA 地下街分店。","寳龍是札幌的老字號拉麵品牌，味噌拉麵是代表餐點之一。APiA 店位於札幌站南口地下街，想在冬天不出站就享用一碗熱拉麵時，可安排在這裡。\n人氣有「黑帶味噌拉麵」和加了羊肉的辛味噌拉麵。"],
  "ラーメン札幌 一粒庵":["以北海道小麥製麵、熟成味噌與行者蒜為特色的拉麵店。","位在札幌站旁ホクレン大樓地下餐廳街，招牌「元気のでるみそラーメン」結合北海道產小麥製成的麵條、味噌及行者蒜。札幌站附近想吃有北海道食材特色的味噌拉麵，可以考慮這家。\n晚上只開兩小時，湯賣完就關，中午去比較保險。"],
  "十勝豚丼いっぴん Stellar Place店":["十勝風味網烤豬肉丼，搭配豚丼專用醬汁。","來自帶廣的十勝豚丼品牌，在 Stellar Place 六樓設有網燒分店。將烤豬肉與甜鹹醬汁、白飯搭配，是北海道十勝地區具代表性的庶民美食之一。"],
  "KINOTOYA cafe 大通公園店":["北海道甜點品牌的咖啡館，大通公園店限定オムパフェ。","位在大通 Bisse 一樓，玻璃窗旁可望見札幌市區街景。除了各式蛋糕與咖啡，還有大通公園店限定的オムパフェ：以鬆軟的蛋糕體搭配水果、奶油、布丁等配料。逛雪祭時可安排在這裡休息。\n半熟起司塔和牛奶霜淇淋也有名。"],
  "La Maison ensoleille table Stellar Place店":["以水果塔為特色的甜點咖啡館，位於 Stellar Place 六樓。","La Maison ensoleillé table 以水果塔與季節甜點為品牌特色，札幌分店位在 Stellar Place 六樓。可邊逛街邊選擇當季供應的水果塔，安排一段下午茶時間。\n冬天是草莓季，可以找草莓塔。"],
  "極上だしスープカレー おだし食堂 札幌大通狸小路 本店":["羅臼昆布與鮭魚節熬出日式高湯風味的湯咖哩店。","位在狸小路一丁目附近，主打以羅臼昆布和鮭魚節等素材製成的高湯，再加入香料與不同的肉類、蔬菜配料。\n基本款是「梅」極上高湯湯咖哩。有資料寫每天只接 12 組，想去先訂位。"],
  "シハチ鮮魚店 狸COMICHI店":["以厚切生魚片和多種海鮮丼為特色的魚料理店。","位在狸COMICHI美食設施內，招牌是一碗放 10 種以上海鮮的海鮮丼，菜單還有鮭魚干貝鮭魚卵丼及每日不同的三色丼。店家另提供特製醬油與喜知次魚（キンキ）高湯，可直接喝或搭配剩下的飯做成茶泡飯。實際品項依當日菜單。\n中午是海鮮丼專門店，晚上變成居酒屋。"],
  "海膽專門店 世壱屋 札幌南二條店":["以不同產地海膽與海鮮丼為特色，冬季另有螃蟹料理。","由余市海膽專門店發展而來，位在二條市場附近，提供海膽丼、海鮮料理及依季節推出的比較餐點。冬天另有幾種螃蟹一次比較的丼飯；海膽種類、價格及供應會受產季影響，點餐以當日菜單為準。"],
  "とんかつ檍 札幌すすきの店":["東京蒲田起家的炸豬排品牌，可用鹽搭配不同部位的豬排。","以炸豬排定食為主，菜單包含里肌、腰內肉等不同部位。除了傳統豬排醬，也可以先試試店內提供的鹽，品嚐豬肉本身的味道。薄野分店適合安排午餐或晚餐。"],
  "パフェ、珈琲、酒、佐々木":["札幌夜聖代文化的甜點酒吧，搭配手作冰品、咖啡與酒。","由「パフェ、珈琲、酒、佐藤」發展出的姊妹店，製作自家冰淇淋、雪酪與季節水果聖代。夜晚可以選一杯聖代配咖啡或酒，體驗札幌晚餐後以甜點收尾的「締めパフェ」文化。"],
  "Hiri hiri OH! Do-Ri":["大通站附近的 hirihiri 湯咖哩分店，可選辣度與配料。","位在南一條西二丁目的 K 大樓地下一樓，距大通站約 2 分鐘。與札幌站西口分店同一品牌，適合安排在大通、狸小路周邊購物行程之間。"],
  "スープカレーGARAKU 札幌本店":["札幌湯咖哩品牌本店，以和風高湯與特製香料為特色。","現址位在南三條東二丁目地下一樓，湯咖哩以和風高湯和香料調配，可搭配雞腿、豬肉或蔬菜。用餐時間若遇客滿需候位，行程較緊時可另考慮 sitatte sapporo 分店。"],
  "二條市場 大磯":["二條市場海鮮丼與烤魚餐廳，菜單有多種海膽及魚貝料理。","大磯在二條市場有多家店舖，菜單包含綜合海鮮丼、海膽丼、鮭魚卵及烤魚等。適合想一次品嚐多種海鮮的人；各分店營業時間不同，早餐前往宜先確認。\n招牌「大磯丼」有蟹肉、牡丹蝦、鮪魚和鮭魚卵。"],
  "二條市場 丼兵衛":["二條市場的海鮮丼餐廳，供應多種魚貝搭配的丼飯。","丼兵衛在札幌朝市及二條市場等地設有店舖，二條市場店可在市場散步時順道品嚐海鮮丼。食材與組合依店家當日供應選擇。\n限量的便宜丼很快賣完，想吃要早到。"],
  "二條市場 DONBURI茶屋":["由鮮魚店發展而來的海鮮丼專門店，早上即可用餐。","位於新二條市場內，提供鮭魚親子丼、海膽、螃蟹、鮭魚卵等不同組合的海鮮丼。菜單選項多，同行者可依各自喜好選擇。"],
  "二條市場 蟹工船":["二條市場的螃蟹料理與海鮮丼專門店。","位於二條市場北側的紅色建築內，供應螃蟹丼、帝王蟹天丼、海鮮丼及不同烹調方式的蟹料理。店內有活海鮮水槽，可依當日供應選擇；若想吃完整蟹料理，可先確認重量與計價方式。\n下午很早關，早點去。"],
  "焼肉徳寿 しんら亭":["徳寿集團的燒肉餐廳，主打白老牛與葡萄酒。","位於狸小路、薄野一帶，提供北海道白老牛等燒肉料理，亦有不同部位的組合與午間餐點。想在海鮮之外安排一餐道產牛肉燒肉時，可列為選擇。\n家人的導遊推薦點白老牛カルビ。"],
  "炭や徳寿 南2条店":["徳寿集團位於大通附近的炭火燒肉店。","位在南二條西一丁目，從大通站步行約 6 分鐘。店家以炭火燒肉為主，適合安排晚餐；多人同行時可事先向店家確認座位。"],
  "MÓNT・JÉLI. CAKE SHOP":["中島公園附近的老字號歐式洋菓子店。","位在南九條西四丁目，以手工蛋糕、水果塔、可麗露等歐式甜點和烘焙點心為特色，適合採買甜點帶回飯店。\n1930 年創業。"],
  "Curry YA! CONG":["札幌山鼻地區、幌平橋站附近的湯咖哩專門店。","從幌平橋站步行約 3 分鐘，店家位於南十六條西六丁目住宅區一帶。只開中午、賣完為止，若安排在中島公園南側行程中，需留意用餐時段。\n湯頭比較清爽，不喜歡太濃蝦湯的人可以選這家。"],
  "Soup Curry SHO-RIN":["薄野的湯咖哩店，夜間也能享用札幌特色料理。","位在薄野站附近，品牌自 2004 年起經營湯咖哩。餐廳以晚間至深夜營業為特色，適合在薄野逛街或觀光之後用餐；湯底售完可能提早結束。\n家人推薦羊肉湯咖哩。"],
  "札幌かに家 本店":["薄野的大型螃蟹料理專門店，供應帝王蟹、毛蟹與雪蟹料理。","位在薄野的多樓層餐廳，以本帝王蟹、毛蟹、雪蟹等食材製作不同形式的蟹料理與套餐，設有包廂、餐桌及掘式座位。適合把螃蟹料理作為正餐的一站，建議先依餐點與人數選擇套餐。"],
  "味覺園 南3条店":["狸小路、薄野一帶提供包廂座位的燒肉餐廳。","位於南三條西三丁目，提供燒肉與飲品，設有包廂及吧檯座位，可事先網路預約。想安排同行者一起吃燒肉的晚餐時，可依人數詢問合適的座位。\n精肉店直營，日本國產牛價格較親民。"],
  "個室焼肉 むらさわ":["全包廂的燒肉店，主打白老牛和熟成牛舌。","位在薄野南 5 條西 5 丁目，餐點有白老牛、熟成牛舌，也有牛肉握壽司。\n全部是包廂，適合一家人聚餐。"],
  "成吉思汗だるま 本店":["薄野的成吉思汗烤羊肉老店，採吧檯座席。","位在薄野的成吉思汗料理店，以燒烤羊肉與蔬菜的北海道飲食文化為特色。本店座位有限、不接受預約；若遇客滿，可視行程考慮其他分店。\n1954 年創業。開店前先去排比較快；衣服會有味道，外套先收好。"],
  "極厚ジンギスカン 羊庭":["薄野的厚切生羊肉成吉思汗專門店。","以點餐後手切的厚切生羊肉為特色，可搭配店家醬汁，另有不同調味的羊肉品項。想品嚐與薄切羊肉不同的烤肉方式時可安排在這裡。\n肉至少 8mm 厚，有嚼勁。"],
  "ジンギスカン羊八 札幌本店":["薄野一帶可搭配自然派葡萄酒的成吉思汗餐廳。","位在南六條西六丁目，主打羊肉燒烤並搭配自然派葡萄酒，與一般烤羊肉店的配酒風格有所不同。\n店員會在面前幫忙烤好，不用自己動手。家人推薦蓮藕。"],
  "Soul Store Sapporo Odori":["狸小路七丁目的湯咖哩店，以蔬菜與特色配料為重點。","店家重視蔬菜本身的風味，菜單包含雞肉蔬菜、羊肉及炸牛蒡等不同組合，並以立體盛盤呈現。位於狸小路七丁目，適合在商店街西側散步時用餐。\n最有名的是大片炸牛蒡。湯底和辣度都能選，怕辣就選低一點。"],
  "ラマイ 札幌中央店":["具峇里島風格的湯咖哩餐廳，位在西11丁目一帶。","札幌起家的 RAMAI 以湯咖哩為主，店內以峇里島採購的裝飾與繪畫營造南洋風格。中央店位在南四條西十丁目，距西11丁目站約 6 分鐘，可安排在市中心西側行程。\n座位約 110 席，份量很足，一家人比較好坐。"],
  "Trattoria KUJIRA sapporo":["西11丁目附近的義大利料理與咖啡餐廳。","位在南三條西十二丁目，以北海道及日本各地當季食材製作義大利料理，亦有咖啡餐飲的定位。距西11丁目站約 8 分鐘路程。"],
  "奥芝商店 実家店":["以鮮蝦高湯為招牌的大通湯咖哩店。","実家店曾在札幌站 Paseo 營業，現已移至大通附近的南一條西五丁目，延續品牌以蝦頭製作湯底的特色。適合安排在大通公園及附近購物行程中。\n另一家「駅前創成寺」只開中午，想晚上吃就來這裡。"],
  "奥芝商店 おくしばぁちゃん":["宮之森住宅區裡的奥芝分店，一樣是濃郁蝦湯。","位在圓山、宮之森一帶的住宅區，由年長的店員掌廚，提供奥芝商店的湯咖哩。從西28丁目站走路的時間各資料寫 11–20 分，雪天建議搭計程車。"],
  "場外市場 根室杉山水產 うめぇ堂":["札幌場外市場根室蟹市場內的海鮮丼餐廳。","店家提供海鮮日替丼、螃蟹與海膽、鮭魚卵等不同組合，也有市場魚貝料理。若想在場外市場吃早餐或午餐，可依當日漁獲和菜單選擇。\n可以在水槽選螃蟹、帆立貝，請店家烤。家人推薦烤長腳蟹。"],
  "場外市場 北の漁場 3號店":["場外市場的海產與北海道特產店；海鮮丼在 2 號店 2 樓。","三號店以販售魚貝、螃蟹、乾貨、加工食品及北海道土產為主。想坐下來吃海鮮丼，要到 2 號店 2 樓的「ヤン衆料理 北の漁場」。"],
  "森彦 本店":["圓山巷弄中的木造老屋咖啡店，供應本店限定咖啡。","由戰後木造民宅改建而成的 MORIHICO. 原點店舖，保留老屋的格局與庭園景色。可以點一杯本店限定深焙配方「森の雫」，冬天感受木屋與咖啡帶來的暖意。\n2/13 去北海道神宮、圓山公園時可以順路。店很小，可能要等。"],
  "海膽專門店 世壱屋 小樽店":["小樽堺町通的海膽專門店，供應不同組合的海膽料理。","位在堺町通一帶，品牌以余市及北海道周邊產地海膽為特色，可依當季供應選擇海膽丼或其他餐點。產地、品種與供應價格隨季節變化，冬季不保證能吃到所有夏季限定品項。\n只開到下午，要排在中午或下午。"],
  "小樽 三角市場":["緊鄰 JR 小樽站的海鮮市場，可採買魚貨及享用海鮮丼。","狹長斜坡通道兩側聚集鮮魚店和海鮮食堂，供應當季海產、丼飯、烤魚及海產加工品。部分店家可挑選魚貝後在食堂享用；活蟹是否可現場烹煮、重量及料理費須向各店確認。\n海鮮丼可以選「滝波食堂」或「武田鮮魚店」；「恵比寿桜」可以吃螃蟹火烤和火鍋兩吃。"],
  "小樽 若鶏時代なると 本店":["小樽名物炸半隻雞的代表店，亦供應北海道炸雞「ザンギ」。","位在小樽站附近的稻穗三丁目，招牌為若雞半身揚げ（炸半隻雞），同時供應ザンギ與炸雞翅等。想品嚐小樽不同於海鮮的代表性料理，可安排在這裡。\n現炸要等一下，也可以外帶回飯店。"],
  "大丸札幌店":["札幌站相連的百貨，地下一樓有食品與伴手禮賣場。","位在札幌站南側，可從站內商場動線抵達。地下一樓「ほっぺタウン」聚集食品與甜點櫃位，適合集中採買北海道伴手禮及熟食。\n8 樓有餐廳街和寶可夢中心。"],
  "札幌 Stellar Place（ステラプレイス）":["JR 札幌站相連的購物中心，集結服飾、雜貨、餐廳。","商場分為 Center 與 East，五花八門的服飾、生活用品與餐飲店集中在站區，六樓亦有餐廳及 JR Tower 展望室入口。冬天可在室內逛街和吃飯。\n從日航札幌不用走到戶外就能到。"],
  "狸小路商店街":["橫跨一至七丁目的歷史商店街，大部分路段有遮雨雪的拱廊。","東西長約 900 公尺，從一丁目延伸至七丁目，餐廳、藥妝、伴手禮和生活用品店沿街分布。冬天逛街可利用拱廊避雪，各店營業時間則不相同。"],
  "MEGA 唐吉訶德 札幌狸小路本店":["狸小路四丁目附近的 24 小時綜合賣場，提供免稅服務。","位於南三條西四丁目，從零食、日用品、藥妝到旅遊伴手禮皆有販售。24 小時營業，也可以免稅，可作為夜間補貨的選擇。"],
  "小樽堺町通り商店街":["歷史建築間串起玻璃工藝、甜點與伴手禮店的散步街區。","堺町本通與色內大通合計約 1.3 公里，沿途保留明治、大正及昭和年代的建築，可逛北一硝子等工藝店及各式甜點、伴手禮店，感受小樽港都的歷史街景。\n坡道與人行道可能結冰。"],
  "圓山公園":["毗鄰北海道神宮的城市森林公園，冬季可欣賞雪林。","位於圓山山麓，園區約 70 公頃，與北海道神宮相鄰，林木中有多種自然景觀。冬天可在平坦開放區域散步，再順路參拜神宮；不必刻意安排積雪的登山路段。"],
  "マルサン三上商店":["販售海產並附設食堂，可品嚐螃蟹及其他魚貝料理。","位於札幌場外市場北側，マルサン三上商店二樓設有「まるさん亭」。食堂通常營業至 15:00，點蟹需在 14:00 前到達。購買前可先確認蟹種、重量、價格及料理費。\n店家可以幫忙剪殼，方便食用。"],
  "札幌場外市場":["時間夠再去：海鮮丼與螃蟹的市場街。","場外市場聚集鮮魚販售、海產加工品、農產品及餐飲店，可依當日供應比較螃蟹與魚貝，也能吃海鮮丼或烤魚。許多店家從早晨開始營業，建議安排上午行程。\n約 60 家店，一早來吃海鮮丼最划算。"],
  "洞爺湖溫泉 足湯・手湯":["散布在溫泉街的免費手湯與足湯。","在洞爺湖溫泉街散步時，可以利用對外開放的手湯、足湯短暫休息。各處設施的開放狀況不一，冬季請確認是否仍可使用，泡足湯時也可準備一條小毛巾。\n長輩走累了可以坐下來休息。"],
  "花窗玻璃美術館（舊高橋倉庫）":["由歷史倉庫改建的彩繪玻璃美術館，展示英國教堂窗飾。","位在小樽藝術村的舊荒田商會、舊高橋倉庫，館藏包含 19 世紀後半至 20 世紀初期製作、曾裝設於英國教堂的彩繪玻璃。冬天可以安排一段室內參觀時間，欣賞玻璃在光線下的色彩與細節。\n小樽藝術村有多館套票，想多看幾館的話買套票較划算。"],
};
days.forEach(d=>[...d.spots,...(d.moreSpots||[])].forEach(sp=>{const v=sp&&INTRO119[sp.name];if(!v)return;[sp.desc,sp.fullDesc].forEach(o=>{if(o)OLD_BUILTIN_TEXTS.add(o.trim());});sp.desc=v[0];sp.fullDesc=v[1];}));
/* 每日交通速查（有時間的段落先填入，其餘可在「🚉 交通」自行新增） */
const transportPlans = [
  {summary:'CI130 抵達新千歲，機場逛逛後 16:30 前往支笏湖。', alert:'入境與領行李時間不一定，16:30 出發前先確認集合地點。', routes:[
    {from:'桃園 TPE',to:'新千歲 CTS',mode:'✈️ 中華航空 CI130',time:'08:35 → 13:20',note:'國際線航廈抵達'},
    {from:'新千歲機場',to:'水之謌 MIZU NO UTA',mode:'🚐 水之謌免費接駁',time:'16:30 → 約 17:20',note:'約 50 分；完全預約制，3 天前 19:00 前要訂（0123-25-2212），座位有限'}]},
  null,
  {summary:'中午離開支笏湖，千歲站轉 JR 到札幌。', alert:'雪天 JR 偶有延誤，抵達札幌後再安排北海道廳。', routes:[
    {from:'支笏湖',to:'JR 千歲站',mode:'🚐 水之謌免費接駁（或 🚌 中央巴士支笏湖線）',time:'約 40–50 分',note:'飯店接駁也有送到 JR 千歲站，免費、要預約（和 2/4 一起訂）；巴士每人 ¥1,140，時刻看中央巴士冬季時刻表'},
    {from:'JR 千歲站',to:'JR 札幌站',mode:'🚆 JR 千歲線',time:'約 30–40 分',note:'可搭快速 Airport'},
    {from:'JR 札幌站',to:'北海道廳舊本廳舍',mode:'🚶 步行',time:'約 8 分',note:''}]},
  {summary:'搭湖の栖接駁車去洞爺湖（13:00 大通出發）；當晚 20:30 溫泉花火。', alert:'接駁車免費但完全預約制：訂房後打 0142-82-4121（9:00–18:00）報住宿日、姓名、訂房編號，訂房網站備註欄寫了不算。12:45 集合，與本館洞爺 Sun Palace 共用車。接駁停駛（中山峠大雪封路）時改搭 JR＋巴士。', routes:[
    {from:'日航札幌',to:'カナモトホール（大通西 1 丁目）',mode:'🚕 計程車',time:'約 10 分',note:'帶大行李最方便；也可搭地下鐵南北線 札幌 → 大通 1 站'},
    {from:'カナモトホール前',to:'湖の栖',mode:'🚌 湖の栖接駁車（免費）',time:'13:00 → 約 15:30',note:'12:45 集合；經中山峠，約 2.5 小時；中途休息約 15 分，可以買名物炸馬鈴薯「あげいも」（1 串 3 顆約 ¥450）。時間以飯店確認為準'}]},
  null,
  {summary:'在飯店待到退房、逛溫泉街；12:40 在湖の栖旁的「東町」站搭道南巴士「札幌洞爺湖線」，15:30 直達札幌站前，傍晚去白色戀人公園。', alert:'完全預約制：電話 洞爺營業所 0142-75-2351 或 札幌營業所 011-865-5511（9:00–17:00），或道南巴士網站（24 小時）；乘車日前 1 個月起可訂，訂位時說上車站「東町」，也可以請湖の栖櫃台幫忙。大人 ¥3,700。中山峠大雪封路巴士會停：改計程車到 JR 洞爺站搭特急北斗（14:09 → 16:03、15:30 → 17:30，每人 ¥6,690）。時刻依道南巴士 2026/4/1 改正時刻表。', routes:[
    {from:'湖の栖',to:'東町巴士站',mode:'🚶 走路',time:'就在飯店附近',note:'退房後先逛溫泉街，12:15 回飯店拿行李'},
    {from:'東町',to:'札幌站前（北 2 西 3）',mode:'🚌 道南巴士 札幌洞爺湖線',time:'12:40 → 15:30',note:'大行李放車底，經中山峠，也停すすきの（15:20）。其他班次：東町 9:40、17:00'},
    {from:'札幌站前',to:'日航札幌',mode:'🚕 計程車（或 🚶 走路約 8 分）',time:'約 5 分',note:'帶大行李建議計程車；也可以走札幌站地下通道'},
    {from:'日航札幌',to:'白色戀人公園',mode:'🚕 計程車（或 🚇 地下鐵到宮の沢站）',time:'約 20–30 分',note:'付費區 16:30 最後入場，搭計程車比較來得及；回程可搭地下鐵東西線到大通轉車'}]},
  {summary:'早上去二條市場吃海鮮丼（想改去場外市場也可以，二選一），中午逛大丸，下午 JR 到錢函，再搭住宿接駁車。', alert:'錢函站接駁車 14:20 開，不要錯過；有行李時可先把行李寄在札幌站飯店或用置物櫃。', routes:[
    {from:'日航札幌',to:'二條市場',mode:'🚕 計程車（或走地下街）',time:'約 10 分（走路約 25 分）',note:'走地下從大通站 34 號出口出來；10:30 前往回走，趕 11:00 退房'},
    {from:'札幌站',to:'場外市場（二選一）',mode:'🚇 地下鐵東西線',time:'約 15 分＋步行 7 分',note:'二十四軒站；也可搭計程車'},
    {from:'JR 札幌站',to:'JR 錢函站',mode:'🚆 JR 函館本線',time:'約 25–30 分',note:'往小樽方向'},
    {from:'錢函站',to:'山鄉春 Villa -SHUN',mode:'🚐 住宿接駁',time:'14:20',note:'13:30 從札幌站搭 JR，趕得上'}]},
  {summary:'住宿接駁到錢函站，JR 往小樽，先到 OMO5 寄行李。', alert:'小樽坡道與人行道容易結冰，帶行李走路要小心。', routes:[
    {from:'山鄉春 Villa -SHUN',to:'錢函站',mode:'🚐 住宿接駁',time:'待確認',note:''},
    {from:'JR 錢函站',to:'JR 小樽站',mode:'🚆 JR 函館本線',time:'約 20–25 分',note:'坐面向小樽的右側可以看海；到 OMO5 走路約 9 分；雷除志ん古改到 2/12 早上去'}]},
  null,
  {summary:'小樽回札幌，圓山一帶走地下鐵東西線；藻岩山搭市電轉接駁。', alert:'藻岩山夜景很冷，強風時纜車可能停駛。', routes:[
    {from:'小樽',to:'札幌',mode:'🚆 JR 函館本線',time:'約 35–50 分',note:'快速 Airport 也會停靠小樽'},
    {from:'札幌／大通',to:'圓山公園',mode:'🚇 地下鐵東西線',time:'約 5–10 分',note:'圓山公園站'}]},
  {summary:'早上搭計程車去莫埃來沼公園（9:00 開門），最晚 11:30 搭 JR 去新千歲機場搭 CI131。', alert:'14:40 起飛，建議 12:30 前抵達機場；大雪日提早出發，莫埃來沼公園可以放棄。', routes:[
    {from:'日航札幌',to:'莫埃來沼公園',mode:'🚕 計程車（來回都先約好）',time:'約 30–40 分',note:'08:25 出發，10:05 回程；時間是估計，下雪會更久。到玻璃金字塔下車'},
    {from:'JR 札幌站',to:'新千歲機場',mode:'🚆 JR 快速 Airport',time:'約 11:30 → 約 12:10',note:'約 40 分；大雪時 JR 可能延誤，提早一班'},
    {from:'新千歲 CTS',to:'桃園 TPE',mode:'✈️ 中華航空 CI131',time:'14:40 → 18:15',note:'國際線航廈'}]}
];
const transportGeneralTips = ['準備 Kitaca 或 Suica 等 IC 卡','冬季 JR 與巴士可能因大雪停駛，重要移動日預留緩衝'];


/* ============ 筆記/照片/自訂景點系統 (LocalStorage 永久保存) ============ */

/* 共用安全寫入函式：localStorage 容量有限（通常僅 5-10MB／裝置），
   照片存多了可能會寫入失敗。統一在這裡攔截錯誤並提示使用者，
   而不是讓資料默默遺失、卻讓使用者誤以為「上傳照片沒反應」。 */
const staleLocal=new Map(); /* 沒寫進這台裝置的欄位：同步成功後要換掉舊內容，免得下次用舊的蓋回雲端 */
/* 空間滿：頂端出現提示與「整理空間」按鈕，一次就好 */
function storageFull(){
  if(document.getElementById('storageBanner')||!document.querySelector('.app'))return;
  const el=document.createElement('div');el.id='storageBanner';el.className='relogin-banner';
  el.innerHTML='<span>這台裝置的瀏覽器空間滿了（所有旅遊網站共用約 5MB）。整理一下就好，不會刪掉資料。</span><button type="button">整理空間</button>';
  el.querySelector('button').onclick=openStoragePanel;
  document.querySelector('.app').prepend(el);
}
function safeSetItem(key, valueObj){
  let localOk = true;
  try {
    localStorage.setItem(key, JSON.stringify(valueObj));staleLocal.delete(key);
  } catch(e) {
    localOk = false;staleLocal.set(key,valueObj);storageFull();
    console.error('localStorage 寫入失敗：', key, e);
  }
  // 若已啟用家人共享同步，改把資料推上雲端；雲端會自動用它自己的（容量大很多的）
  // 離線快取保存，所以就算這台裝置的 localStorage 滿了也不代表資料真的保不住。
  valueObj=normalizeSyncValue(key,valueObj);
  if (!cloudSync.applyingRemote) scheduleCloudPush(key, valueObj);
  if (!localOk && !cloudSync.enabled) {
    /* 剛打開網站、使用者還沒動手時不跳警告，頂端的「整理空間」提示就夠了 */
    if(document.body.classList.contains('family-locked')||(navigator.userActivity&&!navigator.userActivity.hasBeenActive))return false;
    alert('⚠️ 這台裝置瀏覽器的儲存空間已滿，剛才的變更還沒存好。\n\n請按畫面上方的「整理空間」，整理好會自動補存。');
    return false;
  }
  return true;
}

/* 單層誤刪復原：五秒內可撤銷最近一次刪除。 */
let undoTimer=null;
function offerUndo(message,restore){
  const toast=document.getElementById('undoToast'),text=document.getElementById('undoToastText'),btn=document.getElementById('undoToastButton');
  if(!toast||!text||!btn)return;
  clearTimeout(undoTimer);text.textContent=message;toast.hidden=false;
  /* 沒有東西可以復原的「提示訊息」不顯示復原鈕；可復原的給 8 秒，長輩來得及按 */
  btn.hidden=typeof restore!=='function';
  btn.onclick=()=>{clearTimeout(undoTimer);toast.hidden=true;if(typeof restore==='function')restore();};
  undoTimer=setTimeout(()=>{toast.hidden=true;},typeof restore==='function'?8000:3500);
}
function showToast(message){offerUndo(message,null);}
function escHtml(v){return String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}

const NOTE_DRAFT_KEY='hokkaido_note_drafts_v1';
function readNoteDrafts(){try{return JSON.parse(localStorage.getItem(NOTE_DRAFT_KEY)||'{}');}catch(e){return {};}}
function saveNoteDraft(key,value){const d=readNoteDrafts();if(value)d[key]=value;else delete d[key];try{localStorage.setItem(NOTE_DRAFT_KEY,JSON.stringify(d));}catch(e){}}
const openNoteEditors=new Set();

let notesStore = JSON.parse(localStorage.getItem('hokkaido_notes')) || {};
/* 相容舊版資料：以前每個景點只能存一則筆記（字串），現在改成可以新增多筆 */
Object.keys(notesStore).forEach(k=>{
  if (typeof notesStore[k] === 'string') {
    notesStore[k] = notesStore[k].trim() ? [notesStore[k].trim()] : [];
  }
});
function persistNotes(){ safeSetItem('hokkaido_notes', notesStore); }

/* 內建「評論與資訊」也可由使用者修改或刪除。undefined=沿用預設、null=隱藏、字串=自訂版本。 */
let infoOverrideStore = JSON.parse(localStorage.getItem('hokkaido_info_overrides') || '{}');
function persistInfoOverrides(){ safeSetItem('hokkaido_info_overrides', infoOverrideStore); }
function currentBuiltInInfo(key, fallback){
  return Object.prototype.hasOwnProperty.call(infoOverrideStore,key) ? infoOverrideStore[key] : fallback;
}
/* 內建「營業／開放時間」與「重要提點／門票」也可由使用者編輯或清空。
   undefined=沿用預設、null=清空（隱藏）、字串=自訂版本。 */
let fieldOverrideStore = JSON.parse(localStorage.getItem('hokkaido_field_overrides') || '{}');
function persistFieldOverrides(){ safeSetItem('hokkaido_field_overrides', fieldOverrideStore); }
function fieldOverrideKey(idx, field){ return idx + '::' + field; }
function currentFieldValue(idx, field, fallback){
  const k = fieldOverrideKey(idx, field);
  return Object.prototype.hasOwnProperty.call(fieldOverrideStore, k) ? fieldOverrideStore[k] : (fallback || null);
}
/* 原始預設文字改存在記憶體登記表，不再塞進 onclick 的 HTML 屬性字串裡——
   如果原文含有雙引號，直接內嵌會把 onclick="..." 屬性截斷，導致按鈕失效。 */
window._spotFieldOriginals = window._spotFieldOriginals || {};
function editSpotField(event, idx, field, label){
  if(event)event.stopPropagation();
  if(field==='mapQuery'){openNavFixModal(idx);return;}
  const k = fieldOverrideKey(idx, field);
  const fallback = (window._spotFieldOriginals[idx] || {})[field] || null;
  let current = currentFieldValue(idx, field, fallback);
  if(field==='mapQuery' && current==null) current = currentFieldValue(idx,'name',(window._spotFieldOriginals[idx]||{}).name) || '';
  const next = prompt('編輯' + label, current == null ? '' : current);
  if(next === null) return;
  const value = next.trim();
  fieldOverrideStore[k] = value || null;
  persistFieldOverrides();
  safeRenderDayContent();
  setTimeout(() => document.getElementById('spot-card-' + idx)?.classList.add('open'), 50);
}
function clearSpotField(event, idx, field){
  event.stopPropagation();
  if(!confirm('要清空這筆資訊嗎？')) return;
  fieldOverrideStore[fieldOverrideKey(idx, field)] = null;
  persistFieldOverrides();
  safeRenderDayContent();
  setTimeout(() => document.getElementById('spot-card-' + idx)?.classList.add('open'), 50);
}

/* ============ 統一編輯視窗：名稱／簡介／營業時間／提點／評論／導航地點 ============ */
let _spotEditModalIdx = null;
function openSpotEditModal(event, idx){
  if(event) event.stopPropagation();
  _spotEditModalIdx = idx;
  const orig = window._spotFieldOriginals[idx] || {};
  const infoOrig = window._spotCustomInfoOriginals[idx] || null;
  document.getElementById('editSpotName').value = currentFieldValue(idx, 'name', orig.name) || '';
  document.getElementById('editSpotDesc').value = currentFieldValue(idx, 'desc', orig.desc) || '';
  document.getElementById('editSpotFullDesc').value = currentFieldValue(idx, 'fullDesc', orig.fullDesc) || '';
  document.getElementById('editSpotHours').value = currentFieldValue(idx, 'hours', orig.hours) || '';
  document.getElementById('editSpotDur').value = currentFieldValue(idx, 'dur', orig.dur) || '';
  document.getElementById('hotelAmenityFields').style.display = orig.cat === 'hotel' ? 'block' : 'none';
  {const e=document.getElementById('editAmen_breakfast');(e.closest('label')||e.parentElement).style.display=isOmoStay(idx)?'none':'';}   /* OMO5 的早餐分兩天，用卡片上的按鈕改 */
  HOTEL_AMENITIES.forEach(a => { document.getElementById('editAmen_'+a.id).value = currentFieldValue(idx, 'amen_'+a.id, null) || ''; });
  document.getElementById('editSpotNote').value = currentFieldValue(idx, 'note', orig.note) || '';
  document.getElementById('editSpotInfo').value = currentBuiltInInfo(idx, infoOrig) || '';
  document.getElementById('editSpotMapQuery').value = currentFieldValue(idx, 'mapQuery', null) || '';
  document.getElementById('spotEditModal').classList.add('active');
}
function closeSpotEditModal(){
  document.getElementById('spotEditModal').classList.remove('active');
  _spotEditModalIdx = null;
  flushPendingDayRender();
}
function saveSpotEditModal(){
  const idx = _spotEditModalIdx;
  if(!idx) return;
  const setField = (field, val) => {
    const v = (val || '').trim(), k = fieldOverrideKey(idx, field), base = String((window._spotFieldOriginals[idx]||{})[field] || '').trim();
    /* hk82：沒改的欄位不要存，之後網站更新文字才會跟著換 */
    if(v === base) delete fieldOverrideStore[k]; else fieldOverrideStore[k] = v || null;
  };
  setField('name', document.getElementById('editSpotName').value);
  setField('desc', document.getElementById('editSpotDesc').value);
  setField('fullDesc', document.getElementById('editSpotFullDesc').value);
  setField('hours', document.getElementById('editSpotHours').value);
  setField('dur', document.getElementById('editSpotDur').value);
  if((window._spotFieldOriginals[idx]||{}).cat === 'hotel') HOTEL_AMENITIES.forEach(a => setField('amen_'+a.id, document.getElementById('editAmen_'+a.id).value));
  setField('note', document.getElementById('editSpotNote').value);
  setField('mapQuery', document.getElementById('editSpotMapQuery').value);
  persistFieldOverrides();
  const infoVal = document.getElementById('editSpotInfo').value.trim();
  infoOverrideStore[idx] = infoVal || null;
  persistInfoOverrides();
  document.getElementById('spotEditModal').classList.remove('active');
  _spotEditModalIdx = null;
  renderDayContent();
  setTimeout(() => document.getElementById('spot-card-' + idx)?.classList.add('open'), 50);
}
function resetSpotEditModal(){
  const idx = _spotEditModalIdx;
  if(!idx) return;
  if(!confirm('確定要把這個景點的名稱、簡介、營業時間、提點、評論、導航地點全部還原成預設嗎？')) return;
  ['name','desc','fullDesc','hours','dur','note','mapQuery','resv','amen_bath','amen_laundry','amen_breakfast','amen_bf_n1','amen_bf_n2','amen_dinner','cin','cout'].forEach(f => delete fieldOverrideStore[fieldOverrideKey(idx, f)]);
  persistFieldOverrides();
  delete infoOverrideStore[idx];
  persistInfoOverrides();
  document.getElementById('spotEditModal').classList.remove('active');
  _spotEditModalIdx = null;
  renderDayContent();
  setTimeout(() => document.getElementById('spot-card-' + idx)?.classList.add('open'), 50);
}

window._spotCustomInfoOriginals = window._spotCustomInfoOriginals || {};
/* editBuiltInInfo：hk11 改成大的多行編輯視窗（見檔案後段） */
function deleteBuiltInInfo(key){
  if(!confirm('要刪除這筆預設評論與資訊嗎？'))return;
  infoOverrideStore[key]=null; persistInfoOverrides(); renderDayContent();
  setTimeout(()=>document.getElementById('spot-card-'+key)?.classList.add('open'),50);
}

function addNote(key) {
  const input = document.getElementById('note-input-'+key);
  if(!input) return;
  const text = input.value.trim();
  if(!text) return;
  if(!notesStore[key]) notesStore[key] = [];
  notesStore[key].push(text);
  saveNoteDraft(key,'');openNoteEditors.add(String(key));
  persistNotes();
  renderDayContent();
  setTimeout(()=>{
    const card = document.getElementById('spot-card-'+key); if(card) card.classList.add('open');
    const editArea = document.getElementById('edit-note-'+key); if(editArea) editArea.style.display = 'block';
    const toggleBtn = document.getElementById('btn-note-'+key); if(toggleBtn) toggleBtn.style.display = 'none';
  }, 50);
}
function deleteNote(key, noteIdx) {
  if(!notesStore[key]) return;
  const removed=notesStore[key].splice(noteIdx, 1)[0];
  persistNotes();
  renderDayContent();
  offerUndo('已刪除一筆評論',()=>{if(!notesStore[key])notesStore[key]=[];notesStore[key].splice(noteIdx,0,removed);persistNotes();renderDayContent();});
  setTimeout(()=>{
    const card = document.getElementById('spot-card-'+key); if(card) card.classList.add('open');
  }, 50);
}
/* editNote：hk11 改成大的多行編輯視窗（見檔案後段） */
function toggleEditNote(event, key) {
  event.stopPropagation();
  const editArea = document.getElementById('edit-note-'+key);
  const toggleBtn = document.getElementById('btn-note-'+key);
  if (editArea.style.display === 'none') {
    openNoteEditors.add(String(key));
    editArea.style.display = 'block';
    if(toggleBtn) toggleBtn.style.display = 'none';
    /* hk67：打開後捲到輸入框並放好游標（卡片很高時才不會以為沒反應） */
    setTimeout(()=>{try{editArea.scrollIntoView({block:'center',behavior:'smooth'});const ta=editArea.querySelector('textarea');if(ta)ta.focus({preventScroll:true});}catch(e){}},60);
  } else {
    openNoteEditors.delete(String(key));
    editArea.style.display = 'none';
    if(toggleBtn) toggleBtn.style.display = 'inline-block';
    flushPendingDayRender();
  }
}

/* 景點照片：改用 base64 存進 LocalStorage，重新整理／關閉頁面後仍會保留。
   上傳時會先自動壓縮（最長邊 1600px、JPEG 品質 0.82），
   避免手機原圖動輒 3-8MB，很快就把裝置的 localStorage 容量塞滿導致上傳失敗。 */
let photoStore = JSON.parse(localStorage.getItem('hokkaido_photos')) || {};
function persistPhotos(){ return safeSetItem('hokkaido_photos', photoStore); }

/* 景點封面：使用者可指定某張照片（或原始配圖）作為主要亮點卡片的封面，
   而不是每次上傳新照片就自動覆蓋原本的封面 */
let coverStore = JSON.parse(localStorage.getItem('hokkaido_covers')) || {};
function persistCover(){ safeSetItem('hokkaido_covers', coverStore); }
/* (v54 已改寫) */

/* 自訂新增景點：依「天」儲存在 LocalStorage，重新整理後仍會保留 */
let customSpotsStore = JSON.parse(localStorage.getItem('hokkaido_custom_spots')) || {};
let hiddenFixedSpotsStore = JSON.parse(localStorage.getItem('hokkaido_hidden_fixed_spots')) || {};
function persistHiddenFixedSpots(){ safeSetItem('hokkaido_hidden_fixed_spots', hiddenFixedSpotsStore); }
/* hk59：2/9 不去莫埃來沼了，用原本的「隱藏」功能把它藏起來（資料、照片、筆記都保留；當天「還原」可找回）。雲端同步完成後才做，避免被舊資料蓋掉；每台裝置只做一次 */
function hideRetiredOnce(flag,keys,day=5){try{if(localStorage.getItem(flag))return false;localStorage.setItem(flag,'1');
  const list=hiddenFixedSpotsStore[day]||(hiddenFixedSpotsStore[day]=[]);let ch=false;keys.forEach(k=>{if(!list.includes(k)){list.push(k);ch=true;}});if(ch)persistHiddenFixedSpots();return ch;}catch(e){return false;}}
/* hk61：遊覽船（坐過了）、火山科學館（不去了）也用隱藏的方式拿掉，資料保留 */
function hideRetiredSpotsOnce(){const a=hideRetiredOnce('hokkaido_mig_hk59_hide',['d5-m0']);const b=hideRetiredOnce('hokkaido_mig_hk61_hide',['d5-m1','d5-m2']);const c=hideRetiredOnce('hokkaido_mig_hk79_hide',['d8-m0'],8);const d=migrateRinyuSurprises();const e=migrateHk84();return a||b||c||d||e;}
function hideFixedSpot(dayIdx,key){ if(!confirm('要從這一天隱藏此項目嗎？'))return; if(!hiddenFixedSpotsStore[dayIdx])hiddenFixedSpotsStore[dayIdx]=[]; if(!hiddenFixedSpotsStore[dayIdx].includes(key))hiddenFixedSpotsStore[dayIdx].push(key); persistHiddenFixedSpots(); renderDayContent(); updateSpotCount();offerUndo('已隱藏行程項目',()=>{hiddenFixedSpotsStore[dayIdx]=(hiddenFixedSpotsStore[dayIdx]||[]).filter(k=>k!==key);persistHiddenFixedSpots();renderDayContent();updateSpotCount();}); }
function restoreFixedSpots(dayIdx){ delete hiddenFixedSpotsStore[dayIdx]; persistHiddenFixedSpots(); renderDayContent(); updateSpotCount(); }
function persistCustomSpots(){ safeSetItem('hokkaido_custom_spots', customSpotsStore); }
function getCustomSpots(dayIdx){ return customSpotsStore[dayIdx] || []; }

/* 依關鍵字與分類，自動組出一段景點簡介（離線生成，不需要網路，句型會隨機變化避免制式感） */
function generateAutoDesc(name, catKey, keywordsStr, dur){
  const c = CAT[catKey] || CAT.attraction;
  const kws = (keywordsStr||'').split(/[,，、]/).map(s=>s.trim()).filter(Boolean);
  const pick = arr => arr[Math.floor(Math.random()*arr.length)];

  const openers = {
    food: [`提到在地美食，「${name}」是您這趟旅程特別記下的一站`, `「${name}」是您收藏進口袋名單的用餐選擇`, `說到用餐，「${name}」是您這次特別想去嘗試的地方`],
    activity: [`「${name}」是您安排在行程中的一段體驗`, `「${name}」被您加進了這次的戶外／步道行程`, `這次行程中，「${name}」是您特別想安排的活動`],
    shopping: [`「${name}」是您順路想去逛逛的採購點`, `「${name}」被您列進了這趟旅程的購物清單`, `逛街採買方面，「${name}」是您特別留意到的地方`],
    attraction: [`「${name}」是您私房收藏的景點`, `「${name}」被您加進了這趟旅程的必訪名單`, `這次行程中，「${name}」是您特別想造訪的地方`],
    hotel: [`「${name}」是您這晚安排的住宿／休憩地點`, `「${name}」被您排進了這趟旅程的住宿清單`],
    transport: [`「${name}」是您這段行程安排的交通方式`, `「${name}」是您這趟旅程的交通安排之一`],
  };

  const kwSentence = kws.length
    ? (kws.length > 1
        ? `聽說這裡以「${kws.join('、')}」最受喜愛，很值得留意。`
        : `聽說這裡因「${kws[0]}」讓人印象深刻，很值得留意。`)
    : '';

  const closers = {
    food: ['實際營業時間與是否需要訂位，建議出發前再次確認。', '尖峰用餐時段可能需要稍候，建議預留一點彈性時間。', '若人氣較高，建議提早前往或先查詢是否可訂位。'],
    activity: ['出發前建議留意當天天氣與路況，並穿著合適的鞋子。', '建議依體力與時間彈性調整走訪範圍與路線。', '建議事先查詢開放時間與難易度，安排合適的時段前往。'],
    shopping: ['記得留意營業時間，也保留一點伴手禮預算。', '若剛好順路，很適合安排在移動途中稍作停留。', '建議先查一下營業時間，避免撲空。'],
    attraction: ['可依現場狀況彈性安排拍照與停留時間。', '建議留意人潮與光線，安排合適的造訪時段。', '建議事先查詢是否需要預約或有開放時間限制。'],
    hotel: ['記得提前確認入住與退房時間，以及辦理入住的方式。', '建議提前查看周邊生活機能與停車資訊。'],
    transport: ['建議提前確認實際時刻表與轉乘方式。', '建議預留緩衝時間，避免銜接過於緊湊。'],
  };

  const durSentence = dur ? `這裡建議停留${dur}左右。` : '';
  const full = `${pick(openers[catKey] || openers.attraction)}。${kwSentence}${durSentence}${pick(closers[catKey] || closers.attraction)}`;
  const short = `您親自新增的私房${c.label}${kws.length ? '，以「'+kws.join('、')+'」最受期待' : ''}。`;
  return {short, full};
}

/* 嘗試連網搜尋景點資料並生成簡介：這個功能只有在 Claude 對話介面「即時建立的 Artifact 畫布」中才能連線；
   本檔案是以可下載的靜態網頁形式提供，不論是在預覽或下載後開啟，通常都無法連上 Anthropic 伺服器，
   會自動改用上面經過強化的離線生成版本，不會中斷操作 */
async function generateAutoDescOnline(name, catKey, keywordsStr, dur){

  const c = CAT[catKey] || CAT.attraction;
  const kws = (keywordsStr||'').trim();
  const searchHint = kws ? `搜尋時請把「${name}」與關鍵字「${kws}」一起考慮，找出跟這些關鍵字最相關的資訊。` : `請直接搜尋「${name}」這個名稱找相關資訊。`;
  const prompt = `請使用網路搜尋工具，查詢北海道「${name}」這個${c.label}的公開資訊。${searchHint}找到資料後，用繁體中文寫一段約80–120字、適合放進旅遊行程App的景點簡介，語氣自然口語、不要條列式，盡量帶入搜尋到的具體特色（不要只寫「以...聞名」這類空泛說法）。${dur ? '可自然帶入建議停留時間「'+dur+'」，':''}只回傳簡介本文，不要加前言、引號或任何說明文字。若確實搜尋不到這個名稱的公開資訊，才依名稱、分類與關鍵字合理推測寫一段通用但得體的簡介。`;
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 800,
      messages: [{ role: 'user', content: prompt }],
      tools: [{ type: 'web_search_20250305', name: 'web_search' }]
    })
  });
  if(!resp.ok) throw new Error('API 回應失敗：' + resp.status);
  const data = await resp.json();
  const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
  if(!text) throw new Error('沒有取得簡介文字');
  const cut = text.slice(0, 80).search(/[。！？](?![\s\S]*[。！？])/);
  const short = text.length <= 80 ? text : cut > 10 ? text.slice(0, cut + 1) : text;   /* hk80：短簡介只在句尾截，不留半句 */
  return { short, full: text };
}

async function addCustomSpot(dayIdx){
  const nameEl = document.getElementById('newSpotName-'+dayIdx);
  const catEl = document.getElementById('newSpotCat-'+dayIdx);
  const kwEl = document.getElementById('newSpotKw-'+dayIdx);
  const durEl = document.getElementById('newSpotDur-'+dayIdx);
  const btnEl = document.getElementById('addSpotBtn-'+dayIdx);
  const statusEl = document.getElementById('addSpotStatus-'+dayIdx);
  const name = nameEl.value.trim();
  if(!name){ nameEl.focus(); return; }
  /* hk129：同一天已經有同名的卡，先問一聲，免得出現兩張 */
  const nk=sn(name).replace(/\s+/g,''),same=(customSpotsStore[dayIdx]||[]).some((x,i)=>x&&!x.deleted&&sn(currentFieldValue(`d${dayIdx}-c${i}`,'name',x.name)||x.name).replace(/\s+/g,'')===nk);
  if(same&&!confirm(`這一天已經有「${name}」了，還要再新增一張嗎？`))return;
  const catKey = catEl.value;
  const kw = kwEl.value;
  const dur = durEl.value.trim();

  if(btnEl){ btnEl.disabled = true; btnEl.textContent = '正在建立景點…'; }
  if(statusEl){ statusEl.textContent = '正在依名稱與關鍵字建立可離線使用的簡介。'; }
  const generated=generateAutoDesc(name,catKey,kw,dur);
  const {short,full}=generated,genSource='offline';

  const spot = S(name, catKey, short, { fullDesc: full, dur: dur || null, genSource });
  if(!customSpotsStore[dayIdx]) customSpotsStore[dayIdx] = [];
  customSpotsStore[dayIdx].push(spot);
  persistCustomSpots();
  nameEl.value=''; kwEl.value=''; durEl.value='';
  renderDayContent();
  updateSpotCount();
  if(btnEl){btnEl.disabled=false;btnEl.textContent='＋ 新增並自動生成簡介';}
}
function delCustomSpot(dayIdx, i){
  if(!customSpotsStore[dayIdx]) return;
  /* hk11：不再把它從清單「切掉」，只標記為已刪除。
     自訂景點的筆記、照片、評論都是用「第幾個」對應的；以前切掉後面的景點會往前補位，
     導致下一個景點接收到被刪景點的筆記照片（自己的反而不見）。標記刪除就不會錯位，也能完整復原。 */
  const cur=customSpotsStore[dayIdx][i];if(!cur||cur.deleted)return;
  customSpotsStore[dayIdx][i]={...cur,deleted:true};
  persistCustomSpots();
  renderDayContent();
  updateSpotCount();
  offerUndo('已刪除自訂景點',()=>{const a=customSpotsStore[dayIdx];if(!a||!a[i])return;const r={...a[i]};delete r.deleted;a[i]=r;persistCustomSpots();renderDayContent();updateSpotCount();});
}
function toggleEditSpot(idx){
  const el = document.getElementById('spot-edit-'+idx);
  if(el) el.style.display = (el.style.display === 'none' || !el.style.display) ? 'block' : 'none';
}
function saveSpotEdit(dayIdx, i, idx){
  if(!customSpotsStore[dayIdx] || !customSpotsStore[dayIdx][i]) return;
  const shortEl = document.getElementById('spot-edit-short-'+idx);
  const fullEl = document.getElementById('spot-edit-full-'+idx);
  const spot = customSpotsStore[dayIdx][i];
  const newShort = shortEl ? shortEl.value.trim() : '';
  const newFull = fullEl ? fullEl.value.trim() : '';
  if(newShort) spot.desc = newShort;
  if(newFull) spot.fullDesc = newFull;
  spot.genSource = 'edited';
  persistCustomSpots();
  renderDayContent();
  updateSpotCount();
}
function updateSpotCount(){
  let total = days.reduce((a,d)=>a+d.spots.filter(x=>!x.removed).length + (d.moreSpots||[]).filter(x=>!x.closed).length,0);
  Object.values(customSpotsStore).forEach(arr => total += (Array.isArray(arr)?arr.filter(x=>x&&!x.deleted).length:0));
  document.getElementById('spotCount').textContent = total;
}

/* ============ 景點排序 (LocalStorage 永久保存) ============ */
/* hk28：航班卡片放回「今日亮點」；其他交通卡片已移除（交通資訊都在「交通」分頁） */
const MAIN_CATS = ['attraction','activity','transport'];
const LIFE_CATS = ['food','shopping','hotel'];
let orderStore = JSON.parse(localStorage.getItem('hokkaido_order')) || {};
function persistOrder(){ safeSetItem('hokkaido_order', orderStore); }
function getOrderKey(dayIdx, listType){ return dayIdx + '-' + listType; }

/* (v52 已改寫) */

function applyOrder(dayIdx, listType, list){
  const okey = getOrderKey(dayIdx, listType);
  const naturalKeys = list.map(o=>o.key);
  let order = orderStore[okey];
  if(!order || !order.length) return list;
  order = order.filter(k=>naturalKeys.includes(k));
  const byKey = {}; list.forEach(o=>byKey[o.key]=o);
  const missing = naturalKeys.filter(k=>!order.includes(k)), isTop = k=>listType==='main'&&highlightRank(dayIdx,k,byKey[k].spot)>=0;
  order = missing.filter(isTop).concat(order, missing.filter(k=>!isTop(k)));
  return order.map(k=>byKey[k]).filter(Boolean);
}

function moveSpot(dayIdx, listType, key, dir){
  const natural = getNaturalList(dayIdx, listType);
  const naturalKeys = natural.map(o=>o.key);
  const okey = getOrderKey(dayIdx, listType);
  const order = applyOrder(dayIdx, listType, natural).map(o=>o.key);
  const i = order.indexOf(key);
  let j = i + dir;
  if(listType==='life'&&i>=0){const g=k=>lifeGroup((natural.find(o=>o.key===k)||{}).spot);while(order[j]!=null&&g(order[j])!==g(key))j+=dir;}   /* 只在同一段（吃／逛／住）裡換位置 */
  if(i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  orderStore[okey] = order;
  persistOrder();
  renderDayContent();
}

/* ============ 景點內「資訊與評論」區塊排序 (LocalStorage 永久保存) ============ */
let blockOrderStore = JSON.parse(localStorage.getItem('hokkaido_block_order')) || {};
function persistBlockOrder(){ safeSetItem('hokkaido_block_order', blockOrderStore); }
function moveBlock(spotKey, blockId, dir, hasBadges, hasInfo){
  const naturalIds = [];
  if(hasBadges) naturalIds.push('badges');
  if(hasInfo) naturalIds.push('info');
  naturalIds.push('note');
  let order = blockOrderStore[spotKey];
  if(!order || !order.length) order = naturalIds.slice();
  else {
    order = order.filter(id=>naturalIds.includes(id));
    naturalIds.forEach(id=>{ if(!order.includes(id)) order.push(id); });
  }
  const i = order.indexOf(blockId);
  const j = i + dir;
  if(i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  blockOrderStore[spotKey] = order;
  persistBlockOrder();
  renderDayContent();
}


let routeMapStore = JSON.parse(localStorage.getItem('hokkaido_route_maps')) || {};
function persistRouteMaps(){ safeSetItem('hokkaido_route_maps', routeMapStore); }
async function handleRouteMapUpload(e, dayIdx){
  const files = Array.from(e.target.files || []); e.target.value='';
  if(!files.length) return;
  if(!routeMapStore[dayIdx]) routeMapStore[dayIdx] = [];
  updateSyncStatus(null,'saving');
  try{
    for(const f of files){ routeMapStore[dayIdx].push(await uploadMediaFile(f,`route-maps/day-${dayIdx}`)); persistRouteMaps(); }
    renderDayContent();
  }catch(err){ persistRouteMaps(); renderDayContent(); reportUploadError(err); updateSyncStatus(err); }
}
function removeRouteMap(dayIdx, i){
  if(!routeMapStore[dayIdx]) return;
  const removed=routeMapStore[dayIdx].splice(i, 1)[0];
  persistRouteMaps();
  renderDayContent();
  offerUndo('已刪除路線圖',()=>{if(!routeMapStore[dayIdx])routeMapStore[dayIdx]=[];routeMapStore[dayIdx].splice(i,0,removed);persistRouteMaps();renderDayContent();});
}

/* 每日交通補充：可自行新增集合地點、導航位置、文字提醒及上車點／時刻表圖片。 */
let transportExtrasStore = JSON.parse(localStorage.getItem('hokkaido_transport_extras')) || {};
function transportExtrasFor(dayIdx){
  if(!transportExtrasStore[dayIdx])transportExtrasStore[dayIdx]={notes:[],images:[]};
  transportExtrasStore[dayIdx].notes=Array.isArray(transportExtrasStore[dayIdx].notes)?transportExtrasStore[dayIdx].notes:[];
  transportExtrasStore[dayIdx].images=Array.isArray(transportExtrasStore[dayIdx].images)?transportExtrasStore[dayIdx].images:[];
  return transportExtrasStore[dayIdx];
}
function persistTransportExtras(){safeSetItem('hokkaido_transport_extras',transportExtrasStore);}
function addTransportExtra(dayIdx,segmentKey='other'){
  const fieldKey=`${dayIdx}-${segmentKey}`;
  const title=document.getElementById(`transportExtraTitle-${fieldKey}`)?.value.trim();
  const detail=document.getElementById(`transportExtraDetail-${fieldKey}`)?.value.trim();
  const location=document.getElementById(`transportExtraLocation-${fieldKey}`)?.value.trim();
  if(!title){alert('請先輸入交通資訊標題');return;}
  transportExtrasFor(dayIdx).notes.push({id:stableItemId('transport',[Date.now(),title]),segmentKey,title,detail,location});
  persistTransportExtras();renderDayContent();
}
function removeTransportExtra(dayIdx,i){
  const list=transportExtrasFor(dayIdx).notes,removed=list.splice(i,1)[0];persistTransportExtras();renderDayContent();
  offerUndo('已刪除交通補充',()=>{list.splice(i,0,removed);persistTransportExtras();renderDayContent();});
}
async function handleTransportImageUpload(e,dayIdx,segmentKey='other'){
  const files=[...(e.target.files||[])];e.target.value='';if(!files.length)return;
  updateSyncStatus(null,'saving');
  try{
    const target=transportExtrasFor(dayIdx).images;
    for(const file of files)target.push({url:await uploadMediaFile(file,`transport/day-${dayIdx}`),segmentKey,title:file.name.replace(/\.[^.]+$/,'')||'交通圖片'});
    persistTransportExtras();renderDayContent();
  }catch(err){persistTransportExtras();renderDayContent();reportUploadError(err);updateSyncStatus(err);}
}
function renameTransportImage(dayIdx,i){
  const image=transportExtrasFor(dayIdx).images[i];if(!image)return;
  const next=prompt('圖片名稱（例如：札幌站 5 號月台、中央巴士站牌）',image.title||'');
  if(next===null)return;image.title=next.trim()||'交通圖片';persistTransportExtras();renderDayContent();
}
function removeTransportImage(dayIdx,i){
  const list=transportExtrasFor(dayIdx).images,removed=list.splice(i,1)[0];persistTransportExtras();renderDayContent();
  offerUndo('已移除交通圖片',()=>{list.splice(i,0,removed);persistTransportExtras();renderDayContent();});
}
function transportSegmentExtrasHTML(dayIdx,segmentKey){
  const data=transportExtrasFor(dayIdx);
  const notes=data.notes.map((n,i)=>({n,i})).filter(x=>(x.n.segmentKey||'other')===segmentKey);
  const images=data.images.map((img,i)=>({img,i})).filter(x=>(x.img.segmentKey||'other')===segmentKey);
  const noteHTML=notes.length?`<div class="transport-extra-notes">${notes.map(({n,i})=>`<article><div><strong>${escHtml(n.title)}</strong>${n.detail?`<p>${escHtml(n.detail)}</p>`:''}</div><div class="transport-extra-actions">${n.location?`<a href="${escAttr(mapsLink(n.location))}" target="_blank" rel="noopener">導航</a>`:''}<button class="edit-only" onclick="removeTransportExtra(${dayIdx},${i})">刪除</button></div></article>`).join('')}</div>`:'';
  const imageHTML=images.length?`<div class="transport-extra-gallery">${images.map(({img,i})=>`<figure><img src="${escAttr(img.url)}" alt="${escAttr(img.title||'交通圖片')}" loading="lazy" onclick="openAttachModal('${escAttr(img.url)}')"><figcaption>${escHtml(img.title||'交通圖片')}</figcaption><div class="edit-only"><button onclick="renameTransportImage(${dayIdx},${i})">改名</button><button onclick="removeTransportImage(${dayIdx},${i})">刪除</button></div></figure>`).join('')}</div>`:'';
  const fieldKey=`${dayIdx}-${segmentKey}`;
  return `<div class="transport-segment-extra">${noteHTML}${imageHTML}<details class="transport-segment-add edit-only"><summary>＋ 補充這一段</summary><div class="transport-extra-form"><input id="transportExtraTitle-${fieldKey}" placeholder="例如：札幌站 5 號月台"><textarea id="transportExtraDetail-${fieldKey}" rows="2" placeholder="班次、出口、集合時間或備註"></textarea><input id="transportExtraLocation-${fieldKey}" placeholder="導航位置（可留空）"><div class="transport-segment-buttons"><button onclick="addTransportExtra(${dayIdx},'${segmentKey}')">儲存文字</button><button class="secondary" onclick="document.getElementById('transportExtraFile-${fieldKey}').click()">上傳圖片</button></div></div></details><input id="transportExtraFile-${fieldKey}" type="file" accept="image/*" multiple hidden onchange="handleTransportImageUpload(event,${dayIdx},'${segmentKey}')"></div>`;
}
function legacyTransportExtrasHTML(dayIdx){
  const data=transportExtrasFor(dayIdx);
  if(!data.notes.some(x=>!x.segmentKey)&&!data.images.some(x=>!x.segmentKey))return '';
  return `<details class="transport-legacy"><summary>其他舊版交通補充</summary>${transportSegmentExtrasHTML(dayIdx,'other')}</details>`;
}

/* ============ RENDER: ITINERARY ============ */
const dayScroll = document.getElementById('dayScroll');
const dayContent = document.getElementById('dayContent');
let activeDay = 0;
/* =====================================================================
   hk88：網址會記住日期／分頁／捲動位置。#/2-5、#/2-5/weather、#/eat、#/map、#/tab/route…
   重新整理、上一頁、從 Google Maps 回來都停在原本的地方；網址也可以直接分享。
   ===================================================================== */
let _routing=false,_routePend=0,_routeRep=true;
const ROUTE_SUB={weather:'weather',transport:'transport',routemap:'routemap'};
function routeNow(){
  const v=(document.querySelector('.view.active')||{}).id||'view-itinerary',tab=v.replace('view-','');
  if(tab!=='itinerary')return '#/tab/'+tab;
  if(typeof activeDay==='string')return '#/'+activeDay;
  const sub=ROUTE_SUB[activeSubTabStore[activeDay]];
  return '#/'+days[activeDay].date.replace('/','-')+(sub?'/'+sub:'');
}
/* hk100：除了捲動高度，也記「螢幕最上面是哪張卡」。照片、雲端資料晚到讓頁面變長時，照卡片對位才會準 */
const ANCHOR_SEL='.gall-card[data-key],.sub-spot-card[id^="spot-card-"]';
const anchorKey=el=>el.dataset.key||el.id;
function findAnchor(k){return [...document.querySelectorAll(ANCHOR_SEL)].find(e=>anchorKey(e)===k&&e.offsetParent!==null)||null;}
function routeAnchor(){const el=[...document.querySelectorAll(ANCHOR_SEL)].find(e=>e.offsetParent!==null&&e.getBoundingClientRect().bottom>140);
  if(!el)return null;const t=Math.round(el.getBoundingClientRect().top);return t<innerHeight?{k:anchorKey(el),d:t}:null;}
let _restoring=false;
function routeSaveY(y){
  const h=location.hash;if(!/^#\//.test(h)||_restoring||document.body.classList.contains('family-locked'))return;
  const a=y>4?routeAnchor():null,st={y:Math.round(y)};if(a)st.a=a;
  try{history.replaceState(st,'',h);localStorage.setItem('hokkaido_last_place',JSON.stringify({h,...st,at:Date.now()}));}catch(e){}
}
/* 換頁前先記下目前捲到哪裡；同一次操作裡的多個動作合併成一筆瀏覽紀錄 */
function routeTouch(replace){
  if(_routing||!window._routeReady)return;
  if(!_routePend){routeSaveY(window.scrollY);_routePend=1;_routeRep=true;Promise.resolve().then(()=>{
    _routePend=0;const h=routeNow();if(h===location.hash)return;
    try{history[_routeRep?'replaceState':'pushState']({y:0},'',h);}catch(e){}
  });}
  if(!replace)_routeRep=false;
}
function routeApply(hash){
  const m=String(hash||'').match(/^#\/(tab\/)?([a-z0-9-]+)(?:\/([a-z]+))?$/);if(!m)return false;
  _routing=true;
  try{
    if(m[1]){if(!document.getElementById('view-'+m[2]))return false;setTab(m[2]);return true;}
    if(['eat','shop','map'].includes(m[2])){setTab('itinerary');setActiveDay(m[2]);return true;}
    const i=days.findIndex(d=>d.date.replace('/','-')===m[2]);if(i<0)return false;
    const sub=(Object.entries(ROUTE_SUB).find(([,v])=>v===m[3])||['main'])[0];
    setTab('itinerary');setActiveDay(i);switchSubTab(i,sub);return true;
  }finally{_routing=false;}
}
/* 內容（照片、雲端資料）還在長高時先等一下再捲；使用者自己動了就停手 */
let _restoreId=0;
function routeRestoreY(y,a){
  const id=++_restoreId,t0=Date.now(),at=location.hash;y=Number(y)||0;let ready=0;_restoring=true;
  const evs=['wheel','touchstart','keydown','pointerdown'];
  const end=()=>{evs.forEach(n=>window.removeEventListener(n,stop));if(id===_restoreId){_restoreId++;_restoring=false;}};
  /* 還在登入畫面時的點擊、打字不算「使用者自己動了」 */
  function stop(){if(!document.body.classList.contains('family-locked'))end();}
  evs.forEach(n=>window.addEventListener(n,stop,{passive:true}));
  (function go(){
    if(id===_restoreId&&location.hash!==at)end();
    if(id!==_restoreId){evs.forEach(n=>window.removeEventListener(n,stop));return;}
    const now=Date.now(),locked=document.body.classList.contains('family-locked'),wait=locked||(typeof cloudSync!=='undefined'&&cloudSync.enabled&&!cloudSync.ready&&!cloudSync.lastError);
    const el=a&&a.k&&y>4?findAnchor(a.k):null,to=el?Math.max(0,Math.round(el.getBoundingClientRect().top+window.scrollY-a.d)):y;
    if(Math.abs(window.scrollY-to)>2)window.scrollTo({top:to,behavior:'instant'});
    if(wait)ready=0;else if(!ready)ready=now;
    const off=Math.abs(window.scrollY-to)>2;
    if((wait&&now-t0<120000)||now-ready<(el?12000:off?6000:1500))setTimeout(go,wait?250:120);else end();
  })();
}
function routeInit(){
  try{history.scrollRestoration='manual';}catch(e){}
  let h=location.hash,y=(history.state&&history.state.y)||0,a=(history.state&&history.state.a)||null,ok=false;
  /* 直接開在地圖或吃逛頁：底部「行程」要回到上次看的那天 */
  const ld=Number(localStorage.getItem('hokkaido_last_day'));let keepDay=null;
  /* 手機把 App 關掉又重開（例如去看 Google Maps 太久）：30 分鐘內回到剛才的地方 */
  try{const l=JSON.parse(localStorage.getItem('hokkaido_last_place')),nav=(performance.getEntriesByType('navigation')[0]||{}).type;
    if(l&&Date.now()-l.at<30*60000&&(!h||(h===l.h&&nav!=='navigate'))){h=l.h;y=l.y;a=l.a||null;}}catch(e){}
  if(/^#\/(map|eat|shop)$/.test(h)&&localStorage.getItem('hokkaido_last_day')!==null&&days[ld]){keepDay=ld;if(typeof mapUI!=='undefined')mapUI.wantDay=ld;}
  if(/^#\//.test(h))ok=routeApply(h);
  if(ok&&keepDay!=null)lastNumericDay=keepDay;
  if(!location.hash||/^#\//.test(location.hash)){try{history.replaceState(ok?{y,a}:{y:0},'',routeNow());}catch(e){}}
  window._routeReady=true;
  if(ok&&y)routeRestoreY(y,a);
  let t=0;window.addEventListener('scroll',()=>{clearTimeout(t);t=setTimeout(()=>{if(!document.body.classList.contains('family-locked'))routeSaveY(window.scrollY);},400);},{passive:true});
  window.addEventListener('pagehide',()=>routeSaveY(window.scrollY));
  window.addEventListener('popstate',e=>{
    /* 正在看詳情、大圖或小視窗：上一頁先把它關掉 */
    const att=document.getElementById('attachModal'),open=(att&&att.classList.contains('active')&&closeAttachModal)||(document.getElementById('spotDetailSheet')&&closeSpotDetail)||(document.getElementById('formModal')&&(()=>closeFormModal()))||(document.getElementById('gallSheet')&&closeGallFilter)||(document.getElementById('pickSheet')&&closePick);
    if(open&&_routeAt){open();try{history.pushState({y:Math.round(window.scrollY)},'',_routeAt);}catch(_){}return;}
    if(!/^#\//.test(location.hash))return;
    if(routeApply(location.hash))routeRestoreY((e.state&&e.state.y)||0,e.state&&e.state.a);
  });
}
let _routeAt='';
setInterval(()=>{if(window._routeReady&&!_routePend)_routeAt=routeNow();},500);
/* 底部「行程」：不管在看天氣、交通或吃逛，都切回那天的行程內容 */
function navItinerary(){
  const on=document.getElementById('view-itinerary').classList.contains('active');
  const plain=typeof activeDay==='number'&&!ROUTE_SUB[activeSubTabStore[activeDay]];
  setTab('itinerary',{keepScroll:true});
  if(typeof activeDay!=='number'){activeDay=lastNumericDay;renderDayChips();activeSubTabStore[activeDay]='main';renderDayContent();centerDayChip();}
  else if(!plain)switchSubTab(activeDay,'main');
  window.scrollTo({top:0,behavior:on&&plain?'smooth':'auto'});
}
/* 上方在看當日天氣／交通／路線圖／逛吃時，底部「行程」改成外框，表示在它底下的分頁 */
function syncNavState(){
  const sub=typeof activeDay!=='number'||['weather','transport','routemap'].includes(activeSubTabStore[activeDay]);
  document.querySelector('.nav-btn[data-nav-tab="itinerary"]')?.classList.toggle('in-sub',sub);
  pmSync();
}
function centerDayChip(){
  const go=()=>{const c=dayScroll.querySelector('.day-chip.active');if(c&&dayScroll.clientWidth)dayScroll.scrollLeft+=c.getBoundingClientRect().left+c.offsetWidth/2-dayScroll.getBoundingClientRect().left-dayScroll.clientWidth/2;};
  go();requestAnimationFrame(go);
}

const FALLBACK_IMAGE='data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#CDDBF3"/><stop offset="1" stop-color="#ABC2EC"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><path d="M0 520 L260 330 L430 450 L640 260 L900 480 L1200 360 V700 H0Z" fill="#7DA1DE" opacity=".55"/><path d="M0 600 Q300 520 600 590 T1200 580 V700 H0Z" fill="#F7F3EA"/><text x="600" y="315" text-anchor="middle" font-size="58" font-family="sans-serif" fill="#27478C">北海道冬旅</text><text x="600" y="380" text-anchor="middle" font-size="26" font-family="sans-serif" fill="#27478C">圖片暫時無法載入</text></svg>`);
const OLD_CLOUD_IMG='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="100%" height="100%" fill="#E8EEF8"/><text x="400" y="225" text-anchor="middle" font-size="44" font-family="sans-serif" fill="#334986">☁️ 照片在舊雲端</text><text x="400" y="295" text-anchor="middle" font-size="30" font-family="sans-serif" fill="#5B6B8F">舊雲端暫停中，恢復後會自動搬過來</text></svg>');
function imageErrorFallback(img){if(!img||img.dataset.fallbackApplied||img.classList.contains('leaflet-tile'))return;if(img.id==='handDrawnMapImg'&&!img.dataset.retry)return;img.dataset.fallbackApplied='1';
  /* hk73：舊雲端（額度用完暫停）的照片：顯示說明，不是壞掉；照片紀錄都還在 */
  const src=img.getAttribute('src')||'';img.src=/ieiiqpscadmgyaupnbsn\.supabase\.co/.test(src)?OLD_CLOUD_IMG:FALLBACK_IMAGE;}
/* hk126：分店全名、完整地址、時間、出口的總表。卡片、導航、地下出口都讀這份；前面的優先。
   h＝家人指定的時間（h 有值才會換掉家人裝置裡存的舊時間，做一次） */
const SHOP_FACTS=[
  {re:/baristart/i,n:'BARISTART COFFEE',a:'札幌市中央区南3条西5丁目14 三条美松ビル 2F',h:'10:00–18:00'},
  {re:/白い恋人|白色戀人/,n:'白い恋人パーク',a:'札幌市西区宮の沢2条2丁目11-36',h:'10:00–19:00（冬季點燈期，付費區最後入場 16:30）',x:'宮の沢站 5 號出口・地面 7 分'},
  {re:/(AEON|イオン|永旺).*(發寒|発寒)/i,n:'イオンモール札幌発寒',a:'札幌市西区発寒8条12丁目1-1',h:'專門店 10:00–21:00；1 樓餐廳 11:00–21:00；食品超市 8:00–23:00',x:'JR 發寒站・地面 4 分',xs:'或地下鐵宮の沢站 1 號出口 10 分'},
  {re:/^(さっぽろ|札幌)?\s*東急(百貨店?)?$/,n:'さっぽろ東急百貨店',a:'札幌市中央区北4条西2丁目1',h:'10:00–20:00；10 樓餐廳 11:00–22:00',x:'札幌站・地下直達'},
  {re:/^(札幌)?\s*(アピア|APIA)\s*(地下街)?$/i,n:'札幌アピア',a:'札幌市中央区北5条西4丁目',h:'購物 10:00–20:00；餐廳 11:00–21:30',x:'札幌站・地下直達',xs:'札幌站南口的地下街'},
  {re:/^(札幌)?\s*三越$/,n:'札幌三越',a:'札幌市中央区南1条西3丁目8',h:'10:00–19:00',x:'大通站 12 號出口・地下直達'},
  {re:/^(札幌)?\s*(PARCO|パルコ)$/i,n:'札幌PARCO',a:'札幌市中央区南1条西3丁目3',h:'10:00–20:00；8 樓餐廳另計',x:'ポールタウン PARCO 前（無編號）・地下直達'},
  {re:/^(大通|ODORI)?\s*(ビッセ|BISSE)$/i,n:'大通ビッセ（ODORI BISSE）',a:'札幌市中央区大通西3丁目7 北洋大通センター',h:'商店 10:00–20:00；餐廳各店不同',x:'チ・カ・ホ 13 號出口・地下直達'},
  {re:/^(オーロラタウン|Aurora ?Town)/i,n:'さっぽろ地下街オーロラタウン',a:'札幌市中央区大通西1～3丁目 地下',x:'大通站・地下直達',xs:'大通站往電視塔方向'},
  {re:/^(ポールタウン|Pole ?Town)/i,n:'さっぽろ地下街ポールタウン',a:'札幌市中央区南1条～南4条 西3・4丁目 地下',x:'大通站・地下直達',xs:'大通站往薄野方向'},
  {re:/(KINOTOYA|きのとや).*(BAKE|ポール|Pole)/i,n:'KINOTOYA BAKE ポールタウン店',a:'札幌市中央区南2条西3丁目 さっぽろ地下街ポールタウン内',h:'10:00–21:00',x:'ポールタウン 狸小路側・地下直達',xs:'店就在地下街裡'},
  {re:/カレー ?KING|CURRY KING/i,n:'SOUP CURRY KING セントラル店',a:'札幌市中央区南2条西3丁目13-4 カタオカビル B1F',h:'平日 午 11:30–15:30、晚 17:30–21:30；週六、週日、假日 11:30–21:30'},
  {re:/シハチ.*北24/,n:'シハチ鮮魚店 北24条本店',a:'札幌市北区北24条西2丁目1-13',h:'週一、週二、週四、週日 11:00–22:00；週五、週六 11:00–23:00；週三公休'},
  {re:/シハチ.*COMICHI/i,n:'シハチ鮮魚店 狸COMICHI店',a:'札幌市中央区南2条西2丁目5 狸COMICHI'},
  {re:/M[ÓO]NT.*J[ÉE]LI|モン・?ジェリ/i,n:'モン・ジェリ 中島店',a:'札幌市中央区南9条西4丁目1-1',h:'週一、週二、週五 11:00–21:00；週六、週日 12:00–21:00；週三、週四公休'},
  {re:/諏訪神社/,n:'札幌諏訪神社',a:'札幌市東区北12条東1丁目1-10',h:'社務所 9:00–17:00',x:'北13条東站 2 號出口・地面 3 分'},
  {re:/^(札幌)?\s*二[條条]市場$/,n:'札幌二条市場',a:'札幌市中央区南3条東1丁目',h:'約 7:00–18:00；各店不同，無固定公休'},
  {re:/かに家/,n:'札幌かに家 本店',a:'札幌市中央区南4条西2丁目11'},
  {re:/味[覺覚]園.*北口/,n:'味覚園 札幌駅北口店',a:'札幌市北区北9条西4丁目',x:'札幌站北口・地面 3 分'},
  {re:/味[覺覚]園.*南3/,n:'個室焼肉 味覚園 南3条店',a:'札幌市中央区南3条西3丁目6 深井ビル 1F'},
  {re:/Soul ?Store/i,n:'SOUP CURRY SOUL STORE',a:'札幌市中央区南3条西7丁目3-2 F-DRESS7 BLD 2F'},
  {re:/La Giostra/i,n:'GELATERIA La Giostra',a:'札幌市中央区南3条西7丁目6-4'},
  {re:/檍.*大通|大通.*檍/,n:'とんかつ檍 札幌大通店',a:'札幌市中央区南1条西5丁目5',x:'大通站 1 號出口・地面 2 分'},
  {re:/檍/,n:'とんかつ檍 札幌すすきの店',a:'札幌市中央区南3条西2丁目7-1'},
  {re:/GARAKU.*sitatte|sitatte.*GARAKU/i,n:'スープカレーGARAKU sitatte sapporo店',a:'札幌市中央区北2条西3丁目1-20 sitatte sapporo B1F'},
  {re:/GARAKU.*本店/i,n:'スープカレーGARAKU 札幌本店',a:'札幌市中央区南3条東2丁目6-1 プレサント南3東2 B1F'},
  {re:/奥芝商店.*駅前/,n:'スープカレー奥芝商店 駅前創成寺',a:'札幌市中央区北4条西1丁目1 ホクレンビル B1F'},
  {re:/奥芝商店.*実家/,n:'スープカリー奥芝商店 実家',a:'札幌市中央区南1条西5丁目16 プレジデント松井ビル100'},
  {re:/世[壱壹一]屋.*小樽|小樽.*世[壱壹一]屋/,n:'うに専門店 世壱屋 小樽運河店',a:'小樽市堺町5-1 道通ビル 1F'},
  {re:/世[壱壹一]屋.*(札幌|南[二2])/,n:'うに専門店 世壱屋 札幌南二条店',a:'札幌市中央区南2条東1丁目1-5'},
  /* hk138 */
  {re:/なごやか亭.*[発發]寒店/,n:'鮨処 なごやか亭 発寒店',a:'札幌市西区発寒6条9丁目17-10',x:'宮の沢站 1 號出口・地面 3 分'},
  {re:/^(牛しゃぶ.*禅|禅 ?Zen)/i,n:'牛しゃぶ・すき焼専門店 禅',a:'札幌市中央区南2条西1丁目 山口中央ビル B1F'},
  {re:/BAAL/i,n:"CAFE' BAAL",a:'小樽市稲穂3丁目8-10',x:'JR 小樽站・地面 3–5 分'},
  {re:/北大.*(Marche|マルシェ)/i,n:'北大マルシェ Café&Labo',a:'札幌市北区北9条西5丁目 北海道大学百年記念会館 1F',x:'札幌站北口・地面約 10 分'},
  {re:/円山教授.*北円山/,n:'カレー専門店 円山教授。北円山店',a:'札幌市中央区北6条西26丁目5-12',x:'西28丁目站 1 號出口・地面 3 分'},
  {re:/円山ぱんけーき|円山 ?Pancake/i,n:'円山ぱんけーき',a:'札幌市中央区南4条西18丁目2-19 ブリランテ南円山 1F',x:'西18丁目站・地面 7–8 分'},
  {re:/ローランサン|Marie ?Laurencin/i,n:'マリーローランサン喫茶店',a:'小樽市稲穂3丁目9-1 サンビルスクエア 1F',x:'JR 小樽站・地面 2–3 分'},
  {re:/(どんぐり|Donguri).*大通/i,n:'どんぐり 大通店',a:'札幌市中央区大通西1丁目13 ル・トロワ 1F'},
  {re:/^(札幌|さっぽろ)地下街$/,n:'さっぽろ地下街',a:'札幌市中央区大通西1～3丁目、南1条～南4条 西3・4丁目 地下',x:'大通站・地下直達'},
  {re:/^22 ?[%％]/,n:'22%MARKET',a:'札幌市中央区大通西4丁目6-1 札幌大通西4ビル B2F'},
  /* hk145 */
  {re:/HLAHAL|ハラハル/i,n:'SoupCurry HLAHAL 洞爺湖',a:'北海道虻田郡洞爺湖町洞爺湖温泉27-34'},
  {re:/味処 ?たけだ/,n:'市場食堂 味処たけだ 小樽',a:'小樽市稲穂3丁目10-16 三角市場',x:'JR 小樽站・地面 2–3 分'},
  {re:/アンデリス/,n:'プリン専門店 アンデリス 小樽',a:'小樽市住ノ江1丁目5-1',x:'JR 南小樽站・地面 5 分'},
  {re:/北菓楼.*小樽/,n:'北菓楼 小樽本館',a:'小樽市堺町7-22',x:'JR 南小樽站・地面 6–7 分'},
  {re:/いか太郎/,n:'いか太郎本舗',a:'小樽市堺町6-4',x:'JR 南小樽站・地面 7–8 分'},
  {re:/Dani ?LeTAO|デニルタオ/i,n:'フロマージュデニッシュ デニルタオ',a:'小樽市堺町6-13',x:'JR 南小樽站・地面 5–7 分'},
  {re:/^(?!.*(空港|機場|千歳|千歲)).*(Nouvelle ?Vague|ヌーベルバーグ)/i,n:'ヌーベルバーグ ルタオ ショコラティエ 小樽本店',a:'小樽市堺町4-19',x:'JR 南小樽站・地面 10 分'},
  {re:/SIROYA/i,n:'菓子と喫茶 SIROYA',a:'札幌市中央区大通西4丁目6-1 札幌大通西4ビル B2F'},
  {re:/^AOAO/i,n:'AOAO SAPPORO',a:'札幌市中央区南2条西3丁目20 moyuk SAPPORO 4F'}
];
/* 地址只在空格處換行，門牌不會被切開 */
function factAddrHTML(f){return f.a.replace(/^(札幌市..?区|小樽市|北海道虻田郡洞爺湖町)/,'$1 ').split(' ').map(x=>`<span class="ad">${escHtml(x)}</span>`).join(' ');}
function shopFact(name){const v=String(name||'').trim();return SHOP_FACTS.find(f=>f.re.test(v))||null;}
/* 網站內建的卡片換成新時間、新說明；舊文字記下來，家人裝置裡一字不差的舊文字會跟著清掉 */
const FACT_NOTES={
  'スープカレーKING セントラル店':'只收現金，請先準備；不接受預約。電話 011-213-1230。',
  'シハチ鮮魚店 北24条本店':'地下鐵「北24条」站附近。2/10（三）公休（業者官網寫週三休）。電話 011-729-0066。',
  '二條市場':'想看海產、挑螃蟹要早點去，海產店大多傍晚前就收；晚一點只剩部分餐廳有開。',
  'AEON Mall 札幌發寒店':'從白色戀人公園過來，走路約 15 分，雪天抓 20 分；也可以搭中央巴士「西44」或「麻67」約 6–8 分（¥240），沒有接駁車。'+TAX_NOTE
};
days.forEach(d=>[...d.spots,...(d.moreSpots||[])].forEach(sp=>{
  if(!sp||sp.cat==='transport'||sp.cat==='hotel')return;const f=shopFact(sp.name),set=(k,v)=>{if(v&&sp[k]!==v){if(sp[k])OLD_BUILTIN_TEXTS.add(sp[k]);sp[k]=v;}};
  if(!f)return;set('hours',f.h);set('note',FACT_NOTES[sp.name]);
}));
/* 家人自己加的卡：時間換成這次指定的（做一次）；Baristart 的舊地址每次都檢查 */
function fixFacts126(){
  const FLAG='mig::hk126',first=!fieldOverrideStore[FLAG];let fo=false,cu=false,es=false,inf=false;
  const A='南 3 條西 5 丁目 三条美松ビル 2 樓',bt=t=>typeof t==='string'?t.replace(/店不大，在南\s*1\s*[條条]西\s*4\s*丁目，大通站附近。?/g,'店在'+A+'，狸小路旁。').replace(/\s*⚠️?\s*多數資料寫無休，但有網站寫週二休[^。]*。/g,'').replace(/\s*店曾經臨時搬遷，出發前確認地址。/g,'').replace(/南\s*1\s*[條条]西\s*4\s*(丁目)?[-0-9]*/g,A).replace(/011-215-1775/g,'011-211-1784'):t;
  const one=(key,name,item)=>{
    const f=shopFact(name);if(!f)return 0;let c=0;
    if(first&&f.h){const k=fieldOverrideKey(key,'hours');if(k in fieldOverrideStore){delete fieldOverrideStore[k];fo=true;}if(item&&item.hours!==f.h){item.hours=f.h;c=1;}}
    if(/baristart/i.test(name)){
      ['desc','fullDesc','note','mapQuery'].forEach(x=>{const k=fieldOverrideKey(key,x),v=fieldOverrideStore[k];if(typeof v==='string'&&bt(v)!==v){fieldOverrideStore[k]=bt(v);fo=true;}if(item&&bt(item[x])!==item[x]){item[x]=bt(item[x]);c=1;}});
      const v=infoOverrideStore[key];if(typeof v==='string'&&bt(v)!==v){infoOverrideStore[key]=bt(v);inf=true;}
    }
    return c;
  };
  if(first)days.forEach((d,i)=>{(d.spots||[]).forEach((sp,j)=>sp&&one(`d${i}-m${j}`,sp.name));(d.moreSpots||[]).forEach((sp,j)=>sp&&one(`d${i}-s${j}`,sp.name));});
  Object.entries(customSpotsStore||{}).forEach(([i,l])=>(Array.isArray(l)?l:[]).forEach((sp,j)=>{const k=`d${i}-c${j}`;if(sp&&!sp.deleted&&one(k,currentFieldValue(k,'name',sp.name)||sp.name,sp))cu=true;}));
  eatShopStore.forEach(c=>{const k='es:'+c.id;if(c&&one(k,currentFieldValue(k,'name',c.name)||c.name,c))es=true;});
  if(first){fieldOverrideStore[FLAG]='1';fo=true;}
  if(fo)persistFieldOverrides();if(cu)persistCustomSpots();if(es)persistEatShop();if(inf)persistInfoOverrides();
  return fo||cu||es||inf;
}
/* hk130：2027/1/1 逐家複查營業時間後的更正（以店家或設施官網為準）。前一版文字記進 OLD_BUILTIN_TEXTS，家人裝置裡存的舊字會跟著換 */
const CHECK130={
  '海膽專門店 世壱屋 札幌南二條店':{hours:'週一、週二、週三、週五、週六 9:00–16:00（L.O. 15:30）、晚 18:00–23:00（L.O. 22:00）；週四、週日 9:00–16:00（L.O. 15:30）',note:'二條市場對面（南 2 條東 1 丁目），早上 9 點就開，適合當早午餐。官網寫白天無休、晚上週四和週日休；別的網站還寫週三公休，2/10（三）想去先打 011-215-0808。'},
  'スープカレー奥芝商店 駅前創成寺':{hours:'午 11:00–15:00、晚 17:00–21:00（都是最後點餐時間）；不定休',note:'北 4 條西 1 丁目 ホクレンビル 地下 1 樓（パールタウン），官網寫晚上也有開。電話 011-207-0266。'},
  '奥芝商店 実家店':{hours:'午 11:00–15:00、晚 17:00–21:00（都是最後點餐時間）；週一公休'},
  '寿司と炉端焼 四季花まる 北口店':{hours:'週一到週四 午 11:00–15:00、晚 17:00–22:00（L.O. 21:30）；週五 午 11:00–15:00、晚 17:00–23:00（L.O. 22:30）；週六 11:00–23:00；週日／假日 11:00–21:00（L.O. 20:30）；大致無休'},
  '札幌 Stellar Place（ステラプレイス）':{hours:'商店 10:00–20:00；6 樓餐廳 11:00–23:00',note:'2026/4 起商店提早到 20:00 關，部分店家時間不同。'},
  'LeTAO 運河店':{hours:'10:00–18:00',note:'咖啡廳最後點餐 17:30；外帶區開到 22:00。冬天可能調整。'},
  '雨は、やさしく NO,2':{hours:'週二到週四 午 11:00–14:30；週五、週六 午 11:00–14:30、晚 17:30–19:30；週日／假日 11:00–15:00；週一休',note:'2/9（二）只能吃中午；2/6、2/13（六）晚上也有開。會臨時休息，去之前看店家 Instagram。札幌站步行約 10–15 分，沒有停車場。電話 011-722-5511。'},
  '北一硝子 三號館':{hours:'商店 9:00–18:00；喫茶廳 9:00–17:30（L.O. 17:00）'},
  '二條市場 DONBURI茶屋':{note:'電話 011-200-2223。有資料寫冬天改成 8:00–17:00，太早去會撲空。'}
};
const DAY_EVE130=t=>typeof t==='string'?t.replace('另一家「駅前創成寺」只開中午，想晚上吃就來這裡。','另一家「駅前創成寺」在札幌站旁，晚上也有開。').replace('有北海道牛肉漢堡排和蛋。只開中午。','有北海道牛肉漢堡排和蛋。中午、晚上都有開。'):t;
days.forEach(d=>[...d.spots,...(d.moreSpots||[])].forEach(sp=>{
  if(!sp)return;const set=(k,v)=>{if(v&&sp[k]!==v){if(sp[k])OLD_BUILTIN_TEXTS.add(String(sp[k]).trim());sp[k]=v;}};
  Object.entries(CHECK130[sp.name]||{}).forEach(([k,v])=>set(k,v));
  if(/^奥芝商店 実家店$|駅前創成寺$/.test(sp.name))['desc','fullDesc'].forEach(k=>set(k,DAY_EVE130(sp[k])));
}));
['依季節調整，出發前查官方；付費區最後入場 16:30','午 11:00–15:00、晚 16:00–23:00；無固定公休','地下鐵「北24条」站附近。公休說法不一：有的寫無固定公休，業者另一頁寫週三休；2/10（三）想去先打 011-729-0066。'].forEach(x=>OLD_BUILTIN_TEXTS.add(x));
/* 家人自己加的同一家店：時間跟上一版網站給的一字不差才換 */
const OLD130=[[/世[壱壹一]屋.*(札幌|南[二2])/,'9:00–16:00（L.O. 15:30）／18:00–23:00；週三公休','週一、週二、週三、週五、週六 9:00–16:00（L.O. 15:30）、晚 18:00–23:00（L.O. 22:00）；週四、週日 9:00–16:00（L.O. 15:30）'],[/四季花まる.*北口/,'週一到週四 午 11:00–15:00、晚 17:00–22:00（L.O. 21:30）；週五、週六 午 11:00–15:00、晚 17:00–23:00；週日／假日 午 11:00–15:30、晚 17:00–21:00（L.O. 20:30）；大致無休','週一到週四 午 11:00–15:00、晚 17:00–22:00（L.O. 21:30）；週五 午 11:00–15:00、晚 17:00–23:00（L.O. 22:30）；週六 11:00–23:00；週日／假日 11:00–21:00（L.O. 20:30）；大致無休'],[/シハチ.*北24/,'午 11:00–15:00、晚 16:00–23:00；無固定公休','週一、週二、週四、週日 11:00–22:00；週五、週六 11:00–23:00；週三公休'],[/白い恋人|白色戀人/,'依季節調整，出發前查官方；付費區最後入場 16:30','10:00–19:00（冬季點燈期，付費區最後入場 16:30）']];
function fixHours130(){
  const go=c=>{const h=c&&OLD130.find(x=>x[0].test(c.name||'')&&(c.hours||'').trim()===x[1]);if(!h)return false;c.hours=h[2];return true;};let cu=false,es=false;
  Object.values(customSpotsStore||{}).forEach(l=>(Array.isArray(l)?l:[]).forEach(c=>{if(go(c))cu=true;}));eatShopStore.forEach(c=>{if(go(c))es=true;});
  if(cu)persistCustomSpots();if(es)persistEatShop();return cu||es;
}
/* hk88：卡片名稱直接拿去搜尋會找錯或找不到的，換成店名＋分店／城市。只換導航用的搜尋詞，卡片文字不變 */
const NAV_FIX=[
  [/(TPE|桃園).*(→|->|－|~).*(CTS|新千歲)|(CTS|新千歲).*(→|->|－|~).*(TPE|桃園)/,'新千歳空港'],
  [/水[之の][謌歌].*(晚餐|夕食)/,'しこつ湖鶴雅リゾートスパ 水の謌 支笏湖温泉'],
  [/支笏湖.*散[策步]/,'支笏湖温泉 千歳市'],
  [/(薄野|すすきの).*(冰雕|會場|会場|アイスワールド)/,'すすきのアイスワールド 札幌'],
  [/洞爺湖.*花火/,'洞爺湖温泉 洞爺湖町'],
  [/山[鄉郷].*(Villa|SHUN)/i,'山郷 SANGO 小樽市春香町2-13'],
  [/^(圓山|円山)公園$/,'円山公園 札幌'],
  [/^中島公園$/,'中島公園 札幌'],
  [/white\s*cosy/i,'ミルク&パフェ よつ葉ホワイトコージ 札幌駅']
];
function navFix(value){
  const v=String(value||'').trim();
  if(/^https?:/i.test(v)||/^[-+]?\d{1,3}\.\d+\s*[,，]/.test(v))return v;
  const f=shopFact(v);if(f)return f.n+' '+f.a;
  const hit=NAV_FIX.find(([r])=>r.test(v));return hit?hit[1]:v;
}
function mapsLink(value){
  const v=navFix(value);
  if(/^https?:\/\//i.test(v))return v;
  if(/^[-+]?\d{1,3}(?:\.\d+)?\s*[,，]\s*[-+]?\d{1,3}(?:\.\d+)?$/.test(v))return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(v.replace('，',','));
  return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(v+' Japan');
}

function tripTodayIndex(now=new Date()){
  const y=now.getFullYear(),m=now.getMonth()+1,d=now.getDate();
  if(y!==2027)return -1;
  return days.findIndex(x=>{const [mm,dd]=x.date.split('/').map(Number);return mm===m&&dd===d;});
}
function goToToday(){
  const i=tripTodayIndex();setActiveDay(i>=0?i:0);
  if(i<0){const now=new Date();showToast(now<new Date(2027,1,4)?'旅程還沒開始，先顯示第 1 天（2/4）':'旅程已結束，顯示第 1 天');}
}
/* 旅途中 App 放在背景過夜，隔天打開時自動切到「今天」（使用者正在看別天時不打擾，只在停在昨天時切換） */
let _lastSeenDate=new Date().toDateString();
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState!=='visible')return;
  const nowStr=new Date().toDateString();if(nowStr===_lastSeenDate)return;
  _lastSeenDate=nowStr;
  const t=tripTodayIndex();if(t<0)return;
  if(typeof activeDay==='number'&&activeDay===t-1&&!document.getElementById('formModal')){setActiveDay(t);showToast(`早安！已切到今天：D${days[t].dayNum}・${days[t].date}`);}
  else renderDayChips();
});

function renderDayChips(){
  const keepLeft=dayScroll.scrollLeft;
  const today=typeof tripPv!=='undefined'&&tripPv?tripPv.day:tripTodayIndex();
  dayScroll.innerHTML = `<button class="today-chip" onclick="goToToday()">今日</button>`
    +`<div class="day-chip special-chip ${activeDay==='eat'?'active':''}" onclick="setActiveDay('eat')"><div class="d"><img class="chip-ic" src="images/nav-food.webp" alt=""></div><div class="m">吃·北海道</div></div>`
    +`<div class="day-chip special-chip ${activeDay==='shop'?'active':''}" onclick="setActiveDay('shop')"><div class="d"><img class="chip-ic" src="images/nav-shopping.webp" alt=""></div><div class="m">逛·北海道</div></div>`
    +days.map((d,i)=>`
    <div class="day-chip ${i===activeDay?'active':''} ${i===today?'is-today':''}${daySnowy(i)?' snowy':''}" data-i="${i}"${daySnowy(i)?' title="預報大雪或強風"':''} onclick="setActiveDay(${i})">
      <div class="d">${d.date}</div>
      <div class="m">週${d.weekday}</div>
    </div>`).join('');
  dayScroll.scrollLeft=keepLeft;
  if(typeof renderMarksBar==='function'&&typeof marksStore!=='undefined')renderMarksBar();
  if(typeof renderDayTools==='function')renderDayTools();
}

let activeSubTabStore = {}; /* dayIdx -> 'main' | 'transport' | 'more' | 'routemap' */

function transportPlanHTML(dayIdx){
  const plan=transportPlans[dayIdx];
  if(!plan)return `<section class="transport-plan"><div class="tp-head"><div><small>D${days[dayIdx].dayNum}・${days[dayIdx].date}</small><strong>今日交通</strong></div><img src="images/art-route.webp" alt="" width="56" height="56"></div>${tpLiveBarHTML(dayIdx)}${customTransportHTML(dayIdx)}${transportAddBarHTML(dayIdx)}</section>`;
  const routes=(rows,prefix='route')=>`<div class="transport-steps">${(rows||[]).map((r0,i)=>{const segmentKey=`${prefix}-${i}`;const sk=`tp${dayIdx}-${segmentKey}`;if(currentFieldValue(sk,'hidden',null)==='1')return '';const r={from:currentFieldValue(sk,'from',r0.from)||r0.from,to:currentFieldValue(sk,'to',r0.to)||r0.to,mode:currentFieldValue(sk,'mode',r0.mode)||r0.mode,time:currentFieldValue(sk,'time',r0.time)||r0.time,note:currentFieldValue(sk,'note',r0.note)||r0.note};window._tpOrig=window._tpOrig||{};window._tpOrig[sk]=r0;return `<div class="transport-step"><span class="transport-step-no">${i+1}</span><div class="transport-step-main"><div class="transport-points"><strong>${escHtml(r.from)}</strong><span>→</span><strong>${escHtml(r.to)}</strong></div><div class="transport-meta"><b>${escHtml(r.mode)}</b><span>⏱ ${escHtml(r.time)}</span></div><small>${escHtml(r.note)}</small>${tpGoButtonsHTML(dayIdx,r,i===(rows||[]).length-1)}<div class="edit-only tp-step-actions"><button type="button" onclick="editTransportStep('${sk}')">✎ 修改</button><button type="button" onclick="deleteTransportStep('${sk}')">🗑 刪除</button></div>${transportSegmentExtrasHTML(dayIdx,segmentKey)}</div></div>`;}).join('')}</div>`;
  const body=plan.choices?`<div class="transport-choice-list">${plan.choices.map((choice,i)=>`<details class="transport-choice"${i===0?' open':''}><summary>${escHtml(choice.name)}<span>展開路線</span></summary>${routes(choice.routes,`choice-${i}`)}</details>`).join('')}</div>`:plan.drive?`<div class="transport-drive-card"><span>🚗</span><div><strong>今天全程自駕</strong><small>按下方按鈕開啟當日主要地點導航；停車、休息站與道路狀況以當日為準。</small>${transportSegmentExtrasHTML(dayIdx,'drive-0')}</div></div>`:routes(plan.routes);
  return `<section class="transport-plan"><div class="tp-head"><div><small>D${days[dayIdx].dayNum}・${days[dayIdx].date}</small><strong>今日交通</strong></div><img src="images/art-route.webp" alt="" width="56" height="56"></div>${tpLiveBarHTML(dayIdx)}<div class="transport-alert">⚠️ ${escHtml(plan.alert)}</div>${body}${customTransportHTML(dayIdx)}${legacyTransportExtrasHTML(dayIdx)}${transportAddBarHTML(dayIdx)}<div class="transport-actions"><a href="https://www.google.com/maps/dir/?api=1&travelmode=${plan.drive?'driving':'transit'}&destination=${encodeURIComponent(currentFieldValue('day'+dayIdx+'-nav','mapQuery',null)||(days[dayIdx].region+' Japan'))}" target="_blank" rel="noopener">📍 開啟今日導航</a><button type="button" class="edit-only tp-nav-fix" onclick="editSpotField(event,'day${dayIdx}-nav','mapQuery','今日導航目的地（地址、經緯度或關鍵字）')">修正導航</button><button type="button" class="edit-only tp-nav-fix" onclick="restoreTransportSteps(${dayIdx})">↺ 還原本日交通步驟</button></div></section>`;
}

function setActiveDay(i) {
  routeTouch();
  if(typeof closeSpotDetail==='function')closeSpotDetail();
  clearSearch();
  /* hk80：看某一種工具時換日期，新的一天也停在同一種；從別頁回來則先看行程 */
  if(typeof i==='number'){const cur=typeof activeDay==='number'?activeSubTabStore[activeDay]:'';const isTool=x=>['weather','transport','routemap'].includes(x);
    if(isTool(cur)){activeSubTabStore[i]=cur;}else if(isTool(activeSubTabStore[i]))activeSubTabStore[i]='main';}
  if(typeof mapUI!=='undefined'){mapUI.play=false;if(typeof i==='number')mapUI.wantDay=i;}
  closePick();closeGallFilter();
  activeDay = i;
  /* hk140：預覽時換到別天，預覽的日期跟著換，下一站才不會停在別天 */
  if(tripPv&&typeof i==='number'&&i!==tripPv.day){tripPv.day=i;nsBase='';nsOff=0;drawTripPv();}
  renderDayChips();
  centerDayChip();
  renderDayContent();
  if(typeof i==='number'&&activeSubTabStore[i]==='weather')switchSubTab(i,'weather');
  scrollToDayTools();
}

/* hk93：行程頁左右滑動換日期。橫向可捲的區塊、輸入欄、螢幕邊緣（手機的返回手勢）不算 */
(function(){
  const box=document.getElementById('dayContent');if(!box)return;let st=null;
  const skip=t=>{for(let e=t;e&&e!==box;e=e.parentElement){
    if(/^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(e.tagName)||e.isContentEditable||(e.classList&&(e.classList.contains('leaflet-container')||e.draggable===true&&e.tagName!=='IMG'&&e.tagName!=='A')))return true;
    if(e.scrollWidth>e.clientWidth+4&&/(auto|scroll)/.test(getComputedStyle(e).overflowX))return true;}
    return false;};
  box.addEventListener('touchstart',e=>{
    st=null;const t=e.touches[0];if(e.touches.length!==1||typeof activeDay!=='number'||t.clientX<24||t.clientX>innerWidth-24||skip(e.target))return;
    st={x:t.clientX,y:t.clientY,at:Date.now()};
  },{passive:true});
  box.addEventListener('touchmove',e=>{if(!st)return;const t=e.touches[0],dx=Math.abs(t.clientX-st.x),dy=Math.abs(t.clientY-st.y);if(e.touches.length>1||(dy>14&&dy>dx))st=null;},{passive:true});
  box.addEventListener('touchcancel',()=>{st=null;},{passive:true});
  box.addEventListener('touchend',e=>{
    if(!st)return;const t=e.changedTouches[0],dx=t.clientX-st.x,dy=t.clientY-st.y,ms=Date.now()-st.at;st=null;
    if(Math.abs(dx)<60||Math.abs(dx)<Math.abs(dy)*2||ms>800||String(getSelection&&getSelection())||typeof activeDay!=='number')return;
    swipeDay(dx<0?1:-1);
  },{passive:true});
})();
function swipeDay(dir){
  const n=activeDay+dir;if(n<0||n>=days.length){showToast(n<0?'已經是第一天':'已經是最後一天');return;}
  setActiveDay(n);const b=document.getElementById('dayContent');b.classList.remove('day-in-l','day-in-r');void b.offsetWidth;b.classList.add(dir>0?'day-in-r':'day-in-l');
  setTimeout(()=>b.classList.remove('day-in-l','day-in-r'),320);
}

/* 全站搜尋：包含 10 天內建景點、自訂景點、餐廳、購物與住宿。 */
function allSearchableSpots(){
  const out=[];
  days.forEach((day,day0Idx)=>{
    const dayIdx=day0Idx;
    const add=(spot,key)=>{
      const dayIdx=(typeof spotDayOf==='function'?spotDayOf(key):null)??day0Idx;
      const day=days[dayIdx];
      if((hiddenFixedSpotsStore[dayIdx]||[]).includes(key))return;
      const name=currentFieldValue(key,'name',spot.name)||spot.name;
      const desc=currentFieldValue(key,'desc',spot.desc)||spot.desc||'';
      const full=currentFieldValue(key,'fullDesc',spot.fullDesc)||spot.fullDesc||'';
      const info=currentBuiltInInfo(key,spot.customInfo||'')||'';
      const listType=(MAIN_CATS.includes(spot.cat)||highlightRank(dayIdx,key,spot)>=0)?'main':'more';
      out.push({dayIdx,key,listType,name,desc,cat:spot.cat,text:[name,desc,full,info,(spot.tags||[]).join(' '),day.region,day.title].join(' ').toLocaleLowerCase('zh-Hant'),own:[name,desc,full,info,(spot.tags||[]).join(' ')].join(' ').toLocaleLowerCase('zh-Hant')});
    };
    (day.spots||[]).forEach((spot,i)=>{if(!spot.removed)add(spot,`d${dayIdx}-m${i}`);});
    (day.moreSpots||[]).forEach((spot,i)=>{const k=moreKey(dayIdx,i);if(spotGone(spot)||k!==`d${dayIdx}-s${i}`||(spot.pool&&eatAreaStore[k]==='none'))return;add(spot,k);});
    (customSpotsStore[dayIdx]||[]).forEach((spot,i)=>{if(!spot.deleted)add(spot,`d${dayIdx}-c${i}`);});
    const plan=transportPlans[dayIdx];
    if(plan){
      const routeText=[...(plan.routes||[]),...(plan.choices||[]).flatMap(c=>c.routes||[])].map(r=>[r.from,r.to,r.mode,r.time,r.note].join(' ')).join(' ');
      out.push({dayIdx,key:'transport-'+dayIdx,listType:'transport',name:'每日交通速查',desc:plan.summary,cat:'transport',text:[plan.summary,plan.alert,routeText,'交通 巴士 地下鐵 電車 計程車 自駕'].join(' ').toLocaleLowerCase('zh-Hant')});
    }
    const extras=transportExtrasStore[dayIdx];
    (extras?.notes||[]).forEach((n,i)=>out.push({dayIdx,key:`transport-extra-${dayIdx}-${i}`,listType:'transport',name:n.title||'交通補充',desc:n.detail||n.location||'',cat:'transport',text:[n.title,n.detail,n.location,'交通補充 集合 月台 班次'].filter(Boolean).join(' ').toLocaleLowerCase('zh-Hant')}));
  });
  eatShopStore.forEach(c=>{const d=esCardData(c);out.push({dayIdx:planOf(d.key)??0,key:d.key,listType:'more',name:d.name,desc:d.desc||'',cat:c.kind==='shop'?'shopping':'food',text:'',own:d.name+' '+(d.desc||'')});});
  return out;
}
/* hk112：搜尋時把異體字、日文漢字、大小寫、重音當成同一個字；店名的別稱也找得到 */
const SN_MAP={};['一壱壹弌','奥奧','幌榥','楡榆','恋戀','円圓','国國','鉄鐵','会會','駅站','沢澤','浜濱','桜櫻','芸藝','広廣','麺麵','黒黑','気氣','売賣','辺邊','竜龍','鶏雞鷄','塩鹽','焼燒','亀龜','歩步','来來','団團','条條','寿壽','斉齊','画畫','蔵藏','雑雜','権權','台臺','発發','図圖','楽樂','彦彥','楼樓','市巿','温溫','歳歲','丼井','号號','灯燈','宝寶','湾灣','岩巖','関關','験驗','並竝','芝芝','徳德','館舘','薬藥','暁曉'].forEach(g=>{const c=[...g];if(c[0]!=='丼')c.slice(1).forEach(x=>SN_MAP[x]=c[0]);});
function sn(t){return String(t||'').normalize('NFKC').toLocaleLowerCase('zh-Hant').normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC').replace(/[\u30a1-\u30f6]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/[・･.’'\-]/g,'').replace(/[^\x00-\x7f]/g,c=>SN_MAP[c]||c);}
const SEARCH_ALIAS=[
  ['世壱屋','世一屋','世壹屋','海膽 世一'],['だるま','達磨','達摩'],['ドン・キホーテ','唐吉訶德','唐吉軻德','唐吉柯德','驚安殿堂','donki','激安'],['白い恋人','shiroi koibito','shiroikoibito','石屋製菓','ishiya','白色戀人','白之戀人','白色恋人'],['大丸','大玩'],
  ['奥芝','奧芝','okushiba'],['春楡','春榆','harunire'],['森彦','森彥','morihiko','morihico'],['六花亭','rokkatei'],['北菓楼','北菓樓','北果樓','kitakaro'],['ルタオ','LeTAO','小樽洋菓子舖'],['四季花まる','根室花まる','花丸','花まる','hanamaru'],
  ['GARAKU','ガラク'],['スープカレーKING','soup curry king','キング','セントラル'],['ラマイ','ramai','拉麥'],['KUJIRA','クジラ','鯨魚'],['JÉLI','モンジェリ','mont jeli','蒙杰利'],['La Giostra','ジョストラ'],['White Cosy','ホワイトコージ','四葉','よつ葉','yotsuba'],['佐々木','佐佐木','sasaki'],['檍','あおき','aoki'],['一粒庵','ichiryuan'],['おだし食堂','odashi'],
  ['AEON','永旺','イオン'],['Stellar Place','ステラプレイス','史黛拉'],['Seicomart','セイコーマート','小七以外'],['狸小路','tanukikoji','貍小路'],['薄野','すすきの','susukino'],['煤油燈','北一硝子','kitaichi'],['志ん古','しんこ','shinko'],['まんまる','manmaru'],['味覺園','味覚園'],
  ['モエレ沼','莫埃來沼','莫埃來','moere'],['藻岩山','もいわ','moiwa'],['中島公園','nakajima'],['紅磚','赤れんが','赤煉瓦','道廳','道庁'],['雪まつり','雪祭','snow festival'],['二條市場','二条市場','nijo'],['場外市場','jogai'],['有珠山','usuzan'],['レイクスイート','湖の栖','湖之栖'],['水の謌','水之謌','mizu no uta'],['寶可夢','ポケモン','pokemon'],['ジンギスカン','成吉思汗','羊肉燒烤','蒙古烤肉'],['スープカレー','soup curry','湯咖哩','湯咖喱']
].map(g=>g.map(sn));
function snText(name,rest){const n=sn(name);return n+' '+SEARCH_ALIAS.filter(g=>g.some(x=>n.includes(x))).flat().join(' ')+(rest!=null?' '+sn(rest):'');}
/* hk117：車站別名用「店名＋文字＋出口」來比；出口的各種寫法（5番出口、出口5、exit 5、出入口）都當成「5 號出口」 */
const ST_ALIAS=[['宮の沢','宮之澤','宮澤','miyanosawa'],['二十四軒','24軒','nijuyonken'],['北24条','北二十四條','kita24'],['圓山公園','maruyama'],['西28丁目','nishi28'],['西11丁目','nishi11'],['大通站','odori'],['薄野','すすきの','susukino'],['チ・カ・ホ','地下步行空間','chikaho'],['ポールタウン','pole town','poletown'],['オーロラタウン','aurora town'],['札幌站','sapporo station']].map(g=>g.map(sn));
const SX_NUM=/(\d+)\s*(?:号|番)?\s*(?:出入口|出口)/g;
function sxQuery(q){return q.replace(/exit/g,'出口').replace(/(?:出入口|出口)\s*(\d+)\s*号?/g,'$1号出口').replace(SX_NUM,'$1号出口').replace(/出入口/g,'出口');}
const _sxExit=new Map();let _sxAt=0;
function sxExitText(x){
  if(/^transport/.test(x.key)||x.cat==='transport')return '';
  if(Date.now()-_sxAt>30000){_sxExit.clear();_sxAt=Date.now();}
  if(!_sxExit.has(x.key)){let e='';try{e=placeExitText(x.key,x.name)+' '+((shopFact(x.name)||{}).xs||'');}catch(_){}
    if(/號出口|無編號|待查|地下直達|^大通站/.test(e)){const a=sn(e).replace(SX_NUM,'$1号出口');e=a+' '+a.replace(/\s+/g,'')+' 出口';}else e='';
    _sxExit.set(x.key,e);}
  return _sxExit.get(x.key);
}
function sxHas(text,q){return /^\d+号出口/.test(q)?new RegExp('(^|[^0-9])'+q).test(text):text.includes(q);}
function runGlobalSearch(raw){
  const query=sxQuery(sn(raw)).trim();
  document.querySelectorAll('#globalSearchDesktop,#globalSearchMobile').forEach(input=>{if(input.value!==raw)input.value=raw;});
  const targets=[document.getElementById('globalSearchResultsDesktop'),document.getElementById('globalSearchResultsMobile')].filter(Boolean);
  if(!query){targets.forEach(el=>{el.classList.remove('open');el.innerHTML='';});return;}
  const terms=query.split(/\s+/).filter(Boolean);
  /* hk80：先找「自己的文字」符合的，名稱符合的排最前面；都沒有才用當天地區名稱找，避免整天的景點都跑出來 */
  const all=allSearchableSpots(),hit=f=>all.filter(item=>terms.every(term=>sxHas(f(item),term)));
  const nwS=nwLive();
  all.forEach(x=>{x.nm=snText(x.name);const b=sn(x.own||x.text)+' '+sxExitText(x)+(nwS&&(x.cat==='food'||x.cat==='shopping')?' '+sn(gallCat({key:x.key,kind:x.cat==='food'?'eat':'shop',name:x.name,desc:x.desc})):'');x.sOwn=x.nm+' '+b+' '+ST_ALIAS.filter(g=>g.some(w=>b.includes(w))).flat().join(' ');});
  let found=hit(x=>x.sOwn);if(!found.length)found=hit(x=>x.sOwn+' '+sn(x.text));
  const nameHit=x=>terms.every(q=>x.nm.includes(q))?0:1;
  found.sort((a,b)=>nameHit(a)-nameHit(b));if(nwS)found=nwSearchSort(found);const nwQ=nwS?nwSearchQuick(raw):'';const results=found.slice(0,16),left=found.length-results.length,sched=results.length?schedDayMap():null;
  const html=nwQ+(results.length?results.map(item=>{
    const st=searchDayOf(item,sched),di=st.day??item.dayIdx,d=days[di],cat=CAT[item.cat]||CAT.attraction,ex=item.cat==='transport'?'':searchExit(item);
    const pill=st.none?'備選<br>未排':st.label?`${st.label}<br>${d.date}`:`D${d.dayNum}<br>${d.date}`,go=!st.none&&di!==item.dayIdx?[di,'detail']:[item.dayIdx,item.listType];
    return `<button class="search-result-item" type="button" onclick="jumpToSearchResult(${go[0]},'${item.key}','${go[1]}')"><span class="search-result-day${st.label?' alt':''}">${pill}</span><span class="search-result-copy"><strong>${cat.emoji} ${escHtml(item.name)}</strong><small>${escHtml(item.desc||(st.label?'':d.region))}</small>${nwS?nwSearchLine(item):''}${ex?`<small class="sr-ex">${escHtml(ex)}</small>`:''}${st.none?`<small class="sr-days">${escHtml(stayDatesText(item))}</small>`:''}</span></button>`;
  }).join('')+(left>0?`<div class="search-empty">還有 ${left} 筆，再多打幾個字</div>`:''):nwQ?'':`<div class="search-empty">找不到符合「${escHtml(raw)}」的行程</div>`);
  targets.forEach(el=>{el.innerHTML=html;el.classList.add('open');});
}
/* 每筆都有日期。沒排進任何一天的寫「備選／未排」並列出人在那個城市的日子；
   放在某天、但那天時間表沒有寫到的，寫「備選＋日期」；停駛的寫「已取消＋日期」 */
function schedDayMap(){
  const m=new Map(),put=(k,i)=>{if(k&&!(m.get(k)||[]).includes(i))m.set(k,[...(m.get(k)||[]),i]);};
  days.forEach((_,i)=>{try{dayStopsOf(i).forEach(s=>put(s.key,i));parseTimeline(timelineText(i)).forEach(r=>put(tlSpot(i,r.text.split('｜')[0])[0],i));dayStays(i).forEach(s=>put(s.key,i));}catch(e){}});
  return m;
}
function searchDayOf(x,sched){
  const s=spotByKey(x.key);if(isCancelledSpot(x.key,s))return {label:'已取消'};
  if(isMasterKey(x.key)||x.key.startsWith('es:')){const p=planOf(x.key);return p==null?{label:'備選',none:true}:{day:p};}
  if(x.cat==='transport'||x.cat==='hotel'||x.listType==='transport')return {};
  const on=(sched||schedDayMap()).get(x.key)||[];
  return on.includes(x.dayIdx)?{}:on.length?{day:on[0]}:{label:'備選'};
}
function searchExit(x){let e='';try{e=placeExitText(x.key,x.name);}catch(_){}return /號出口|無編號|發寒站|地下直達|^大通站/.test(e)?e:'';}
function stayDatesText(x){
  if(/Seicomart/i.test(x.name))return '各地都有分店，哪天都可以';
  const o=placeByKey(x.key),pos=(o&&o.pos)||(geoOf(x.name)||{}).pos,air=/機場/.test(x.name),rg=pos&&pmRegionAt(pos),ck=air?'Chitose':{sapporo:'Sapporo',otaru:'Otaru'}[rg];
  const L=ck?days.filter((d,i)=>air?i===0||i===days.length-1:DAY_CITIES[i].includes(ck)).map(d=>d.date):[];
  return L.length?`還沒排日期・在${air?'機場':ck==='Otaru'?'小樽':'札幌'}的日子：${L.join('、')}`:'還沒排日期';
}
function jumpToSearchResult(dayIdx,key,listType){
  if(listType==='detail'){setTab('itinerary');setActiveDay(dayIdx);setTimeout(()=>{if(!spotByKey(key))return;window._detailFrom=null;window._detailKey=key;renderSpotDetail(true);},80);return;}
  if(typeof isMasterKey==='function'&&(isMasterKey(key)||key.startsWith('es:'))){
    const p=planOf(key);
    if(p!=null){if(!((spotByKey(key)||{}).alsoDays||[]).includes(dayIdx))dayIdx=p;listType=highlightRank(p,key,spotByKey(key))>=0?'main':'more';}
    else if(parentOf(key)){gallOpen.add(key);jumpToSearchResult(naturalDayOf(parentOf(key)),parentOf(key),'main');setTimeout(()=>findAnchor(key)?.scrollIntoView({behavior:'instant',block:'center'}),420);return;}
    else{const sp=spotByKey(key);setTab('itinerary');setActiveDay(sp&&sp.cat==='shopping'?'shop':'eat');setTimeout(()=>openSpotDetail(key),80);return;}
  }
  setTab('itinerary');
  activeDay=dayIdx;activeSubTabStore[dayIdx]=listType;
  renderDayChips();renderDayContent();centerDayChip();
  document.querySelectorAll('#globalSearchDesktop,#globalSearchMobile').forEach(input=>input.value='');
  document.querySelectorAll('.global-search-results').forEach(el=>{el.classList.remove('open');el.innerHTML='';});
  setTimeout(()=>{
    const card=document.getElementById('spot-card-'+key);
    if(card){card.classList.add('open');openSpotCardKeys.add(String(key));card.scrollIntoView({behavior:'smooth',block:'center'});}
    else if(listType==='transport')document.querySelector('.transport-plan')?.scrollIntoView({behavior:'smooth',block:'start'});
  },80);
}
document.addEventListener('keydown',event=>{if(event.key==='Escape')runGlobalSearch('');});
document.addEventListener('click',event=>{
  if(!event.target.closest?.('.global-search-input-wrap,.global-search-results')){
    document.querySelectorAll('.global-search-results').forEach(el=>el.classList.remove('open'));
  }
});
document.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&event.target.matches?.('#globalSearchDesktop,#globalSearchMobile')){
    const scope=event.target.id==='globalSearchDesktop'?'#globalSearchResultsDesktop':'#globalSearchResultsMobile';
    document.querySelector(scope+' .search-result-item')?.click();
  }
});

/* 保留景點卡片展開狀態，避免背景同步重繪後自動收合。 */
const openSpotCardKeys = new Set();
function rememberOpenSpotCards(){
  document.querySelectorAll('[id^="spot-card-"].open').forEach(card=>{
    openSpotCardKeys.add(card.id.replace('spot-card-',''));
  });
}
function restoreOpenSpotCards(){
  openSpotCardKeys.forEach(key=>{
    const card=document.getElementById('spot-card-'+key);
    if(card) card.classList.add('open');
  });
}
/* (v56 已改寫) */

function spotCardHTML(spot, key, isMainSpot, customMeta, orderInfo, fixedMeta){
  const idx = key;
  const c = CAT[spot.cat];
  const badges = [];
  if(spot.tags){
    spot.tags.forEach(t=>{
      if(t==='必吃') badges.push('<span class="badge b-eat">🍴 必吃</span>');
      if(t==='必買') badges.push('<span class="badge b-buy">🎁 必買</span>');
      if(t==='必拍') badges.push('<span class="badge b-photo">📸 必拍</span>');
    });
  }
  
  const infoBits = [];
  window._spotFieldOriginals[idx] = { cat: spot.cat, dur: spot.dur || null, hours: spot.hours || null, note: spot.note || null, name: spot.name || null, desc: spot.desc || null, fullDesc: spot.fullDesc || null };
  const displayName = currentFieldValue(idx, 'name', spot.name) || spot.name;
  const displayDesc = currentFieldValue(idx, 'desc', spot.desc) || spot.desc;
  const displayFullDesc = currentFieldValue(idx, 'fullDesc', spot.fullDesc) || displayDesc;
  const navQuery = currentFieldValue(idx, 'mapQuery', null) || spot.mapQuery || displayName;
  const safeName=escHtml(displayName),titleName=spotTitleHTML(displayName),safeDesc=escHtml(displayDesc),safeFullDesc=escHtml(displayFullDesc);
  const durVal = currentFieldValue(idx, 'dur', spot.dur);
  if(durVal) infoBits.push(`<div class="info-item"><div class="k field-k-row">建議停留<span class="field-edit-actions"><button onclick="event.stopPropagation(); editSpotField(event,'${idx}','dur','建議停留時間')" title="編輯">編輯</button><button onclick="event.stopPropagation(); clearSpotField(event,'${idx}','dur')" title="清空">✕</button></span></div><div class="v">${escHtml(durVal)}</div></div>`);
  else infoBits.push(`<div class="info-item is-empty"><div class="k">建議停留</div><div class="v"><button class="field-add-btn" onclick="event.stopPropagation(); editSpotField(event,'${idx}','dur','建議停留時間')">＋ 新增</button></div></div>`);
  if(spot.cat==='hotel') infoBits.unshift(hotelAmenityBlock(idx));
  const hoursVal = currentFieldValue(idx, 'hours', spot.hours);
  if(hoursVal) infoBits.push(`<div class="info-item"><div class="k field-k-row">營業／開放時間<span class="field-edit-actions"><button onclick="event.stopPropagation(); editSpotField(event,'${idx}','hours','營業／開放時間')" title="編輯">編輯</button><button onclick="event.stopPropagation(); clearSpotField(event,'${idx}','hours')" title="清空">✕</button></span></div><div class="v info-hours">${escHtml(hoursVal)}</div></div>`);
  else infoBits.push(`<div class="info-item is-empty"><div class="k">營業／開放時間</div><div class="v"><button class="field-add-btn" onclick="event.stopPropagation(); editSpotField(event,'${idx}','hours','營業／開放時間')">＋ 新增</button></div></div>`);
  const fact=spot.cat!=='hotel'&&shopFact(currentFieldValue(idx,'name',spot.name)||spot.name);
  if(fact)infoBits.push(`<div class="info-item full-w addr-info"><div class="k">地址</div><div class="v">${escHtml(fact.n)}<br>${factAddrHTML(fact)}</div></div>`);
  const noteVal = currentFieldValue(idx, 'note', spot.note);
  if(noteVal) infoBits.push(`<div class="info-item full-w important-info"><div class="k field-k-row">重要提點／門票<span class="field-edit-actions"><button onclick="event.stopPropagation(); editSpotField(event,'${idx}','note','重要提點／門票')" title="編輯">編輯</button><button onclick="event.stopPropagation(); clearSpotField(event,'${idx}','note')" title="清空">✕</button></span></div><div class="v">${brText(noteVal)}</div></div>`);
  else infoBits.push(`<div class="info-item full-w is-empty"><div class="k">重要提點／門票</div><div class="v"><button class="field-add-btn" onclick="event.stopPropagation(); editSpotField(event,'${idx}','note','重要提點／門票')">＋ 新增</button></div></div>`);
  
  const userPhotos = photoStore[idx] || [];
  const thumbImgs = [];
  const thumbImgsAreUserPhotos = false;
  const coverUrl = coverUrlFor(idx, spot) || (!isMainSpot&&orderInfo ? DAY_HERO_IMG[orderInfo.dayIdx] : '');   /* 還沒有照片的店，先用當天的插圖 */
  const bg = coverUrl || FALLBACK_IMAGE;
  const detailUrl = detailUrlFor(idx, spot);

  /* 使用者新增的資訊：可新增多筆，各自獨立刪除，不會互相覆蓋 */
  let userNotes = notesStore[idx] || [];
  let notesListHTML = (spot.listNotes&&userNotes.length) ? `<div class="shop-cards note-cards">${userNotes.map((n,ni)=>noteCardHTML(idx,n,ni,userNotes.length)).join('')}</div>` : userNotes.length ? userNotes.map((n,ni)=>`<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-top:6px; padding-top:6px; border-top:1px dashed rgba(0,0,0,0.12);"><span style="flex:1; white-space:pre-line;">${noteRichHTML(n)}</span><span class="note-actions"><button onclick="event.stopPropagation(); editNote('${idx}', ${ni})" title="編輯">編輯</button><button onclick="event.stopPropagation(); deleteNote('${idx}', ${ni})" title="刪除">刪除</button></span></div>`).join('') : '';
  const builtInInfo = currentBuiltInInfo(idx, spot.customInfo || null);
  window._spotCustomInfoOriginals[idx] = spot.customInfo || null;
  let displayInfo = '';
  if (builtInInfo) displayInfo += `<div class="built-in-info-row"><span class="built-in-info-text">${noteRichHTML(builtInInfo)}</span><span class="note-actions built-in-actions"><button onclick="event.stopPropagation(); editBuiltInInfo('${idx}')" title="編輯這筆">編輯</button><button onclick="event.stopPropagation(); deleteBuiltInInfo('${idx}')" title="刪除這筆">刪除</button></span></div>`;
  if (notesListHTML) displayInfo += `<div class="user-info-list" style="margin-top:${builtInInfo ? '8px' : '0'};"><span class="user-info-label">✏️ 您新增的資訊：</span>${notesListHTML}</div>`;

  let customInfoBox = '';
  if (displayInfo) {
    customInfoBox = `<div class="custom-info-box" onclick="event.stopPropagation()"><div class="custom-info-heading"><b>💬 評論與資訊</b><button class="custom-info-add" onclick="toggleEditNote(event, '${idx}')">＋ 新增</button></div>${displayInfo}</div>`;
  }

  const noteDraft=readNoteDrafts()[idx]||'';
  const noteEditorOpen=openNoteEditors.has(String(idx))||!!noteDraft;
  let noteEditArea = `<div class="note-edit-area" style="margin-top:10px; display:${noteEditorOpen?'block':'none'};" id="edit-note-${idx}" onclick="event.stopPropagation()"><textarea id="note-input-${idx}" placeholder="${spot.listNotes?'第一行寫店名或商品，下面寫備註；再按「📷 加圖片」放照片（可一次選好幾張）':'新增一筆攻略、必點菜單或提醒...（可重複新增多筆）'}" oninput="saveNoteDraft('${idx}',this.value);openNoteEditors.add('${idx}')" style="width:100%; border:1px solid var(--line); border-radius:8px; padding:8px; font-size:12px; font-family:inherit; resize:vertical; min-height:60px; outline:none; margin-bottom:6px;">${escHtml(noteDraft)}</textarea><div style="display:flex; gap:6px;"><button onclick="addNote('${idx}')" style="padding:6px 14px; font-size:11px; background:var(--blue); color:#fff; border:none; border-radius:6px; cursor:pointer; font-weight:700;">💾 新增這筆</button><label class="note-img-btn" title="把文字和一張圖片一起新增">📷 加圖片<input type="file" accept="image/*" multiple hidden onchange="addNoteImage('${idx}',this)"></label><button onclick="toggleEditNote(event, '${idx}')" style="padding:6px 14px; font-size:11px; background:#EAEEF5; color:var(--ink); border:none; border-radius:6px; cursor:pointer; font-weight:700;">收合</button></div></div>${!displayInfo ? `<button class="btn-note-toggle" onclick="toggleEditNote(event, '${idx}')" style="${noteEditorOpen?'display:none;':''}background:transparent; border:1px dashed #C1C8CF; border-radius:999px; padding:6px 12px; font-size:11.5px; color:#2F437B; cursor:pointer; font-family:inherit; margin-top:6px; margin-bottom:10px;" id="btn-note-${idx}">➕ 新增評論與資訊</button>` : ''}`;

  let miniStripHTML = thumbImgs.length > 0 ? `<div class="mini-photo-strip" onclick="event.stopPropagation();">` + thumbImgs.map((u, i) => `<div style="position:relative; display:inline-block;"><img src="${u}"${photoPosAttr(u)} onclick="openAttachModal('${u}')">${thumbImgsAreUserPhotos ? `<button class="photo-remove" onclick="removePhoto(event, '${idx}', ${i})" style="position:absolute; top:2px; right:2px; width:16px; height:16px; font-size:8px;">✕</button>` : ''}</div>`).join('') + `</div>` : '';

  const pStrip = photoManagerHTML(idx, spot);

  const badgesHTML = badges.length ? `<div class="badges" style="margin-bottom:6px;">${badges.join('')}</div>` : '';
  const infoHTML = infoBits.length ? `<div class="info-grid">${infoBits.join('')}</div>` : '';
  const noteHTML = (spot.listNotes&&customInfoBox) ? customInfoBox.replace('</button></div>','</button></div>'+noteEditArea) : `${customInfoBox}${noteEditArea}`;
  const blockDefs = [];
  if(badgesHTML) blockDefs.push({id:'badges', html: badgesHTML});
  if(infoHTML) blockDefs.push({id:'info', html: infoHTML});
  blockDefs.push({id:'note', html: noteHTML});
  const naturalBlockIds = blockDefs.map(b=>b.id);
  let blockOrder = blockOrderStore[idx];
  if(blockOrder && blockOrder.length){
    blockOrder = blockOrder.filter(id=>naturalBlockIds.includes(id));
    naturalBlockIds.forEach(id=>{ if(!blockOrder.includes(id)) blockOrder.push(id); });
  } else {
    blockOrder = naturalBlockIds.slice();
  }
  const byBlockId = {}; blockDefs.forEach(b=>byBlockId[b.id]=b);
  const orderedBlocks = blockOrder.map(id=>byBlockId[id]).filter(Boolean);
  const hasBadgesFlag = badgesHTML ? 'true' : 'false';
  const hasInfoFlag = infoHTML ? 'true' : 'false';
  const reorderableBlocksHTML = orderedBlocks.map((b,pos)=>{
    const upBtn = pos > 0 ? `<button onclick="event.stopPropagation(); moveBlock('${idx}','${b.id}',-1,${hasBadgesFlag},${hasInfoFlag})" style="background:#E5E9F2; border:none; cursor:pointer; font-size:10px; color:#3F4C70; padding:2px 6px; border-radius:5px;">⬆</button>` : '';
    const downBtn = pos < orderedBlocks.length - 1 ? `<button onclick="event.stopPropagation(); moveBlock('${idx}','${b.id}',1,${hasBadgesFlag},${hasInfoFlag})" style="background:#E5E9F2; border:none; cursor:pointer; font-size:10px; color:#3F4C70; padding:2px 6px; border-radius:5px;">⬇</button>` : '';
    return (orderedBlocks.length > 1 ? `<div class="block-order-actions" style="display:flex; justify-content:flex-end; gap:4px; margin:2px 0;">${upBtn}${downBtn}</div>` : '') + b.html;
  }).join('');

  const genLabel = spot.genSource === 'edited' ? '✏️ 簡介已由您編輯' : (spot.genSource === 'online' ? '🔍 簡介已透過網路搜尋生成' : (spot.genSource === 'offline' ? '📝 簡介為簡易生成（未連上網路）' : '🆕 自訂景點'));
  const orderBtns = orderInfo ? `<button onclick="event.stopPropagation(); moveSpot(${orderInfo.dayIdx}, '${orderInfo.listType}', '${idx}', -1)" style="background:#E5E9F2; color:var(--ink-soft); border:none; padding:4px 9px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">⬆ 上移</button><button onclick="event.stopPropagation(); moveSpot(${orderInfo.dayIdx}, '${orderInfo.listType}', '${idx}', 1)" style="background:#E5E9F2; color:var(--ink-soft); border:none; padding:4px 9px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">⬇ 下移</button>` : '';
  const fixedDelBtn = (fixedMeta&&fixedMeta.planned) ? `<button onclick="event.stopPropagation(); unplanItem('${idx}')" style="background:#F0F4FB; color:#2B4E99; border:none; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;">移出當天</button>` : fixedMeta ? `<button onclick="event.stopPropagation(); hideFixedSpot(${fixedMeta.dayIdx}, '${idx}')" style="background:#F0F4FB; color:#2B4E99; border:none; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;">➖ 刪減此項</button>` : '';
  const delBtn = customMeta ? `<button onclick="event.stopPropagation(); delCustomSpot(${customMeta.dayIdx}, ${customMeta.i})" style="background:#F0F4FB; color:#3B559D; border:none; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;">🗑️ 刪除此景點</button>` : '';
  const editBtn = customMeta ? `<button onclick="event.stopPropagation(); toggleEditSpot('${idx}')" style="background:#EEF2FB; color:var(--blue); border:none; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;">✏️ 編輯簡介</button>` : '';
  const editInfoBtn = `<button onclick="event.stopPropagation(); openSpotEditModal(event,'${idx}')" style="background:#F9F6F9; color:#3B559D; border:none; padding:4px 10px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; white-space:nowrap;">✎ 編輯景點資訊</button>`;
  const canMoveDay = !(fixedMeta&&fixedMeta.planned) && spot.cat!=='hotel' && typeof naturalDayOf==='function' && naturalDayOf(idx)!=null && !(typeof isMasterKey==='function'&&isMasterKey(idx));
  const moveDayBtn = canMoveDay ? `<button class="move-day-btn" onclick="event.stopPropagation(); openSpotDayModal('${idx}')">📅 改日期</button>` : '';
  const movedBadge = (canMoveDay && isSpotMoved(idx)) ? `<span class="badge moved-badge">原本 D${days[naturalDayOf(idx)].dayNum}・${days[naturalDayOf(idx)].date}</span>` : '';
  const customBar = `<div class="spot-management-bar" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; gap:8px; flex-wrap:wrap;"><span style="display:flex; gap:6px; flex-wrap:wrap;">${movedBadge}${customMeta ? `<span class="badge" style="background:#EEF2FB; color:var(--blue);">${genLabel}</span>` : ''}</span><span class="spot-edit-actions" style="display:flex; gap:6px; flex-wrap:wrap;">${orderBtns}${moveDayBtn}${editInfoBtn}${editBtn}${delBtn}${fixedDelBtn}</span></div>`;
  const editSpotAreaHTML = customMeta ? `<div id="spot-edit-${idx}" style="display:none; margin-bottom:10px; background:#F7F9FC; border:1px dashed #C7D6EA; border-radius:8px; padding:10px;" onclick="event.stopPropagation()">
      <div style="font-size:11px; font-weight:700; color:var(--ink-soft); margin-bottom:4px;">簡短介紹（列表中顯示）</div>
      <textarea id="spot-edit-short-${idx}" style="width:100%; border:1px solid var(--line); border-radius:6px; padding:6px; font-size:12px; font-family:inherit; resize:vertical; min-height:40px; outline:none; margin-bottom:8px; box-sizing:border-box;">${(spot.desc||'').replace(/</g,'&lt;')}</textarea>
      <div style="font-size:11px; font-weight:700; color:var(--ink-soft); margin-bottom:4px;">完整簡介（展開後顯示）</div>
      <textarea id="spot-edit-full-${idx}" style="width:100%; border:1px solid var(--line); border-radius:6px; padding:6px; font-size:12px; font-family:inherit; resize:vertical; min-height:80px; outline:none; margin-bottom:8px; box-sizing:border-box;">${(spot.fullDesc||spot.desc||'').replace(/</g,'&lt;')}</textarea>
      <div style="display:flex; gap:6px;">
        <button onclick="saveSpotEdit(${customMeta.dayIdx}, ${customMeta.i}, '${idx}')" style="padding:6px 14px; font-size:11px; background:var(--blue); color:#fff; border:none; border-radius:6px; cursor:pointer; font-weight:700;">💾 儲存</button>
        <button onclick="toggleEditSpot('${idx}')" style="padding:6px 14px; font-size:11px; background:#EAEEF5; color:var(--ink); border:none; border-radius:6px; cursor:pointer; font-weight:700;">取消</button>
      </div>
    </div>` : '';

  if (!isMainSpot) {
    return `<div class="sub-spot-card sub-spot-${spot.cat || 'other'}" id="spot-card-${idx}"><div class="sub-spot-header${coverUrl?' has-thumb':''}" onclick="toggleSpotDetails('${idx}')">${coverUrl?`<div class="gh-thumb sm">${coverImgHTML('guide-cover-img',coverUrl)}</div>`:''}<div class="sub-spot-header-content"><h4>${titleName} ${statusChipHTML(idx)}</h4><p class="short-desc">${safeDesc}</p>${bookPeekHTML(idx)}${miniStripHTML}</div>${favBtnHTML(idx,"inline")}<div class="chevron"></div></div><div class="sub-spot-details-wrap"><div class="sub-spot-details" onclick="event.stopPropagation()">${cardExitTop(idx,spot,displayName)}${nwQueueBtn(idx,spot.cat==='food').replace('nw-q','nw-q wide')}${photoViewerHTML(idx,spot)}${customBar}${editSpotAreaHTML}<p class="full-desc">${safeFullDesc}</p>${marksBoxHTML(idx)}${spot.recDishes ? `<div class="dish-tag">🍲 必點推薦：${escHtml(spot.recDishes)}</div>` : ''}${reorderableBlocksHTML}<div class="action-row" style="margin-top:10px;"><a class="btn btn-map" href="${escAttr(mapsLink(navQuery))}" target="_blank" rel="noopener">導航</a>${mapSpotBtn(idx,spot.name,'btn btn-photo')}<button class="btn btn-photo edit-only" onclick="event.stopPropagation(); editSpotField(event,'${idx}','mapQuery','導航位置（Google Maps 網址、地址、經緯度或關鍵字；留空＝用景點名稱）')">修正導航</button>${spot.link ? `<a class="btn btn-photo" href="${escAttr(spot.link)}" target="_blank" rel="noopener">${escHtml(spot.linkLabel)}</a>` : ''}<button class="btn btn-photo" onclick="document.getElementById('file-${idx}').click()">上傳照片</button>${resvButtonsHTML(idx,spot)}${mamaBtnHTML(idx)}${(eatAreaStore[idx]==='none'&&(spot.cat==='food'||spot.cat==='shopping'))?`<button class="btn btn-photo" onclick="event.stopPropagation();restoreEatShopItem('${idx}')">加回${spot.cat==='food'?'吃':'逛'}·北海道</button>`:''}</div><input type="file" accept="image/*" id="file-${idx}" style="display:none" multiple onchange="handlePhoto(event, '${idx}')">${subSpotsHTML(idx)}${pStrip}${collapseBtnHTML(idx)}</div></div></div>`;
  }

  return `<div class="guide-card" id="spot-card-${idx}"><div class="guide-header" style="--scrim:${CAT_SCRIM[spot.cat]||'22,34,70'}" onclick="toggleSpotDetails('${idx}')"><div class="gh-thumb"><img class="guide-cover-img" src="${escAttr(bg)}"${photoPosAttr(bg)} alt="" loading="lazy" onerror="imageErrorFallback(this)"><button class="photo-pos-btn edit-only" type="button" data-src="${escAttr(bg)}" onclick="openPhotoPosEditor(event,this)">調整位置</button></div><div class="guide-header-content"><div class="gh-meta"><span class="cat-label ${c.cls}">${c.emoji} ${c.label}</span>${statusChipHTML(idx)}</div><h3>${titleName}</h3><p class="short-desc">${safeDesc}</p>${bookPeekHTML(idx)}</div>${favBtnHTML(idx,"on-cover")}<div class="chevron"></div></div><div class="guide-details-wrap"><div class="guide-details" onclick="event.stopPropagation()">${cardExitTop(idx,spot,displayName)}${nwQueueBtn(idx,spot.cat==='food').replace('nw-q','nw-q wide')}${photoViewerHTML(idx,spot)}${customBar}${editSpotAreaHTML}<p class="full-desc">${safeFullDesc}</p>${marksBoxHTML(idx)}${reorderableBlocksHTML}${spot.tip?`<div class="tip-box"><b>📸 拍照與自駕小解密：</b>${escHtml(spot.tip)}</div>`:''}${spot.docMap?`<div class="tip-box" style="background: linear-gradient(120deg,#E8EDF8,#fff); border-color:#D7E1F5; color:#223551;"><b>🗺️ 官方步道地圖與狀態：</b><a href="${escAttr(spot.docMap)}" target="_blank" rel="noopener" style="color:var(--blue); font-weight:700; text-decoration:underline;">點此開啟</a></div>`:''}${spot.park?`<div class="park-box"><b>🅿️ 停車＆自駕補給：</b>${escHtml(spot.park)}</div>`:''}<div class="action-row" style="margin-top:10px;"><a class="btn btn-map" href="${escAttr(mapsLink(navQuery))}" target="_blank" rel="noopener">導航</a>${mapSpotBtn(idx,spot.name,'btn btn-photo')}<button class="btn btn-photo edit-only" onclick="event.stopPropagation(); editSpotField(event,'${idx}','mapQuery','導航位置（Google Maps 網址、地址、經緯度或關鍵字；留空＝用景點名稱）')">修正導航</button>${spot.link ? `<a class="btn btn-photo" href="${escAttr(spot.link)}" target="_blank" rel="noopener">${escHtml(spot.linkLabel)}</a>` : ''}<button class="btn btn-photo" onclick="document.getElementById('file-${idx}').click()">上傳照片</button>${resvButtonsHTML(idx,spot)}${mamaBtnHTML(idx)}</div><input type="file" accept="image/*" id="file-${idx}" style="display:none" multiple onchange="handlePhoto(event, '${idx}')">${subSpotsHTML(idx)}${pStrip}${collapseBtnHTML(idx)}</div></div></div>`;
}

/* 讀取檔案並自動壓縮：長邊限制在 1600px、轉存為 JPEG(品質0.82)，
   一般手機相片可從 3-8MB 壓到數百KB，大幅降低 localStorage 塞滿導致上傳失敗的機率。
   若圖片無法被瀏覽器解碼（極少數情況），則退回存原始檔案。 */
function fileToDataURL(file){
  return new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        try {
          const MAX_DIM = 1600;
          let w = img.naturalWidth, h = img.naturalHeight;
          if (w > MAX_DIM || h > MAX_DIM) {
            if (w > h) { h = Math.round(h * MAX_DIM / w); w = MAX_DIM; }
            else { w = Math.round(w * MAX_DIM / h); h = MAX_DIM; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch(err) {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
async function handlePhoto(e, idx){
  const files = Array.from(e.target.files || []); e.target.value='';
  if(!files.length) return;
  if(!photoStore[idx]) photoStore[idx] = [];
  updateSyncStatus(null,'saving');
  /* hk16：顯示「上傳中 2/5」；每張上傳成功就先存起來，某一張失敗也不會讓前面已上傳的照片消失 */
  let ok=0,lastErr=null;
  window._upBatch={i:0,total:files.length};
  for(let i=0;i<files.length;i++){
    window._upBatch.i=i;
    try{
      const url=await uploadMediaFile(files[i],`spot-photos/${idx.replace(/[^a-zA-Z0-9_-]/g,'_')}`);
      if(!photoStore[idx]) photoStore[idx] = [];
      photoStore[idx].push(url); persistPhotos(); ok++;
    }catch(err){ lastErr=err; console.error('照片上傳失敗',err); }
  }
  window._upBatch=null;
  if(ok){ renderDayContent(); reopenCard(idx); }
  if(lastErr){
    updateSyncStatus(lastErr);
    if(ok) showToast(`已上傳 ${ok} 張，${files.length-ok} 張失敗：${friendlySyncError(lastErr)}`);
    else reportUploadError(lastErr);
  }else showToast(`已上傳 ${ok} 張照片`);
}
function showUploadProgress(text){
  let el=document.getElementById('uploadProgress');
  if(!el){el=document.createElement('div');el.id='uploadProgress';el.className='upload-progress';el.setAttribute('role','status');document.body.appendChild(el);}
  el.textContent=text;el.hidden=false;
}
window.addEventListener('beforeunload',e=>{if((window._upPending||0)>0){e.preventDefault();e.returnValue='照片還在上傳中';}});
function hideUploadProgress(){const el=document.getElementById('uploadProgress');if(el)el.hidden=true;}
function movePhoto(e, idx, photoIdx, dir) {
  if(e)e.stopPropagation();
  const arr = photoStore[idx];
  if (!arr) return;
  const target = photoIdx + dir;
  if (target < 0 || target >= arr.length) return;
  [arr[photoIdx], arr[target]] = [arr[target], arr[photoIdx]];
  const sel = coverStore[idx];
  if (sel === photoIdx) coverStore[idx] = target;
  else if (sel === target) coverStore[idx] = photoIdx;
  persistCover();
  persistPhotos();
  renderDayContent();
  setTimeout(()=>{ const card = document.getElementById('spot-card-'+idx); if(card) card.classList.add('open'); }, 50);
}

/* (v54 已改寫) */

/* (v54 已改寫) */
function closeAttachModal() { const m=document.getElementById('attachModal');m.classList.remove('active','zoomed');document.getElementById('attachModalImg').classList.remove('zoomed'); }

/* (v49 已改寫，見檔案後段) */

function fuelPricePanel(day){
  if(!day.gas) return '';
  return `<div class="fuel-price-panel"><div class="fuel-price-head"><span>${escHtml(day.gas)}</span><a href="https://www.google.com/maps/search/gas+station+Hokkaido+Japan" target="_blank" rel="noopener">🚗 查看沿途加油站</a></div><small>油價與營業狀況請以現場及地圖資訊為準。</small></div>`;
}

function renderDayContent(){
  setTimeout(updateNextStop,0);
  if(window._detailKey)setTimeout(()=>{if(document.getElementById('spotDetailSheet'))renderSpotDetail(false);},0);
  const keepY=window.scrollY,backY=()=>{if(Math.abs(window.scrollY-keepY)>2)window.scrollTo({top:keepY,behavior:'instant'});};
  if(activeDay==='map'){renderPlaceMapView();renderDayTools();syncToolView();backY();return;}
  pmSync();
  if(typeof activeDay==='string'){renderEatShopView(activeDay);renderDayTools();syncToolView();backY();return;}
  renderDayTools();
  rememberOpenSpotCards();
  const previousScrollY = window.scrollY;
  const d = days[activeDay];
  const curSubTab = activeSubTabStore[activeDay] || 'main';
  const stayList=dayStays(activeDay);
  const stayBtns=stayList.length?`<span class="stay-quick-btns"><a class="stay-quick-nav" href="${escAttr(mapsLink(stayList[0].nav))}" target="_blank" rel="noopener">導航</a><button class="stay-quick-driver" type="button" data-name="${escAttr(stayList[0].name)}" data-nav="${escAttr(stayList[0].nav)}" onclick="showDriverCard(this.dataset.name,this.dataset.nav)">給司機看</button><button class="stay-quick-fix edit-only" type="button" onclick="editSpotField(event,'${stayList[0].key}','mapQuery','導航位置（Google Maps 網址、地址、經緯度或關鍵字）')">修正</button></span>`:'';
  const stayQuickHTML=(stayList.length?`<div class="stay-quick-card"><div class="stay-quick-top"><div class="stay-quick-icon"><img src="images/nav-lodging.webp" alt="" width="34" height="34"></div><div class="stay-quick-copy"><small>今晚住宿</small><strong>${stayList.map(x=>escHtml(x.name)).join('、')}</strong></div></div>${stayList.map((x,i)=>`${stayTimesHTML(activeDay,x)}<div class="stay-quick-amen">${stayList.length>1?`<em>${escHtml(x.name)}</em>`:''}${hotelAmenityMini(x.key,i===stayList.length-1?stayBtns:'')}</div>`).join('')}</div>`:emptyStayCardHTML(activeDay));

  const mainList = applyOrder(activeDay, 'main', getNaturalList(activeDay, 'main'));
  const lifeList = applyOrder(activeDay, 'life', getNaturalList(activeDay, 'life'));

  let mainSpotsHTML = mainList.map(o=>spotCardHTML(o.spot, o.key, true, o.customMeta, {dayIdx:activeDay, listType:'main'}, o.fixedMeta)).join('');
  if(!mainSpotsHTML) mainSpotsHTML = '<div class="empty">此區域今天暫無排定主要亮點。</div>';

  /* hk137：同一頁依序是今日亮點、吃、逛、住，不用切換 */
  const secHead=(t,n)=>`<h4 class="day-sec"><span>${t}</span>${n?`<em>${n}</em>`:''}</h4>`;
  const secondaryCardsHTML = LIFE_GROUPS.map(([g,label])=>{
    const L=lifeList.filter(o=>lifeGroup(o.spot)===g);
    if(!L.length&&g!=='food')return '';
    return secHead(label,L.length)+L.map(o=>spotCardHTML(o.spot, o.key, false, o.customMeta, {dayIdx:activeDay, listType:'life'}, o.fixedMeta)).join('')+(g==='food'?dayPickHTML(activeDay):'');
  }).join('');

  const addSpotFormHTML = `
    <div class="section-card edit-only" style="margin-top:4px;">
      <h3 style="margin:0 0 10px;">✨ 新增景點／食衣住項目</h3>
      <div style="display:flex; flex-direction:column; gap:8px;">
        <input type="text" id="newSpotName-${activeDay}" placeholder="景點名稱（必填）" style="padding:10px 12px; border:1px solid var(--line); border-radius:8px; font-family:inherit; font-size:13px;">
        <select id="newSpotCat-${activeDay}" style="padding:10px 12px; border:1px solid var(--line); border-radius:8px; font-family:inherit; font-size:13px;">
          ${Object.keys(CAT).map(k=>`<option value="${k}">${CAT[k].emoji} ${CAT[k].label}</option>`).join('')}
        </select>
        <input type="text" id="newSpotKw-${activeDay}" placeholder="關鍵字，如：夜景、羊駝、手作巧克力（可留空）" style="padding:10px 12px; border:1px solid var(--line); border-radius:8px; font-family:inherit; font-size:13px;">
        <input type="text" id="newSpotDur-${activeDay}" placeholder="建議停留時間，如：約1小時（可留空）" style="padding:10px 12px; border:1px solid var(--line); border-radius:8px; font-family:inherit; font-size:13px;">
        <button id="addSpotBtn-${activeDay}" onclick="addCustomSpot(${activeDay})" style="background:linear-gradient(135deg, var(--blue), #27478C); color:#fff; border:none; padding:11px; border-radius:999px; font-family:inherit; font-size:13px; font-weight:700; cursor:pointer;">＋ 新增並自動生成簡介</button>
      </div>
      <div style="font-size:11px; color:var(--ink-soft); margin-top:8px; line-height:1.5;" id="addSpotStatus-${activeDay}">新增後會依景點名稱與關鍵字在裝置上組出簡介，不需要傳送內容給外部 AI；之後可在景點卡片中繼續編輯完整介紹與導航位置。</div>
    </div>`;

  const routeMaps = routeMapStore[activeDay] || [];
  const routeMapGalleryHTML = routeMaps.length ? `<div class="route-map-gallery">${routeMaps.map((u,i)=>`<div class="route-map-item"><img src="${u}" onclick="openAttachModal('${u}')" alt="Day ${d.dayNum} 路線圖"><button class="route-map-remove" onclick="removeRouteMap(${activeDay}, ${i})">✕</button></div>`).join('')}</div>` : '';
  const routeMapHTML = `${dayMapHTML()}
    <div class="section-card${routeMaps.length?'':' edit-only'}" style="margin-top:4px;">
      ${routeMapGalleryHTML?`<h3 style="margin:0 0 10px;">🗺️ 我們上傳的路線圖</h3>${routeMapGalleryHTML}`:''}
      <div class="edit-only"><button onclick="document.getElementById('routeMapFile-${activeDay}').click()" style="background:linear-gradient(135deg, var(--blue), #27478C); color:#fff; border:none; padding:11px 16px; border-radius:999px; font-family:inherit; font-size:13px; font-weight:700; cursor:pointer;">📷 上傳路線圖</button>
      <input type="file" accept="image/*" id="routeMapFile-${activeDay}" style="display:none" multiple onchange="handleRouteMapUpload(event, ${activeDay})">
      <div style="font-size:11px; color:var(--ink-soft); margin-top:8px; line-height:1.5;">可上傳自己規劃或手繪的當日路線圖／導航截圖，並同步給家人。</div></div>
    </div>`;
  const transportHTML=transportPlanHTML(activeDay);

  dayContent.innerHTML = `${todayRemindHTML()}
    <div class="day-card-head">
      <div class="day-eyebrow"><span>DAY ${String(d.dayNum).padStart(2,'0')}</span><i></i><span>${d.date}（${d.weekday}）</span><button type="button" class="day-play" onclick="openFrienda()" aria-label="寶可夢機台地圖"><img src="images/frienda-bird.webp" alt="" width="64" height="64"></button></div>
      <div class="region">${d.title}</div>
      ${d.gas ? `<div class="gas-info">${d.gas}</div>` : ''}
      ${d.dayDesc ? `<h2>${d.dayDesc}</h2>` : ''}
      <div class="weather-strip"><img class="day-hero" src="${DAY_HERO_IMG[activeDay]}" alt="" width="1152" height="${activeDay===10?648:768}" onerror="this.remove()"><div class="txt"><b style="font-family:'Zen Kaku Gothic New', sans-serif; font-size:14px;">${d.enRegion}</b><br><span style="font-size:11.5px; opacity:0.85;">${d.wear}</span></div></div>
      ${stayQuickHTML}
      <div id="daySnowSlot">${daySnowBannerHTML(activeDay)}</div>
    </div>
    <div id="dayCloseSlot">${typeof closingCardHTML==='function'?closingCardHTML(activeDay):''}</div>
    ${dayTimelineHTML(activeDay)}
    ${typeof backupCardHTML==='function'?backupCardHTML(activeDay):''}
    <div id="day-card-${activeDay}">
      <div class="subtab-content${['weather','transport','routemap'].includes(curSubTab)?'':' active'}" data-type="spots">
        <div class="spots-pane active" data-view="main">${secHead('今日亮點',mainList.length)}${mainSpotsHTML}${cancelledHTML(activeDay)}</div>
        <div class="spots-pane active" data-view="life">${secondaryCardsHTML}${addSpotFormHTML}</div>
      </div>
      <div class="subtab-content${curSubTab==='weather'?' active':''}" data-type="weather">${curSubTab==='weather'?dayWeatherPanelHTML(activeDay):''}</div>
      <div class="subtab-content${curSubTab==='transport'?' active':''}" data-type="transport">${transportHTML}</div>
      <div class="subtab-content${curSubTab==='routemap'?' active':''}" data-type="routemap" style="background:#EFF2F7; border-radius:var(--r-lg); padding:12px; margin-bottom:16px;">${routeMapHTML}</div>
    </div>
  `;
  if(typeof dayReviewHTML==='function')dayContent.insertAdjacentHTML('beforeend',dayReviewHTML(activeDay));
  dayContent.insertAdjacentHTML('beforeend',`<div class="end-mama">${mamaBtnHTML('day'+activeDay,'wide')}<small>放不進任何景點的資訊，都可以記在這裡</small></div>`);
  {
    const _ei=Math.floor(Math.random()*CRITTER_IMGS.length);
    dayContent.insertAdjacentHTML('beforeend','<div class="end-note"><img class="bob" src="'+CRITTER_IMGS[_ei]+'" alt="" loading="lazy"><span>'+escHtml(END_NOTE_QUOTES[_ei%END_NOTE_QUOTES.length])+'</span></div>');
  }
  syncToolView();
  if(curSubTab==='routemap')showDayMap(activeDay);
  restoreOpenSpotCards();
  /* 背景同步重繪時維持目前閱讀位置，避免畫面突然跳到其他地方。 */
  if(Math.abs(window.scrollY-previousScrollY)>2){
    requestAnimationFrame(()=>window.scrollTo({top:previousScrollY, behavior:'auto'}));
  }
}

/* ============ RENDER: ENHANCED LIVE WEATHER & OUTFIT ============ */
const CITIES = {
  'Chitose': {lat:42.7739, lon:141.4007, label:'千歲／支笏湖'},
  'Sapporo': {lat:43.0618, lon:141.3545, label:'札幌'},
  'Toya': {lat:42.5655, lon:140.8193, label:'洞爺湖'},
  'Zenibako': {lat:43.1353, lon:141.2054, label:'錢函'},
  'Otaru': {lat:43.1907, lon:140.9947, label:'小樽'},
};
const WMO = {
  0:['☀️','晴朗'],1:['🌤️','大致晴朗'],2:['⛅','局部多雲'],3:['☁️','多雲'],
  45:['🌫️','有霧'],48:['🌫️','霧淞'],
  51:['🌦️','毛毛雨'],53:['🌦️','毛毛雨'],55:['🌦️','強毛毛雨'],
  61:['🌧️','小雨'],63:['🌧️','中雨'],65:['🌧️','大雨'],
  71:['🌨️','小雪'],73:['🌨️','中雪'],75:['❄️','大雪'],
  80:['🌦️','陣雨'],81:['🌧️','強陣雨'],82:['⛈️','劇烈陣雨'],
  95:['⛈️','雷雨'],96:['⛈️','雷雨挾冰雹'],99:['⛈️','強雷雨挾冰雹'],
};
function wmoInfo(code){ return WMO[code] || ['🌡️','—']; }
/* hk12：北海道二月雪雀天氣圖（依天氣代碼、風速切換；雨天在二月多半是雨夾雪） */
const WX_IMG={clear:['clear-cold','晴冷'],cloudy:['cloudy-cold','多雲'],overcast:['overcast-cold','陰冷'],light:['light-snow','小雪'],heavy:['heavy-snow','大雪'],blowing:['blowing-snow','風雪'],sleet:['sleet','雨夾雪'],icy:['icy-path','路面結冰']};
/* hk80：風速全站統一用「公尺/秒」（日本天氣預報的單位）；資料來源是 km/h，顯示時換算 */
function windTxt(kmh){return kmh==null||isNaN(kmh)?'—':`${Math.round(Number(kmh)/3.6)} 公尺/秒`;}
function wxKind(code,wind){
  code=Number(code);wind=Number(wind)||0;
  const snow=[71,73,75,77,85,86].includes(code);
  if(snow&&wind>=30)return 'blowing';
  if([75,86].includes(code))return 'heavy';
  if(snow)return 'light';
  if(code>=95)return 'blowing';
  if((code>=51&&code<=67)||(code>=80&&code<=82))return 'sleet';
  if(code===3||code===45||code===48)return 'overcast';
  if(code===2)return 'cloudy';
  return 'clear';
}
function wxImgHTML(code,wind,cls='wx-img'){const [f,l]=WX_IMG[wxKind(code,wind)];return `<img class="${cls}" src="images/weather/snowbird-${f}.webp" alt="${l}" title="${l}" width="64" height="64" loading="lazy" decoding="async">`;}
function feelsText(cw){return cw&&cw.apparent_temperature!=null?`體感 ${Math.round(cw.apparent_temperature)}°`:'';}

function getDynamicTip(temp, code, uv) {
  let tip = "";
  if(temp < 10) tip += "🌡️ 氣溫較低，建議穿著保暖防風衣物。";
  else if(temp > 20) tip += "🌡️ 氣溫舒適，可洋蔥式穿搭。";
  else tip += "🌡️ 氣溫涼爽，建議攜帶薄外套。";
  
  if([51,53,55,61,63,65,80,81,82,95,96,99].includes(code)) tip += " ☔ 有降雨機率，請務必攜帶雨具！";
  if(uv!=null&&uv>=6) tip += " 🕶️ 紫外線較強，請注意防曬與配戴墨鏡。";
  if([71,73,75].includes(code)) tip += " ❄️ 降雪機率高，請注意保暖與行車安全！";
  return tip;
}

function getUVStars(uv) {
  if(!uv) return '未知';
  if(uv <= 2) return '★☆☆☆☆ (低)';
  if(uv <= 5) return '★★☆☆☆ (中)';
  if(uv <= 7) return '★★★☆☆ (高)';
  if(uv <= 10) return '★★★★☆ (甚高)';
  return '★★★★★ (極高)';
}

let liveWeatherCache = {};

/* ---- 天氣離線快取 (localStorage) ---- */
const WEATHER_CACHE_KEY = 'hokkaido_weather_cache_v1';
function loadWeatherCache(){
  try{ return JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY)) || {}; }catch(e){ return {}; }
}
function saveWeatherCacheEntry(k, entry){
  try{
    const cache = loadWeatherCache();
    cache[k] = entry;
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(cache));
  }catch(e){ /* storage full or unavailable, ignore */ }
}

async function fetchWeatherFor(k, attempt){
  const {lat, lon} = CITIES[k];
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(), 9000);
  try{
    if(!navigator.onLine) throw new Error('OFFLINE');
    const base = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,precipitation,snowfall,weather_code&daily=sunrise,sunset,uv_index_max,temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&timezone=Asia%2FTokyo`;
    /* 優先使用日本氣象廳（JMA）模式的數值；若該模式暫時無資料，自動退回一般預報，避免整個天氣頁空白。 */
    let res = await fetch(base + '&models=jma_seamless', { signal: controller.signal }).catch(()=>null);
    let data = (res && res.ok) ? await res.json().catch(()=>null) : null;
    if(!data || !data.current || data.current.temperature_2m == null){
      res = await fetch(base, { signal: controller.signal });
      if(!res.ok) throw new Error('HTTP '+res.status);
      data = await res.json();
    }
    clearTimeout(timeout);
    liveWeatherCache[k] = { data, error:null, stale:false, fetchedAt: Date.now() };
    saveWeatherCacheEntry(k, liveWeatherCache[k]);
  }catch(err){
    clearTimeout(timeout);
    if(!attempt && navigator.onLine){
      await new Promise(r=>setTimeout(r, 1200));
      return fetchWeatherFor(k, 1);
    }
    const cached = loadWeatherCache()[k];
    if(cached && cached.data){
      liveWeatherCache[k] = { data: cached.data, error:null, stale:true, fetchedAt: cached.fetchedAt };
    } else {
      liveWeatherCache[k] = { data:null, error: (err && err.name === 'AbortError') ? '連線逾時' : (err && err.message === 'OFFLINE' ? '目前離線' : '連線失敗') };
    }
  }
  renderOneLiveCity(k);
}

/* hk117：城市順序照「當日」排：旅途中是今天，出發前是行程頁正在看的那天；接著是後面幾天會到的城市 */
function wxDay(){const t=typeof tvDay==='function'?tvDay():tripTodayIndex();return t>=0?t:typeof activeDay==='number'?activeDay:(typeof lastNumericDay==='number'?lastNumericDay:0);}
function wxCities(){const d=wxDay(),L=[];for(let i=d;i<DAY_CITIES.length;i++)DAY_CITIES[i].forEach(k=>{if(!L.includes(k))L.push(k);});Object.keys(CITIES).forEach(k=>{if(!L.includes(k))L.push(k);});return L;}
function applyWxOrder(){
  const w=document.getElementById('liveWeatherList');if(!w)return;const d=wxDay(),today=DAY_CITIES[d]||[];
  let h=document.getElementById('wxOrderNote');if(!h){h=document.createElement('p');h.id='wxOrderNote';h.className='wx-order';w.before(h);}
  h.textContent=`依 ${days[d].date} 的行程排序：${today.map(k=>CITIES[k].label.split('／')[0]).join('、')}在最前面`;
  const want=wxCities().map(k=>document.getElementById('live-'+k)).filter(Boolean);
  if(want.some((e,i)=>w.children[i]!==e))want.forEach(e=>w.appendChild(e));
}
function renderWeatherFromCache(){
  const wrap = document.getElementById('liveWeatherList');
  if(!wrap) return;
  const cache = loadWeatherCache();
  const hasAny = Object.keys(CITIES).some(k=>cache[k] && cache[k].data);
  wrap.innerHTML = wxCities().map(k=>`<div class="weather-day" id="live-${k}"><div class="date" style="width:auto; text-align:left;"><b style="font-size:12.5px;">${CITIES[k].label}</b></div><div class="mid"><div class="out">讀取中...</div></div></div>`).join('');
  Object.keys(CITIES).forEach(k=>{
    if(cache[k] && cache[k].data){
      liveWeatherCache[k] = { data: cache[k].data, error:null, stale:true, fetchedAt: cache[k].fetchedAt };
      renderOneLiveCity(k);
    }
  });
  const timeEl = document.getElementById('liveWeatherTime');
  if(timeEl && hasAny){
    const times = Object.keys(CITIES).map(k=>cache[k] && cache[k].fetchedAt).filter(Boolean);
    const latest = times.length ? new Date(Math.max(...times)).toLocaleString('zh-TW', {hour12:false}) : '—';
    timeEl.textContent = navigator.onLine
      ? `顯示上次快取資料（更新於 ${latest}），正在取得最新資訊...`
      : `⚠️ 目前離線，顯示上次快取資料（更新於 ${latest}）`;
  }
  return hasAny;
}

async function loadLiveWeather(){
  const wrap = document.getElementById('liveWeatherList');
  if(!wrap) return;
  const timeEl = document.getElementById('liveWeatherTime');

  if(!navigator.onLine){
    const hasAny = renderWeatherFromCache();
    if(!hasAny && timeEl) timeEl.textContent = '⚠️ 目前離線，且尚無快取資料可顯示，請連上網路後再試一次。';
    return;
  }

  wrap.innerHTML = wxCities().map(k=>`<div class="weather-day" id="live-${k}"><div class="date" style="width:auto; text-align:left;"><b style="font-size:12.5px;">${CITIES[k].label}</b></div><div class="mid"><div class="out">讀取中...</div></div></div>`).join('');
  applyWxOrder();
  if(timeEl) timeEl.textContent = '即時資料抓取中...';

  await Promise.all([...Object.keys(CITIES).map(k=>fetchWeatherFor(k, 0)),fetchSpotsWeather(true),prefetchSnow(true)]);

  const failCount = Object.values(liveWeatherCache).filter(v=>v && v.error).length;
  const staleCount = Object.values(liveWeatherCache).filter(v=>v && v.stale).length;
  if(timeEl){
    if(staleCount && staleCount === Object.keys(CITIES).length){
      const times = Object.values(liveWeatherCache).map(v=>v.fetchedAt).filter(Boolean);
      timeEl.textContent = `⚠️ 目前離線，顯示快取資料（更新於 ${times.length?new Date(Math.max(...times)).toLocaleString('zh-TW',{hour12:false}):'—'}）`;
    } else if(failCount){
      timeEl.textContent = `即時資料更新於：${new Date().toLocaleString('zh-TW', {hour12:false})}（${failCount} 個地點連線失敗，可點擊下方「重新整理」再試一次）`;
    } else {
      timeEl.textContent = '即時資料更新於：' + new Date().toLocaleString('zh-TW', {hour12:false});
    }
  }
}

function renderOneLiveCity(k){
  const el = document.getElementById('live-'+k);
  if(!el) return;
  const entry = liveWeatherCache[k];
  const data = entry && entry.data;
  if(!data || !data.current){
    const reason = (entry && entry.error) ? entry.error : '暫時無法取得氣象資料';
    el.innerHTML = `<div class="weather-error"><span>${CITIES[k].label}：${reason}</span><button onclick="fetchWeatherFor('${k}', 0)">🔄 重試</button></div>`;
    return;
  }

  const cw = data.current;
  const [ico, desc] = wmoInfo(cw.weather_code);
  const temp = Math.round(cw.temperature_2m);
  const wind = cw.wind_speed_10m;
  const precip = cw.precipitation;
  const sr = data.daily && data.daily.sunrise ? data.daily.sunrise[0].substring(11, 16) : '--:--';
  const ss = data.daily && data.daily.sunset ? data.daily.sunset[0].substring(11, 16) : '--:--';
  const uvRaw = data.daily && data.daily.uv_index_max && data.daily.uv_index_max[0] != null ? Number(data.daily.uv_index_max[0]) : null;
  const uvText = uvRaw==null ? '未知' : uvRaw < 3 ? '低' : uvRaw < 6 ? '中' : uvRaw < 8 ? '高' : '很高';
  const tip = getDynamicTip(temp, cw.weather_code, uvRaw);
  const badgeHtml = entry.stale
    ? `<span class="live-badge stale"><span class="dot"></span>快取${entry.fetchedAt ? '・' + new Date(entry.fetchedAt).toLocaleString('zh-TW',{hour12:false, month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'}) : ''}</span>`
    : `<span class="live-badge"><span class="dot"></span>即時</span>`;

  const MW_TIMES = { Chitose:'支笏湖畔比市區更冷，冰濤祭夜間體感常低於 -10°C。', Sapporo:'市區人行道常結冰，雪後隔天最滑；地下街可避寒。', Toya:'湖邊風大，夜間看煙火要加厚襪與暖暖包；有珠山頂風更強。', Zenibako:'靠海又在山邊，風大、積雪深；車站到住宿請搭接駁車或計程車。', Otaru:'坡道多、靠海風強；運河夜間散步注意腳下結冰。' };

  const isOpen=(window._weatherOpen||(window._weatherOpen=new Set())).has(k);
  el.innerHTML = `
    <details class="weather-city-card wc-details" ${isOpen?'open':''} ontoggle="weatherToggle('${k}',this.open)">
      <summary class="weather-primary wc-sum">
        <div class="wc-name"><strong>${CITIES[k].label}</strong>${badgeHtml}</div>
        <span class="wc-ico">${wxImgHTML(cw.weather_code,cw.wind_speed_10m)}</span>
        <div class="wc-temp"><b>${temp}<small>°C</small></b><em>${feelsText(cw)||desc}</em></div>
        <i class="fold-lb"></i>
      </summary>
      <div class="wc-body">
        <div class="weather-metrics" aria-label="氣象數據">
          <span>${desc}</span>
          ${cw.apparent_temperature!=null?`<span>體感 ${Math.round(cw.apparent_temperature)}°C</span>`:''}
          ${data.daily&&data.daily.temperature_2m_min?`<span>今日 ${Math.round(data.daily.temperature_2m_min[0])}～${Math.round(data.daily.temperature_2m_max[0])}°C</span>`:''}
          <span>風速 ${windTxt(wind)}${cw.wind_gusts_10m!=null?`（陣風 ${windTxt(cw.wind_gusts_10m)}）`:''}</span>
          ${cw.snowfall?`<span>降雪 ${cw.snowfall} cm/h</span>`:`<span>降水 ${precip} mm</span>`}
          ${cw.relative_humidity_2m!=null?`<span>濕度 ${cw.relative_humidity_2m}%</span>`:''}
          ${uvRaw==null?'':`<span>紫外線 ${uvText}</span>`}
        </div>
        <div class="wc-spots" id="spots-${k}">${spotsWeatherHTML(k)}</div>
        <div class="weather-sun-row">
          <span>日出 ${sr}</span>
          <span>日落 ${ss}</span>
        </div>
        <div class="weather-tenki-row"><a href="${TENKI_LINKS[k]||'https://tenki.jp/'}" target="_blank" rel="noopener">開啟 tenki.jp ${CITIES[k].label}預報（逐時・10 天）</a></div>
        <div class="weather-travel-note"><b>雪地提醒</b><span>${MW_TIMES[k]}</span></div>
        <div class="weather-wear-note"><b>穿搭</b><span>${tip}</span></div>
      </div>
    </details>
  `;
}


/* ============ hk11：今日雪況＋降雪提醒（Open-Meteo 預報；積雪為模型估計） ============
   - 天氣頁：各地「現在積雪／過去 24 小時新雪／接下來 12 小時降雪／路面」＋提醒
   - 每日行程：這天走訪地區的降雪預報（出發前 16 天內才有），當天另顯示接下來幾小時
   - 日期晶片：預報大雪或暴風雪的日子出現小雪花 */
const SNOW_CACHE_KEY='hokkaido_snow_v1';
var snowCache=(()=>{try{return JSON.parse(localStorage.getItem(SNOW_CACHE_KEY))||{};}catch(e){return {};}})();
const SNOW_ICON='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 2v20M4.2 6.5l15.6 11M4.2 17.5l15.6-11M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5M2.8 9.6l3.4.9-.9 3.4M21.2 14.4l-3.4-.9.9-3.4M2.8 14.4l3.4-.9-.9-3.4M21.2 9.6l-3.4.9.9 3.4"/></svg>';
function tokyoHourISO(d=new Date()){
  const t=new Date(d.getTime()+9*3600*1000);
  return t.toISOString().slice(0,13)+':00';
}
function dayISO(dayIdx){const [m,dd]=String(days[dayIdx].date).split('/').map(Number);return `2027-${String(m).padStart(2,'0')}-${String(dd).padStart(2,'0')}`;}
async function fetchSnowFor(k,force){
  if(!navigator.onLine)return false;
  const c=snowCache[k];if(!force&&c&&Date.now()-c.at<20*60*1000)return false;
  const {lat,lon}=CITIES[k];
  try{
    const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=snowfall,snow_depth,temperature_2m,wind_gusts_10m&daily=snowfall_sum,temperature_2m_min,temperature_2m_max,wind_gusts_10m_max&past_days=1&forecast_days=16&timezone=Asia%2FTokyo`);
    if(!r.ok)return false;
    const d=await r.json();if(!d||!d.hourly||!d.daily)return false;
    const now=tokyoHourISO();let i0=d.hourly.time.indexOf(now);if(i0<0)i0=Math.max(0,d.hourly.time.findIndex(t=>t>now)-1);
    const from=Math.max(0,i0-24),to=i0+48,sl=a=>(a||[]).slice(from,to);
    snowCache[k]={at:Date.now(),
      hourly:{time:sl(d.hourly.time),snow:sl(d.hourly.snowfall),depth:sl(d.hourly.snow_depth),temp:sl(d.hourly.temperature_2m),gust:sl(d.hourly.wind_gusts_10m)},
      daily:{time:d.daily.time,snow:d.daily.snowfall_sum||[],tmin:d.daily.temperature_2m_min||[],tmax:d.daily.temperature_2m_max||[],gust:d.daily.wind_gusts_10m_max||[]}};
    try{localStorage.setItem(SNOW_CACHE_KEY,JSON.stringify(snowCache));}catch(e){}
    return true;
  }catch(e){return false;}
}
async function prefetchSnow(force){
  const res=await Promise.all(Object.keys(CITIES).map(k=>fetchSnowFor(k,force)));
  if(res.some(Boolean)||force)onSnowUpdated();
}
function onSnowUpdated(){
  try{renderSnowPanel();}catch(e){}
  try{const slot=document.getElementById('daySnowSlot');if(slot&&typeof activeDay==='number')slot.innerHTML=daySnowBannerHTML(activeDay);}catch(e){}
  try{if(typeof renderDayChips==='function')renderDayChips();}catch(e){}
}
const sum_=a=>a.reduce((x,y)=>x+(Number(y)||0),0);
/* 一個地點「現在」的雪況 */
function snowNow(k){
  const c=snowCache[k];if(!c||!c.hourly||!c.hourly.time.length)return null;
  const h=c.hourly,now=tokyoHourISO();
  let i=h.time.indexOf(now);if(i<0)i=Math.max(0,h.time.findIndex(t=>t>now)-1);
  if(i<0)return null;
  const past=sum_(h.snow.slice(Math.max(0,i-24),i)),next12=sum_(h.snow.slice(i,i+12)),next24=sum_(h.snow.slice(i,i+24));
  const depthM=h.depth[i];const depth=depthM==null?null:Math.round(depthM*100);
  const temps=h.temp.slice(Math.max(0,i-24),i+12).filter(v=>v!=null);
  const tmin=temps.length?Math.min(...temps):null,tmax=temps.length?Math.max(...temps):null;
  const gust=Math.max(0,...h.gust.slice(i,i+12).filter(v=>v!=null));
  let startIn=null;for(let j=i;j<Math.min(h.time.length,i+12);j++){if((Number(h.snow[j])||0)>=0.2){startIn=j-i;break;}}
  return {past,next12,next24,depth,tmin,tmax,gust,startIn,temp:h.temp[i],at:c.at};
}
/* 路面狀況：融雪又結冰最滑；新雪後隔天也滑 */
function roadHint(s){
  if(!s)return '';
  const snowy=(s.depth||0)>0||s.past>=0.5||s.next12>=0.5;
  if(snowy&&s.tmin!=null&&s.tmax!=null&&s.tmin<0&&s.tmax>-1)return '融雪又結冰，路面非常滑：穿防滑鞋、加冰爪，走路步伐放小。';
  if(s.past>=3)return '昨晚到今天有新雪，人行道雪多難走，坡道與斑馬線特別滑。';
  if(snowy&&s.tmin!=null&&s.tmin<=-8)return '天氣嚴寒，路面是乾冷的壓雪，相對好走，但手腳容易凍，暖暖包貼好。';
  if(snowy)return '路面有積雪，穿防滑鞋，進出店家注意門口的結冰。';
  return '目前沒有明顯積雪。';
}
function fmtCm(v){v=Number(v)||0;return v<0.5?'0':v<10?v.toFixed(1).replace(/\.0$/,''):String(Math.round(v));}
/* 某天（行程日）的降雪預報 */
function dailySnow(k,iso){
  const c=snowCache[k];if(!c||!c.daily)return null;
  const i=c.daily.time.indexOf(iso);if(i<0)return null;
  return {snow:Number(c.daily.snow[i])||0,tmin:c.daily.tmin[i],tmax:c.daily.tmax[i],gust:Number(c.daily.gust[i])||0};
}
function daySnowInfo(dayIdx){
  const iso=dayISO(dayIdx);let best=null;
  (DAY_CITIES[dayIdx]||['Sapporo']).forEach(k=>{const r=dailySnow(k,iso);if(r&&(!best||r.snow>best.snow||(r.snow===best.snow&&r.gust>best.gust)))best={...r,city:CITIES[k].label};});
  return best;
}
function snowLevel(r){if(!r)return 0;if(r.snow>=10||(r.snow>=3&&r.gust>=50))return 2;if(r.snow>=1)return 1;return 0;}
function daySnowy(i){try{return snowLevel(daySnowInfo(i))>=2;}catch(e){return false;}}
function snowAdvice(r){
  const out=[];
  if(r.snow>=10)out.push('大雪：JR、巴士與機場聯外交通容易延誤或停駛，移動日請預留時間，出門前查運行狀況。');
  else if(r.snow>=3)out.push('會下雪：路面積雪變多，走路與搭車都多留一點時間。');
  if(r.gust>=50&&r.snow>=1)out.push('陣風強，可能有地吹雪／暴風雪，視線差；纜車、展望台可能停駛。');
  else if(r.gust>=50)out.push('陣風很強，纜車與展望台可能停駛，體感溫度會更低。');
  if(r.tmin!=null&&r.tmin<=-10)out.push(`最低約 ${Math.round(r.tmin)}°C，夜間活動（祭典、夜景）要全副武裝。`);
  return out;
}
function daySnowBannerHTML(dayIdx){try{return daySnowBannerHTML_(dayIdx);}catch(e){return '';}}
/* hk34（移植京都 v105 精簡版）：左邊大大的「❄ 12cm」，右邊一行重點；詳細建議看「天氣」分頁 */
function daySnowBannerHTML_(dayIdx){
  if(typeof dayIdx!=='number'||!days[dayIdx])return '';
  const r=daySnowInfo(dayIdx);let lv=r?snowLevel(r):0;
  const today=[];
  if(dayIdx===tripTodayIndex()){
    (DAY_CITIES[dayIdx]||['Sapporo']).forEach(k=>{const s=snowNow(k);if(!s)return;
      const parts=[];
      if(s.depth!=null&&s.depth>0)parts.push(`積雪 ${s.depth}cm`);
      if(s.next12>=0.5)parts.push(`${s.startIn<=0?'現在起':s.startIn+' 小時後起'} 12 小時再下 ${fmtCm(s.next12)}cm`);
      else if(s.past>=0.5)parts.push(`昨晚到今天新雪 ${fmtCm(s.past)}cm`);
      if(parts.length)today.push(`${escHtml(CITIES[k].label)}：${parts.join('・')}`);
      if(s.next12>=5)lv=Math.max(lv,2);
    });
  }
  if(lv<1&&!today.length)return '';
  const cm=r&&r.snow>=1?fmtCm(r.snow):'';
  const title=lv>=2?'這天大雪':lv>=1?'這天會下雪':'今日雪況';
  const tips=[];
  if(r&&lv>=1)tips.push(escHtml(r.city));
  if(lv>=2)tips.push('交通易延誤，多留時間');else if(lv>=1)tips.push('穿防滑鞋、步伐放小');
  const extra=[];
  if(r&&r.gust>=50)extra.push('強風，纜車可能停駛');
  if(r&&r.tmin!=null&&lv>=1)extra.push(`${Math.round(r.tmin)}～${Math.round(r.tmax)}°C`);
  if(extra.length)today.unshift(extra.join('・'));
  return `<div class="snow-banner day ${lv>=2?'hi':'mid'}" role="note" onclick="goDayTool('weather')"><span class="sb-pct">❄${cm?`<b>${cm}</b><small>cm</small>`:''}</span><div class="sb-text"><b>${title}</b>${tips.length?`<span>${tips.join('・')}</span>`:''}${today.length?`<small>${today.join('；')}</small>`:''}</div><span class="sb-more" aria-hidden="true">›</span></div>`;
}
function ensureSnowForDay(){
  Promise.all(Object.keys(CITIES).map(k=>fetchSnowFor(k,false))).then(r=>{if(r.some(Boolean))onSnowUpdated();}).catch(()=>{});
}
/* 天氣頁：今日雪況（各地卡片）＋提醒 */
function renderSnowPanel(){
  const sec=document.getElementById('snowSection');
  if(sec&&!sec.dataset.init){sec.dataset.init='1';let o=null;try{o=localStorage.getItem('hokkaido_snow_open');}catch(e){}sec.open=o==='1';}
  const box=document.getElementById('snowAlertBox'),list=document.getElementById('snowNowList'),time=document.getElementById('snowNowTime');
  if(!box||!list)return;
  const keys=wxCities();
  if(!keys.some(k=>snowCache[k])){
    list.innerHTML=`<div class="snow-empty">${navigator.onLine?'讀取雪況中…':'目前離線，連上網路後會自動讀取雪況。'}</div>`;box.innerHTML='';return;
  }
  list.innerHTML=keys.map(k=>{
    const s=snowNow(k);
    if(!s)return `<div class="snow-city"><div class="snow-city-head"><strong>${escHtml(CITIES[k].label)}</strong></div><div class="snow-empty">尚無資料</div></div>`;
    const hot=s.next12>=5?' heavy':s.next12>=0.5?' on':'';
    return `<div class="snow-city${hot}">
      <div class="snow-city-head"><strong>${escHtml(CITIES[k].label)}</strong>${s.temp!=null?`<span>${Math.round(s.temp)}°C</span>`:''}</div>
      <div class="snow-stats">
        <div><small>積雪</small><b>${s.depth==null?'—':s.depth}<i>cm</i></b></div>
        <div><small>過去24h新雪</small><b>${fmtCm(s.past)}<i>cm</i></b></div>
        <div><small>接下來12h</small><b>${fmtCm(s.next12)}<i>cm</i></b></div>
      </div>
      ${s.next12>=0.5?`<div class="snow-when">❄ ${s.startIn<=0?'現在或馬上':s.startIn+' 小時後'}開始下雪${s.gust>=50?`，陣風 ${windTxt(s.gust)}`:''}</div>`:''}
      <div class="snow-road${/滑/.test(roadHint(s))?' icy':''}">${/滑/.test(roadHint(s))?'<img class="wx-img sm" src="images/weather/snowbird-icy-path.webp" alt="路面結冰" width="40" height="40">':''}<span><b>路面</b>${escHtml(roadHint(s))}</span></div>
    </div>`;
  }).join('');
  /* 提醒：接下來 12 小時有雪的地點＋行程日預報大雪 */
  let html='';
  const soon=keys.map(k=>({k,s:snowNow(k)})).filter(x=>x.s&&x.s.next12>=0.5);
  if(soon.length)html+=`<div class="snow-banner${soon.some(x=>x.s.next12>=5)?' heavy':''}">${SNOW_ICON}<div><b>接下來 12 小時會下雪</b><ul>${soon.map(x=>`<li>${escHtml(CITIES[x.k].label)}：${x.s.startIn<=0?'現在或馬上':x.s.startIn+' 小時後'}起，約 ${fmtCm(x.s.next12)} cm${x.s.next12>=5?'（大雪，交通可能延誤）':''}</li>`).join('')}</ul></div></div>`;
  const trip=days.map((d,i)=>({i,r:daySnowInfo(i)})).filter(x=>x.r&&x.r.snow>=1);
  if(trip.length)html+=`<div class="snow-banner trip">${SNOW_ICON}<div><b>行程日降雪預報</b><ul>${trip.map(x=>`<li${snowLevel(x.r)>=2?' class="heavy"':''}>D${days[x.i].dayNum}（${days[x.i].date}）${escHtml(x.r.city)}：約 ${fmtCm(x.r.snow)} cm${snowLevel(x.r)>=2?'・大雪／強風':''}</li>`).join('')}</ul></div></div>`;
  if(!html)html=`<div class="snow-banner ok">${SNOW_ICON}<div><b>降雪提醒</b><p>各地接下來 12 小時沒有明顯降雪。出發前 16 天內，行程日的降雪預報會自動顯示在這裡和每天的行程頁。</p></div></div>`;
  box.innerHTML=html;
  /* 收合時也看得到重點 */
  const sum=document.getElementById('snowSumLine');
  if(sum){
    const sp=snowNow('Sapporo');
    const bits=[];
    if(sp&&sp.depth!=null)bits.push(`札幌積雪 ${sp.depth} cm`);
    if(soon.length)bits.push(`${soon.some(x=>x.s.next12>=5)?'⚠️ 大雪：':'❄ '}${soon.map(x=>CITIES[x.k].label.split('／')[0]).join('、')} 12 小時內會下雪`);
    else bits.push('12 小時內沒有明顯降雪');
    if(trip.some(x=>snowLevel(x.r)>=2))bits.push('行程日有大雪預報');
    sum.textContent=bits.join('・');
    sum.closest('summary')?.classList.toggle('alert',soon.some(x=>x.s.next12>=5)||trip.some(x=>snowLevel(x.r)>=2));
  }
  if(time){const ts=keys.map(k=>snowCache[k]&&snowCache[k].at).filter(Boolean);time.textContent=ts.length?`雪況更新：${new Date(Math.min(...ts)).toLocaleString('zh-TW',{hour12:false,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}・積雪為 Open-Meteo 模型估計，實際以現場為準`:'';}
}
/* 每日天氣卡片裡的一行雪況 */
function snowLineHTML(k){
  const s=snowNow(k);if(!s)return '';
  return `<div class="dw-snow2${s.next12>=0.5?' on':''}">❄ 積雪 ${s.depth==null?'—':s.depth} cm${s.next12>=0.5?`・12h 內 +${fmtCm(s.next12)} cm`:''}</div>`;
}
setTimeout(()=>{renderSnowPanel();prefetchSnow(false);},2500);
setInterval(()=>prefetchSnow(false),30*60*1000);
window.addEventListener('online',()=>prefetchSnow(true));

/* ============ hk12：即時氣象分得更細（各城市底下的景點：氣溫、體感、風、天氣） ============ */
const LIVE_SPOTS={
  Chitose:[['新千歲機場',42.7752,141.6923],['支笏湖溫泉',42.7739,141.4007]],
  Sapporo:[['札幌站・大通',43.0618,141.3545],['圓山・北海道神宮',43.0543,141.3082],['藻岩山山頂',43.0216,141.3222],['白色戀人公園',43.0889,141.2715],['莫埃來沼公園',43.1225,141.4269]],
  Toya:[['洞爺湖溫泉',42.5655,140.8193],['昭和新山',42.5408,140.8590]],
  Zenibako:[['錢函站・春香町',43.1353,141.2054]],
  Otaru:[['小樽運河',43.1990,141.0006]]
};
const SPOTS_WX_KEY='hokkaido_spots_wx_v1';
var spotsWx=(()=>{try{return JSON.parse(localStorage.getItem(SPOTS_WX_KEY))||{};}catch(e){return {};}})();
async function fetchSpotsWeather(force){
  if(!navigator.onLine)return false;
  if(!force&&spotsWx.at&&Date.now()-spotsWx.at<15*60*1000)return false;
  const list=Object.entries(LIVE_SPOTS).flatMap(([k,arr])=>arr.map(a=>({k,name:a[0],lat:a[1],lon:a[2]})));
  try{
    const u=`https://api.open-meteo.com/v1/forecast?latitude=${list.map(x=>x.lat).join(',')}&longitude=${list.map(x=>x.lon).join(',')}&current=temperature_2m,apparent_temperature,wind_speed_10m,weather_code,snowfall&timezone=Asia%2FTokyo`;
    const r=await fetch(u);if(!r.ok)return false;
    let d=await r.json();if(!Array.isArray(d))d=[d];
    const out={at:Date.now(),items:{}};
    list.forEach((x,i)=>{const c=d[i]&&d[i].current;if(c)out.items[x.name]={t:c.temperature_2m,f:c.apparent_temperature,w:c.wind_speed_10m,code:c.weather_code,sn:c.snowfall,el:d[i].elevation};});
    spotsWx=out;try{localStorage.setItem(SPOTS_WX_KEY,JSON.stringify(out));}catch(e){}
    Object.keys(LIVE_SPOTS).forEach(k=>{const el=document.getElementById('spots-'+k);if(el)el.innerHTML=spotsWeatherHTML(k);});
    return true;
  }catch(e){return false;}
}
function spotsWeatherHTML(k){
  const arr=LIVE_SPOTS[k]||[];if(!arr.length)return '';
  const rows=arr.map(([name])=>{
    const x=(spotsWx.items||{})[name];
    if(!x)return `<div class="wsp"><span class="wsp-name">${escHtml(name)}</span><span class="wsp-na">讀取中…</span></div>`;
    return `<div class="wsp">${wxImgHTML(x.code,x.w,'wx-img sm')}<span class="wsp-name">${escHtml(name)}${x.el>300?`<small>海拔約 ${Math.round(x.el)} m</small>`:''}</span><span class="wsp-t"><b>${Math.round(x.t)}°</b><em>體感 ${Math.round(x.f)}°</em></span><span class="wsp-w">💨 風速<br>${windTxt(x.w)}${x.sn?`<br>❄ ${x.sn}cm`:''}</span></div>`;
  }).join('');
  return `<div class="wsp-head">各景點即時</div>${rows}`;
}
setTimeout(()=>fetchSpotsWeather(false),3000);

function simplifyMetServiceButton(){
  document.querySelectorAll('a,button').forEach(el=>{
    const t=(el.textContent||'').trim();
    if(/MetService/i.test(t)) el.textContent='🔗 查看 MetService';
  });
}

/* ============ GUIDE LISTS ============ */
/* 這四份清單（打包／購物／規範／票券）過去只存在記憶體中，
   重新整理頁面就會整個消失、勾選與照片也不會保留。
   現在改為讀取與寫入 LocalStorage，行為和景點筆記／照片一致。 */
const PACK_SUBCATS = {
  '🎒 隨身背包':['證件與金錢','電子用品','健康與隨身用品','機上用品','其他'],
  '👜 手提行李':['攝影器材','電子用品','衣物備用','易碎／貴重物品','其他'],
  '🧳 託運行李':['外套與保暖層','上衣與褲裝','鞋襪與配件','盥洗與保養','藥品與備品','其他']
};
function jsQuote(v){ return String(v).replace(/\\/g,'\\\\').replace(/'/g,"\\'"); }

const defaultPackData = {
  '🎒 隨身背包':[{name:'護照＋機票／訂房憑證',qty:1,checked:false},{name:'Kitaca／Suica 交通卡',qty:1,checked:false},{name:'行動電源＋充電線',qty:2,checked:false},{name:'暖暖包（貼式＋手握）',qty:6,checked:false},{name:'常備藥品',qty:1,checked:false},{name:'護唇膏＋護手霜',qty:1,checked:false}],
  '👜 手提行李':[{name:'相機＋備用電池（低溫耗電快）',qty:1,checked:false},{name:'機上保暖外套',qty:1,checked:false},{name:'貴重物品',qty:1,checked:false}],
  '🧳 託運行李':[{name:'長版羽絨外套',qty:1,checked:false},{name:'發熱衣褲',qty:3,checked:false},{name:'刷毛或毛衣中層',qty:2,checked:false},{name:'防水防滑雪靴',qty:1,checked:false},{name:'簡易冰爪',qty:1,checked:false},{name:'毛帽＋圍巾＋防水手套',qty:1,checked:false},{name:'羊毛厚襪',qty:4,checked:false},{name:'保濕乳液與面膜',qty:1,checked:false}]
};
function migratePackCategoryNames(data){
  // 相容舊資料：把舊版類別名稱「🧳 托運行李（衣物防寒）」自動搬到新的簡化名稱「🧳 託運行李」
  if (data && data['🧳 托運行李（衣物防寒）']) {
    if (!data['🧳 託運行李']) data['🧳 託運行李'] = data['🧳 托運行李（衣物防寒）'];
    delete data['🧳 托運行李（衣物防寒）'];
  }
  if(!data) data = structuredClone(defaultPackData);
  Object.keys(data).forEach(cat=>{
    const fallback=(packSubcatsFor(cat))[0];
    data[cat]=(data[cat]||[]).map(it=>({...it, subcat:it.subcat || fallback}));
  });
  return data;
}
let packData = migratePackCategoryNames(JSON.parse(localStorage.getItem('hokkaido_pack')) || structuredClone(defaultPackData));
window._packLive = packData;
function persistPack(){ safeSetItem('hokkaido_pack', packData); }

/* hk107：Seicomart 必買清單，加進購物清單（只加一次，刪掉不會再回來） */
const SEICO_ITEMS=[["Hot Chef 炸雞（フライドチキン）", "店裡現炸，熱食區賣最好的一樣。有 Hot Chef 招牌的店才有"], ["Hot Chef 大飯糰（大きなおにぎり）", "現做的大飯糰，常見鮭魚、明太子美乃滋"], ["Hot Chef 豬排丼（カツ丼）", "現做熱食，中午和晚餐時間比較多"], ["Hot Chef 烤肉串", "熱食區，趁熱吃"], ["自家牛奶（とよとみ牛乳）", "北海道豐富町的牛奶，在當地喝，不帶回台灣"], ["北海道牛奶甜點（布丁、泡芙、優格）", "冷藏櫃，回飯店當宵夜"], ["北海道哈密瓜霜淇淋（メロンソフト）", "冰櫃，全年都有賣，大一點的店比較找得到"], ["山葵鹽味泡麵（山わさび塩ラーメン）", "很嗆。含雞肉、豬肉，不能帶回台灣，在當地吃完"], ["昆布湯烏龍麵（道産昆布だしうどん）", "泡麵區，湯頭清淡，長輩也適合。想帶回台灣先看成分有沒有肉"], ["瓜拿納汽水（ガラナ）", "北海道人從小喝的汽水，外地少見"], ["鮭魚乾（鮭とば）", "下酒零嘴，也可以當伴手禮"]].map(([name,location])=>({name,qty:1,checked:false,img:null,cat:'seicomart',location}));
const defaultShopData = [{name:'白色戀人',qty:1,checked:false,img:null,cat:'souvenir',location:'新千歲機場／白色戀人公園'},{name:'六花亭 奶油葡萄夾心餅',qty:1,checked:false,img:null,cat:'souvenir',location:'札幌・小樽'},{name:'LeTAO 起司蛋糕',qty:1,checked:false,img:null,cat:'souvenir',location:'小樽'},{name:'ROYCE 生巧克力',qty:1,checked:false,img:null,cat:'souvenir',location:'新千歲機場'},{name:'北海道限定零食',qty:1,checked:false,img:null,cat:'souvenir',location:'新千歲機場'},...SEICO_ITEMS];
let shopData = normalizeStructuredList('hokkaido_shop', JSON.parse(localStorage.getItem('hokkaido_shop')) || defaultShopData);
function persistShop(){ safeSetItem('hokkaido_shop', shopData); }
/* hk108：清單說明更新；家人自己改過的不動 */
const SEICO_NOTE_FIX={"冰櫃。有資料寫夏季限定，2 月看到再買": "冰櫃，全年都有賣，大一點的店比較找得到", "很嗆。帶回台灣前看成分，有肉塊的不能帶": "很嗆。含雞肉、豬肉，不能帶回台灣，在當地吃完", "泡麵區，湯頭清淡，長輩也適合": "泡麵區，湯頭清淡，長輩也適合。想帶回台灣先看成分有沒有肉"};
function fixSeicoNotes(){let ch=false;shopData.forEach(x=>{const n=x&&x.cat==='seicomart'&&SEICO_NOTE_FIX[x.location];if(n){x.location=n;ch=true;}});if(ch){persistShop();renderShopList();}return ch;}
function addSeico107(){
  const FLAG='mig::hk107';if(fieldOverrideStore[FLAG])return false;
  const have=new Set(shopData.map(x=>x&&x.name)),add=SEICO_ITEMS.filter(x=>!have.has(x.name));
  if(add.length){shopData=normalizeStructuredList('hokkaido_shop',[...shopData,...add]);persistShop();renderShopList();}
  fieldOverrideStore[FLAG]='1';persistFieldOverrides();return add.length>0;
}
const SHOP_CATS = {supermarket:{label:'超市', color:'#2F538A'}, drugstore:{label:'藥妝', color:'#3B7FC4'}, snack:{label:'零食飲料', color:'#3F6CC4'}, icecream:{label:'冰品', color:'#5AA9C9'}, souvenir:{label:'紀念品', color:'#3B559D'}, seicomart:{label:'Seicomart', color:'#B4560F'}};

const listSectionOpen = { pack:{}, shop:{supermarket:false, souvenir:false} };
function toggleListSection(type, key){
  if(!listSectionOpen[type]) listSectionOpen[type] = {};
  listSectionOpen[type][key] = !listSectionOpen[type][key];
  if(type === 'pack') renderPackList(); else renderShopList();
}
function escAttr(v){ return String(v ?? '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

function capturePackComposerState(){
  const composer=document.getElementById('packComposer');
  const input=document.getElementById('newPackItem');
  return {
    open:!!composer?.classList.contains('open'),
    value:input?.value||'',
    focused:document.activeElement===input,
    start:input?.selectionStart??null,
    end:input?.selectionEnd??null,
    cat:window._packSelectedCat,
    subcat:window._packSelectedSubcat
  };
}
function isPackComposerEditing(){
  const composer=document.getElementById('packComposer');
  const input=document.getElementById('newPackItem');
  return !!(composer?.classList.contains('open') && (document.activeElement===input || (input?.value||'').trim()));
}
function restorePackComposerState(state){
  if(!state)return;
  if(state.cat)window._packSelectedCat=state.cat;
  if(state.subcat)window._packSelectedSubcat=state.subcat;
  renderPackSubcatChips();
  const input=document.getElementById('newPackItem');
  const composer=document.getElementById('packComposer');
  if(composer)composer.classList.toggle('open',!!state.open);
  if(input){
    input.value=state.value||'';
    if(state.focused){
      requestAnimationFrame(()=>{
        input.focus({preventScroll:true});
        if(state.start!=null)try{input.setSelectionRange(state.start,state.end??state.start);}catch(e){}
      });
    }
  }
}
function renderPackList(){
  const wrap = document.getElementById('packListWrap');
  if(!wrap) return;
  window._packLive = packData;
  const composerState=capturePackComposerState();
  const groups = Object.keys(packData).map((cat,catIdx)=>{
    const isOpen = listSectionOpen.pack[cat] === true;
    const done = packData[cat].filter(it=>it.checked).length;
    const subcats = packSubcatsFor(cat);
    const subHTML = subcats.map(sub=>{
      const entries=packData[cat].map((it,i)=>({it,i})).filter(x=>effectivePackSubcat(cat,x.it,subcats)===sub);
      if(!entries.length) return '';
      return `<div class="pack-subgroup"><div class="pack-subgroup-title">${escHtml(sub)}</div>${entries.map(({it,i})=>`<div class="pack-item ${it.checked?'checked':''}"><input type="checkbox" ${it.checked?'checked':''} onchange="togglePack('${jsQuote(cat)}',${i})"><div class="name shop-item-title">${escHtml(it.name)}</div><div class="qty"><button onclick="changeQty('${jsQuote(cat)}',${i},-1)">－</button><span>${Number(it.qty)||1}</span><button onclick="changeQty('${jsQuote(cat)}',${i},1)">＋</button></div><button class="pack-edit-btn edit-only" onclick="editPackItem('${jsQuote(cat)}',${i})">✎</button><button class="del" onclick="delPack('${jsQuote(cat)}',${i})">✕</button></div>`).join('')}</div>`;
    }).join('');
    return `<section class="checklist-group pack-group pack-group-${catIdx}"><button class="checklist-group-head" onclick="toggleListSection('pack', '${jsQuote(cat)}')" aria-expanded="${isOpen}"><span>${cat}</span><small>${done}/${packData[cat].length}</small><b>${isOpen?'收合 ▲':'展開 ▼'}</b></button><div class="checklist-group-body ${isOpen?'open':''}">${subHTML || '<div class="empty compact">此分類目前沒有項目。</div>'}</div></section>`;
  }).join('');
  wrap.innerHTML = groups + `<button class="pack-add-trigger" onclick="togglePackComposer()">＋ 新增行李品項</button><div id="packComposer" class="pack-composer"><div class="composer-label">放在哪一類？</div><div class="pack-type-grid">${Object.keys(packData).map((c,i)=>`<button class="pack-type-btn ${i===0?'active':''}" onclick="choosePackCategory('${jsQuote(c)}',this)">${c}</button>`).join('')}</div><div class="composer-label">細分類</div><div id="packSubcatChips" class="pack-subcat-chips"></div><div class="pack-entry-row"><input type="text" id="newPackItem" placeholder="輸入品項，例如：充電線" onkeydown="if(event.key==='Enter') addPackItem()"><button onclick="addPackItem()">加入清單</button></div><button class="composer-cancel" onclick="togglePackComposer(false)">取消</button></div>`;
  window._packSelectedCat = window._packSelectedCat || Object.keys(packData)[0];
  window._packSelectedSubcat = window._packSelectedSubcat || (packSubcatsFor(window._packSelectedCat))[0];
  restorePackComposerState(composerState);
}
function togglePackComposer(force){ const el=document.getElementById('packComposer'); if(!el)return; const show=typeof force==='boolean'?force:!el.classList.contains('open'); el.classList.toggle('open',show); if(show){setTimeout(()=>document.getElementById('newPackItem')?.focus(),80);}else if(window._packRemoteRenderPending){window._packRemoteRenderPending=false;renderPackList();} }
function choosePackCategory(cat,btn){ window._packSelectedCat=cat; window._packSelectedSubcat=(packSubcatsFor(cat))[0]; document.querySelectorAll('.pack-type-btn').forEach(b=>b.classList.toggle('active',b===btn)); renderPackSubcatChips(); }
/* renderPackSubcatChips 已改寫，見 v47 區塊 */
function choosePackSubcat(sub){ window._packSelectedSubcat=sub; renderPackSubcatChips(); }
function syncPackSubcatOptions(){ renderPackSubcatChips(); }
function togglePack(cat,i){ packData[cat][i].checked = !packData[cat][i].checked; persistPack(); renderPackList(); }
function changeQty(cat,i,delta){ packData[cat][i].qty = Math.max(1, packData[cat][i].qty+delta); persistPack(); renderPackList(); }
function delPack(cat,i){ const removed=packData[cat].splice(i,1)[0]; persistPack(); renderPackList();offerUndo('已刪除行李品項',()=>{packData[cat].splice(i,0,removed);persistPack();renderPackList();}); }
function addPackItem(){ const cat=window._packSelectedCat||Object.keys(packData)[0]; const subcat=window._packSelectedSubcat||(packSubcatsFor(cat))[0]; const input=document.getElementById('newPackItem'); if(input&&input.value.trim()){ packData[cat].push({name:input.value.trim(),qty:1,checked:false,subcat,manual:true}); persistPack(); listSectionOpen.pack[cat]=true; window._packSelectedCat=cat; window._packSelectedSubcat=subcat; renderPackList(); setTimeout(()=>togglePackComposer(true),0); } }

function shopImgs(it){
  if(Array.isArray(it.imgs)) return it.imgs;
  return it.img ? [it.img] : [];
}
/* renderShopList 已改寫，見檔案最後 v47 區塊 */
async function handleShopPhoto(e,i){
  const files=Array.from(e.target.files||[]);
  e.target.value='';
  if(!files.length)return;
  try{
    if(!Array.isArray(shopData[i].imgs))shopData[i].imgs=shopImgs(shopData[i]);
    shopData[i].img=null;
    updateSyncStatus(null,'saving');
    const urls=await Promise.all(files.map(f=>uploadMediaFile(f,'shopping')));
    shopData[i].imgs=mergeUniqueUrls(shopData[i].imgs,urls);
    persistShop();renderShopList();
  }catch(err){reportUploadError(err);updateSyncStatus(err);}
}
function removeShopImg(i, photoIdx){ const imgs = shopImgs(shopData[i]);const removed=imgs.splice(photoIdx,1)[0]; shopData[i].imgs = imgs; shopData[i].img = null; persistShop(); renderShopList();offerUndo('已刪除商品照片',()=>{shopImgs(shopData[i]).splice(photoIdx,0,removed);shopData[i].imgs=shopImgs(shopData[i]);persistShop();renderShopList();}); }
function toggleShop(i){ shopData[i].checked = !shopData[i].checked; persistShop(); renderShopList(); }
function changeShopQty(i,delta){ shopData[i].qty = Math.max(1, shopData[i].qty+delta); persistShop(); renderShopList(); }
function delShop(i){ const removed=shopData.splice(i,1)[0]; persistShop(); renderShopList();offerUndo('已刪除購物項目',()=>{shopData.splice(i,0,removed);persistShop();renderShopList();}); }
function addShopItem(){ const input = document.getElementById('newShopItem'); const cat = document.getElementById('newShopCat')?.value || 'supermarket'; if(input && input.value.trim()){ shopData.push({id:'shop-'+crypto.randomUUID(),name:input.value.trim(), qty:1, checked:false, imgs:[], cat, location:''}); persistShop(); listSectionOpen.shop[cat] = true; renderShopList(); } }
function setShopCat(i, val){ shopData[i].cat = val; persistShop(); renderShopList(); }
function setShopLocation(i, val){ shopData[i].location = val; persistShop(); }

/* ============ CUSTOM TRAVEL RULES ============ */
const defaultRulesData = [
  {title:'❄️ 雪地走路',text:'小步慢走、重心放前腳；人行道與地鐵出口最滑，必要時套上冰爪。',img:null},
  {title:'🚆 大雪停駛',text:'JR 與巴士可能因大雪延誤或停駛，移動日出發前先看 JR 北海道運行情報，回程日預留半天緩衝。',img:null},
  {title:'🌡️ 室內外溫差',text:'室內暖氣很強，洋蔥式穿搭方便穿脫；室外手機電池掉很快，放貼身口袋。',img:null},
  {title:'🕓 日落時間',text:'2 月上旬札幌約 16:50 日落，戶外景點盡量在 16:00 前完成。',img:null}
];
let rulesData = normalizeStructuredList('hokkaido_rules', JSON.parse(localStorage.getItem('hokkaido_rules')) || defaultRulesData);
function persistRules(){ safeSetItem('hokkaido_rules', rulesData); }

function renderRulesList() {
  const wrap = document.getElementById('rulesListWrap');
  if(!wrap) return;
  wrap.innerHTML = rulesData.map((r, i) => {
    // 相容舊資料：舊格式把標題用 <b>...</b> 包在 text 開頭，這裡拆出來當標題
    let title = r.title, body = r.text;
    if(!title && body){
      const m = body.match(/^<b>(.*?)<\/b>\s*[：:]?\s*/);
      if(m){ title = m[1]; body = body.slice(m[0].length); }
    }
    return `
    <div class="rule-item" style="align-items:flex-start; background:#F6F8FC; padding:10px; border-radius:8px; border:1px solid #E6ECF6;">
      <span class="dot" style="margin-top:2px;">●</span>
      <div style="flex:1;">
        ${title ? `<div style="font-weight:900; font-size:13.5px; color:var(--ink); margin-bottom:3px;">${escHtml(title)}</div>` : ''}
        <div style="font-size:12.5px; color:var(--ink-soft); line-height:1.6;">${escHtml(body)}</div>
        ${ruleImgsHTML(r,i)}
      </div>
      <button class="del" onclick="delRule(${i})" style="margin-top:2px;">✕</button>
    </div>
  `;
  }).join('') + `
    <div class="add-row rule-add-row" style="flex-direction:column; align-items:stretch; gap:8px;">
      <input type="text" id="newRuleTitle" placeholder="標題（例如：行李限重）...">
      <div style="display:flex; gap:8px;">
        <input type="text" id="newRuleItem" placeholder="內文說明...">
        <button onclick="addRuleItem()">＋</button>
      </div>
    </div>
  `;
}
/* hk11：每則規範可以放多張附圖 */
function ruleImgs(r){return mergeUniqueUrls(r&&r.imgs,r&&r.img?[r.img]:[]);}
function ruleImgsHTML(r,i){
  const imgs=ruleImgs(r);
  const th=imgs.map((u,k)=>`<div class="rule-ph"><img src="${escAttr(u)}" data-src="${escAttr(u)}" alt="規範附圖 ${k+1}" loading="lazy" onclick="openAttachModal(this.dataset.src)"><button type="button" class="edit-only" aria-label="移除這張附圖" onclick="removeRuleImg(${i},${k})">✕</button></div>`).join('');
  return `<div class="rule-phs${imgs.length?'':' no-img'}">${th}<label class="rule-ph-add edit-only">📷 ${imgs.length?'再加附圖':'新增附圖'}<input type="file" accept="image/*" multiple hidden onchange="handleRulePhoto(event, ${i})"></label></div>`;
}
async function handleRulePhoto(e,i){
  const files=[...(e.target.files||[])];e.target.value='';if(!files.length)return;
  const id=rulesData[i]&&rulesData[i].id;const urls=[];
  updateSyncStatus(null,'saving');
  for(const f of files){try{urls.push(await uploadMediaFile(f,'rules'));}catch(err){reportUploadError(err);updateSyncStatus(err);break;}}
  if(!urls.length)return;
  const r=rulesData.find(x=>x.id===id)||rulesData[i];if(!r)return;
  r.imgs=[...ruleImgs(r),...urls];r.img=null;persistRules();renderRulesList();
}
function removeRuleImg(i,k){
  const r=rulesData[i];if(!r)return;
  if(!confirm('移除這張附圖？（5 秒內可復原）'))return;
  const imgs=ruleImgs(r);const removed=imgs.splice(k,1)[0];r.imgs=imgs;r.img=null;persistRules();renderRulesList();
  offerUndo('已移除規範附圖',()=>{const t=rulesData.find(x=>x.id===r.id);if(!t)return;const a=ruleImgs(t);a.splice(Math.min(k,a.length),0,removed);t.imgs=a;t.img=null;persistRules();renderRulesList();});
}
function delRule(i) { const removed=rulesData.splice(i, 1)[0]; persistRules(); renderRulesList();offerUndo('已刪除旅遊規範',()=>{rulesData.splice(i,0,removed);persistRules();renderRulesList();}); }
function addRuleItem() {
  const titleInput = document.getElementById('newRuleTitle');
  const input = document.getElementById('newRuleItem');
  if(input && input.value.trim()){
    rulesData.push({ id:'rule-'+crypto.randomUUID(), title: titleInput ? titleInput.value.trim() : '', text: input.value.trim(), img: null, imgs: [] });
    persistRules(); renderRulesList();
  }
}

/* ============ DYNAMIC DOCS/VOUCHERS ============ */
const defaultDocsData = [
  {ic:'✈️',t:'去程 CI130 TPE → CTS',s:'2/4 08:35 → 13:20',chip:'航班',link:'',img:null,confirmed:false},
  {ic:'🏨',t:'支笏湖 水之謌 MIZU NO UTA',s:'2/4–2/5・2 晚',chip:'住宿',link:'',img:null,confirmed:false},
  {ic:'🏨',t:'JRタワーホテル 日航札幌',s:'2/6、2/9、2/13',chip:'住宿',link:'',img:null,confirmed:false},
  {ic:'🏨',t:'洞爺湖 ザ・レイクスイート 湖の栖',s:'2/7–2/8・2 晚',chip:'住宿',link:'',img:null,confirmed:false},
  {ic:'🏨',t:'錢函 山鄉春 Villa -SHUN',s:'2/10',chip:'住宿',link:'',img:null,confirmed:false},
  {ic:'🏨',t:'OMO5小樽（星野リゾート）',s:'2/11–2/12・2 晚',chip:'住宿',link:'',img:null,confirmed:false},
  {ic:'✈️',t:'回程 CI131 CTS → TPE',s:'2/14 14:40 → 18:15',chip:'航班',link:'',img:null,confirmed:false}
];
function mergeDocsWithDefaults(value){
  const existing=normalizeStructuredList('hokkaido_docs', Array.isArray(value)?value:[]);
  const map=new Map(existing.map(d=>[String(d.t||'').trim(),d]));
  defaultDocsData.forEach(def=>{
    const key=String(def.t||'').trim();
    map.set(key,map.has(key)?{...def,...map.get(key)}:{...def});
  });
  return [...map.values()];
}
let docsData = mergeDocsWithDefaults(JSON.parse(localStorage.getItem('hokkaido_docs')||'null'));
/* 把舊版缺少的住宿卡補回本機／雲端。 */
setTimeout(()=>persistDocs(),0);
function persistDocs(){ safeSetItem('hokkaido_docs', docsData); }

const DOC_ICON_MAP={'🏨':'lodging','🚗':'route','🚙':'route','🚕':'route','🍽️':'food','🛍️':'shopping'};
function docIconHTML(ic){const k=DOC_ICON_MAP[ic]||'itinerary';return `<img class="doc-ic" src="${NAV_IC[k]}" alt="" width="34" height="34">`;}
function renderDocsList() {
  const wrap = document.getElementById('docsListWrap');
  if(!wrap) return;
  wrap.innerHTML = docsData.map((d, i) => `
    <article class="voucher-card ${d.confirmed?'is-confirmed':''}">
      <div class="voucher-main" onclick="handleDocClick(${i})">
        <div class="voucher-icon">${docIconHTML(d.ic)}</div>
        <div class="voucher-copy">
          <div class="voucher-title">${escHtml(d.t)}</div>
          <div class="voucher-sub">${escHtml(d.s)}</div>
        </div>
      </div>
      <div class="voucher-actions">
        <button class="voucher-status" onclick="toggleDocConfirmed(${i})">${d.confirmed?'已確認':(d.chip||'待確認')}</button>
        ${d.img ? `<button class="voucher-upload has-file" onclick="openAttachModal('${d.img}')">📱 顯示截圖</button>
                   <button class="voucher-remove" onclick="removeDocImg(${i})">移除截圖</button>`
                : `<button class="voucher-upload" onclick="document.getElementById('docFile-${i}').click()">📎 上傳截圖</button>`}
        <input type="file" id="docFile-${i}" accept="image/*" style="display:none" onchange="handleDocPhoto(event, ${i})">
      </div>
    </article>
  `).join('');
}
function toggleDocConfirmed(i){ docsData[i].confirmed=!docsData[i].confirmed; persistDocs(); renderDocsList(); }
function handleDocClick(i) { const d = docsData[i]; if(d.img) openAttachModal(d.img); else if(d.link) window.open(d.link, '_blank'); }
async function handleDocPhoto(e,i){const f=e.target.files[0];e.target.value='';if(!f)return;try{docsData[i].img=await uploadMediaFile(f,'documents');persistDocs();renderDocsList();}catch(err){reportUploadError(err);updateSyncStatus(err);}}
function removeDocImg(i) { const removed=docsData[i].img;docsData[i].img = null; persistDocs(); renderDocsList();offerUndo('已移除憑證截圖',()=>{docsData[i].img=removed;persistDocs();renderDocsList();}); }


/* 舊版曾把圖片 Base64 放進 localStorage。首次載入新版時，逐張搬到 Supabase Storage，
   成功後只保留短網址，從根本解決 QuotaExceededError。 */
async function migrateLegacyMediaToCloud(){
  if(CLOUD_CONFIGURED&&!navigator.onLine) return false;
  const progress={done:0,total:0};
  const stores={
    hokkaido_photos:photoStore,
    hokkaido_covers:coverStore,
    hokkaido_route_maps:routeMapStore,
    hokkaido_transport_extras:transportExtrasStore,
    hokkaido_shop:shopData,
    hokkaido_rules:rulesData,
    hokkaido_docs:docsData
  };
  let changed=false;
  for(const [key,value] of Object.entries(stores)){
    const before=JSON.stringify(value);
    const migrated=await migrateMediaTree(value,`legacy/local/${key}`,progress);
    if(JSON.stringify(migrated)!==before) changed=true;
    if(key==='hokkaido_photos') photoStore=migrated;
    else if(key==='hokkaido_covers') coverStore=migrated;
    else if(key==='hokkaido_route_maps') routeMapStore=migrated;
    else if(key==='hokkaido_transport_extras') transportExtrasStore=migrated||{};
    else if(key==='hokkaido_shop') shopData=migrated;
    else if(key==='hokkaido_rules') rulesData=migrated;
    else if(key==='hokkaido_docs') docsData=migrated;
    replaceLocalJson(key,migrated);
  }
  if(changed){
    renderDayContent();renderShopList();renderRulesList();renderDocsList();
  }
  try{localStorage.setItem('hokkaido_media_missing',String(progress.missing||0));}catch(e){}
  /* hk47：真的上傳失敗（網路問題）才提醒，而且一天最多一次；照片都保留不刪 */
  if(progress.failed&&typeof showToast==='function'){
    let last=0;try{last=+localStorage.getItem('hokkaido_mig_toast_at')||0;}catch(e){}
    if(Date.now()-last>86400000){try{localStorage.setItem('hokkaido_mig_toast_at',String(Date.now()));}catch(e){}showToast(`有 ${progress.failed} 張舊照片這次沒搬到雲端，已保留不刪，下次有網路會再試。`);}
  }
  return progress.done>0;
}

/* hk69：雲端暫停時先存在手機的照片（local-media/…），雲端恢復後全部補上傳。
   掃所有同步資料（包含評論裡的 [[圖:…]]、驚喜、留言板、小景點），只替換網址，不刪任何東西；
   這台找不到原檔就原樣保留，下次再試。 */
async function migrateLocalMediaEverywhere(){
  if(!CLOUD_CONFIGURED||!cloudSync.ready||!navigator.onLine||!('caches' in window)||window._lmSweeping)return 0;
  const RE=/local-media\/[A-Za-z0-9._-]+/g;
  const keys=SYNC_KEYS.filter(k=>{const v=localStorage.getItem(k);return v&&v.includes('local-media/');});
  if(!keys.length)return 0;
  window._lmSweeping=true;let moved=0;
  try{
    const cache=await caches.open(LOCAL_MEDIA_CACHE);
    let done={};try{done=JSON.parse(localStorage.getItem('hokkaido_localmedia_done')||'{}')||{};}catch(e){}
    for(const key of keys){
      const paths=[...new Set((localStorage.getItem(key)||'').match(RE)||[])];
      for(const path of paths){
        if(done[path])continue;
        try{const res=await cache.match(new URL(path,location.href).href);if(!res)continue;const blob=await res.blob();if(!blob.size)continue;
          done[path]=await uploadMediaBlob(blob,'legacy/local-sweep');try{localStorage.setItem('hokkaido_localmedia_done',JSON.stringify(done));}catch(e){}}
        catch(e){console.warn('手機上的照片補上傳失敗，先保留',path,e);if(overQuota(e)||!navigator.onLine)return moved;}
      }
      const raw=localStorage.getItem(key)||'';let out=raw;
      for(const [path,url] of Object.entries(done)){if(out.includes(path))out=out.split(path).join(url);}
      if(out!==raw){let obj;try{obj=JSON.parse(out);}catch(e){continue;}
        replaceLocalJson(key,obj);applyStoreUpdate(key,out);scheduleCloudPush(key,obj);moved++;}
    }
  }finally{window._lmSweeping=false;}
  if(moved&&typeof showToast==='function')showToast('手機上先存的照片已經補傳到雲端 ☁️');
  return moved;
}
/* hk71：舊專案的照片搬到新專案。優先用這支手機已經存著的那份（不必再從舊雲端下載），
   新路徑固定為 moved/<舊路徑>，好幾支手機同時搬也只會有一份；搬好就換網址，舊網址的快取也複製一份給新網址。 */
const OLD_MEDIA_PREFIXES=['https://ieiiqpscadmgyaupnbsn.supabase.co/storage/v1/object/public/'+MEDIA_BUCKET+'/'];
async function migrateOldProjectMedia(){
  if(!CLOUD_CONFIGURED||!cloudSync.ready||!navigator.onLine||window._oldMigrating)return 0;
  const pre=OLD_MEDIA_PREFIXES.filter(x=>!x.startsWith(SUPABASE_URL+'/'));if(!pre.length)return 0;
  const keys=SYNC_KEYS.filter(k=>{const v=localStorage.getItem(k);return v&&pre.some(x=>v.includes(x));});if(!keys.length)return 0;
  window._oldMigrating=true;let moved=0;const esc=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const RE=new RegExp('('+pre.map(esc).join('|')+')[^\\s"\'\\]\\)<>]+','g');
  let done={};try{done=JSON.parse(localStorage.getItem('hokkaido_oldmedia_done')||'{}')||{};}catch(e){}
  const saveDone=()=>{try{localStorage.setItem('hokkaido_oldmedia_done',JSON.stringify(done));}catch(e){}};
  try{
    const imgCache=('caches' in window)?await caches.open(IMAGE_CACHE_NAME):null;
    for(const key of keys){
      const urls=[...new Set((localStorage.getItem(key)||'').match(RE)||[])];
      for(const oldUrl of urls){
        if(done[oldUrl])continue;
        try{
          let res=imgCache?await imgCache.match(oldUrl):null;
          if(!res||res.type==='opaque'||!res.ok){res=null;try{const r=await fetch(oldUrl,{mode:'cors',cache:'force-cache'});if(r.ok)res=r;}catch(e){}}
          const oldPath=decodeURIComponent(oldUrl.slice(pre.find(x=>oldUrl.startsWith(x)).length).split('?')[0]);
          const path='moved/'+oldPath;
          if(!res){
            /* hk74：手機沒有、舊雲端也讀不到時，看看新雲端是不是已經有了（例如從 Supabase 後台手動搬到 moved/ 資料夾）：有就直接換網址 */
            const newUrl=publicMediaUrl(path);
            try{const h=await fetch(newUrl,{method:'HEAD',cache:'no-store'});if(h.ok){done[oldUrl]=newUrl;saveDone();}}catch(e){}
            continue; /* 都沒有：保留舊網址，下次再試 */
          }
          const blob=await res.blob();if(!blob.size)continue;
          await ensureAuthToken();
          const r=await fetch(`${SUPABASE_URL}/storage/v1/object/${MEDIA_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`,{method:'POST',headers:storageHeaders(blob.type||'image/jpeg'),body:blob});
          const t=await r.text();
          if(!r.ok&&!(r.status===409||/Duplicate|already exists/i.test(t)))throw Object.assign(new Error(t||`HTTP ${r.status}`),{status:r.status});
          const newUrl=publicMediaUrl(path);
          if(imgCache){try{const c2=await imgCache.match(oldUrl);if(c2&&c2.type!=='opaque')await imgCache.put(newUrl,c2);else await imgCache.put(newUrl,new Response(blob,{headers:{'Content-Type':blob.type||'image/jpeg'}}));}catch(e){}}
          done[oldUrl]=newUrl;saveDone();
        }catch(e){console.warn('舊照片搬家失敗，先保留舊網址',oldUrl,e);if(overQuota(e)||!navigator.onLine)break;}
      }
      const raw=localStorage.getItem(key)||'';let out=raw;
      for(const [o,n] of Object.entries(done)){if(out.includes(o))out=out.split(o).join(n);}
      if(out!==raw){let obj;try{obj=JSON.parse(out);}catch(e){continue;}replaceLocalJson(key,obj);applyStoreUpdate(key,out);scheduleCloudPush(key,obj);moved++;}
    }
  }finally{window._oldMigrating=false;}
  return moved;
}
async function startFamilyCloud(){
  if(!CLOUD_CONFIGURED)return;
  if(cloudSync.ready||cloudSync.starting)return;
  cloudSync.starting=true;
  try{
    updateSyncStatus(null,'connecting');
    await migrateLegacyMediaToCloud();
    await initCloudSync();
  }catch(err){console.error('圖片搬移／同步啟動失敗',err);updateSyncStatus(err);
    /* hk69：雲端暫停（額度用完）或網路問題時，每 10 分鐘自動再接一次；接上後先存手機的變更與照片會自動補上去 */
    if(mediaFallbackOk(err)){clearTimeout(cloudSync.restartTimer);cloudSync.restartTimer=setTimeout(()=>{if(!cloudSync.ready)startFamilyCloud();},600000);}}
  finally{cloudSync.starting=false;}
}

/* ============ 線上／離線狀態 ============ */
function updateNetStatus(){
  const el = document.getElementById('netStatus');
  if(!el) return;
  const online = navigator.onLine;
  el.classList.toggle('online', online);
  el.classList.toggle('offline', !online);
  el.innerHTML = online
    ? '<span class="net-dot online"></span><span class="net-txt">線上</span>'
    : '<span class="net-dot offline"></span><span class="net-txt">離線</span>';
}
window.addEventListener('online', async()=>{ updateNetStatus(); loadLiveWeather();if(readAuthSession()){familyAuthSession=readAuthSession();try{await ensureAuthToken();hideReloginBanner();startFamilyCloud();}catch(e){updateSyncStatus(e);if(/登入已過期/.test(String(e&&e.message||e)))showReloginBanner();}} });
window.addEventListener('offline', updateNetStatus);

/* ============ Service Worker（離線快取整個網頁） ============ */
if (navigator.serviceWorker) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js?v=68').then(()=>navigator.serviceWorker.ready).catch(()=>{});
  });
}
document.addEventListener('error',e=>{if(e.target?.tagName==='IMG')imageErrorFallback(e.target);},true);

/* ============ TABS ============ */
function clearSearch(){const m=document.getElementById('globalSearchMobile'),d=document.getElementById('globalSearchDesktop');if((m&&m.value)||(d&&d.value)||document.querySelector('.global-search-results.open'))runGlobalSearch('');}
function setTab(tab,opt={}) {
  routeTouch();
  clearSearch();
  document.querySelectorAll('.tab-btn, .nav-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll(`[onclick="setTab('${tab}')"],[data-nav-tab="${tab}"]`).forEach(b => b.classList.add('active'));
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-'+tab).classList.add('active');
  if(!opt.keepScroll&&!_routing)window.scrollTo({top:0, behavior:'smooth'});
  if(tab==='itinerary')centerDayChip();
  syncNavState();
  if(tab === 'weather'){ applyWxOrder(); renderSnowPanel(); prefetchSnow(false); }
}

function removeUnneededUtilityUI(){
  const patterns=[/跨裝置資料備份/,/匯出備份/,/匯入備份/,/輸出.*行程/,/儲存.*行程/];
  document.querySelectorAll('button,a,section,.card,.guide-card,.utility-card').forEach(el=>{
    const text=(el.textContent||'').replace(/\s+/g,' ').trim();
    if(patterns.some(r=>r.test(text))){
      const card=el.closest('section,.card,.guide-card,.utility-card') || el;
      card.style.display='none';
    }
  });
}



/* 餐飲詳細介紹：收到正式餐廳清單後補上 */

/* ============ INIT ============ */
const initialTodayIndex=tripTodayIndex();
if(initialTodayIndex>=0)activeDay=initialTodayIndex;
updateSpotCount();

/* =====================================================================
   v47 新增功能區塊
   長輩大字模式／住宿設施／照片位置調整／可編輯交通提醒／吃·逛北海道／購物圖庫／行李細項／tenki 連結
   ===================================================================== */

/* ---------- 通用表單視窗（沿用景點編輯視窗的樣式） ---------- */
function openFormModal({title,fields,onSave,onDelete,saveText='儲存'}){
  closeFormModal(true);
  const wrap=document.createElement('div');
  wrap.className='spot-edit-modal active';wrap.id='formModal';
  wrap.addEventListener('click',e=>{if(e.target===wrap)closeFormModal();});
  const fieldHTML=fields.map(f=>{
    let input;
    if(f.type==='textarea') input=`<textarea data-f="${f.id}" rows="${f.rows||3}" placeholder="${escAttr(f.placeholder||'')}">${escHtml(f.value||'')}</textarea>`;
    else if(f.type==='file') input=`<input type="file" data-f="${f.id}" accept="image/*">`;
    else if(f.type==='custom') return `<div class="spot-edit-field">${f.label?`<span>${escHtml(f.label)}</span>`:''}${f.html}</div>`;
    else if(f.type==='date') input=`<input type="date" data-f="${f.id}" value="${escAttr(f.value||'')}">`;
    else if(f.type==='files') input=`<input type="file" data-f="${f.id}" data-multi="1" accept="image/*" multiple>`;
    else if(f.type==='select') input=`<select data-f="${f.id}">${f.options.map(o=>`<option value="${escAttr(o.value)}" ${o.value===f.value?'selected':''}>${escHtml(o.label)}</option>`).join('')}</select>`;
    else input=`<input type="text" data-f="${f.id}" value="${escAttr(f.value||'')}" placeholder="${escAttr(f.placeholder||'')}">`;
    return `<label class="spot-edit-field"><span>${escHtml(f.label)}</span>${input}</label>`;
  }).join('');
  wrap.innerHTML=`<div class="spot-edit-modal-card"><div class="spot-edit-modal-head"><h3>${escHtml(title)}</h3><button class="spot-edit-modal-close" type="button" data-close>✕</button></div><div class="spot-edit-modal-body">${fieldHTML}</div><div class="spot-edit-modal-actions">${onDelete?'<button type="button" class="spot-edit-reset" data-del>刪除</button>':''}<button type="button" class="spot-edit-save" data-save>${saveText}</button></div></div>`;
  document.body.appendChild(wrap);
  wrap.querySelector('[data-close]').onclick=()=>closeFormModal();
  wrap.querySelector('[data-save]').onclick=()=>{
    const v={};wrap.querySelectorAll('[data-f]').forEach(el=>{v[el.dataset.f]=el.type==='file'?(el.dataset.multi?[...(el.files||[])]:((el.files&&el.files[0])||null)):el.type==='checkbox'?el.checked:el.value.trim();});
    const r=onSave(v);
    if(r&&typeof r.then==='function'){const btn=wrap.querySelector('[data-save]');btn.disabled=true;btn.textContent='儲存中…';r.then(ok=>{if(ok===false){btn.disabled=false;btn.textContent=saveText;}else closeFormModal();}).catch(()=>{btn.disabled=false;btn.textContent=saveText;});}
    else if(r!==false)closeFormModal();
  };
  const del=wrap.querySelector('[data-del]');
  if(del)del.onclick=()=>{if(confirm('確定要刪除嗎？（刪除後 5 秒內可按「復原」）')){onDelete();closeFormModal();}};
  fields.forEach(f=>{if(typeof f.init==='function')f.init(wrap);});
  if(!fields.some(f=>f.noFocus))setTimeout(()=>wrap.querySelector('[data-f]:not([type=hidden])')?.focus(),60);
}
function closeFormModal(silent){
  document.getElementById('formModal')?.remove();
  if(!silent&&typeof flushPendingDayRender==='function')flushPendingDayRender();
}
function safeUrl(u){u=String(u||'').trim();return /^https?:\/\//i.test(u)?u:'';}
function linksToText(links){return (links||[]).map(l=>`${l.label} | ${l.url}`).join('\n');}
function parseLinkLines(text){
  return String(text||'').split('\n').map(l=>l.trim()).filter(Boolean).map(line=>{
    const parts=line.split(/\s*[|｜]\s*/);
    const url=safeUrl(parts.length>1?parts[parts.length-1]:parts[0]);
    if(!url)return null;
    const label=parts.length>1?parts.slice(0,-1).join(' '):url.replace(/^https?:\/\/(www\.)?/,'').split('/')[0];
    return {label,url};
  }).filter(Boolean);
}
function newItemId(prefix){return prefix+'-'+(crypto.randomUUID?crypto.randomUUID().slice(0,8):Date.now().toString(36)+Math.random().toString(36).slice(2,6));}

/* ---------- 1. 長輩大字模式 ---------- */
/* 三段字級：0=標準、1=放大、2=特大（舊版「大字」＝放大） */
/* (v49 已改寫，見檔案後段) */
/* (v49 已改寫，見檔案後段) */
/* (v49 已改寫，見檔案後段) */
/* 文字大小只有兩段：標準／特大 */
function setTextSize(level,{persist=true}={}){
  const big=Number(level)>=1;
  document.body.classList.toggle('large-text',big);
  document.body.classList.remove('xlarge-text');
  if(persist)try{localStorage.setItem('hokkaido_text_size_v2',big?'1':'0');}catch(e){}
  if(typeof syncHeaderControls==='function')syncHeaderControls();
}
(function(){let v=null;try{v=localStorage.getItem('hokkaido_text_size_v2');}catch(e){}if(v==null)v=localStorage.getItem('hokkaido_large_text_v1')==='1'?'1':'0';setTextSize(Number(v)>=1?1:0,{persist:false});})();
document.addEventListener('DOMContentLoaded',()=>setTextSize(document.body.classList.contains('large-text')?1:0,{persist:false}));


/* ---------- 11. 住宿設施（浴缸／洗衣機／早餐／晚餐） ---------- */
const HOTEL_AMENITIES=[
  {id:'bath',label:'浴缸',yes:'🛁 有浴缸',no:'🚿 無浴缸'},
  {id:'laundry',label:'洗衣機'},
  {id:'breakfast',label:'早餐',yes:'🍳 有早餐',no:'🍳 無早餐'},
  {id:'dinner',label:'晚餐',yes:'🍽️ 有晚餐',no:'🍽️ 無晚餐'}
];
/* hk98：洗衣機分 付費／免費／無。舊資料 yes＝免費；舊的 no 是「無免費洗衣機」，分不出付費還是沒有，照原意顯示，等家人重選 */
const AMEN_LAUNDRY={paid:['yes','付費','付費'],yes:['yes','免費','免費'],none:['no','無','無'],no:['no','✕','無免費']};
/* hk118：OMO5 兩晚共用一張旅館資料，但只有第一晚含早餐，所以早餐拆成兩個早上各記一格；家人可在編輯模式改 */
const BF_NIGHTS=[{id:'bf_n1',icon:'breakfast',label:'2/12 早餐',day:7,def:'yes'},{id:'bf_n2',icon:'breakfast',label:'2/13 早餐',day:8,def:'no'}];
function isOmoStay(key){return canonSpotKey(key)===canonSpotKey('d7-s0');}
function amenList(key){return isOmoStay(key)?HOTEL_AMENITIES.flatMap(a=>a.id==='breakfast'?BF_NIGHTS:[a]):HOTEL_AMENITIES;}
function amenVal(key,a){const k=fieldOverrideKey(key,'amen_'+a.id);return Object.prototype.hasOwnProperty.call(fieldOverrideStore,k)?fieldOverrideStore[k]:a.def||null;}
function amenState(a,v){
  if(a.id==='laundry')return AMEN_LAUNDRY[v]||['ask','？','待確認'];
  return v==='yes'?['yes','✓','有']:v==='no'?['no','✕','無']:['ask','？','待確認'];
}
/* hk85：住宿設施先只顯示小圖示，點開才看文字；✓ 有、✕ 沒有、？ 待確認 */
let _amenOpen=false;
const amenSvg=d=>`<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const AMEN_ICON={
  bath:amenSvg('<path d="M3 12h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z"/><path d="M6 12V6a2 2 0 0 1 4 0"/><path d="M8.5 7.5h3M7 19l-1 2M17 19l1 2"/>'),
  laundry:amenSvg('<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="13.5" r="4.5"/><path d="M7 6.2h2M16.5 6.2h.5M8.6 14c1.2-1 2.2-1 3.4 0s2.2 1 3.4 0"/>'),
  breakfast:amenSvg('<path d="M4 10h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 11.5h1.5a2.3 2.3 0 0 1 0 4.6H17M8 3.5c-1 1.3 1 2.200 0 3.5M12.500 3.500c-1 1.300 1 2.200 0 3.500"/>'),
  dinner:amenSvg('<path d="M7 3v18M4.500 3v4.500a2.500 2.500 0 0 0 5 0V3M17 21V3c-2.300 1.200-3.500 4-3.500 7.500V13H17"/>')};
function hotelAmenityMini(key,btns){
  const all=amenList(key),one=all.some(a=>a.day===activeDay),ic=all.filter(a=>!one||a.day==null||a.day===activeDay).map(a=>{const t=amenState(a,amenVal(key,a));return `<span class="am-ic am-${t[0]}${t[1].length>1?' am-w':''}${t[1]==='付費'?' am-paid':''}" role="img" aria-label="${a.label}：${t[2]}">${AMEN_ICON[a.icon||a.id]}<b>${t[1]}</b></span>`;}).join('');
  return `<details class="amen-mini"${_amenOpen?' open':''} ontoggle="_amenOpen=this.open"><summary>${ic}<i class="fold-lb"></i></summary><div class="amen-row">${hotelAmenityChips(key)}</div></details>${btns||''}`;
}
function hotelAmenityChips(key){
  return amenList(key).map(a=>{
    const [cls,,txt]=amenState(a,amenVal(key,a));
    return `<button type="button" class="amen-chip amen-${cls}" onclick="cycleAmenity(event,'${key}','${a.id}')"><i></i><span>${a.label}</span><b>${txt}</b></button>`;
  }).join('');
}
function hotelAmenityBlock(key){
  return `<div class="info-item full-w hotel-amen"><div class="k">住宿設施<span class="amen-hint edit-only">（編輯模式下點一下可切換：待確認 → 有 → 無；洗衣機是 付費 → 免費 → 無）</span></div><div class="v amen-row">${hotelAmenityChips(key)}</div></div>`;
}
function cycleAmenity(event,key,id){
  event.stopPropagation();
  if(!document.body.classList.contains('mode-edit'))return;   /* 旅行模式只顯示，不誤觸更動 */
  const cur=amenVal(key,amenList(key).find(a=>a.id===id)||{id});
  const next=id==='laundry'?(cur==='paid'?'yes':cur==='yes'?'none':cur==='none'?null:'paid'):cur==null?'yes':cur==='yes'?'no':null;
  fieldOverrideStore[fieldOverrideKey(key,'amen_'+id)]=next;
  persistFieldOverrides();
  renderDayContent();
  setTimeout(()=>document.getElementById('spot-card-'+key)?.classList.add('open'),50);
}
/* hk99：入住／退房時間。預設是各旅館的一般時間（2026/12/30 查），房型或方案不同可以在編輯模式改；同一間連住幾晚一起改 */
const STAY_TIMES=[[/水[之の][謌歌]|MIZU/i,'15:00','10:00'],[/日航/,'15:00','11:00'],[/湖の栖/,'15:00','11:00'],[/山[鄉郷]|SHUN/i,'15:00','11:00'],[/OMO/i,'15:00','11:00']];
function stayTimes(key,name){const d=STAY_TIMES.find(x=>x[0].test(name||''))||[];return {cin:currentFieldValue(key,'cin',null)||d[1]||'',cout:currentFieldValue(key,'cout',null)||d[2]||''};}
function stayRun(i,name){let a=i,b=i;const has=x=>x>=0&&x<days.length&&dayStays(x).some(s=>s.name===name);while(has(a-1))a--;while(has(b+1))b++;return {a,b:b+1};}
function stayTimesHTML(i,s){
  const t=stayTimes(s.key,s.name),run=stayRun(i,s.name),dt=x=>days[x]?days[x].date+' ':'';
  const cell=(lb,d,v,after)=>`<span><small>${lb}</small><b>${dt(d)}${v?escHtml(v)+after:'待確認'}</b></span>`;
  return `<div class="stay-times">${cell('入住',run.a,t.cin,' 起')}${cell('退房',run.b,t.cout,' 前')}<button type="button" class="stay-quick-fix edit-only" onclick="editStayTimes(event,${i},'${s.key}')">改時間</button></div>`;
}
function editStayTimes(event,i,key){
  if(event)event.stopPropagation();
  const s=dayStays(i).find(x=>x.key===key);if(!s)return;const t=stayTimes(key,s.name),d=STAY_TIMES.find(x=>x[0].test(s.name))||[];
  openFormModal({title:'入住／退房時間：'+s.name,fields:[{id:'cin',label:'最早入住（例 15:00）',value:t.cin,placeholder:'15:00'},{id:'cout',label:'最晚退房（例 11:00）',value:t.cout,placeholder:'11:00'}],saveText:'儲存',
    onSave:v=>{
      const fix=x=>{const m=/^(\d{1,2})[:：]?(\d{2})$/.exec(x);return !x?'':m&&+m[1]<24&&+m[2]<60?m[1]+':'+m[2]:null;},a=fix(v.cin),b=fix(v.cout);
      if(a===null||b===null){alert('時間請寫成 15:00 這樣');return false;}
      days.forEach((_,x)=>dayStays(x).filter(o=>o.name===s.name).forEach(o=>[['cin',a,d[1]],['cout',b,d[2]]].forEach(([f,val,def])=>{const k=fieldOverrideKey(o.key,f);if(!val||val===def)delete fieldOverrideStore[k];else fieldOverrideStore[k]=val;})));
      persistFieldOverrides();renderDayContent();}});
}
function dayStays(i){
  const d=days[i],hidden=new Set(hiddenFixedSpotsStore[i]||[]),out=[];
  const add=(s,key)=>{if(s.cat!=='hotel'||hidden.has(key))return;const name=currentFieldValue(key,'name',s.name)||s.name;out.push({key,name,nav:currentFieldValue(key,'mapQuery',null)||name});};
  (d.spots||[]).forEach((s,j)=>add(s,`d${i}-m${j}`));
  (d.moreSpots||[]).forEach((s,j)=>{const k=moreKey(i,j);if(spotGone(s)||hidden.has(`d${i}-s${j}`))return;add(s,k);});
  (customSpotsStore[i]||[]).forEach((s,j)=>{if(!s.deleted)add(s,`d${i}-c${j}`);});
  return out;
}

/* ---------- 10. 照片位置調整 ---------- */
let photoPosStore=(()=>{try{return JSON.parse(localStorage.getItem('hokkaido_photo_pos'))||{};}catch(e){return {};}})();
function persistPhotoPos(){safeSetItem('hokkaido_photo_pos',photoPosStore);}
function photoPosAttr(url){
  const p=photoPosStore[url];if(!p)return '';
  const fit=p.fit==='contain'?'contain':'cover';
  const x=Math.min(100,Math.max(0,Number(p.x)));const y=Math.min(100,Math.max(0,Number(p.y)));
  return ` style="object-fit:${fit};object-position:${isNaN(x)?50:x}% ${isNaN(y)?50:y}%;"`;
}
function openPhotoPosEditor(event,btn){
  if(event)event.stopPropagation();
  const url=btn.dataset.src;
  const hw=16,hh=9;   /* 展開後的大封面是 16:9，以此比例預覽 */
  const cur=photoPosStore[url]||{};
  const st={x:isNaN(Number(cur.x))||cur.x==null?50:Number(cur.x),y:isNaN(Number(cur.y))||cur.y==null?50:Number(cur.y),fit:cur.fit==='contain'?'contain':'cover'};
  const fw=Math.min(360,window.innerWidth-56),fh=Math.round(fw*hh/hw);
  document.getElementById('photoPosModal')?.remove();
  const wrap=document.createElement('div');wrap.className='spot-edit-modal active';wrap.id='photoPosModal';
  wrap.innerHTML=`<div class="spot-edit-modal-card"><div class="spot-edit-modal-head"><h3>🖼️ 調整照片位置</h3><button class="spot-edit-modal-close" type="button" data-close>✕</button></div><p class="pp-help">用手指（或滑鼠）在下方畫面上<b>拖曳照片</b>，調整封面要露出哪一段。這裡看到的就是封面實際顯示的樣子。</p><div class="pp-frame" style="width:${fw}px;height:${fh}px;"><img src="${escAttr(url)}" draggable="false" alt=""></div><div class="pp-fit"><button type="button" data-fit="cover">填滿封面（會裁切邊緣）</button><button type="button" data-fit="contain">完整顯示整張照片</button></div><div class="spot-edit-modal-actions"><button type="button" class="spot-edit-reset" data-reset>還原預設</button><button type="button" class="spot-edit-save" data-save>💾 儲存位置</button></div></div>`;
  document.body.appendChild(wrap);
  const frame=wrap.querySelector('.pp-frame'),img=frame.querySelector('img');
  const apply=()=>{img.style.objectFit=st.fit;img.style.objectPosition=`${st.x}% ${st.y}%`;wrap.querySelectorAll('[data-fit]').forEach(b=>b.classList.toggle('active',b.dataset.fit===st.fit));frame.classList.toggle('no-drag',st.fit==='contain');};
  apply();
  const clamp=v=>Math.min(100,Math.max(0,v));
  let drag=null;
  frame.addEventListener('pointerdown',e=>{drag={sx:e.clientX,sy:e.clientY,x:st.x,y:st.y};try{frame.setPointerCapture(e.pointerId);}catch(_e){}});
  frame.addEventListener('pointermove',e=>{
    if(!drag||st.fit==='contain')return;
    const nw=img.naturalWidth,nh=img.naturalHeight;if(!nw||!nh)return;
    const scale=Math.max(fw/nw,fh/nh),ow=nw*scale-fw,oh=nh*scale-fh;
    if(ow>1)st.x=clamp(drag.x-(e.clientX-drag.sx)/ow*100);
    if(oh>1)st.y=clamp(drag.y-(e.clientY-drag.sy)/oh*100);
    apply();
  });
  const end=()=>{drag=null;};
  frame.addEventListener('pointerup',end);frame.addEventListener('pointercancel',end);
  wrap.querySelectorAll('[data-fit]').forEach(b=>b.onclick=()=>{st.fit=b.dataset.fit;apply();});
  const close=()=>{wrap.remove();flushPendingDayRender();};
  wrap.addEventListener('click',e=>{if(e.target===wrap)close();});
  wrap.querySelector('[data-close]').onclick=close;
  wrap.querySelector('[data-reset]').onclick=()=>{delete photoPosStore[url];persistPhotoPos();close();renderDayContent();};
  wrap.querySelector('[data-save]').onclick=()=>{photoPosStore[url]={x:Math.round(st.x),y:Math.round(st.y),fit:st.fit};persistPhotoPos();close();renderDayContent();};
}

/* ---------- 4. 可修改／刪除的交通提醒（環線頁） ---------- */
let transportCardsData=[];
let _transportSeed=[];
function parseTransportSeed(){
  const out=[];
  const pr=document.querySelector('.transport-principles');
  if(pr){
    const items=[...pr.querySelectorAll('.transport-principles-body ul li')].map(li=>li.textContent.trim());
    const links=[...pr.querySelectorAll('.transport-link-row a')].map(a=>({label:a.textContent.trim(),url:a.getAttribute('href')}));
    out.push({id:'tp-principles',kind:'principle',day:'',title:pr.querySelector('.transport-principles-head h4')?.textContent.trim()||'票券、叫車與搭乘原則',text:items.join('\n'),links});
  }
  document.querySelectorAll('.transport-grid .transport-card').forEach((card,i)=>{
    const day=card.querySelector('.transport-day')?.textContent.trim()||'';
    const body=card.querySelector(':scope > div:last-child');
    out.push({id:'tc-'+i+'-'+day.replace(/[^A-Za-z0-9]/g,''),kind:'card',day,title:body?.querySelector('h4')?.textContent.trim()||'交通提醒',text:body?.querySelector('p')?.textContent.trim()||'',links:[...(body?.querySelectorAll('.transport-link-row a')||[])].map(a=>({label:a.textContent.trim(),url:a.getAttribute('href')}))});
  });
  return out;
}
function initTransportCards(){
  _transportSeed=parseTransportSeed();
  let stored=null;try{stored=JSON.parse(localStorage.getItem('hokkaido_transport_cards'));}catch(e){}
  transportCardsData=Array.isArray(stored)?normalizeStructuredList('hokkaido_transport_cards',stored):structuredClone(_transportSeed);
  renderTransportCards();
}
function persistTransportCards(){safeSetItem('hokkaido_transport_cards',transportCardsData);}
const openTransportIds=new Set();
function tcLinksHTML(links){
  const ok=(links||[]).filter(l=>safeUrl(l.url));
  return ok.length?`<div class="transport-link-row">${ok.map(l=>`<a href="${escAttr(l.url)}" target="_blank" rel="noopener">${escHtml(l.label||l.url)}</a>`).join('')}</div>`:'';
}
function renderTransportCards(){
  const grid=document.querySelector('.transport-grid'),nav=document.getElementById('transportQuickNav');
  if(!grid)return;
  const cards=transportCardsData.filter(c=>c.kind==='card');
  grid.innerHTML=cards.map((c,i)=>`<details class="transport-card transport-card-compact" id="route-transport-${i}" ${openTransportIds.has(c.id)?'open':''} ontoggle="this.open?openTransportIds.add('${c.id}'):openTransportIds.delete('${c.id}')"><summary><span class="transport-day">${escHtml(c.day||'•')}</span><span class="transport-compact-title"><strong>${escHtml(c.title)}</strong><small>點擊查看提醒與官方連結</small></span><em>＋</em></summary><div class="transport-card-body"><p class="tc-text">${escHtml(c.text)}</p>${tcLinksHTML(c.links)}<div class="edit-only tc-edit-row"><button type="button" onclick="editTransportCard('${c.id}')">✎ 修改</button><button type="button" class="tc-del" onclick="deleteTransportCard('${c.id}')">🗑 刪除</button></div></div></details>`).join('')||'<div class="empty compact">目前沒有交通提醒。</div>';
  if(nav)nav.innerHTML=cards.map((c,i)=>`<button type="button" onclick="openRouteTransportCard(${i})">${escHtml(c.day||'•')}</button>`).join('');
  const pr=document.querySelector('.transport-principles'),p=transportCardsData.find(c=>c.kind==='principle');
  if(pr){
    pr.style.display=p?'':'none';
    if(p){
      const h=pr.querySelector('.transport-principles-head h4');if(h)h.textContent=p.title||'票券、叫車與搭乘原則';
      const body=pr.querySelector('.transport-principles-body');
      if(body)body.innerHTML=`<ul>${String(p.text||'').split('\n').filter(x=>x.trim()).map(x=>`<li>${escHtml(x)}</li>`).join('')}</ul>${tcLinksHTML(p.links)}<div class="edit-only tc-edit-row"><button type="button" onclick="editTransportCard('${p.id}')">✎ 修改</button><button type="button" class="tc-del" onclick="deleteTransportCard('${p.id}')">🗑 刪除</button></div>`;
    }
  }
  let row=document.getElementById('transportEditRow');
  if(!row){row=document.createElement('div');row.id='transportEditRow';row.className='edit-only tc-add-row';grid.insertAdjacentElement('afterend',row);}
  row.innerHTML='<button type="button" onclick="addTransportCard()">＋ 新增交通提醒</button><button type="button" onclick="restoreTransportCards()">↺ 還原預設內容</button>';
}
function transportCardFields(c){
  const isP=c.kind==='principle';
  return [
    ...(isP?[]:[{id:'day',label:'日期／標籤（例如 D3）',value:c.day}]),
    {id:'title',label:'標題',value:c.title},
    {id:'text',label:isP?'內容（每行一條）':'提醒內容',type:'textarea',rows:isP?7:5,value:c.text},
    {id:'links',label:'連結（每行一筆，格式：名稱 | 網址）',type:'textarea',rows:4,value:linksToText(c.links),placeholder:'JR 北海道運行情報 | https://www3.jrhokkaido.co.jp/webunkou/'}
  ];
}
function editTransportCard(id){
  const c=transportCardsData.find(x=>x.id===id);if(!c)return;
  openFormModal({title:'✎ 修改交通提醒',fields:transportCardFields(c),
    onSave:v=>{if(!v.title){alert('請輸入標題');return false;}Object.assign(c,{day:v.day??c.day,title:v.title,text:v.text,links:parseLinkLines(v.links)});persistTransportCards();renderTransportCards();},
    onDelete:()=>deleteTransportCard(id,true)});
}
function deleteTransportCard(id,skipConfirm){
  if(!skipConfirm&&!confirm('確定刪除這則交通提醒？（5 秒內可復原）'))return;
  const i=transportCardsData.findIndex(x=>x.id===id);if(i<0)return;
  const removed=transportCardsData.splice(i,1)[0];persistTransportCards();renderTransportCards();
  offerUndo('已刪除交通提醒',()=>{transportCardsData.splice(i,0,removed);persistTransportCards();renderTransportCards();});
}
function addTransportCard(){
  const c={id:newItemId('tc'),kind:'card',day:'',title:'',text:'',links:[]};
  openFormModal({title:'＋ 新增交通提醒',fields:transportCardFields(c),saveText:'💾 新增',
    onSave:v=>{if(!v.title){alert('請輸入標題');return false;}c.day=v.day||'';c.title=v.title;c.text=v.text;c.links=parseLinkLines(v.links);transportCardsData.push(c);openTransportIds.add(c.id);persistTransportCards();renderTransportCards();}});
}
function restoreTransportCards(){
  if(!confirm('要把交通提醒還原成原本內建的內容嗎？你新增與修改過的內容會被取代。'))return;
  const backup=structuredClone(transportCardsData);
  transportCardsData=structuredClone(_transportSeed);persistTransportCards();renderTransportCards();
  offerUndo('已還原預設交通提醒',()=>{transportCardsData=backup;persistTransportCards();renderTransportCards();});
}
/* 每日「🚉 交通」分頁：每個步驟可修改／刪除 */
function editTransportStep(sk){
  const o=(window._tpOrig||{})[sk];if(!o)return;
  const val=f=>currentFieldValue(sk,f,o[f])||o[f]||'';
  openFormModal({title:'✎ 修改交通步驟',fields:[{id:'from',label:'起點',value:val('from')},{id:'to',label:'終點',value:val('to')},{id:'mode',label:'交通方式／路線',value:val('mode')},{id:'time',label:'預估時間',value:val('time')},{id:'note',label:'備註',type:'textarea',rows:3,value:val('note')}],
    onSave:v=>{['from','to','mode','time','note'].forEach(f=>{fieldOverrideStore[fieldOverrideKey(sk,f)]=v[f]||null;});persistFieldOverrides();safeRenderDayContent();},
    onDelete:()=>deleteTransportStep(sk,true)});
}
function deleteTransportStep(sk,skipConfirm){
  if(!skipConfirm&&!confirm('確定刪除這個交通步驟？'))return;
  const k=fieldOverrideKey(sk,'hidden');fieldOverrideStore[k]='1';persistFieldOverrides();safeRenderDayContent();
  offerUndo('已刪除交通步驟',()=>{delete fieldOverrideStore[k];persistFieldOverrides();safeRenderDayContent();});
}
function restoreTransportSteps(dayIdx){
  if(!confirm('要還原這一天所有交通步驟的修改與刪除嗎？'))return;
  Object.keys(fieldOverrideStore).filter(k=>k.startsWith(`tp${dayIdx}-`)).forEach(k=>delete fieldOverrideStore[k]);
  persistFieldOverrides();renderDayContent();
}

/* ---------- 9. 吃·北海道／逛·北海道 ---------- */
let eatShopStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_eatshop'));return Array.isArray(v)?v:[];}catch(e){return [];}})();
function persistEatShop(){safeSetItem('hokkaido_eatshop',eatShopStore);}
/* (v51 已改寫) */
/* (v49 已改寫，見檔案後段) */
/* (v49 已改寫，見檔案後段) */
function eatShopFields(c,groups){
  return [
    {id:'name',label:'名稱',value:c.name},
    {id:'area',label:'放在哪個區域',type:'select',value:customArea(c),options:[{value:'',label:'（未分區）'},...groups.map(g=>({value:g.label,label:g.label}))]},
    {id:'note',label:'附註（營業時間、想點什麼、預約等）',type:'textarea',rows:3,value:c.note},
    {id:'mapQuery',label:'導航位置（地址、Google Maps 網址、經緯度或關鍵字；留空＝用名稱）',value:c.mapQuery}
  ];
}
function addEatShop(kind){
  const c={id:newItemId('es'),kind,name:'',area:'',note:'',mapQuery:''};
  openFormModal({title:'＋ 新增',fields:eatShopFields(c,stayGroups()),saveText:'💾 新增',onSave:v=>{if(!v.name){alert('請輸入名稱');return false;}Object.assign(c,v);eatShopStore.push(c);persistEatShop();renderDayContent();}});
}
function editEatShop(id){
  const c=eatShopStore.find(x=>x.id===id);if(!c)return;
  openFormModal({title:'✎ 修改',fields:eatShopFields(c,stayGroups()),onSave:v=>{if(!v.name){alert('請輸入名稱');return false;}Object.assign(c,v);persistEatShop();renderDayContent();},onDelete:()=>deleteEatShop(id,true)});
}
function deleteEatShop(id,skip){
  if(!skip&&!confirm('確定刪除？'))return;
  const i=eatShopStore.findIndex(x=>x.id===id);if(i<0)return;
  const removed=eatShopStore.splice(i,1)[0];persistEatShop();if(marksStore['es:'+id])setMark('es:'+id,{fav:0,status:'',info:'',remind:'',remindDate:''});renderDayContent();
  offerUndo('已刪除',()=>{eatShopStore.splice(i,0,removed);persistEatShop();renderDayContent();});
}

/* ---------- 5/6. 購物清單：五大分類、可改名與附註、旅行模式大圖圖庫 ---------- */
/* (v52 已改寫) */
/* (v52 已改寫) */
function shopGalMove(cat,dir){
  const t=document.querySelector(`.shop-gal-track[data-cat="${cat}"]`);if(!t)return;
  t.scrollBy({left:dir*t.clientWidth,behavior:'smooth'});
}
function updateShopGalCount(t){
  const el=t.parentElement.querySelector('.shop-gal-count');if(!el||!t.clientWidth)return;
  el.textContent=`${Math.round(t.scrollLeft/t.clientWidth)+1} / ${t.children.length}`;
}
/* (v52 已改寫) */
function editShopItem(i){
  const it=shopData[i];if(!it)return;
  openFormModal({title:'✎ 修改購物項目',fields:[
    {id:'name',label:'名稱',value:it.name},
    {id:'cat',label:'分類',type:'select',value:it.cat||'supermarket',options:Object.keys(SHOP_CATS).map(k=>({value:k,label:SHOP_CATS[k].label}))},
    {id:'location',label:'附註（品牌、規格、想買的店、預算…）',type:'textarea',rows:3,value:it.location||''}],
    onSave:v=>{if(!v.name){alert('請輸入名稱');return false;}it.name=v.name;it.cat=v.cat;it.location=v.location;persistShop();listSectionOpen.shop[v.cat]=true;renderShopList();},
    onDelete:()=>{delShop(i);}});
}
/* 舊版只有「超市／紀念品」，其他一律歸超市；購物清單顯示與分類都已擴充成五類 */

/* ---------- 7. 行李打包：每個大類下再分細項（可自訂） ---------- */
function packSubcatsFor(cat){
  const base=(PACK_SUBCATS[cat]||['其他']).filter(x=>x!=='其他');
  const extra=[];
  const src=window._packLive&&window._packLive[cat];
  if(src)src.forEach(it=>{if(it.subcat&&it.subcat!=='其他'&&!base.includes(it.subcat)&&!extra.includes(it.subcat))extra.push(it.subcat);});
  return [...base,...extra,'其他'];
}
const PACK_GUESS={
  '🎒 隨身背包':[['證件與金錢',/護照|機票|憑證|證|錢|現金|日幣|信用卡|IC|票券|保險|駕照|訂房/],['電子用品',/電|充|線|手機|耳機|轉接|網卡|SIM|Wi-?Fi/i],['機上用品',/頸枕|眼罩|耳塞|機上|筆/],['健康與隨身用品',/藥|口罩|傘|衛生|濕紙巾|眼鏡|水|暖暖包|護唇|面紙|消毒/]],
  '👜 手提行李':[['攝影器材',/相機|記憶卡|鏡頭|腳架|底片/],['電子用品',/電|充|線|平板|筆電|耳機/],['易碎／貴重物品',/貴重|易碎|珠寶|首飾|藥|眼鏡/],['衣物備用',/外套|衣|襪|保暖|圍巾/]],
  '🧳 託運行李':[['鞋襪與配件',/鞋|襪|圍巾|手套|帽|腰帶/],['外套與保暖層',/外套|羽絨|刷毛|毛衣|中層|保暖|發熱/],['上衣與褲裝',/上衣|褲|裙|T恤|襯衫|睡衣|內衣|內褲/],['盥洗與保養',/盥洗|牙|洗|保濕|護唇|保養|乳|防曬|刮鬍|化妝|隱形/],['藥品與備品',/藥|備品|針線|塑膠袋|折疊袋/]]
};
function guessPackSubcat(cat,name){
  const rules=PACK_GUESS[cat]||[];
  for(const [sub,re] of rules)if(re.test(name||''))return sub;
  return null;
}
/* 舊資料的細項預設是每類第一項；沒手動指定過的品項依名稱自動歸到合適細項（只影響顯示，不改資料） */
function effectivePackSubcat(cat,it,subcats){
  const first=subcats[0];let sub=it.subcat||first;
  if(!it.manual&&sub===first){const g=guessPackSubcat(cat,it.name);if(g&&subcats.includes(g))sub=g;}
  return subcats.includes(sub)?sub:'其他';
}
function renderPackSubcatChips(){
  const el=document.getElementById('packSubcatChips');if(!el)return;
  const list=packSubcatsFor(window._packSelectedCat).slice();
  const sel=window._packSelectedSubcat;
  if(sel&&!list.includes(sel))list.splice(list.length-1,0,sel);
  if(!sel)window._packSelectedSubcat=list[0];
  el.innerHTML=list.map(s=>`<button class="pack-subcat-chip ${s===window._packSelectedSubcat?'active':''}" onclick="choosePackSubcat('${jsQuote(s)}')">${escHtml(s)}</button>`).join('')+`<button class="pack-subcat-chip add" onclick="addPackSubcat()">＋ 新細項</button>`;
}
function addPackSubcat(){
  const n=(prompt('新細項名稱（例如：嬰幼兒用品、登山裝備）','')||'').trim();
  if(!n)return;
  window._packSelectedSubcat=n;renderPackSubcatChips();
}
function editPackItem(cat,i){
  const it=packData[cat][i];if(!it)return;
  const subcats=packSubcatsFor(cat);
  openFormModal({title:'✎ 修改行李品項',fields:[
    {id:'name',label:'品項名稱',value:it.name},
    {id:'subcat',label:'細項分類',type:'select',value:effectivePackSubcat(cat,it,subcats),options:subcats.map(s=>({value:s,label:s}))},
    {id:'newsub',label:'或建立新細項（留空則使用上方選擇）',value:''}],
    onSave:v=>{if(!v.name){alert('請輸入品項名稱');return false;}it.name=v.name;it.subcat=v.newsub||v.subcat;it.manual=true;persistPack();renderPackList();},
    onDelete:()=>delPack(cat,i)});
}


/* ---------- 備份／還原／每日本機快照（參考紐西蘭版） ---------- */
const SNAPSHOT_KEY='hokkaido_snapshots_v1';
function collectBackup(){
  const data={};
  SYNC_KEYS.forEach(k=>{const v=localValueForKey(k);if(v!=null)data[k]=v;});
  return {app:'hokkaido-trip',version:47,exportedAt:new Date().toISOString(),data};
}
function backupSummary(b){
  const d=(b&&b.data)||{};
  const n=k=>{const v=d[k];return !v?0:Array.isArray(v)?v.length:Object.keys(v).length;};
  return `筆記 ${n('hokkaido_notes')}・自訂景點 ${Object.values(d.hokkaido_custom_spots||{}).reduce((a,x)=>a+(x||[]).length,0)}・購物 ${n('hokkaido_shop')}・行李 ${Object.values(d.hokkaido_pack||{}).reduce((a,x)=>a+(x||[]).length,0)}・交通提醒 ${n('hokkaido_transport_cards')}`;
}
function downloadBackup(){
  const b=collectBackup();
  const blob=new Blob([JSON.stringify(b,null,1)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download=`hokkaido-trip-backup-${new Date().toISOString().slice(0,10)}.json`;
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
async function applyBackupData(data){
  cloudSync.applyingRemote=true;
  try{
    for(const k of SYNC_KEYS){
      if(!(k in data))continue;
      const v=normalizeSyncValue(k,data[k]);
      replaceLocalJson(k,v);applyStoreUpdate(k,JSON.stringify(v));
    }
  }finally{cloudSync.applyingRemote=false;}
  /* 還原＝以備份為準：直接覆蓋雲端（不做合併），並重設同步基準，否則刪除的項目會被雲端補回來 */
  if(cloudSync.enabled){
    for(const k of SYNC_KEYS){
      if(!(k in data))continue;
      try{const t=await restUpsert(k,normalizeSyncValue(k,data[k]));setSyncMeta(k,t);setSyncBase(k,normalizeSyncValue(k,data[k]));}
      catch(e){console.error('還原後同步失敗',k,e);updateSyncStatus(e);}
    }
  }
  renderDayChips();renderDayContent();renderPackList();renderShopList();renderRulesList();renderDocsList();renderTransportCards();renderLive();renderMarksBar();
}
function restoreBackupFromObject(obj,label){
  const b=obj&&obj.data&&obj.app==='hokkaido-trip'?obj:null;
  if(!b){alert('這不是有效的北海道行程備份檔。');return;}
  if(!confirm(`要還原「${label}」嗎？\n\n備份內容：${backupSummary(b)}\n\n目前這台裝置與雲端的資料會被備份內容取代。系統會先自動存一份「還原前」快照，之後還能從快照救回。`))return;
  saveSnapshot('還原前自動備份',true);
  applyBackupData(b.data).then(()=>alert('✅ 已還原。'));
}
function restoreBackupFile(ev){
  const f=ev.target.files&&ev.target.files[0];ev.target.value='';if(!f)return;
  const r=new FileReader();
  r.onload=()=>{try{restoreBackupFromObject(JSON.parse(r.result),f.name);}catch(e){alert('備份檔讀取失敗：'+e.message);}};
  r.readAsText(f);
}
/* hk53：快照改存 IndexedDB，不再佔用各網站共用的 5MB */
async function readSnapshots(){
  let old=[];try{old=JSON.parse(localStorage.getItem(SNAPSHOT_KEY))||[];}catch(e){}
  if(!Array.isArray(old))old=[];
  try{
    let list=(await TripStore.get(SNAPSHOT_KEY))||[];
    if(old.length){
      const ids=new Set(list.map(x=>x.id));
      list=[...list,...old.filter(x=>!ids.has(x.id))].sort((a,b)=>String(b.at).localeCompare(String(a.at)));
      await TripStore.set(SNAPSHOT_KEY,list);localStorage.removeItem(SNAPSHOT_KEY);
    }
    return list;
  }catch(e){return old;}
}
let snapQueue=Promise.resolve();
function saveSnapshot(label,force){
  const bk=collectBackup(),now=new Date().toISOString(),today=now.slice(0,10);   /* 先取當下內容，再慢慢寫入 */
  return snapQueue=snapQueue.then(async()=>{
    const list=await readSnapshots();
    if(!force&&list.some(x=>x.day===today&&x.label==='每日自動'))return;
    if(!force&&!Object.keys(bk.data).length)return;   /* 空資料不存，避免把好的快照擠掉 */
    list.unshift({id:newItemId('sn'),day:today,label:label||'每日自動',at:now,backup:bk});
    await TripStore.set(SNAPSHOT_KEY,list.slice(0,5));
  }).catch(e=>console.warn('快照儲存失敗',e));
}
/* ---------- 儲存空間 ---------- */
function mb(n){return (n/1048576).toFixed(n<104858?2:1)+' MB';}
function downloadJSON(name,obj){const u=URL.createObjectURL(new Blob([JSON.stringify(obj)],{type:'application/json'})),l=document.createElement('a');l.href=u;l.download=name;document.body.appendChild(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(u),5000);}
async function openStoragePanel(){
  closeToolsSheet();
  document.getElementById('storagePanel')?.remove();
  const u=TripStore.usage(),pct=Math.min(100,Math.round(u.total/u.limit*100));
  let arch=[];try{arch=await TripStore.archived();}catch(e){}
  const w=document.createElement('div');w.id='storagePanel';w.className='sheet-wrap';
  w.innerHTML=`<div class="sheet" role="dialog" aria-label="儲存空間"><div class="sheet-grab"></div><div class="sheet-head"><b>儲存空間</b><button type="button" data-close aria-label="關閉">✕</button></div><div class="sheet-body">
    <section><p class="st-total">用了約 <b>${mb(u.total)}</b>，上限約 5 MB</p><div class="st-bar"><i style="width:${pct}%"></i></div>
    <div class="sheet-row one"><button type="button" data-tidy>整理空間</button></div>
    <p class="sheet-note">把其他旅遊網站較舊的快照搬到另一個比較大的空間，每個網站留最新一份。行程、筆記、照片都不會動。</p></section>
    <section><h4>哪個網站用了多少</h4>${u.sites.map((s,i)=>`<div class="st-row"><span><b>${escHtml(s.name)}</b><small>${mb(s.size)}${s.snap>10240?`，其中快照 ${mb(s.snap)}`:''}</small></span>${/這個網站|其他/.test(s.name)?'':`<button type="button" data-clear="${i}">下載後清掉</button>`}</div>`).join('')}
    <p class="sheet-note">「下載後清掉」只清這台裝置上的資料，適合已經不用的舊網站。舊的紐西蘭 2026 如果沒有開家人同步，資料只在這台裝置上，請先確認下載的檔案有存好。</p></section>
    ${arch.length?'<section><h4>搬走的舊快照</h4><div class="sheet-row one"><button type="button" data-arch>下載舊快照</button></div></section>':''}
  </div></div>`;
  document.body.appendChild(w);
  w.onclick=e=>{if(e.target===w)w.remove();};w.querySelector('[data-close]').onclick=()=>w.remove();
  w.querySelector('[data-tidy]').onclick=async e=>{
    e.target.disabled=true;e.target.textContent='整理中…';
    let freed=0;try{await readSnapshots();freed=await TripStore.tidy();}catch(err){alert('整理沒有完成，資料都沒有動。\n'+(err&&err.message||err));}
    afterStorageFreed();await openStoragePanel();
    showToast(freed>1024?`清出 ${mb(freed)}`:'沒有可以搬的舊快照了，可以清掉不用的舊網站');
  };
  w.querySelectorAll('[data-clear]').forEach(b=>b.onclick=()=>{
    const s=u.sites[+b.dataset.clear],data={};s.keys.filter(k=>!/session|trusted/.test(k)).forEach(k=>data[k]=localStorage.getItem(k));
    downloadJSON(`${s.name}-${new Date().toISOString().slice(0,10)}.json`,{site:s.name,savedAt:new Date().toISOString(),localStorage:data});
    setTimeout(()=>{
      if(!confirm(`備份檔已經開始下載。\n\n確認檔案有存好之後，再按「確定」清掉這台裝置上「${s.name}」的資料。\n\n還沒同步到雲端的內容會一起清掉，之後打開那個網站要重新登入。`))return;
      s.keys.forEach(k=>localStorage.removeItem(k));afterStorageFreed();openStoragePanel();showToast(`已清掉「${s.name}」`);
    },1200);
  });
  const ab=w.querySelector('[data-arch]');if(ab)ab.onclick=async()=>{const o={};for(const k of arch)o[k.replace('archive:','')]=await TripStore.get(k);downloadJSON('旅遊網站舊快照.json',o);};
}
/* 有空間了：把剛才沒寫進去的補寫，登入資料也搬回來 */
function afterStorageFreed(){
  if(familyAuthSession)storeSession(JSON.stringify(familyAuthSession));
  for(const [k,v] of [...staleLocal])try{localStorage.setItem(k,JSON.stringify(v));staleLocal.delete(k);}catch(e){}
  let ok=true;try{localStorage.setItem('hokkaido_probe','x'.repeat(20000));}catch(e){ok=false;}localStorage.removeItem('hokkaido_probe');
  if(ok)document.getElementById('storageBanner')?.remove();
}
async function showSnapshots(){
  const list=await readSnapshots();
  if(!list.length){alert('這台裝置目前沒有快照。網站每天第一次開啟時會自動保留最近 5 份。');return;}
  const wrap=document.createElement('div');wrap.className='spot-edit-modal active';wrap.id='formModal';
  wrap.addEventListener('click',e=>{if(e.target===wrap)closeFormModal();});
  wrap.innerHTML=`<div class="spot-edit-modal-card"><div class="spot-edit-modal-head"><h3>🕘 本機快照</h3><button class="spot-edit-modal-close" type="button" data-close>✕</button></div><div class="spot-edit-modal-body">${list.map(x=>`<div class="snap-row"><div><strong>${escHtml(x.label)}</strong><small>${new Date(x.at).toLocaleString('zh-TW',{hour12:false})}</small><small>${escHtml(backupSummary(x.backup))}</small></div><button type="button" data-snap="${x.id}">還原</button></div>`).join('')}</div></div>`;
  document.body.appendChild(wrap);
  wrap.querySelector('[data-close]').onclick=()=>closeFormModal();
  wrap.querySelectorAll('[data-snap]').forEach(b=>b.onclick=()=>{const x=list.find(s=>s.id===b.dataset.snap);closeFormModal(true);if(x)restoreBackupFromObject(x.backup,x.label+' '+new Date(x.at).toLocaleDateString('zh-TW'));});
}
document.addEventListener('keydown',e=>{
  if(e.key==='/'&&!/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'')&&!document.activeElement?.isContentEditable){
    const el=document.getElementById(window.innerWidth>=1050?'globalSearchDesktop':'globalSearchMobile');
    if(el){e.preventDefault();setTab('itinerary');el.focus();}
  }
});
setTimeout(()=>{try{saveSnapshot();}catch(e){}},4000);

/* ---------- 8. 天氣：JMA 模型＋ tenki.jp 連結 ---------- */
const TENKI_LINKS={
  Chitose:'https://tenki.jp/forecast/1/2/1400/1224/',
  Sapporo:'https://tenki.jp/forecast/1/2/1400/1100/',
  Toya:'https://tenki.jp/forecast/1/4/2100/1584/',
  Zenibako:'https://tenki.jp/forecast/1/2/1600/1203/',
  Otaru:'https://tenki.jp/forecast/1/2/1600/1203/'
};

/* =====================================================================
   v48：收藏／預約狀態／提醒、自駕即時路況、版本與同步比對
   ===================================================================== */
const APP_VERSION='hk148-2027-01-01';

/* ---------- 收藏 ★／預約狀態／提醒 ---------- */
let marksStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_marks'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistMarks(){safeSetItem('hokkaido_marks',marksStore);}
const BOOK_STATUS={todo:{label:'🔖 待訂',cls:'todo'},booked:{label:'✅ 已訂',cls:'booked'},paid:{label:'💳 已付款',cls:'paid'}};
function marksFor(key){return marksStore[key]||{};}
function setMark(key,patch){
  const m={...marksFor(key),...patch};
  ['fav','status','info','remind','remindDate'].forEach(f=>{if(!m[f])delete m[f];});
  if(Object.keys(m).length)marksStore[key]=m;else delete marksStore[key];
  persistMarks();renderMarksBar();
}
function localDateStr(d=new Date()){const p=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;}
function toggleFav(event,key){
  if(event){event.stopPropagation();event.preventDefault();}
  const on=!marksFor(key).fav;
  setMark(key,{fav:on?1:0});
  document.querySelectorAll('[data-fav]').forEach(b=>{if(b.dataset.fav===String(key)){b.classList.toggle('on',on);b.textContent=on?'★':'☆';b.setAttribute('aria-pressed',on);}});
  renderMarksBar();
  if(typeof activeDay==='string'&&window._eatFavOnly)renderDayContent();
}
function favBtnHTML(key,extra=''){const on=!!marksFor(key).fav;return `<button type="button" class="mark-star ${extra} ${on?'on':''}" data-fav="${escAttr(key)}" aria-pressed="${on}" aria-label="收藏" onclick="toggleFav(event,'${jsQuote(key)}')">${on?'★':'☆'}</button>`;}
/* 京都 v104：有預約資訊的，卡片不用展開就看得到（最多兩行，點開看完整） */
/* hk38：「日文名（中文名）」拆成兩行，中文名小一點放下面；字放大時不會出現「）」單獨一行 */
function spotTitleHTML(name){
  const s=String(name||'');const m=s.match(/^(.+?)\s*[（(]([^（）()]{1,24})[）)]\s*$/);
  return m?`${escHtml(m[1])}<span class="t-sub">${escHtml(m[2])}</span>`:escHtml(s);
}
function bookPeekHTML(key){const m=marksFor(key);if(!m.info)return '';const s=BOOK_STATUS[m.status];return `<div class="book-peek${s?' '+s.cls:''}"><span aria-hidden="true">📌</span><span>${escHtml(String(m.info).trim())}</span></div>`;}
/* hk92：這趟停駛的設施，卡片名稱旁直接標出來（家人改過內容也照樣顯示） */
/* hk112：這趟確定去不了的，移出今日亮點，另外灰階列在最下面，不放導航 */
function isCancelledSpot(key,spot){return !!spot&&/有珠山(纜車|ロープウェイ)/.test((spot.name||'')+' '+(currentFieldValue(key,'name',spot.name)||''));}
function cancelledHTML(i){
  const list=getNaturalList(i,'main',true).filter(o=>isCancelledSpot(o.key,o.spot));if(!list.length)return '';
  return `<div class="cancel-box"><h4>這次去不了</h4>${list.map(o=>`<div class="cancel-card" id="spot-card-${o.key}"><img src="${escAttr(coverUrlFor(o.key,o.spot)||FALLBACK_IMAGE)}" alt="" loading="lazy" onerror="imageErrorFallback(this)"><div><b>已取消</b><h5>${escHtml(currentFieldValue(o.key,'name',o.spot.name)||o.spot.name)}</h5><p>${wrapWords(currentFieldValue(o.key,'hours',o.spot.hours)||'')}</p></div></div>`).join('')}</div>`;
}
function closedChipHTML(key){const o=typeof spotByKey==='function'?spotByKey(key):null;return o&&/有珠山(纜車|ロープウェイ)/.test(o.name||'')?'<span class="book-chip stop">停駛</span>':'';}
function statusChipHTML(key){const m=marksFor(key),s=BOOK_STATUS[m.status];return closedChipHTML(key)+(isBackupShop(key)?'<span class="book-chip backup">備選</span>':'')+(s?`<span class="book-chip ${s.cls}">${s.label}</span>`:'');}
function marksBoxHTML(key){
  const m=marksFor(key),s=BOOK_STATUS[m.status];
  const has=!!(s||m.info||m.remind);
  const rows=[];
  if(s)rows.push(`<div class="mb-row"><span class="book-chip ${s.cls}">${s.label}</span>${m.info?`<span class="mb-info">${escHtml(m.info)}</span>`:''}</div>`);
  else if(m.info)rows.push(`<div class="mb-row"><span class="mb-info">${escHtml(m.info)}</span></div>`);
  if(m.remind)rows.push(`<div class="mb-row remind">⏰ ${m.remindDate?`<b>${escHtml(m.remindDate)}</b> `:''}${escHtml(m.remind)}</div>`);
  return `<div class="marks-box ${has?'':'is-empty'}" onclick="event.stopPropagation()">${rows.join('')}<button type="button" class="edit-only mb-edit" onclick="event.stopPropagation();editMarks('${jsQuote(key)}')">📌 設定預約／提醒</button></div>`;
}
/* (v51 已改寫) */
function editMarks(key){
  const m=marksFor(key);
  openFormModal({title:'📌 預約／提醒：'+markLabel(key),fields:[
    {id:'status',label:'預約狀態',type:'select',value:m.status||'',options:[{value:'',label:'（不需要預約／未設定）'},{value:'todo',label:'🔖 待訂'},{value:'booked',label:'✅ 已訂'},{value:'paid',label:'💳 已付款'}]},
    {id:'info',label:'預約資訊（時間、人數、確認碼、電話…）',type:'textarea',rows:3,value:m.info||''},
    {id:'remindDate',label:'提醒日期（選填，格式 2026-12-01；當天會在行程頁最上方提醒）',value:m.remindDate||'',placeholder:'2026-12-01'},
    {id:'remind',label:'提醒內容（例如：出發前 3 天要打電話確認）',type:'textarea',rows:2,value:m.remind||''}],
    onSave:v=>{
      if(v.remindDate&&!/^\d{4}-\d{2}-\d{2}$/.test(v.remindDate)){alert('提醒日期格式請填 2026-12-01 這樣的年-月-日');return false;}
      setMark(key,{status:v.status,info:v.info,remindDate:v.remindDate,remind:v.remind});
      renderMarksBar();safeRenderDayContent();
    },
    onDelete:()=>{setMark(key,{status:'',info:'',remindDate:'',remind:''});renderMarksBar();safeRenderDayContent();}});
}
/* 所有「可被標記」的項目：景點（含自訂）與吃逛收藏 */
function markTargets(){
  const map=new Map();
  allSearchableSpots().forEach(it=>{if(it.listType==='transport')return;map.set(it.key,{name:it.name,dayIdx:it.dayIdx,listType:it.listType});});
  eatShopStore.forEach(c=>map.set('es:'+c.id,{name:c.name,kind:c.kind}));
  return map;
}
function marksCounts(){
  const t=markTargets(),c={fav:0,todo:0,booked:0,remind:0};
  Object.entries(marksStore).forEach(([k,m])=>{
    if(!t.has(k))return;
    if(m.fav)c.fav++;if(m.status==='todo')c.todo++;if(m.status==='booked'||m.status==='paid')c.booked++;if(m.remind)c.remind++;
  });
  return c;
}
/* (v49 已改寫，見檔案後段) */
/* (v49 已改寫，見檔案後段) */
function todayRemindHTML(){
  const today=localDateStr(),t=markTargets(),items=[];
  Object.entries(marksStore).forEach(([k,m])=>{
    if(!m.remind||!t.has(k))return;
    const x=t.get(k);
    if(m.remindDate?m.remindDate===today:(x.dayIdx===activeDay))items.push({name:x.name,text:m.remind});
  });
  if(!items.length)return '';
  return `<div class="remind-banner"><b>⏰ 提醒</b>${items.map(i=>`<div>${escHtml(i.name)}：${escHtml(i.text)}</div>`).join('')}</div>`;
}

/* ---------- 自駕即時路況與緊急聯絡（可修改、刪除、新增、還原） ---------- */
const LIVE_SEED=[
  {id:'lv-jr',kind:'link',group:'交通即時狀況',title:'JR 北海道 列車運行情報',text:'大雪、強風時的停駛與延誤以此為準；移動日早上先看一次。',url:'https://www3.jrhokkaido.co.jp/webunkou/'},
  {id:'lv-road',kind:'link',group:'交通即時狀況',title:'北の道ナビ（北海道道路情報）',text:'國道通行止め、路面攝影機與積雪狀況；搭巴士或自駕前確認。',url:'https://northern-road.ceri.go.jp/navi/'},
  {id:'lv-cts',kind:'link',group:'交通即時狀況',title:'新千歲機場 官方網站',text:'去回程日確認航班狀態與機場交通。',url:'https://www.new-chitose-airport.jp/'},
  {id:'lv-jartic',kind:'link',group:'交通即時狀況',title:'JARTIC 日本道路交通情報',text:'全國道路壅塞與規制，可看行進路線整體狀況。',url:'https://www.jartic.or.jp/'},
  {id:'lv-jma',kind:'link',group:'天氣警報',title:'氣象廳 警報・注意報',text:'大雪、暴風雪、低溫警報以此為準；可切換到石狩・後志・胆振地方。',url:'https://www.jma.go.jp/bosai/warning/'},
  {id:'lv-rule',kind:'rule',group:'看到警示時怎麼決定',title:'大雪日判斷順序',text:'1. 暴風雪警報：取消郊外行程，留在市區與地下街。\n2. JR／巴士停駛：先看恢復預估，必要時改住一晚或改搭其他路線，不要在雪中久等。\n3. 回程日遇大雪：提早前往機場，並先查航空公司改票規定。'}
];
let liveData=[];
function initLive(){
  let stored=null;try{stored=JSON.parse(localStorage.getItem('hokkaido_livelinks'));}catch(e){}
  liveData=Array.isArray(stored)?normalizeStructuredList('hokkaido_livelinks',stored):structuredClone(LIVE_SEED);
  /* hk28：北の道ナビ網址已改（2024/3/29），舊網址自動換新 */
  let fixedUrl=false;liveData.forEach(x=>{if(x&&typeof x.url==='string'&&/\/\/(www\.)?northern-road\.jp\//.test(x.url)){x.url=x.url.replace(/\/\/(www\.)?northern-road\.jp\//,'//northern-road.ceri.go.jp/');fixedUrl=true;}});
  if(fixedUrl&&Array.isArray(stored))persistLive();
  const before=liveData.length;
  liveData=liveData.filter(x=>x.id!=='lv-emg'&&x.group!=='緊急聯絡');   /* 已移除「緊急聯絡」欄 */
  if(Array.isArray(stored)&&liveData.length!==before)persistLive();
  renderLive();
}
function persistLive(){safeSetItem('hokkaido_livelinks',liveData);}
function renderLive(){
  const wrap=document.getElementById('liveRoadWrap');if(!wrap)return;
  const groups=[];liveData.forEach(it=>{let g=groups.find(x=>x.name===it.group);if(!g){g={name:it.group||'其他',items:[]};groups.push(g);}g.items.push(it);});
  wrap.innerHTML=groups.map(g=>`<div class="live-group"><h4>${escHtml(g.name)}</h4>${g.items.map(it=>{
    const editBtns=`<div class="edit-only tc-edit-row"><button type="button" onclick="editLive('${it.id}')">✎ 修改</button><button type="button" class="tc-del" onclick="deleteLive('${it.id}')">🗑 刪除</button></div>`;
    if(it.kind==='rule')return `<div class="live-rule"><strong>${escHtml(it.title)}</strong><p class="tc-text">${escHtml(it.text)}</p>${editBtns}</div>`;
    const u=safeUrl(it.url);
    return `<div class="live-link">${u?`<a href="${escAttr(u)}" target="_blank" rel="noopener"><strong>${escHtml(it.title)}</strong><small>${escHtml(it.text)}</small></a>`:`<div><strong>${escHtml(it.title)}</strong><small>${escHtml(it.text)}</small></div>`}${editBtns}</div>`;
  }).join('')}</div>`).join('')||'<div class="empty compact">目前沒有項目。</div>';
  wrap.insertAdjacentHTML('beforeend','<div class="edit-only tc-add-row"><button type="button" onclick="addLive()">＋ 新增</button><button type="button" onclick="restoreLive()">↺ 還原預設內容</button></div>');
}
function liveFields(it){
  return [{id:'group',label:'分類',value:it.group},{id:'title',label:'標題',value:it.title},{id:'text',label:'說明',type:'textarea',rows:it.kind==='rule'?7:3,value:it.text},...(it.kind==='rule'?[]:[{id:'url',label:'網址（https://…）',value:it.url}])];
}
function editLive(id){
  const it=liveData.find(x=>x.id===id);if(!it)return;
  openFormModal({title:'✎ 修改',fields:liveFields(it),onSave:v=>{if(!v.title){alert('請輸入標題');return false;}if(it.kind!=='rule'&&v.url&&!safeUrl(v.url)){alert('網址需以 http:// 或 https:// 開頭');return false;}Object.assign(it,{group:v.group||'其他',title:v.title,text:v.text,url:it.kind==='rule'?'':v.url});persistLive();renderLive();},onDelete:()=>deleteLive(id,true)});
}
function deleteLive(id,skip){
  if(!skip&&!confirm('確定刪除？（5 秒內可復原）'))return;
  const i=liveData.findIndex(x=>x.id===id);if(i<0)return;
  const removed=liveData.splice(i,1)[0];persistLive();renderLive();
  offerUndo('已刪除',()=>{liveData.splice(i,0,removed);persistLive();renderLive();});
}
function addLive(){
  const it={id:newItemId('lv'),kind:'link',group:'官方即時路況',title:'',text:'',url:''};
  openFormModal({title:'＋ 新增連結',fields:liveFields(it),saveText:'💾 新增',onSave:v=>{if(!v.title){alert('請輸入標題');return false;}if(v.url&&!safeUrl(v.url)){alert('網址需以 http:// 或 https:// 開頭');return false;}Object.assign(it,{group:v.group||'其他',title:v.title,text:v.text,url:v.url});liveData.push(it);persistLive();renderLive();}});
}
function restoreLive(){
  if(!confirm('要還原成內建的路況連結與判斷規則嗎？你新增與修改的內容會被取代。'))return;
  const backup=structuredClone(liveData);liveData=structuredClone(LIVE_SEED);persistLive();renderLive();
  offerUndo('已還原預設',()=>{liveData=backup;persistLive();renderLive();});
}

/* ---------- 版本與同步狀態、雲端比對（解決「家人看到的不一樣」） ---------- */
function stableStr(v){
  if(Array.isArray(v))return '['+v.map(stableStr).join(',')+']';
  if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stableStr(v[k])).join(',')+'}';
  return JSON.stringify(v===undefined?null:v);
}
function fmtTime(ms){return ms?new Date(ms).toLocaleString('zh-TW',{hour12:false,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'尚未';}
async function renderDeviceStatus(){
  const el=document.getElementById('deviceStatusBody');if(!el)return;
  let swState='不支援';
  if(navigator.serviceWorker){try{const reg=await navigator.serviceWorker.getRegistration();swState=reg?(navigator.serviceWorker.controller?'已啟用（離線可用）':'已註冊，重新整理後啟用'):'未註冊';}catch(e){swState='無法取得';}}
  const email=(typeof familyAuthSession!=='undefined'&&familyAuthSession&&familyAuthSession.email)||(readAuthSession()&&readAuthSession().email)||'未登入';
  const rows=[['網站版本',APP_VERSION],['舊雲端照片',(()=>{let n=0;try{const all=SYNC_KEYS.map(k=>localStorage.getItem(k)||'').join(' ');n=new Set(all.match(/https:\/\/ieiiqpscadmgyaupnbsn\.supabase\.co\/storage\/v1\/object\/public\/[^\s"'\\\]\)<>]+/g)||[]).size;}catch(e){}return n?`還有 ${n} 張等舊雲端恢復後搬過來`:'都已搬到新雲端';})()],['登入帳號',email],['雲端同步',cloudSync.enabled?'已連線':'未連線（離線或未登入）'],['最後成功同步',fmtTime(cloudSync.lastOk)],['離線快取',swState],['網路',navigator.onLine?'線上':'離線']];
  el.innerHTML=rows.map(([k,v])=>`<div class="ds-row"><span>${k}</span><b>${escHtml(v)}</b></div>`).join('');
}
async function forceRefreshApp(){
  /* hk73：已存在手機的照片（hokkaido-images-persist）不再清掉：舊雲端暫停時，那是唯一看得到的那份 */
  if(!confirm('會清除這台裝置的網站快取並重新載入，取得最新版本。你的行程資料、照片與登入狀態不會被刪除。要繼續嗎？'))return;
  try{if(navigator.serviceWorker){const reg=await navigator.serviceWorker.getRegistration();if(reg)await reg.unregister();}}catch(e){}
  try{if(window.caches){const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith('hokkaido-')&&!k.endsWith('-local-media')&&k!=='hokkaido-images-persist').map(k=>caches.delete(k)));}}catch(e){}
  location.reload();
}
async function syncNowManual(){
  if(!cloudSync.enabled){alert('目前沒有連上雲端同步。請確認網路與登入狀態。');return;}
  try{await flushCloudPush();await pollCloudChanges();cloudSync.lastOk=Date.now();renderDeviceStatus();alert('✅ 已同步。');}
  catch(e){alert('同步失敗：'+String(e.message||e));}
}
async function diagnoseCloud(){
  if(!cloudSync.enabled||!navigator.onLine){alert('需要在線上且已登入家人同步，才能和雲端比對。');return;}
  let rows;try{rows=await restGetRows();}catch(e){alert('讀取雲端失敗：'+String(e.message||e));return;}
  const remote=new Map(rows.map(r=>[r.key,r]));
  const res=SYNC_KEYS.map(k=>{
    const lv=localValueForKey(k),r=remote.get(k);let rv=null;try{if(r)rv=JSON.parse(r.value);}catch(e){}
    const lBlank=isBlankSyncValue(lv),rBlank=isBlankSyncValue(rv);
    let st='same';
    if(lBlank&&rBlank)st='empty';else if(lBlank)st='cloud';else if(rBlank)st='local';else if(stableStr(normalizeSyncValue(k,lv))!==stableStr(normalizeSyncValue(k,rv)))st='diff';
    return {k,st,at:r&&r.updated_at};
  });
  const label={same:'✅ 相同',empty:'— 都是空的',cloud:'☁️ 只有雲端有',local:'📱 只有這台有',diff:'⚠️ 內容不同'};
  const diffs=res.filter(x=>x.st!=='same'&&x.st!=='empty');
  closeFormModal(true);
  const wrap=document.createElement('div');wrap.className='spot-edit-modal active';wrap.id='formModal';
  wrap.addEventListener('click',e=>{if(e.target===wrap)closeFormModal();});
  wrap.innerHTML=`<div class="spot-edit-modal-card"><div class="spot-edit-modal-head"><h3>🔍 這台 vs 雲端</h3><button class="spot-edit-modal-close" type="button" data-close>✕</button></div><div class="spot-edit-modal-body"><p class="pp-help">${diffs.length?`有 ${diffs.length} 項不一致。通常按「立即同步」就會自動合併；若仍不一致，可選擇以哪一邊為準（系統會先自動存一份快照，可救回）。`:'✅ 這台與雲端完全一致。'}</p>${res.map(x=>`<div class="ds-row"><span>${escHtml(x.k.replace('hokkaido_',''))}</span><b>${label[x.st]}</b></div>`).join('')}${diffs.length?'<div class="pp-fit"><button type="button" data-pull>☁️ 以雲端為準（覆蓋這台）</button><button type="button" data-push>📱 以這台為準（覆蓋雲端）</button></div>':''}</div></div>`;
  document.body.appendChild(wrap);
  wrap.querySelector('[data-close]').onclick=()=>closeFormModal();
  const pull=wrap.querySelector('[data-pull]'),push=wrap.querySelector('[data-push]');
  if(pull)pull.onclick=async()=>{
    if(!confirm('這台裝置的資料會被雲端取代。系統會先存一份快照。確定？'))return;
    saveSnapshot('以雲端覆蓋前',true);closeFormModal(true);
    cloudSync.applyingRemote=true;
    try{
      for(const k of SYNC_KEYS){
        const r=remote.get(k);let v=null;try{if(r)v=JSON.parse(r.value);}catch(e){}
        if(v!=null&&!isBlankSyncValue(v)){v=normalizeSyncValue(k,v);replaceLocalJson(k,v);applyStoreUpdate(k,JSON.stringify(v));setSyncMeta(k,r.updated_at);setSyncBase(k,v);}
        else localStorage.removeItem(k);   /* 雲端沒有＝這台也清掉，重新載入後會回到內建預設 */
      }
    }finally{cloudSync.applyingRemote=false;}
    alert('✅ 已改成雲端版本，頁面將重新載入。');
    try{location.reload();}catch(e){}
  };
  if(push)push.onclick=async()=>{
    if(!confirm('雲端資料會被這台裝置取代（家人的裝置之後也會變成這個版本）。系統會先存一份快照。確定？'))return;
    saveSnapshot('以這台覆蓋雲端前',true);closeFormModal(true);
    try{for(const k of SYNC_KEYS){const v=localValueForKey(k);if(v==null)continue;const nv=normalizeSyncValue(k,v);const t=await restUpsert(k,nv);setSyncMeta(k,t);setSyncBase(k,nv);}cloudSync.lastOk=Date.now();alert('✅ 已把這台的資料寫入雲端。');}
    catch(e){alert('寫入失敗：'+String(e.message||e));}
  };
}
/* 新版通知：不再自動重新載入（會打斷正在編輯的家人），改為顯示橫幅由使用者決定 */
function showUpdateBanner(){
  if(document.getElementById('updateBanner'))return;
  const b=document.createElement('div');b.id='updateBanner';b.className='update-banner';
  b.innerHTML='🆕 網站有新版本 <button type="button" id="updateBannerBtn">立即更新</button><button type="button" id="updateBannerClose" aria-label="關閉">✕</button>';
  document.body.appendChild(b);
  document.getElementById('updateBannerBtn').onclick=()=>location.reload();
  document.getElementById('updateBannerClose').onclick=()=>b.remove();
}
if(navigator.serviceWorker){
  navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&e.data.type==='SW_ACTIVATED'&&sessionStorage.getItem('hokkaido_sw_seen'))showUpdateBanner();sessionStorage.setItem('hokkaido_sw_seen','1');});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)navigator.serviceWorker.getRegistration().then(r=>r&&r.update()).catch(()=>{});});
}
/* 版本改變時，自動先存一份快照，萬一新版有問題可救回 */
(function(){
  let old=null;try{old=localStorage.getItem('hokkaido_app_version');}catch(e){}
  if(old&&old!==APP_VERSION){try{saveSnapshot(`更新前自動備份（${old}→${APP_VERSION}）`,true);}catch(e){}}
  try{localStorage.setItem('hokkaido_app_version',APP_VERSION);}catch(e){}
})();
document.addEventListener('DOMContentLoaded',()=>{initLive();renderMarksBar();renderDeviceStatus();});

/* =====================================================================
   v49：手機優先改版（新標頭與圖示、逛吃畫廊、MaMa 專頁、App 安裝）
   ===================================================================== */
const DAY_CITIES=[['Chitose'],['Chitose'],['Chitose','Sapporo'],['Sapporo','Toya'],['Toya'],['Toya','Sapporo'],['Sapporo','Zenibako'],['Zenibako','Otaru'],['Otaru'],['Otaru','Sapporo'],['Sapporo','Chitose']];
const NAV_IC={itinerary:'images/nav-itinerary.webp',route:'images/nav-route.webp',guide:'images/nav-guide.webp',weather:'images/nav-weather.webp',food:'images/nav-food.webp',shopping:'images/nav-shopping.webp',lodging:'images/nav-lodging.webp'};
/* hk19：每天「交通」分頁最上方的即時狀況大按鈕（網址沿用環線頁「即時交通與警報」，在那裡改了這裡也跟著變） */
function tpLiveBarHTML(dayIdx){
  const by=id=>(typeof liveData!=='undefined'&&Array.isArray(liveData)?liveData.find(x=>x.id===id&&x.url):null)||(typeof LIVE_SEED!=='undefined'?LIVE_SEED.find(x=>x.id===id):null);
  const plan=transportPlans[dayIdx];
  const rows=plan?[...(plan.routes||[]),...(plan.choices||[]).flatMap(c=>c.routes||[])]:[];
  const flight=rows.some(r=>/✈️|航空/.test(r.mode||''));
  const items=[['lv-jr','🚆','JR 運行情報'],['lv-cts','✈️','新千歲機場'],['lv-road','🛣️','道路・巴士路況'],['lv-jma','⚠️','大雪警報']];
  if(flight)items.unshift(items.splice(1,1)[0]);
  const btns=items.map(([id,ic,label])=>{const x=by(id);return x&&x.url?`<a class="tp-live-btn${flight&&id==='lv-cts'?' hot':''}" href="${escAttr(x.url)}" target="_blank" rel="noopener"><span>${ic}</span>${escHtml(label)}</a>`:'';}).join('');
  return btns?`<div class="tp-live"><small>大雪天出門前先看：</small><div class="tp-live-grid">${btns}</div></div>`:'';
}
function icImg(name,cls='ic-img'){return `<img class="${cls}" src="${NAV_IC[name]}" alt="" width="28" height="28" decoding="async">`;}

/* ---------- 標頭控制 ---------- */
function currentUiMode(){return document.body.classList.contains('mode-edit')?'edit':'travel';}
/* hk11：按鈕寫「按了會做什麼」；進入編輯模式先確認一次，避免長輩誤觸後看到一堆刪除鈕 */
function toggleUiMode(){
  if(currentUiMode()==='edit'){setUiMode('travel');return;}
  openEditConfirm();
}
/* hk80：不用瀏覽器的 confirm（有些手機的內建瀏覽器不會跳出來，看起來像沒反應） */
function openEditConfirm(){
  document.getElementById('editConfirm')?.remove();
  const w=document.createElement('div');w.id='editConfirm';w.className='edit-confirm';
  w.innerHTML='<div class="ec-card" role="dialog" aria-modal="true" aria-label="進入編輯模式"><b>要開始編輯嗎？</b><p>編輯模式可以修改、新增、刪除行程，改了<strong>全家都會看到</strong>。只想看行程請按「先不要」。</p><div><button type="button" data-no>先不要</button><button type="button" class="go" data-yes>✎ 開始編輯</button></div></div>';
  document.body.appendChild(w);
  w.addEventListener('click',e=>{if(e.target===w||e.target.closest('[data-no]'))w.remove();else if(e.target.closest('[data-yes]')){w.remove();setUiMode('edit');}});
}
function toggleTextSize(){setTextSize(document.body.classList.contains('large-text')?0:1);}
function syncHeaderControls(){
  const m=document.getElementById('modeBtn');
  if(m){const e=currentUiMode()==='edit';m.innerHTML=e?'✓ 完成<small>編輯中</small>':'✎ 編輯<small>已鎖定</small>';m.classList.toggle('edit',e);m.title=e?'改完了，回到只看行程的旅行模式':'進入編輯模式，可以修改行程';m.setAttribute('aria-label',m.title);}
  const t=document.getElementById('sizeBtn');
  if(t){const big=document.body.classList.contains('large-text');t.innerHTML=(big?'字縮小':'字放大')+'<small>大小</small>';t.classList.toggle('on',big);t.setAttribute('aria-label',big?'把字縮回標準大小':'把字放大');}
  let bar=document.getElementById('editModeBar');
  if(!bar&&document.querySelector('.app')){bar=document.createElement('div');bar.id='editModeBar';bar.className='edit-mode-bar';bar.innerHTML='<span>✎ 編輯模式中：可以修改、新增、刪除</span><button type="button" onclick="setUiMode(\'travel\')">完成編輯</button>';document.querySelector('.app').prepend(bar);}
}
document.addEventListener('DOMContentLoaded',syncHeaderControls);

/* ---------- 收藏面板（右上角 ★） ---------- */
function renderMarksBar(){
  const b=document.getElementById('favBadge');if(!b)return;
  const n=marksCounts().fav;
  b.textContent=n>99?'99+':String(n);b.style.display=n?'':'none';
}
/* hk80：出發前待辦裡要預約／劃位的，彙整到「收藏與預約」；勾了兩邊會一起變 */
function bookingTodos(){return (todoData||[]).filter(x=>x&&/預約|預訂|訂位|劃位|約好|怎麼買|購票|買票/.test(x.text||''));}
function openMarksPanel(filter){
  const bk=bookingTodos();
  filter=filter||'fav';
  const names={fav:'★ 收藏',todo:'🔖 待訂',booked:'✅ 已訂',remind:'⏰ 提醒'};
  const t=markTargets(),c=marksCounts();
  const dueList=todoData.filter(x=>x&&!x.done&&x.due);
  c.todo+=bk.filter(x=>!x.done).length;c.booked+=bk.filter(x=>x.done).length;c.remind+=dueList.length;
  const auto=(filter==='todo'?bk.filter(x=>!x.done):filter==='booked'?bk.filter(x=>x.done):filter==='remind'?dueList:[]).slice().sort((a,b)=>String(a.due||'9').localeCompare(String(b.due||'9')));
  const autoHTML=auto.map(x=>`<div class="snap-row bk-row"><div><strong>${escHtml(x.text)}</strong>${x.due&&!x.done?`<small>⏰ 最晚 ${escHtml(x.due.slice(5).replace('-','/'))} 前</small>`:''}${x.note?`<small>${escHtml(x.note)}</small>`:''}</div>${filter==='remind'?'':`<button type="button" data-done="${escAttr(x.id)}">${x.done?'改回待訂':'訂好了'}</button>`}</div>`).join('');
  const rows=Object.entries(marksStore).filter(([k,m])=>t.has(k)&&(filter==='fav'?m.fav:filter==='todo'?m.status==='todo':filter==='booked'?(m.status==='booked'||m.status==='paid'):m.remind)).map(([k,m])=>({k,m,t:t.get(k)}));
  rows.sort((a,b)=>(a.t.dayIdx??99)-(b.t.dayIdx??99));
  closeFormModal(true);
  const wrap=document.createElement('div');wrap.className='spot-edit-modal active';wrap.id='formModal';
  wrap.addEventListener('click',e=>{if(e.target===wrap)closeFormModal();});
  const tabs=Object.keys(names).map(f=>`<button type="button" class="mk-tab ${f===filter?'on':''}" data-tab="${f}">${names[f]} <b>${c[f]}</b></button>`).join('');
  const body=(rows.length||auto.length)?autoHTML+rows.map(({k,m,t:x})=>`<div class="snap-row"><div><strong>${escHtml(x.name)}</strong><small>${x.dayIdx!=null?`D${days[x.dayIdx].dayNum}・${days[x.dayIdx].date}`:(x.kind==='eat'?'吃·北海道 我的收藏':'逛·北海道 我的收藏')}</small>${statusChipHTML(k)}${m.info?`<small>${escHtml(m.info)}</small>`:''}${m.remind?`<small>⏰ ${m.remindDate?escHtml(m.remindDate)+' ':''}${escHtml(m.remind)}</small>`:''}</div><button type="button" data-go="${escAttr(k)}">前往</button></div>`).join(''):`<div class="empty-art"><img src="images/bird-cookie.webp" alt="" loading="lazy"><p>目前沒有項目。<br>在景點或餐廳卡片點 ☆ 收藏，<br>或在編輯模式設定預約／提醒。</p></div>`;
  wrap.innerHTML=`<div class="spot-edit-modal-card"><div class="spot-edit-modal-head"><h3>收藏與預約</h3><button class="spot-edit-modal-close" type="button" data-close>✕</button></div><div class="mk-tabs">${tabs}</div><div class="spot-edit-modal-body">${body}</div></div>`;
  document.body.appendChild(wrap);
  wrap.querySelector('[data-close]').onclick=()=>closeFormModal();
  wrap.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>openMarksPanel(b.dataset.tab));
  wrap.querySelectorAll('[data-done]').forEach(b=>b.onclick=()=>{const x=todoData.find(z=>z.id===b.dataset.done);if(!x)return;toggleTodo(x.id,!x.done);openMarksPanel(filter);});
  wrap.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.go,x=t.get(k);closeFormModal(true);
    if(!x)return;
    if(x.dayIdx!=null)jumpToSearchResult(x.dayIdx,k,x.listType);
    else{setTab('itinerary');setActiveDay(x.kind);}
  });
}

/* ---------- 封面圖、蒐集景點、畫廊卡片 ---------- */
/* (v54 已改寫) */
function collectSpots(filterFn){
  const out=[];
  days.forEach((day,dayIdx)=>{
    const add=(spot,key)=>{
      const di=(typeof spotDayOf==='function'?spotDayOf(key):null)??dayIdx;
      if((hiddenFixedSpotsStore[di]||[]).includes(key)||!filterFn(spot,di,key))return;
      if(spotGone(spot))return;
      const name=currentFieldValue(key,'name',spot.name)||spot.name;
      out.push({dayIdx:di,key,cat:spot.cat,name,desc:currentFieldValue(key,'desc',spot.desc)||spot.desc||'',hours:currentFieldValue(key,'hours',spot.hours)||'',tags:spot.tags||[],nav:currentFieldValue(key,'mapQuery',null)||name,img:spotCoverFor(key,spot)});
    };
    (day.spots||[]).forEach((s,i)=>{if(!s.removed)add(s,`d${dayIdx}-m${i}`);});
    (day.moreSpots||[]).forEach((s,i)=>{const k=moreKey(dayIdx,i);if(k!==`d${dayIdx}-s${i}`)return;add(s,k);});
    (customSpotsStore[dayIdx]||[]).forEach((s,i)=>{if(!s.deleted)add(s,`d${dayIdx}-c${i}`);});
  });
  return out;
}
/* (v51 已改寫) */
/* (v51 已改寫) */
/* (v56 已改寫) */

/* ---------- 吃·北海道／逛·北海道（畫廊） ---------- */
/* (v51 已改寫) */

/* ---------- 每日「天氣／交通／路線圖／逛吃」 ---------- */
function weatherEntryFor(k){return liveWeatherCache[k]||loadWeatherCache()[k]||null;}
/* (v51 已改寫) */
async function refreshDayWeather(){
  if(!navigator.onLine){alert('目前離線，無法更新。');return;}
  const cities=DAY_CITIES[activeDay]||['Sapporo'];
  try{await Promise.all(cities.map(k=>fetchWeatherFor(k,0)));}catch(e){}
  if(typeof activeDay==='number')renderDayContent();
}
/* (v52 已改寫) */
/* (v51 已改寫) */
/* (v51 已改寫) */
/* hk137：亮點和食衣住合併成同一頁；這裡只捲到那一段 */
function setSpotsView(dayIdx,view){
  routeTouch(true);activeSubTabStore[dayIdx]='main';
  document.querySelector(`#day-card-${dayIdx} .spots-pane[data-view="${view}"]`)?.scrollIntoView({behavior:'smooth',block:'start'});
}
function switchSubTab(dayIdx,tabType){
  routeTouch();
  const isTool=['weather','transport','routemap'].includes(tabType);
  activeSubTabStore[dayIdx]=isTool?tabType:(tabType==='more'?'more':'main');
  if(activeDay===dayIdx)renderDayTools();
  const container=document.getElementById(`day-card-${dayIdx}`);
  if(!container)return;
  const showing=isTool?tabType:'spots';
  container.querySelectorAll('.subtab-content').forEach(c=>c.classList.toggle('active',c.dataset.type===showing));
  if(tabType==='routemap')showDayMap(dayIdx);else dmDrop();
  if(tabType==='weather'){
    const panel=container.querySelector(`.subtab-content[data-type="${tabType}"]`);
    if(panel)panel.innerHTML=dayWeatherPanelHTML(dayIdx);
  }
  if(tabType==='weather'){
    const cities=DAY_CITIES[dayIdx]||['Sapporo'];
    if(navigator.onLine&&cities.some(k=>!(liveWeatherCache[k]&&liveWeatherCache[k].data))){Promise.all(cities.map(k=>fetchWeatherFor(k,0))).then(()=>{if(activeDay===dayIdx&&activeSubTabStore[dayIdx]==='weather')renderDayContent();}).catch(()=>{});}
  }
  syncToolView();
}

/* ============ hk34（移植京都 v109）：日本氣象廳（JMA）官方預報 ============
   石狩・空知・後志 016000（石狩地方 016010、後志地方 016030，氣溫點：札幌）、胆振・日高 015000（胆振地方 015010，氣溫點：室蘭）。
   短期預報＝今天～後天（天氣文字、每 6 小時降水機率、最高最低）；週間預報＝之後到第 7 天。
   抓不到（離線、被擋）時改用 Open-Meteo 每日預報，不會整塊空白。 */
const JMA_REGION={Chitose:'is',Sapporo:'is',Zenibako:'sr',Otaru:'sr',Toya:'ib'};
const JMA_REG_INFO={is:{pref:'016000',area:'016010',temp:'札幌',label:'石狩地方（札幌・千歲）'},sr:{pref:'016000',area:'016030',temp:'札幌',label:'後志地方（小樽）'},ib:{pref:'015000',area:'015010',temp:'室蘭',label:'胆振地方（洞爺湖）'}};
var jmaCache=(()=>{try{return JSON.parse(localStorage.getItem('hokkaido_jma_cache'))||{};}catch(e){return {};}})();
let jmaLoading=null;
function jmaDate(t){return String(t||'').slice(0,10);}
async function fetchJMA(force){
  const fresh=Object.keys(JMA_REG_INFO).every(r=>jmaCache[r]&&Date.now()-jmaCache[r].at<60*60*1000);
  if(!force&&fresh)return false;
  if(!navigator.onLine)return false;
  if(jmaLoading)return jmaLoading;
  jmaLoading=(async()=>{
    let changed=false;
    for(const pref of [...new Set(Object.values(JMA_REG_INFO).map(v=>v.pref))]){
      try{
        const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),9000);
        const r=await fetch(`https://www.jma.go.jp/bosai/forecast/data/forecast/${pref}.json`,{signal:ctl.signal,cache:'no-store'});clearTimeout(to);
        if(!r.ok)continue;const j=await r.json();
        Object.entries(JMA_REG_INFO).filter(([,v])=>v.pref===pref).forEach(([reg,info])=>{const d=parseJMA(j,info);if(d&&Object.keys(d).length){jmaCache[reg]={at:Date.now(),days:d};changed=true;}});
      }catch(e){}
    }
    if(changed){try{localStorage.setItem('hokkaido_jma_cache',JSON.stringify(jmaCache));}catch(e){}}
    jmaLoading=null;return changed;
  })();
  return jmaLoading;
}
/* 解析成 {'2026-11-27':{code,text,max,min,pops:[..4],pop}} */
function parseJMA(j,info){
  const out={};const day=d=>(out[d]=out[d]||{});
  const pickArea=(areas,code,name)=>(areas||[]).find(a=>a.area&&(a.area.code===code||a.area.name===name))||null;
  try{
    const st=j[0]&&j[0].timeSeries||[];
    const w=st[0];if(w){const a=pickArea(w.areas,info.area)||(w.areas||[])[0];if(a)w.timeDefines.forEach((t,k)=>{const o=day(jmaDate(t));o.code=a.weatherCodes&&a.weatherCodes[k];o.text=a.weathers&&a.weathers[k]?String(a.weathers[k]).replace(/　/g,' '):'';});}
    const p=st[1];if(p){const a=pickArea(p.areas,info.area)||(p.areas||[])[0];if(a)p.timeDefines.forEach((t,k)=>{const v=a.pops&&a.pops[k];if(v===''||v==null)return;const o=day(jmaDate(t));const h=Number(String(t).slice(11,13));o.pops=o.pops||[null,null,null,null];o.pops[Math.min(3,Math.floor(h/6))]=Number(v);});}
    const tt=st[2];if(tt){const a=pickArea(tt.areas,null,info.temp);if(a)tt.timeDefines.forEach((t,k)=>{const v=a.temps&&a.temps[k];if(v===''||v==null)return;const o=day(jmaDate(t));const h=Number(String(t).slice(11,13));if(h<6)o.min=Number(v);else o.max=Number(v);o.tp=a.area.name;});
      /* 早上發布時，今天的「最低」與「最高」可能相同（代表已過），只保留最高 */
      Object.values(out).forEach(o=>{if(o.min!=null&&o.max!=null&&o.min===o.max)delete o.min;});}
    const wk=j[1]&&j[1].timeSeries||[];
    const w2=wk[0];if(w2){const a=(w2.areas||[])[0];if(a)w2.timeDefines.forEach((t,k)=>{const o=day(jmaDate(t));if(o.code==null&&a.weatherCodes)o.code=a.weatherCodes[k];const pv=a.pops&&a.pops[k];if(!o.pops&&pv!==''&&pv!=null)o.pop=Number(pv);if(a.reliabilities&&a.reliabilities[k])o.rel=a.reliabilities[k];o.weekly=o.weekly||!o.text;});}
    const t2=wk[1];if(t2){const a=pickArea(t2.areas,null,info.temp)||(t2.areas||[])[0];if(a)t2.timeDefines.forEach((t,k)=>{const o=day(jmaDate(t));const mx=a.tempsMax&&a.tempsMax[k],mn=a.tempsMin&&a.tempsMin[k];let used=false;if(o.max==null&&mx!==''&&mx!=null){o.max=Number(mx);used=true;}if(o.min==null&&mn!==''&&mn!=null){o.min=Number(mn);used=true;}if(used&&!o.tp)o.tp=a.area.name;});}
  }catch(e){}
  return out;
}
function jmaIcon(code){
  const c=Number(code);if(!c)return '🌡️';
  const g=Math.floor(c/100);
  if(g===1)return c===100?'☀️':[101,110,111].includes(c)?'🌤️':'🌦️';
  if(g===2)return c===200?'☁️':[201,210,211].includes(c)?'⛅':(String(c).match(/^2(0[4-6]|1[5-7]|2[0-9]|3[0-9]|50|60|70)$/)?'🌨️':'🌧️');
  if(g===3)return [303,304,309,314,322,329,340,350,361,371].includes(c)?'🌨️':'🌧️';
  if(g===4)return '❄️';
  return '🌡️';
}
function jmaText(code){
  const c=Number(code),g=Math.floor(c/100);
  if(g===1)return c===100?'晴':[101,110,111].includes(c)?'晴時多雲':'晴偶雨';
  if(g===2)return c===200?'多雲':[201,210,211].includes(c)?'多雲時晴':'多雲偶雨';
  if(g===3)return '雨';if(g===4)return '雪';return '';
}
/* 簡單把常見日文天氣詞換成中文 */
function jmaTextZh(t){
  if(!t)return '';
  return t.replace(/夜のはじめ頃/g,'入夜').replace(/夜遅く/g,'深夜').replace(/明け方/g,'清晨').replace(/日中/g,'白天').replace(/雪か雨/g,'雪或雨').replace(/雨か雪/g,'雨或雪').replace(/ふぶく/g,'暴風雪').replace(/吹雪/g,'暴風雪').replace(/風雪強く/g,'風雪強').replace(/(^|\s)後(\s|$)/g,' → ').replace(/晴れ/g,'晴').replace(/くもり/g,'多雲').replace(/曇り/g,'多雲').replace(/時々/g,'時').replace(/一時/g,'短暫').replace(/のち/g,'→').replace(/所により/g,'局部').replace(/雷を伴う/g,'伴隨雷').replace(/激しく降る/g,'大').replace(/夜/g,'晚上').replace(/朝/g,'早上').replace(/昼前/g,'中午前').replace(/昼過ぎ/g,'中午後').replace(/夕方/g,'傍晚').replace(/から/g,'起').replace(/では/g,'').replace(/ +/g,' ').trim();
}
function omDaily(k,iso){
  const e=weatherEntryFor(k),d=e&&e.data&&e.data.daily;if(!d||!d.time)return null;const x=d.time.indexOf(iso);if(x<0)return null;
  const v=f=>d[f]&&d[f][x]!=null?d[f][x]:null;
  if(v('temperature_2m_max')==null)return null;
  return {max:v('temperature_2m_max'),min:v('temperature_2m_min'),code:v('weather_code'),pop:v('precipitation_probability_max')};
}
function dayForecastHTML(i){
  const iso=dayISO(i),d=days[i],cities=DAY_CITIES[i]||['Sapporo'];
  const regs=[...new Set(cities.map(k=>JMA_REGION[k]).filter(Boolean))];
  const rows=[];const seen={};
  regs.forEach(reg=>{
    const f=jmaCache[reg]&&jmaCache[reg].days&&jmaCache[reg].days[iso];
    if(!f||(f.code==null&&f.max==null))return;
    /* 週間預報是整個府縣一起的：同一府縣內容一樣就合成一行 */
    const dk=[JMA_REG_INFO[reg].pref,f.code,f.text||'',f.max,f.min,f.pop,(f.pops||[]).join(',')].join('|');
    if(seen[dk]!=null){rows[seen[dk]]=rows[seen[dk]].replace(/<div class="fc-place">([^<]*)/,(m,x)=>`<div class="fc-place">${x}`);return;}
    seen[dk]=rows.length;
    const temp=`${f.max!=null?`<b class="hi">${Math.round(f.max)}°</b>`:''}${f.min!=null?`<b class="lo">${Math.round(f.min)}°</b>`:''}`;
    const pops=f.pops&&f.pops.some(v=>v!=null)?`<div class="fc-pops">${['0–6','6–12','12–18','18–24'].map((l,k)=>`<span class="${f.pops[k]>=50?'wet':''}"><small>${l}時</small>${f.pops[k]==null?'—':f.pops[k]+'%'}</span>`).join('')}</div>`:(f.pop!=null?`<div class="fc-pops one"><span class="${f.pop>=50?'wet':''}"><small>降水機率</small>${f.pop}%</span>${f.rel?`<em>可信度 ${escHtml(f.rel)}</em>`:''}</div>`:'');
    rows.push(`<div class="fc-row"><div class="fc-ic">${jmaIcon(f.code)}</div><div class="fc-main"><div class="fc-place">${JMA_REG_INFO[reg].label}<small>（氣溫：${escHtml(f.tp||JMA_REG_INFO[reg].temp)}）</small></div><div class="fc-text">${escHtml(f.text?jmaTextZh(f.text):jmaText(f.code))}</div>${pops}</div><div class="fc-temp">${temp}</div></div>`);
  });
  let src='日本氣象廳';
  if(!rows.length){
    cities.forEach(k=>{const f=omDaily(k,iso);if(!f)return;const [ic,ds]=wmoInfo(f.code);
      rows.push(`<div class="fc-row"><div class="fc-ic">${ic}</div><div class="fc-main"><div class="fc-place">${escHtml(CITIES[k].label)}</div><div class="fc-text">${escHtml(ds)}</div>${f.pop!=null?`<div class="fc-pops one"><span class="${f.pop>=50?'wet':''}"><small>降水機率</small>${Math.round(f.pop)}%</span></div>`:''}</div><div class="fc-temp"><b class="hi">${Math.round(f.max)}°</b><b class="lo">${Math.round(f.min)}°</b></div></div>`);});
    src='Open-Meteo（日本氣象廳模型）';
  }
  const t0=new Date(iso+'T00:00:00+09:00').getTime(),past=t0+86400000<Date.now();
  const body=rows.length?rows.join(''):`<div class="fc-empty">${past?'這天已經過了。':'還太遠，大約前 7 天會出現氣象廳預報。'}</div>`;
  return `<div class="fc-card"><div class="fc-title">📅 ${d.date}（${d.weekday}）的預報<small>${rows.length?src:''}</small></div>${body}</div>`;
}
function refreshJMAAndRender(force){fetchJMA(force).then(ch=>{if(ch&&typeof activeDay==='number'&&(activeSubTabStore[activeDay]==='weather'))safeRenderDayContent();}).catch(()=>{});}
setTimeout(()=>refreshJMAAndRender(false),3000);
window.addEventListener('online',()=>refreshJMAAndRender(true));

/* ---------- MaMa 專頁（可貼上整篇部落格文章） ---------- */
let mamaStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_mama'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistMama(){safeSetItem('hokkaido_mama',mamaStore);}
function mamaCount(key){return (mamaStore[key]||[]).length;}
/* (v51 已改寫) */
function linkifyText(t){return escHtml(t).replace(/(https?:\/\/[^\s<>"']+)/g,u=>`<a href="${u}" target="_blank" rel="noopener">${u}</a>`);}
function mamaTitle(text){const first=String(text||'').split('\n').find(l=>l.trim())||'（空白）';const s=first.trim();return s.length>48?s.slice(0,48)+'…':s;}
const mamaUI={key:null,editing:null,open:new Set()};
/* (v56 已改寫) */
function closeMama(silent){
  const w=document.getElementById('mamaModal');if(w)w.remove();
  document.body.classList.remove('mama-open');mamaUI.key=null;
  if(!silent){refreshMamaButtons(null);if(typeof flushPendingDayRender==='function')flushPendingDayRender();}
}
/* (v51 已改寫) */
/* (v56 已改寫) */
/* (v56 已改寫) */
function deleteMamaEntry(id){
  if(!confirm('確定刪除這則筆記？（5 秒內可復原）'))return;
  const key=mamaUI.key,arr=mamaStore[key]||[],i=arr.findIndex(x=>x.id===id);if(i<0)return;
  const removed=arr.splice(i,1)[0];if(!arr.length)delete mamaStore[key];
  persistMama();renderMamaList();refreshMamaButtons(key);
  offerUndo('已刪除筆記',()=>{(mamaStore[key]=mamaStore[key]||[]).splice(Math.min(i,(mamaStore[key]||[]).length),0,removed);persistMama();if(mamaUI.key===key)renderMamaList();refreshMamaButtons(key);});
}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.getElementById('mamaModal'))closeMama();});

/* ---------- 工具面板（備份、版本、安裝成 App） ---------- */
let deferredInstall=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;});
window.addEventListener('appinstalled',()=>{deferredInstall=null;});
function isStandalone(){return !!((window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches)||navigator.standalone);}
/* hk76：簡介還是自動產生文字的自訂景點，和沒有附註的自訂吃逛店家。hk136：缺營業時間的也列，並附上目前的種類、分區 */
function missingIntros(){
  const out=[];
  days.forEach((d,i)=>(customSpotsStore[i]||[]).forEach((sp,j)=>{
    if(!sp||sp.deleted)return;const k=`d${i}-c${j}`,val=f=>currentFieldValue(k,f,sp[f]);
    if(sp.cat==='transport')return;const nm=val('name')||sp.name,lack=[];if(/^您親自新增的/.test(String(val('desc')||'')))lack.push('簡介');if(sp.cat!=='hotel'&&!val('hours')&&!(shopFact(nm)||{}).h)lack.push('時間');if(!lack.length)return;
    const kind={food:'eat',shopping:'shop'}[sp.cat],cls=kind?`｜${eatAreaFor({key:k,name:nm,dayIdx:i})||'沒有分區'}・${gallCat({key:k,name:nm,desc:val('desc'),kind})}`:'';
    const day=days[spotDayStore[k]]||d,nav=val('mapQuery');
    out.push(`${day.date}｜${(CAT[sp.cat]||CAT.attraction).label}｜${nm}${nav?`｜${nav}`:''}${cls}｜缺${lack.join('、')}`);
  }));
  eatShopStore.forEach(c=>{if(!c||c.deleted||!c.name)return;const d=esCardData(c),lack=[];
    if(!String(c.note||'').trim()&&!fieldOverrideStore[fieldOverrideKey(d.key,'desc')])lack.push('簡介');if(!d.hours)lack.push('時間');if(!lack.length)return;
    out.push(`吃逛｜${c.kind==='shop'?'購物':'美食'}｜${d.name}${c.mapQuery?`｜${c.mapQuery}`:''}｜${customArea(c)||'沒有分區'}・${gallCat({...d,kind:c.kind})}｜缺${lack.join('、')}`);});
  return out;
}
async function copyMissingIntros(){
  const list=missingIntros();if(!list.length){alert('都補齊了，沒有待補的卡片。');return;}
  const text=`北海道 待補資料（${list.length} 筆）\n${list.join('\n')}`;
  try{await navigator.clipboard.writeText(text);alert(`已複製 ${list.length} 筆，貼到對話裡就可以了。`);}
  catch(e){closeToolsSheet();openFormModal({title:'待補資料名單',fields:[{id:'t',label:'請長按下面的文字，全選後複製',type:'textarea',rows:14,value:text}],saveText:'關閉',onSave:()=>{}});}
}
function closeToolsSheet(){document.getElementById('toolsSheet')?.remove();}
function openToolsSheet(){
  closeToolsSheet();
  const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
  const install=isStandalone()?'<p class="sheet-note">✅ 已經是從主畫面打開的 App 模式。</p>':`<div class="sheet-row one"><button type="button" class="sheet-btn primary" data-act="install">📲 ${deferredInstall?'安裝到主畫面':'加到主畫面（看步驟）'}</button></div>`;
  const wrap=document.createElement('div');wrap.id='toolsSheet';wrap.className='sheet-wrap';
  wrap.innerHTML=`<div class="sheet" role="dialog" aria-label="工具與設定"><div class="sheet-grab"></div><div class="sheet-head"><b>⚙️ 工具與設定</b><button type="button" data-close aria-label="關閉">✕</button></div><div class="sheet-body">
    <section><h4>📍 走散了</h4><div class="sheet-row one"><button type="button" class="sheet-btn meet-open" data-act="meet">看集合地點／通知家人我走散了</button></div></section>
    <section><h4>📲 加到主畫面</h4>${install}</section>
    <section><h4>🐦 雪雀小驚喜</h4><div class="sheet-row one"><button type="button" data-act="surprises">查看／編輯小知識、笑話、提醒</button></div></section>
    <section><h4>📸 旅行回憶</h4><div class="sheet-row one"><button type="button" data-act="memories">打開旅行回憶（可列印／存 PDF）</button></div></section>
    <section><h4>⏰ 打烊提醒</h4><p class="sheet-note">旅行當天，快打烊前 60 分、30 分會提醒（時間取自景點的「營業／開放時間」）。App 開著或剛切到背景時才會跳；iPhone 要先加到主畫面才能跳通知。</p><div class="sheet-row"><button type="button" data-act="closealert">打烊提醒：${closeAlertOn()?'開':'關'}</button><button type="button" data-act="notify">${notifyBtnText()}</button></div></section>
    <section><h4>💬 家庭留言板</h4><p class="sheet-note">有人按「📍 我走散了」，其他人的畫面會跳紅色提醒＋震動（App 開著時十幾秒內；沒開的人一打開就會看到）。允許「跳通知」後，切到背景也比較會響。</p><div class="sheet-row one"><button type="button" data-act="board">打開留言板</button></div></section>
    <section><h4>📱 畫面</h4><p class="sheet-note">如果最上面的按鈕被手機的時間列擋住、或最下面的選單被手機按鈕擋住，按這裡切換。</p><div class="sheet-row one"><button type="button" data-act="syspad">上下留空間：${({auto:'自動',on:'開（一定留空間）',off:'關'})[sysPadMode()]}</button></div></section>
    ${CLOUD_CONFIGURED?`<section><h4>👤 帳號</h4><p class="sheet-note">目前登入：<b>${escHtml(myEmail()||'沒有登入')}</b></p>${mediaMissingNote()}<div class="sheet-row one"><button type="button" data-act="logout">登出／換帳號</button></div></section>`:''}
    <section><h4>旅途中的首頁</h4><p class="sheet-note">現在是${nwOn()?'新版：搜尋列旁邊有「現在怎麼辦？」':'舊版：最上面固定顯示下一站'}。只改這支手機。</p><div class="sheet-row one"><button type="button" data-act="nowtry">${nwOn()?'換回舊版':'換成新版'}</button></div></section>
    <section><h4>旅途中模式預覽</h4><p class="sheet-note">出發後首頁會換成旅途中的樣子，並標出進行到哪裡。可以先選日期和時間看看樣子；只有這支手機看得到，不會改到資料。</p><div class="sheet-row one"><button type="button" data-act="trippv">預覽旅途中的畫面</button></div></section>
    <section><h4>離線使用</h4><p class="sheet-note" id="offlineStatusRow">檢查中…</p><div class="sheet-row one"><button type="button" data-act="precache">下載全部圖片到這台裝置</button></div><p class="sheet-note" style="margin-top:6px">網頁本身與你的資料會自動保留；圖片需要下載一次，之後沒網路也能看。</p></section>
    <section><h4>小驚喜</h4><div class="sheet-row one"><button type="button" data-act="surprise">來一則小知識／笑話</button></div></section>
    <section><h4>還沒補齊的卡片</h4><p class="sheet-note">找出你們新增、還沒有簡介或營業時間的景點和店家，整理成名單。只複製名稱、日期、導航位置和分類，不含筆記和照片。</p><div class="sheet-row one"><button type="button" data-act="introlist">複製待補名單（${missingIntros().length} 筆）</button></div></section>
    <section><h4>🛟 備份與還原</h4><div class="sheet-row"><button type="button" data-act="backup">⬇️ 下載備份</button><button type="button" data-act="restore">⬆️ 還原</button><button type="button" data-act="snap">🕘 快照</button></div><div class="sheet-row one"><button type="button" data-act="storage">儲存空間</button></div></section>
    <section><h4>📱 版本與同步</h4><div id="deviceStatusBody" class="ds-body"></div><div class="sheet-row"><button type="button" data-act="sync">🔄 同步</button><button type="button" data-act="diag">🔍 比對雲端</button><button type="button" data-act="force">⬇️ 強制更新</button></div></section>
  </div></div>`;
  document.body.appendChild(wrap);
  wrap.addEventListener('click',e=>{if(e.target===wrap)closeToolsSheet();});
  wrap.querySelector('[data-close]').onclick=closeToolsSheet;
  const acts={
    install:()=>{if(deferredInstall)doNativeInstall();else{closeToolsSheet();openInstallGuide();}},
    meet:()=>{closeToolsSheet();openMeetPanel();},
    backup:()=>downloadBackup(),
    restore:()=>{closeToolsSheet();document.getElementById('restoreFile').click();},
    snap:()=>{closeToolsSheet();showSnapshots();},
    storage:()=>openStoragePanel(),
    introlist:()=>copyMissingIntros(),
    sync:()=>syncNowManual(),
    diag:()=>{closeToolsSheet();diagnoseCloud();},
    precache:()=>startOfflinePrecache(true),
    logout:()=>{closeToolsSheet();logoutFamily();},
    surprise:()=>{closeToolsSheet();if(window.snowbird){window.snowbird.resume&&0;window.snowbird.open();}},
    force:()=>{closeToolsSheet();forceRefreshApp();},
    syspad:()=>cycleSysPad(),
    trippv:()=>{closeToolsSheet();startTripPreview();},
    nowtry:()=>{closeToolsSheet();nwSet(!nwOn());},
    board:()=>{closeToolsSheet();openBoard();},
    memories:()=>{closeToolsSheet();openMemories();},
    closealert:()=>toggleCloseAlert(),
    notify:()=>askNotifyPermission(),
    surprises:()=>{closeToolsSheet();openSurpriseAdmin();}
  };
  wrap.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>acts[b.dataset.act]&&acts[b.dataset.act]());
  renderDeviceStatus();updateOfflineRow();
}

/* =====================================================================
   v51：吃逛依區域、小驚喜、日出日落、MaMa 按鈕整合
   ===================================================================== */

/* ---------- 每日工具列：行程／天氣／交通／路線圖／地圖 ---------- */
let lastNumericDay=0;
function setLastDay(i){lastNumericDay=i;if(window._routeReady)try{localStorage.setItem('hokkaido_last_day',String(i));}catch(e){}}
function renderDayTools(){
  const el=document.getElementById('dayTools');if(!el)return;
  if(typeof activeDay==='number')setLastDay(activeDay);
  const numeric=typeof activeDay==='number';
  const cur=numeric?(activeSubTabStore[activeDay]||'main'):'';
  const tools=[['itinerary','行程'],['weather','當日天氣'],['transport','交通'],['routemap','路線圖'],['map','地圖']];
  const isOn=t=>t==='itinerary'?(numeric&&(cur==='main'||cur==='more')):t==='map'?activeDay==='map':cur===t;
  el.innerHTML=tools.map(([t,l])=>`<button type="button" class="day-tool t-${t}${isOn(t)?' active':''}" data-type="${t}" aria-pressed="${isOn(t)}" onclick="goDayTool('${t}')">${l}</button>`).join('');
}
function goDayTool(t){
  clearSearch();
  if(t==='map'){openDayMap();return;}
  setTab('itinerary',{keepScroll:true});
  if(typeof activeDay!=='number'){activeDay=lastNumericDay;renderDayChips();renderDayContent();}
  switchSubTab(activeDay,t==='itinerary'?'main':t);
  scrollToDayTools();
}
/* hk80：點「天氣／交通／路線圖」整頁換成那個內容，並捲到最上面，不再接在行程下方 */
function scrollToDayTools(){if(_routing)return;requestAnimationFrame(()=>requestAnimationFrame(()=>document.getElementById('dayTools')?.scrollIntoView({behavior:'smooth',block:'start'})));}
const DAY_TOOL_NAMES={weather:'天氣與穿搭',transport:'交通',routemap:'路線圖'};
/* hk86：同一頁的景點卡一樣高（以內容最多的那張為準，文字不截斷）；展開的卡片不算 */
function equalizeCards(){
  document.querySelectorAll('#dayContent .spots-pane.active').forEach(pane=>{
    pane.style.setProperty('--card-h','0px');
    const hs=[...pane.querySelectorAll('.guide-card:not(.open)>.guide-header,.sub-spot-card:not(.open)>.sub-spot-header')].map(h=>h.offsetHeight).filter(Boolean);
    if(hs.length)pane.style.setProperty('--card-h',Math.max(...hs)+'px');
  });
}
function equalizeSoon(){cancelAnimationFrame(window._eqRaf);window._eqRaf=requestAnimationFrame(equalizeCards);}
window.addEventListener('resize',equalizeSoon);
window.addEventListener('load',()=>{equalizeSoon();if(document.fonts)document.fonts.addEventListener('loadingdone',equalizeSoon);
  const b=document.body;new MutationObserver(equalizeSoon).observe(b,{attributes:true,attributeFilter:['class']});});
function syncToolView(){
  syncNavState();
  equalizeSoon();
  const box=document.getElementById('dayContent');if(!box)return;
  const tool=typeof activeDay==='number'?DAY_TOOL_NAMES[activeSubTabStore[activeDay]]:'';
  box.classList.toggle('tool-view',!!tool);
  box.querySelector('.tool-head')?.remove();
  if(tool){const d=days[activeDay];box.insertAdjacentHTML('afterbegin',`<div class="tool-head"><b>${d.date}（${d.weekday}）${tool}</b><button type="button" onclick="goDayTool('itinerary')">‹ 回到行程</button></div>`);}
}
function toggleDayTool(t){goDayTool(t);}

/* ---------- MaMa 按鈕（放在導航等按鈕同一區，帶線條圖示） ---------- */
const MAMA_SVG='<svg class="mama-ic" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 9h6M9 13h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
function mamaInner(n){return `${MAMA_SVG}<span>MaMa</span>${n?`<b>${n}</b>`:''}`;}
function mamaBtnHTML(key,variant){
  const n=mamaCount(key);
  return `<button type="button" class="btn btn-mama${variant==='wide'?' wide':''}" data-mama="${escAttr(key)}" onclick="event.stopPropagation();openMama('${jsQuote(key)}')">${mamaInner(n)}</button>`;
}
function refreshMamaButtons(key){
  document.querySelectorAll('.btn-mama').forEach(b=>{if(key&&b.dataset.mama!==String(key))return;b.innerHTML=mamaInner(mamaCount(b.dataset.mama));});
}
function markLabel(key){
  const t=markTargets().get(key);if(t)return t.name;
  let m=String(key).match(/^day(\d+)$/);if(m&&days[Number(m[1])])return `D${days[Number(m[1])].dayNum}・${days[Number(m[1])].date} 其他筆記`;
  m=String(key).match(/^list-(eat|shop)$/);if(m)return m[1]==='eat'?'吃·北海道 其他筆記':'逛·北海道 其他筆記';
  return key;
}

/* ---------- 吃·逛北海道：依區域分組 ---------- */
/* hk91：依實際位置與地下街動線分區；家人裝置裡存的舊區名在讀取時換算，不改動資料 */
const EAT_AREAS=['札幌站～大通','狸小路・二條市場','狸小路西側・西11丁目','薄野・中島公園','圓山・場外市場・發寒','小樽','洞爺湖','新千歲機場・支笏湖'];
const EAT_AREA_NOTE={'圓山・場外市場・發寒':'搭地下鐵東西線或計程車','札幌站～大通':'飯店附近，沿著チ・カ・ホ走','狸小路・二條市場':'從ポールタウン上來往東走','狸小路西側・西11丁目':'大通西側，離地下街較遠','薄野・中島公園':'地下鐵南北線沿線'};
const EAT_AREA_OLD={'札幌站周邊':'札幌站～大通','大通・狸小路':'狸小路・二條市場','札幌其他':'狸小路西側・西11丁目','千歲・支笏湖':'新千歲機場・支笏湖'};
function areaByPos(pos){
  if(!pos)return null;const a=pos.lat,b=pos.lng;
  if(a>43.1&&b<141.1)return '小樽';
  if(a<42.7&&b<141.0)return '洞爺湖';
  if(a<42.9&&b>141.2)return '新千歲機場・支笏湖';
  if(a>43.04&&a<43.1&&b>141.25&&b<141.325)return '圓山・場外市場・發寒';
  if(a<43.02||a>43.09||b<141.32||b>141.38)return null;
  if(a>=43.0608)return '札幌站～大通';
  if(b<141.3495)return '狸小路西側・西11丁目';
  return a<43.0562?'薄野・中島公園':'狸小路・二條市場';
}
/* 舊區名：先看地點在哪，看不出來才用對照表 */
function areaNow(a,key,name){if(!a||!EAT_AREA_OLD[a])return a||'';return areaByPos(placePos(key,name).pos)||EAT_AREA_OLD[a];}
/* hk121：家人自己加、沒選區域也沒填時間的店，先用這裡的；家人自己選過、填過的優先 */
const MY_SHOP=[[/^(?!.*(空港|機場|千歳|千歲)).*(Nouvelle ?Vague|ヌーベルバーグ)/i,'小樽'],[/SIROYA/i,'札幌站～大通'],[/(KINOTOYA|きのとや).*(BAKE|ポール|Pole)/i,'大通・狸小路','10:00–21:00'],[/baristart/i,'大通・狸小路','10:00–18:00'],[/HLAHAL|ハラハル/i,'洞爺湖'],[/味処 ?たけだ|アンデリス|北菓楼.*小樽|いか太郎|Dani ?LeTAO|デニルタオ/i,'小樽']];
function myShop(name){return MY_SHOP.find(x=>x[0].test(name||''))||[];}
function customArea(c){const a=c.area||myShop(currentFieldValue('es:'+c.id,'name',c.name)||c.name)[1]||'';return !c.area&&a?EAT_AREA_OLD[a]||a:areaNow(a,'es:'+c.id,c.name);}
let eatAreaCustom=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_eat_area_custom'));return Array.isArray(v)?v:[];}catch(e){return [];}})();
function persistEatAreaCustom(){safeSetItem('hokkaido_eat_area_custom',eatAreaCustom);}
/* v76：區域順序可以自己調整（編輯模式的 ▲▼），同步給家人 */
var eatAreaOrder=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_eat_area_order'));return Array.isArray(v)?v:[];}catch(e){return [];}})();
function persistEatAreaOrder(){safeSetItem('hokkaido_eat_area_order',eatAreaOrder);}
function allEatAreas(){
  const base=[...EAT_AREAS,...eatAreaCustom.filter(x=>!EAT_AREAS.includes(x))];
  const o=eatAreaOrder||[],nx=EAT_AREAS.slice(0,4);
  const ord=o.some(a=>EAT_AREA_OLD[a])?o.flatMap(a=>a==='札幌其他'?nx:EAT_AREA_OLD[a]||a).filter(a=>base.includes(a)):o.filter(a=>base.includes(a));
  return [...new Set([...ord,...base])];
}
function moveEatArea(name,dir){
  const list=allEatAreas(),i=list.indexOf(name),j=i+dir;
  if(i<0||j<0||j>=list.length)return;
  [list[i],list[j]]=[list[j],list[i]];
  eatAreaOrder=list;persistEatAreaOrder();safeRenderDayContent();
  setTimeout(()=>{const el=[...document.querySelectorAll('.eatshop-group h3 span')].find(x=>x.textContent===name);el?.closest('.eatshop-group')?.scrollIntoView({behavior:'smooth',block:'center'});},60);
}
/* hk11 */
function isCustomArea(a){return !EAT_AREAS.includes(a);}
const AREA_ORIGIN={'圓山・場外市場・發寒':'円山公園駅 札幌','札幌站～大通':'JRタワーホテル日航札幌','狸小路・二條市場':'狸小路','狸小路西側・西11丁目':'大通駅 札幌','薄野・中島公園':'すすきの駅','小樽':'OMO5小樽','洞爺湖':'ザ レイクスイート 湖の栖','新千歲機場・支笏湖':'支笏湖'};
const EAT_DAY_AREA={};
const EAT_NAME_AREA={'小樽堺町通り商店街':'小樽','元祖雷除志ん古':'小樽','LeTAO 運河店':'小樽','岡田屋（白いおしるこ）':'洞爺湖'};
let eatAreaStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_eat_area'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistEatArea(){safeSetItem('hokkaido_eat_area',eatAreaStore);}
function eatAreaFor(o){
  const ov=eatAreaStore[o.key];
  if(ov==='none')return null;
  if(ov&&allEatAreas().includes(ov))return ov;
  if(ov&&EAT_AREA_OLD[ov])return areaNow(ov,o.key,o.name);
  return naturalArea(o);
}
function naturalArea(o){
  const sp=typeof spotByKey==='function'?spotByKey(o.key):null;
  if(/大丸/.test(o.name||''))return '札幌站～大通';
  return areaNow((sp&&sp.eatArea)||EAT_NAME_AREA[o.name]||EAT_DAY_AREA[o.dayIdx]||(/-c\d/.test(o.key)?myShop((sp&&sp.name)||o.name)[1]:''),o.key,(sp&&sp.name)||o.name)||null;
}
function stayGroups(){return allEatAreas().map(a=>({label:a,nav:AREA_ORIGIN[a]||a,dayIdxs:[]}));}
/* sub＝連副景點的店也算（地圖、排入日期、收藏用）；吃·北海道清單和「幫我選」不列 */
function collectEatShop(kind,sub){
  const cat=kind==='eat'?'food':'shopping';
  return collectSpots((s,d,k)=>s.cat===cat&&(sub||!parentOf(k))).map(o=>({...o,area:parentOf(o.key)?naturalArea(o):eatAreaFor(o)})).filter(o=>o.area);
}
function editEatArea(key){
  const all=collectSpots(()=>true).find(o=>o.key===key);
  const cur=eatAreaStore[key]||(all?(eatAreaFor(all)||'none'):'none');
  openFormModal({title:'調整區域：'+(all?all.name:key),fields:[{id:'area',label:'放在哪個區域',type:'select',value:cur,options:[...allEatAreas().map(a=>({value:a,label:a})),{value:'none',label:'（不列入吃逛北海道）'}]}],
    onSave:v=>{
      const had=Object.prototype.hasOwnProperty.call(eatAreaStore,key),prev=eatAreaStore[key];
      eatAreaStore[key]=v.area;persistEatArea();safeRenderDayContent();
      if(v.area==='none')offerUndo(`已把「${all?all.name:key}」移出吃逛北海道（可在頁面最下方「已移出的店家」加回）`,()=>{if(had)eatAreaStore[key]=prev;else delete eatAreaStore[key];persistEatArea();safeRenderDayContent();});
    }});
}
/* hk15（移植京丹雅行 v84）：被設成「不列入吃逛北海道」的店家，可以再加回來 */
function removedEatShop(kind){
  const cat=kind==='eat'?'food':'shopping';
  return collectSpots((s,d,k)=>s.cat===cat&&!parentOf(k)).filter(o=>eatAreaStore[o.key]==='none');
}
function restoreEatShopItem(key){
  const o=collectSpots(()=>true).find(x=>x.key===key);if(!o)return;
  const natural=naturalArea(o);
  if(natural){
    delete eatAreaStore[key];persistEatArea();safeRenderDayContent();
    offerUndo(`已把「${o.name}」加回 ${natural}`,()=>{eatAreaStore[key]='none';persistEatArea();safeRenderDayContent();});
  }else{
    openFormModal({title:'加回吃逛北海道：'+o.name,fields:[{id:'area',label:'放在哪個區域',type:'select',value:allEatAreas()[0],options:allEatAreas().map(a=>({value:a,label:a}))}],saveText:'加回',
      onSave:v=>{eatAreaStore[key]=v.area;persistEatArea();safeRenderDayContent();showToast(`已把「${o.name}」加回 ${v.area}`);}});
  }
}
function removedEatShopHTML(kind){
  const list=removedEatShop(kind);if(!list.length)return '';
  return `<details class="eatshop-removed"><summary>已移出${kind==='eat'?'吃':'逛'}·北海道的店家（${list.length}）<em>點開可加回</em></summary>${list.map(o=>`<div class="er-row"><div><b>${escHtml(o.name)}</b><small>原本在 D${days[o.dayIdx].dayNum}・${days[o.dayIdx].date}</small></div><button type="button" onclick="restoreEatShopItem('${jsQuote(o.key)}')">加回</button></div>`).join('')}</details>`;
}
/* (v52 已改寫) */
/* (v52 已改寫) */

/* ---------- 日出日落（依日期天文計算，離線也能用） ---------- */
function sunTimes(lat,lon,y,m,d){
  const rad=Math.PI/180,deg=180/Math.PI;
  const jd0=Date.UTC(y,m-1,d,12)/86400000+2440587.5;             /* 當日 UTC 正午的儒略日 */
  const n=Math.ceil(jd0-2451545.0+0.0008);
  const Js=n-lon/360;
  const M=(357.5291+0.98560028*Js)%360;
  const C=1.9148*Math.sin(M*rad)+0.02*Math.sin(2*M*rad)+0.0003*Math.sin(3*M*rad);
  const lam=(M+C+180+102.9372)%360;
  const Jt=2451545.0+Js+0.0053*Math.sin(M*rad)-0.0069*Math.sin(2*lam*rad);
  const sd=Math.sin(lam*rad)*Math.sin(23.4397*rad),cd=Math.cos(Math.asin(sd));
  const cw=(Math.sin(-0.833*rad)-Math.sin(lat*rad)*sd)/(Math.cos(lat*rad)*cd);
  if(cw>1||cw<-1)return null;
  const w0=Math.acos(cw)*deg;
  const fmt=J=>{const ms=(J-2440587.5)*86400000+9*3600000;const t=new Date(ms);const p=x=>String(x).padStart(2,'0');return p(t.getUTCHours())+':'+p(t.getUTCMinutes());};
  return {rise:fmt(Jt-w0/360),set:fmt(Jt+w0/360)};
}
function daySunText(dayIdx,cityKey){
  const c=CITIES[cityKey],dd=(days[dayIdx].date||'').split('/');
  if(!c||dd.length<2)return '';
  const r=sunTimes(c.lat,c.lon,2027,Number(dd[0]),Number(dd[1]));
  return r?`日出 ${r.rise}　日落 ${r.set}`:'';
}
/* ---------- hk80：路線圖＝依當天時間表自動排出的地點，每站可導航 ---------- */
const ROUTE_STOPS=[['湖の栖接駁車集合','カナモトホール 札幌市民ホール'],['支笏湖溫泉街','支笏湖温泉'],['冰濤祭','支笏湖温泉 氷濤まつり会場'],['雪祭 大通','札幌 大通公園'],['薄野','すすきの 札幌'],['藻岩山','もいわ山ロープウェイ 山麓駅'],['燈光隧道','洞爺湖温泉 にぎわい広場'],['花火','洞爺湖汽船 洞爺湖温泉'],['サイロ展望台','サイロ展望台 洞爺湖'],['岡田屋','岡田屋 洞爺湖温泉'],['JR塔','JRタワー展望室 T38'],['カナモトホール','カナモトホール 札幌市民ホール'],['LeTAO','ルタオ 運河 小樽'],['雪あかり','小樽運河 浅草橋'],['小樽運河','小樽運河'],['白い恋人','白い恋人パーク'],['紅磚','北海道庁旧本庁舎'],['溫泉街','洞爺湖温泉'],['Villa','錢函 山鄉春 Villa -SHUN'],['日航','JRタワーホテル日航札幌'],['OMO5','OMO5小樽 by 星野リゾート'],['湖の栖','ザ レイクスイート 湖の栖'],['機場','新千歳空港'],['札幌站','JR札幌駅'],['回札幌站','JR札幌駅']];
function dayRouteStops(i){
  const own=[...(customSpotsStore[i]||[]).map((s,j)=>s&&!s.deleted?[currentFieldValue(`d${i}-c${j}`,'name',s.name)||s.name,currentFieldValue(`d${i}-c${j}`,'mapQuery',s.mapQuery)||s.name]:null).filter(Boolean)];
  const table=[...own,...(i<=2?[['溫泉街','支笏湖温泉']]:[]),...ROUTE_STOPS,...DRIVER_INFO.filter(x=>x[1].ja).map(([k,v])=>[k,v.ja])];
  const out=[];
  parseTimeline(timelineText(i)).forEach(r=>{
    const title=r.text.split('｜')[0];
    if(/^(計程車|往|搭|拿行李|離開|JR 小樽|地下鐵|回飯店|桃園)/.test(title)||(/早餐|晚餐|午餐/.test(title)&&!/市場/.test(title)))return;
    const hit=table.filter(([k])=>k&&title.includes(k)).sort((a,b)=>title.indexOf(a[0])-title.indexOf(b[0]))[0];if(!hit)return;
    const last=out[out.length-1];if(last&&last.nav===hit[1])return;
    out.push({t:r.t,name:title,nav:hit[1]});
  });
  const stay=dayStays(i)[0];
  if(stay){const nav=(DRIVER_INFO.find(([k,v])=>stay.name.includes(k)&&v.ja)||[0,{}])[1].ja||stay.nav||stay.name;if(!(out.length&&out[out.length-1].nav===nav))out.push({t:'',name:'今晚住：'+stay.name,nav});}
  return out;
}
function dayWeatherPanelHTML(i){
  const d=days[i],cities=DAY_CITIES[i]||['Sapporo'];
  const cards=cities.map(k=>{
    const e=weatherEntryFor(k),cw=e&&e.data&&e.data.current;
    const sun=daySunText(i,k)||'';
    const sm=sun.match(/日出\s*(\d{1,2}:\d{2}).*日落\s*(\d{1,2}:\d{2})/);
    const sunRow=sm?`<div class="dw-sun2"><span>☀︎ 日出 ${sm[1]}</span><span>☾ 日落 ${sm[2]}</span></div>`:(sun?`<div class="dw-sun2"><span>${escHtml(sun)}</span></div>`:'');
    const tenki=`<a class="dw-tenki2" href="${escAttr(TENKI_LINKS[k]||'https://tenki.jp/')}" target="_blank" rel="noopener">tenki.jp 預報 ↗</a>`;
    if(!cw)return `<div class="dw-card2 is-empty"><div class="dw-place2">${escHtml(CITIES[k].label)}</div><div class="dw-main2"><span class="dw-ico2">${wxImgHTML(2,0,'wx-img dim')}</span><b class="dw-na">—</b></div><div class="dw-desc2">尚未取得即時氣象</div>${sunRow}${tenki}</div>`;
    const [ico,desc]=wmoInfo(cw.weather_code),temp=Math.round(cw.temperature_2m);
    const tone=temp<=-5?'t-deep':temp<=0?'t-cold':temp<=8?'t-cool':'t-mild';
    const when=e.fetchedAt?new Date(e.fetchedAt).toLocaleString('zh-TW',{hour12:false,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
    return `<div class="dw-card2 ${tone}"><div class="dw-place2">${escHtml(CITIES[k].label)}${e.stale?'<em>快取</em>':''}</div><div class="dw-main2"><span class="dw-ico2">${wxImgHTML(cw.weather_code,cw.wind_speed_10m)}</span><b>${temp}°</b></div><div class="dw-desc2">${desc}${cw.apparent_temperature!=null?`・<b class="dw-feels">體感 ${Math.round(cw.apparent_temperature)}°</b>`:''}</div><div class="dw-metrics2"><span>💨 風速 ${windTxt(cw.wind_speed_10m)}</span><span>${cw.snowfall?`❄ ${cw.snowfall} cm`:`☔ ${cw.precipitation} mm`}</span></div>${snowLineHTML(k)}${sunRow}${when?`<small class="dw-when2">更新 ${when}</small>`:''}${tenki}</div>`;
  }).join('');
  return `<div class="day-panel dw2"><div class="dw2-head"><div><small>${d.date}（${d.weekday}）</small><strong>今日天氣</strong></div><img src="images/nav-weather.webp" alt="" width="64" height="64"></div>${dayForecastHTML(i)}<div class="dw2-now-label">🕒 現在的天氣（不是那天的預報）</div><div class="dw2-grid${cities.length>1?' two':''}">${cards}</div><button type="button" class="dp-btn" onclick="refreshDayWeather()">更新即時氣象</button><p class="dp-note">日出日落依 ${d.date} 計算；上面「📅 預報」來自日本氣象廳，大約前 7 天才會出現；下面氣溫是「現在」的天氣，出發前 2–3 天再看 tenki.jp 預報。</p><button type="button" class="dp-link" onclick="setTab('weather')">看完整天氣與雨雲圖 ›</button></div>`;
}

/* ---------- 小驚喜（點角落的小動物：小知識、笑話、旅程照片；同帳號盡量不重複） ---------- */
const SURPRISE_SEED=[
  {id:'sd-t01',type:'tip',text:'小雪雀（シマエナガ）是長尾山雀的北海道亞種，只住在北海道，冬天羽毛蓬起來像一顆雪球，被叫做「雪之妖精」。'},
  {id:'sd-t02',type:'tip',text:'札幌在 1972 年舉辦冬季奧運，是亞洲第一次舉辦冬奧。'},
  {id:'sd-t03',days:[2,5],type:'tip',text:'札幌雪祭始於 1950 年，當時只是當地中學生在大通公園堆了 6 座雪像。'},
  {id:'sd-t04',days:[0,1,2],type:'tip',text:'支笏湖是日本最北的不凍湖，冬天湖面也不會結冰，冰濤祭的冰柱是噴灑湖水凍成的。'},
  {id:'sd-t05',days:[3,4],type:'tip',text:'昭和新山是 1943–1945 年間從一片麥田慢慢隆起的火山，郵局局長三松正夫一路畫下它長高的過程。'},
  {id:'sd-t06',days:[7,8],type:'tip',text:'小樽運河在 1923 年完工，旁邊的石造倉庫當年用來存放從港口卸下的貨物。'},
  {id:'sd-t07',days:[2,5,9],type:'tip',text:'札幌市區地址像座標：「北 1 條西 2 丁目」就是從大通公園與創成川交叉點往北 1、往西 2 格。'},
  {id:'sd-t08',type:'tip',text:'北海道路邊常見從上方垂下的紅白箭頭（矢羽根），是大雪蓋住路面時用來標示道路邊緣的。'},
  {id:'sd-t09',type:'tip',text:'北海道面積約 8.3 萬平方公里，大約是台灣的 2.3 倍。'},
  {id:'sd-t10',days:[9],type:'tip',text:'藻岩山夜景與長崎、北九州一起被選為「日本新三大夜景」。'},
  {id:'sd-t11',days:[9,10],type:'tip',text:'「白色戀人」的名字，據說來自創辦人滑雪時看到雪花飄落，脫口說出「白色的戀人們降下來了」。'},
  {id:'sd-t12',type:'tip',text:'在雪地走路的訣竅是像企鵝一樣：小步、腳掌整個踩下去、重心放在前腳。'},
  {id:'sd-j01',type:'joke',text:'為什麼小雪雀冬天不怕冷？因為牠自己就是一顆會飛的棉花糖。'},
  {id:'sd-j02',type:'joke',text:'雪人為什麼不敢去泡溫泉？怕泡完就「融」入當地了。'},
  {id:'sd-j03',type:'joke',text:'行李箱最怕聽到什麼？「你怎麼回程又變重了？」（白色戀人表示：不是我。）'},
  {id:'sd-j04',days:[7,8],type:'joke',text:'帝王蟹為什麼橫著走？因為小樽的坡太滑，直走會跌倒。'},
  {id:'sd-w01',type:'tip',text:'冷到手指不聽使喚時，就躲進咖啡館點一杯熱可可，北海道的冬天值得慢慢看。'}
];
let surprisesData=[];
let tipsSeen=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_tips_seen'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function initSurprises(){
  let stored=null;try{stored=JSON.parse(localStorage.getItem('hokkaido_surprises'));}catch(e){}
  surprisesData=Array.isArray(stored)?normalizeStructuredList('hokkaido_surprises',stored):structuredClone(SURPRISE_SEED);
  if(!localStorage.getItem('hokkaido_mig_hk59_surp')){try{localStorage.setItem('hokkaido_mig_hk59_surp','1');}catch(e){}if(Array.isArray(stored))migrateMoereSurprises();}
  renderSurpriseAdmin();
}
function persistSurprises(){safeSetItem('hokkaido_surprises',surprisesData);}
/* hk59：莫埃來沼的小知識／笑話不再出現在 2/9 */
/* hk79：提到鱗友朝市的三則改成南樽市場；自己改過文字的不動 */
/* hk84：白色戀人公園改 2/9、莫埃來沼改 2/14：小知識、待辦跟著換；自己改過文字的不動 */
const HK84_SURP={
  'sd-u24':[/在 2\/14 情人節當天造訪更是應景。$/,'回家前記得帶幾盒。',[5,9,10]],
  'sd-u50':[/^最後一天在白色戀人公園，/,'在白色戀人公園，',[5]],
  'sd-u72':[/^2 月 14 日去白色戀人公園，我不是在過情人節，我是在進行伴手禮的最後衝刺。$/,'去白色戀人公園，我不是在提前過情人節，我是在進行伴手禮的大採購。',[5]]};
function migrateHk84(){try{let ch=false;
  surprisesData.forEach(x=>{if(!x)return;const m=HK84_SURP[x.id];if(m&&m[0].test(x.text||'')){x.text=x.text.replace(m[0],m[1]);x.days=m[2].slice();ch=true;}});
  if(!localStorage.getItem('hokkaido_mig_hk84')){localStorage.setItem('hokkaido_mig_hk84','1');surprisesData.forEach(x=>{if(x&&['sd-u10','sd-u11','sd-u36','sd-u65'].includes(x.id)&&Array.isArray(x.days)&&x.days.length===1&&x.days[0]===-1){x.days=[10];ch=true;}});}
  if(ch)persistSurprises();
  const t=todoData.find(x=>x&&x.id==='todo-shiroi');if(t&&/^白色戀人公園網路預約 2\/14 10:00 入場/.test(t.text||'')){t.text=TODO_SEED.find(s=>s.id==='todo-shiroi').text;t.done=false;delete t.doneBy;delete t.doneAt;persistTodos();renderTodos();ch=true;}
  /* hk85：2/9 改在東町上車 */
  const bt=todoData.find(x=>x&&x.id==='todo-toya-back');if(bt&&/^預約 2\/9 道南巴士 札幌洞爺湖線：サイロ展望台 13:01 上車/.test(bt.text||'')){bt.text=TODO_SEED.find(s=>s.id==='todo-toya-back').text+(bt.done?'（之前訂的是サイロ展望台上車，記得改成東町）':'');bt.done=false;delete bt.doneBy;delete bt.doneAt;persistTodos();renderTodos();ch=true;}
  return ch;}catch(e){console.warn(e);return false;}}
const RINYU_SURP={"sd-u17": ["小樽的「鱗友朝市」是當地歷史最悠久的朝市，清晨四點就開始營業。相較於觀光客雲集的大市場，這裡更保有濃濃的在地漁港日常感，許多小樽人會一大早來這裡挑魚貨、順便吃一碗熱騰騰的海鮮丼。", "小樽的「南樽市場」被稱為小樽市民的廚房。這裡早上九點才開門，在市場買的海膽或生魚片，還可以帶去場內的食堂做成海鮮丼。"], "sd-u57": ["提醒一下：去鱗友朝市或場外市場這種早起行程，前一晚請對飯店的床保持適當距離。", "提醒一下：去場外市場這種早起行程，前一晚請對飯店的床保持適當距離。"], "sd-u68": ["鱗友朝市開得很早，但我對海鮮的愛比鬧鐘更早起。", "南樽市場九點才開，但我對海鮮的愛比鬧鐘更早起。"]};
Object.assign(RINYU_SURP,{"sd-u08": ["搭有珠山纜車上山時，除了俯瞰整個洞爺湖，還能近距離看到旁邊仍在冒著白煙的「昭和新山」。這座山非常年輕，是在 1943 年才突然從一片平坦的麥田裡隆起長出來的活火山，也是世界罕見的地質奇觀。", "洞爺湖旁邊的昭和新山，到現在還在冒白煙。這座山非常年輕，是在 1943 年才突然從一片平坦的麥田裡隆起長出來的活火山，也是世界罕見的地質奇觀。"], "sd-u64": ["有珠山纜車越升越高，我決定把眼睛交給風景，把尖叫交給山谷。", "今天的行程是泡湯、睡覺、再泡湯，我決定認真執行。"]});   /* hk91：纜車停駛 */
function migrateRinyuSurprises(){try{let ch=false;surprisesData.forEach(x=>{const m=x&&RINYU_SURP[x.id];if(m&&x.text===m[0]){x.text=m[1];ch=true;}});if(ch)persistSurprises();return ch;}catch(e){return false;}}
function migrateMoereSurprises(){try{let ch=false;surprisesData.forEach(x=>{if(x&&['sd-u10','sd-u11','sd-u36','sd-u65'].includes(x.id)&&Array.isArray(x.days)&&x.days.length===1&&x.days[0]===5){x.days=[-1];ch=true;}});if(ch)persistSurprises();return ch;}catch(e){return false;}}
function hash36(str){let h=5381;for(let i=0;i<str.length;i++)h=((h<<5)+h+str.charCodeAt(i))|0;return (h>>>0).toString(36);}
function accountKey(){
  let email='';
  try{email=(typeof familyAuthSession!=='undefined'&&familyAuthSession&&familyAuthSession.email)||(readAuthSession()&&readAuthSession().email)||'';}catch(e){}
  return 'a'+hash36(String(email||'guest').toLowerCase());
}
/* (v54 已改寫) */
const SURPRISE_LABEL={tip:'小知識',joke:'笑話',photo:'旅程照片'};
function closeSurprise(){document.getElementById('surpriseCard')?.remove();}
/* hk124：點小驚喜卡片以外的地方就關掉；滑動頁面不算 */
(()=>{let d=null;const c=()=>document.getElementById('surpriseCard');
  document.addEventListener('pointerdown',e=>{const k=c();d=k&&!k.contains(e.target)?[e.clientX,e.clientY]:null;},true);
  document.addEventListener('pointercancel',()=>{d=null;},true);
  document.addEventListener('pointerup',e=>{const p=d;d=null;if(p&&Math.hypot(e.clientX-p[0],e.clientY-p[1])<10)closeSurprise();},true);})();
/* (v54 已改寫) */
/* 內容庫管理（指南頁，只在編輯模式出現） */
/* hk37：小驚喜管理改成全螢幕頁（⚙️ 與指南頁都能打開），可依類型、日子、關鍵字篩選 */
let saFilter={type:'all',day:'all',q:''};
function renderSurpriseAdmin(){
  const wrap=document.getElementById('surpriseAdminWrap');
  if(wrap){const c=t=>surprisesData.filter(x=>x.type===t).length;
    wrap.innerHTML=`<div class="sa-summary">共 <b>${surprisesData.length}</b> 則：小知識 ${c('tip')}・笑話 ${c('joke')}・溫柔提醒 ${c('care')}・旅程照片 ${c('photo')}</div><div class="tc-add-row"><button type="button" class="sa-open" onclick="openSurpriseAdmin()">📝 打開小驚喜管理</button><button type="button" onclick="addSurprise()">＋ 新增</button><button type="button" onclick="showSurprise()">預覽一則</button></div>`;}
  renderSurpriseSheet();
}
function openSurpriseAdmin(){
  closeSurpriseAdmin();closeToolsSheet&&closeToolsSheet();
  const w=document.createElement('div');w.id='surpriseSheet';w.className='board-page sa-page';
  const dayOpts=days.map((d,i)=>`<option value="${i}">${d.date}（${d.weekday}）${escHtml(String(d.region||d.title||'').slice(0,10))}</option>`).join('');
  w.innerHTML=`<div class="bd-top"><button type="button" class="bd-back" onclick="closeSurpriseAdmin()" aria-label="關閉">‹ 返回</button><b>🐦 雪雀小驚喜</b><span class="bd-sync sa-count"></span></div>
  <div class="bd-scroll">
    <div class="sa-tools"><input type="search" id="saQ" placeholder="搜尋文字，例如：支笏湖、湯咖哩" value="${escAttr(saFilter.q)}">
      <select id="saDay"><option value="all">全部日子</option><option value="any">只看「每天都可能出現」</option>${dayOpts}</select></div>
    <div class="bd-filter sa-types">${[['all','全部'],['tip','小知識'],['joke','笑話'],['care','溫柔提醒'],['photo','照片']].map(([k,l])=>`<button type="button" data-t="${k}">${l} <em></em></button>`).join('')}</div>
    <div class="tc-add-row sa-actions"><button type="button" onclick="addSurprise()">＋ 新增小驚喜</button><button type="button" onclick="previewSurpriseFor()">預覽一則</button><button type="button" onclick="restoreSurprises()">還原預設內容</button></div>
    <div class="sa-list"></div>
  </div>`;
  document.body.appendChild(w);document.body.classList.add('board-open');
  w.querySelector('#saDay').value=saFilter.day;
  w.querySelector('#saQ').oninput=e=>{saFilter.q=e.target.value.trim();renderSurpriseSheet();};
  w.querySelector('#saDay').onchange=e=>{saFilter.day=e.target.value;renderSurpriseSheet();};
  w.querySelectorAll('.sa-types button').forEach(b=>b.onclick=()=>{saFilter.type=b.dataset.t;renderSurpriseSheet();});
  renderSurpriseSheet();
}
function closeSurpriseAdmin(){const w=document.getElementById('surpriseSheet');if(w){w.remove();if(!document.getElementById('boardPage'))document.body.classList.remove('board-open');}}
function renderSurpriseSheet(){
  const w=document.getElementById('surpriseSheet');if(!w)return;
  const dayOk=x=>saFilter.day==='all'?true:saFilter.day==='any'?!(Array.isArray(x.days)&&x.days.length):(Array.isArray(x.days)&&x.days.includes(Number(saFilter.day)));
  const qOk=x=>!saFilter.q||String(x.text||'').toLowerCase().includes(saFilter.q.toLowerCase());
  const base=surprisesData.filter(x=>dayOk(x)&&qOk(x));
  w.querySelectorAll('.sa-types button').forEach(b=>{b.classList.toggle('on',b.dataset.t===saFilter.type);b.querySelector('em').textContent=b.dataset.t==='all'?base.length:base.filter(x=>x.type===b.dataset.t).length;});
  const list=saFilter.type==='all'?base:base.filter(x=>x.type===saFilter.type);
  w.querySelector('.sa-count').textContent=`共 ${surprisesData.length} 則`;
  w.querySelector('.sa-list').innerHTML=list.map(x=>`<div class="sa-row"><div class="sa-main"><div class="sa-tags"><span class="sa-tag ${x.type}">${SURPRISE_LABEL[x.type]||x.type}</span>${surpriseDaysText(x)?`<span class="sa-days">📅 ${escHtml(surpriseDaysText(x))}</span>`:'<span class="sa-days any">每天</span>'}</div><div class="sa-text">${x.img?`<img src="${escAttr(x.img)}" alt="">`:''}<span>${escHtml(x.text||'（照片）')}</span></div></div><div class="sa-btns"><button type="button" onclick="editSurprise('${x.id}')">修改</button><button type="button" class="del" onclick="deleteSurprise('${x.id}')">刪除</button></div></div>`).join('')||'<div class="empty compact">沒有符合的內容。</div>';
}
/* 預覽：如果有選某一天，就預覽「那天」會出現的 */
function previewSurpriseFor(){
  const d=saFilter.day;
  if(d!=='all'&&d!=='any'){const prev=activeDay;try{activeDay=Number(d);showSurprise();}finally{activeDay=prev;}}
  else showSurprise();
}
/* (v54 已改寫) */
async function saveSurpriseFromForm(target,v,isNew){
  if(!v.text&&!v.file&&!target.img){alert('請輸入文字或選擇照片');return false;}
  if(v.type==='photo'&&!v.file&&!target.img){alert('「旅程照片」類型需要選一張照片');return false;}
  try{
    if(v.file){updateSyncStatus(null,'saving');target.img=await uploadMediaFile(v.file,'surprises');}
  }catch(err){alert('⚠️ 照片上傳失敗：'+String(err.message||err));updateSyncStatus(err);return false;}
  target.type=v.type;target.text=v.text;const dd=parseSurpriseDays(v.days);if(dd.length)target.days=dd;else delete target.days;
  if(isNew)surprisesData.push(target);
  persistSurprises();renderSurpriseAdmin();
}
function addSurprise(){const x={id:newItemId('sd'),type:'tip',text:'',img:''};openFormModal({title:'＋ 新增小驚喜',fields:surpriseFields(x),saveText:'儲存',onSave:v=>saveSurpriseFromForm(x,v,true)});}
function editSurprise(id){const x=surprisesData.find(s=>s.id===id);if(!x)return;openFormModal({title:'修改小驚喜',fields:surpriseFields(x),onSave:v=>saveSurpriseFromForm(x,v,false),onDelete:()=>deleteSurprise(id,true)});}
function deleteSurprise(id,skip){
  if(!skip&&!confirm('確定刪除？（5 秒內可復原）'))return;
  const i=surprisesData.findIndex(s=>s.id===id);if(i<0)return;
  const removed=surprisesData.splice(i,1)[0];persistSurprises();renderSurpriseAdmin();
  offerUndo('已刪除',()=>{surprisesData.splice(i,0,removed);persistSurprises();renderSurpriseAdmin();});
}
function restoreSurprises(){
  if(!confirm('要還原成內建的小知識與笑話嗎？你新增與修改的內容會被取代。'))return;
  const backup=structuredClone(surprisesData);surprisesData=structuredClone(SURPRISE_SEED);persistSurprises();renderSurpriseAdmin();
  offerUndo('已還原預設',()=>{surprisesData=backup;persistSurprises();renderSurpriseAdmin();});
}

/* ---------- 角落的小動物：不常出現，只從左下／右下角邊緣探頭，點了才有小驚喜 ---------- */
const CRITTER_IMGS=['images/bird-fly.webp','images/bird-snowball.webp','images/bird-bow.webp','images/bird-cookie.webp','images/bird-shopping.webp'];
/* 每張角落插圖配一句不同的話，索引對齊 CRITTER_IMGS（之後加進來的插圖沿用最後一句） */
const END_NOTE_QUOTES=['今天也慢慢走，雪地別趕路。','冷了就進屋喝杯熱的，風景不會跑。','放慢腳步，雪才下得剛剛好。','今天辛苦了，泡個湯早點睡。','小心腳下，抬頭看看雪。'];
const critter={last:'',timer:null};
function reducedMotion(){return !!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);}
function critterLayer(){let l=document.getElementById('critterLayer');if(!l){l=document.createElement('div');l.id='critterLayer';l.setAttribute('aria-hidden','true');document.body.appendChild(l);}return l;}
function critterBusy(){
  return document.hidden||reducedMotion()||document.body.classList.contains('mama-open')||document.body.classList.contains('family-locked')||!!document.getElementById('formModal')||!!document.getElementById('toolsSheet')||!!document.getElementById('surpriseCard')||!!document.getElementById('spotEditModal')?.classList.contains('active');
}
function pickCritter(){let img,n=0;do{img=CRITTER_IMGS[Math.floor(Math.random()*CRITTER_IMGS.length)];n++;}while(img===critter.last&&n<6);critter.last=img;return img;}
function leafBurst(x,y){
  const l=critterLayer();
  for(let i=0;i<5;i++){
    const p=document.createElement('i');p.className='leaf-bit';
    p.style.left=x+'px';p.style.top=y+'px';
    p.style.setProperty('--dx',(Math.random()*120-60)+'px');p.style.setProperty('--dr',(Math.random()*540-270)+'deg');
    p.style.background=['#3C68C8','#D2A241','#27478C'][i%3];
    l.appendChild(p);setTimeout(()=>p.remove(),1700);
  }
}
function spawnPeek(){
  if(critterBusy())return false;
  const l=critterLayer();if(l.querySelector('.critter-peek'))return false;
  const side=Math.random()<.5?'left':'right';
  const el=document.createElement('div');el.className='critter-peek '+side;
  el.innerHTML=`<img src="${pickCritter()}" alt="" style="width:${44+Math.round(Math.random()*10)}px" draggable="false">`;
  el.addEventListener('click',()=>{const r=el.getBoundingClientRect();leafBurst(r.left+r.width/2,r.top+r.height/2);el.classList.add('hop');setTimeout(()=>el.classList.remove('in'),500);showSurprise();});
  l.appendChild(el);
  requestAnimationFrame(()=>requestAnimationFrame(()=>el.classList.add('in')));
  setTimeout(()=>el.classList.remove('in'),9000);
  setTimeout(()=>el.remove(),10500);
  return true;
}
/* (v54 已改寫) */   /* 之後約每 4–8 分鐘一次 */
/* (v54 已改寫) */
document.addEventListener('DOMContentLoaded',()=>{initSurprises();try{initSnowbird();}catch(e){console.warn(e)}});

/* =====================================================================
   v52：吃逛資料以「吃·北海道／逛·北海道」為本體、可排入某天的食衣住；
        購物清單畫廊（一品項一張卡、多圖左右滑）；天氣可收合；離線圖片下載
   ===================================================================== */
function brText(t){return escHtml(String(t==null?'':t).replace(/<br\s*\/?>/gi,'\n'));}
/* hk65：「評論與資訊」可以放圖。圖片用一行 [[圖:網址]] 存在原本的文字裡（舊資料格式不變、照常同步）；顯示時換成圖片，點圖放大 */
const NOTE_IMG_RE=/\[\[圖:([^\]\s]+)\]\]/g;
function noteImgSafe(u){return /^(https?:\/\/|local-media\/|data:image\/)/i.test(u)?u:'';}
function noteImgUrls(t){return [...String(t||'').matchAll(NOTE_IMG_RE)].map(m=>m[1]);}
function noteRichHTML(t){
  const str=String(t==null?'':t).replace(/<br\s*\/?>/gi,'\n');let out='',last=0;
  for(const m of str.matchAll(NOTE_IMG_RE)){
    out+=escHtml(str.slice(last,m.index).replace(/\n$/,''));
    const u=noteImgSafe(m[1]);
    out+=u?`<img class="note-img" src="${escHtml(u)}" alt="評論圖片" loading="lazy" onclick="event.stopPropagation();openAttachModal(this.getAttribute('src'))">`:escHtml(m[0]);
    last=m.index+m[0].length;if(str[last]==='\n')last++;
  }
  return out+escHtml(str.slice(last));
}
async function addNoteImage(key,input){
  const files=input&&input.files?[...input.files]:[];if(!files.length)return;input.value='';
  const urls=[];for(const f of files){try{urls.push(await uploadMediaFile(f,'notes'));}catch(err){reportUploadError(err);if(!urls.length)return;break;}}
  const ta=document.getElementById('note-input-'+key);const text=ta?ta.value.trim():'';
  if(!notesStore[key])notesStore[key]=[];
  notesStore[key].push((text?text+'\n':'')+urls.map(u=>`[[圖:${u}]]`).join('\n'));
  if(ta)ta.value='';saveNoteDraft(key,'');openNoteEditors.add(String(key));
  persistNotes();renderDayContent();
  setTimeout(()=>{const card=document.getElementById('spot-card-'+key);if(card)card.classList.add('open');const ea=document.getElementById('edit-note-'+key);if(ea)ea.style.display='block';},50);
  showToast('圖片已加進評論與資訊 📷');
}
/* hk66：新千歲機場的「評論與資訊」用購物清單的卡片樣式：照片輪播＋勾選＋名稱＋備註。
   每一筆還是存在原本的筆記裡：第一行是名稱、其他行是備註、[[圖:…]] 是照片、開頭 [[✓]] 代表已勾選 */
const NOTE_DONE_MARK='[[✓]]';
function parseNoteCard(n){
  let t=String(n==null?'':n);const done=t.startsWith(NOTE_DONE_MARK);if(done)t=t.slice(NOTE_DONE_MARK.length);
  const imgs=noteImgUrls(t).map(noteImgSafe).filter(Boolean);
  const lines=t.replace(NOTE_IMG_RE,'').split('\n').map(x=>x.trim()).filter(Boolean);
  return {done,imgs,title:lines[0]||'',rest:lines.slice(1).join('\n')};
}
function noteCardHTML(key,n,ni,total){
  const c=parseNoteCard(n),many=c.imgs.length>1;
  const slides=c.imgs.length?c.imgs.map(src=>`<div class="shop-car-slide" data-src="${escAttr(src)}" onclick="event.stopPropagation();openAttachModal(this.dataset.src)"><img src="${escAttr(src)}" alt="${escAttr(c.title)}" loading="lazy" draggable="false"></div>`).join(''):`<div class="shop-car-slide ph"><img src="${NAV_IC.shopping}" alt=""></div>`;
  return `<article class="shop-card note-card ${c.done?'is-done':''}"><div class="shop-car"><div class="shop-car-track">${slides}</div>${many?`<button type="button" class="shop-car-nav prev" onclick="event.stopPropagation();noteCarMove(this,-1)" aria-label="上一張">‹</button><button type="button" class="shop-car-nav next" onclick="event.stopPropagation();noteCarMove(this,1)" aria-label="下一張">›</button><span class="shop-car-count">${c.imgs.length} 張</span>`:''}</div><div class="shop-card-body"><label class="shop-card-title" onclick="event.stopPropagation()"><input type="checkbox" ${c.done?'checked':''} onchange="toggleNoteDone('${key}',${ni})"><span>${escHtml(c.title||'（沒有名稱）')}</span></label>${c.rest?`<p class="shop-card-note">${escHtml(c.rest)}</p>`:''}<div class="nc-actions" onclick="event.stopPropagation()"><button type="button" onclick="moveNote('${key}',${ni},-1)" ${ni===0?'disabled':''} aria-label="往前移">↑</button><button type="button" onclick="moveNote('${key}',${ni},1)" ${ni>=total-1?'disabled':''} aria-label="往後移">↓</button><label class="nc-btn" title="這張卡片再加照片">📷 加照片<input type="file" accept="image/*" multiple hidden onchange="addNoteCardImages('${key}',${ni},this)"></label><button type="button" onclick="editNote('${key}', ${ni})">編輯</button><button type="button" onclick="deleteNote('${key}', ${ni})">刪除</button></div></div></article>`;
}
function reopenNoteCard(key){setTimeout(()=>{const card=document.getElementById('spot-card-'+key);if(card)card.classList.add('open');},50);}
/* hk67：卡片排序（↑↓），以及在已有的卡片上再加照片 */
function moveNote(key,ni,dir){
  const arr=notesStore[key];const j=ni+dir;if(!Array.isArray(arr)||j<0||j>=arr.length)return;
  [arr[ni],arr[j]]=[arr[j],arr[ni]];persistNotes();renderDayContent();reopenNoteCard(key);
  setTimeout(()=>{const el=document.querySelectorAll(`#spot-card-${key} .note-card, #spotDetailSheet .note-card`)[j];if(el)el.scrollIntoView({block:'center',behavior:'smooth'});},120);
}
async function addNoteCardImages(key,ni,input){
  const files=input&&input.files?[...input.files]:[];if(!files.length)return;input.value='';
  const before=notesStore[key]&&notesStore[key][ni];if(typeof before!=='string')return;
  const urls=[];for(const f of files){try{urls.push(await uploadMediaFile(f,'notes'));}catch(err){reportUploadError(err);break;}}
  if(!urls.length)return;
  const arr=notesStore[key];let at=arr.indexOf(before);if(at<0)at=ni;if(typeof arr[at]!=='string')return;
  arr[at]=arr[at].replace(/\s+$/,'')+'\n'+urls.map(u=>`[[圖:${u}]]`).join('\n');
  persistNotes();renderDayContent();reopenNoteCard(key);showToast(`加了 ${urls.length} 張照片 📷`);
}
function noteCarMove(btn,dir){const t=btn.closest('.shop-car').querySelector('.shop-car-track');if(t)t.scrollBy({left:dir*t.clientWidth,behavior:'smooth'});}
function toggleNoteDone(key,ni){
  const arr=notesStore[key];if(!arr||typeof arr[ni]!=='string')return;
  const t=arr[ni];arr[ni]=t.startsWith(NOTE_DONE_MARK)?t.slice(NOTE_DONE_MARK.length):NOTE_DONE_MARK+t;
  persistNotes();renderDayContent();
  setTimeout(()=>{const card=document.getElementById('spot-card-'+key);if(card)card.classList.add('open');},50);
}

/* ---------- 吃逛資料本體與「排入日期」 ---------- */
let eatPlanStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_eat_plan'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistEatPlan(){safeSetItem('hokkaido_eat_plan',eatPlanStore);}
function eatCustomSpot(c){return S(c.name,c.kind==='shop'?'shopping':'food',c.note||'',{mapQuery:c.mapQuery||null,fullDesc:c.fullDesc||null,hours:c.hours||myShop(c.name)[2]||(shopFact(c.name)||{}).h||null});}
/* hk15（移植 v78）：自己新增的吃逛項目，卡片用詳情頁上傳的照片當封面，名稱／簡介以詳情頁修改後的為準 */
function esCardData(c){
  const key='es:'+c.id,spot=eatCustomSpot(c);
  const name=currentFieldValue(key,'name',c.name)||c.name;
  return {key,name,desc:currentFieldValue(key,'desc',c.note)||c.note,nav:currentFieldValue(key,'mapQuery',null)||c.mapQuery||name,img:spotCoverFor(key,spot),hours:currentFieldValue(key,'hours',c.hours)||myShop(name)[2]||(shopFact(name)||{}).h||''};
}
/* hk52：同一間住宿出現在好幾天時共用一份資料（說明、照片、筆記、評論）。
   以第一次出現的那天為準；在任何一天改，其他天一起變。 */
let _hotelCanon=null;
function hotelCanonMap(){
  if(_hotelCanon)return _hotelCanon;
  const first={},map={};
  days.forEach((d,di)=>(d.moreSpots||[]).forEach((s,i)=>{if(!s||s.cat!=='hotel')return;const k=`d${di}-s${i}`;const n=String(s.name||'').trim();if(!n)return;if(first[n])map[k]=first[n];else first[n]=k;}));
  return _hotelCanon=map;
}
function moreKey(di,i){const k=`d${di}-s${i}`;return hotelCanonMap()[k]||k;}
function canonSpotKey(key){return hotelCanonMap()[key]||key;}
/* 舊資料合併：以前分開編輯的第二份，把內容補進共用的那份（只補不刪，舊資料保留） */
function mergeHotelAliasData(){return mergeAliasData(hotelCanonMap());}
function mergeAliasData(map){
  const sameJ=(a,b)=>JSON.stringify(a)===JSON.stringify(b);const has=(o,k)=>o&&Object.prototype.hasOwnProperty.call(o,k);
  const ch=new Set();
  for(const [alias,canon] of Object.entries(map)){
    const pa=photoStore[alias];
    if(Array.isArray(pa)&&pa.length){const pc=Array.isArray(photoStore[canon])?photoStore[canon]:[];const before=pc.length;pa.forEach(x=>{if(!pc.some(y=>sameJ(x,y)))pc.push(x);});if(pc.length!==before||!photoStore[canon]){photoStore[canon]=pc;ch.add('photos');}
      if(!has(coverStore,canon)&&has(coverStore,alias)&&typeof coverStore[alias]==='number'){const url=pa[coverStore[alias]];const ni=pc.findIndex(y=>sameJ(y,url));if(ni>=0){coverStore[canon]=ni;ch.add('cover');}}}
    const na=notesStore[alias];
    if(Array.isArray(na)&&na.length){const nc=Array.isArray(notesStore[canon])?notesStore[canon]:[];const before=nc.length;na.forEach(x=>{if(!nc.some(y=>sameJ(x,y)))nc.push(x);});if(nc.length!==before||!notesStore[canon]){notesStore[canon]=nc;ch.add('notes');}}
    if(has(infoOverrideStore,alias)&&!has(infoOverrideStore,canon)){infoOverrideStore[canon]=infoOverrideStore[alias];ch.add('info');}
    Object.keys(fieldOverrideStore).forEach(fk=>{if(!fk.startsWith(alias+'::'))return;const f=fk.slice(alias.length+2);
      if(f==='desc')return; /* 「第二晚，續住」這種每天不同的短說明不搬 */
      const ck=canon+'::'+f;if(!has(fieldOverrideStore,ck)){fieldOverrideStore[ck]=fieldOverrideStore[fk];ch.add('field');}});
    [['detail',detailCoverStore],['marks',marksStore],['mama',mamaStore],['sub',subSpotStore],['hidorig',hiddenOrigStore],['pos',placePosStore],['ug',placeUgStore],['block',blockOrderStore]].forEach(([n,st])=>{if(st&&has(st,alias)&&!has(st,canon)){st[canon]=st[alias];ch.add(n);}});
  }
  const P={photos:persistPhotos,cover:persistCover,notes:persistNotes,info:persistInfoOverrides,field:persistFieldOverrides,detail:persistDetailCovers,marks:persistMarks,mama:persistMama,sub:persistSubSpots,hidorig:persistHiddenOrig,pos:persistPlacePos,ug:persistPlaceUg,block:persistBlockOrder};
  ch.forEach(n=>{try{P[n]();}catch(e){console.warn('住宿合併存檔失敗',n,e);}});
  return ch.size;
}
function spotByKey(key){
  let m=String(key).match(/^d(\d+)-([msc])(\d+)$/);
  if(m){const di=Number(m[1]),j=Number(m[3]),d=days[di];if(!d)return null;return m[2]==='m'?d.spots[j]:m[2]==='s'?(d.moreSpots||[])[j]:((x=>x&&!x.deleted?x:null)(getCustomSpots(di)[j]));}
  m=String(key).match(/^es:(.+)$/);
  if(m){const c=eatShopStore.find(x=>x.id===m[1]);return c?eatCustomSpot(c):null;}
  return null;
}
function masterKeySet(){
  const set=new Set();
  collectEatShop('eat',true).forEach(o=>set.add(o.key));
  collectEatShop('shop').forEach(o=>set.add(o.key));
  return set;
}
function isMasterKey(key){return masterKeySet().has(key);}
/* 這個項目排在哪一天：使用者選過就用選的；沒選過時，內建項目維持原本所屬的那天；自己新增的預設不排入 */
function planOf(key){
  const v=eatPlanStore[key];
  if(v==='none')return null;
  if(typeof v==='number'&&days[v])return v;
  const pooled=spotByKey(key); if(pooled&&pooled.pool)return pooled.planDay??null; /* 吃·札幌名單：預設不排入任何一天 */
  return spotDayOf(key);   /* hk136：改過日期的照新日期 */
}
function plannedEntriesFor(dayIdx){
  const out=[];
  masterKeySet().forEach(key=>{const s0=spotByKey(key),also=s0&&Array.isArray(s0.alsoDays)&&s0.alsoDays.includes(dayIdx)&&!(key in eatPlanStore)&&spotDayOf(key)===naturalDayOf(key);if(planOf(key)===dayIdx||also){const spot=s0;if(spot)out.push({spot,key,fixedMeta:{dayIdx,planned:true}});}});
  eatShopStore.forEach(c=>{if(planOf('es:'+c.id)===dayIdx)out.push({spot:eatCustomSpot(c),key:'es:'+c.id,fixedMeta:{dayIdx,planned:true}});});
  return out;
}
/* hk83：這幾天指定的購物／住宿也放進「今日亮點」，並排在最前面 */
const DAY_HIGHLIGHTS={6:[/大丸/,/山鄉/]};
function highlightRank(dayIdx,key,spot){
  const list=DAY_HIGHLIGHTS[dayIdx];if(!list||!spot)return -1;
  const n=(currentFieldValue(key,'name',spot.name)||'')+' '+(spot.name||'');
  return ['shopping','hotel'].includes(spot.cat)?list.findIndex(r=>r.test(n)):-1;
}
function getNaturalList(dayIdx, listType, withCancelled){
  const cats = listType === 'main' ? MAIN_CATS : LIFE_CATS;
  const hidden = new Set(hiddenFixedSpotsStore[dayIdx] || []);
  const master = masterKeySet();
  /* hk11：包含從別天「改日期」搬過來的景點 */
  const shown = spotsShownOnDay(dayIdx);
  const allFixed = shown.fixed.filter(o=>!hidden.has(o.key)&&!(o.rawKey&&hidden.has(o.rawKey)));
  const allCustom = shown.custom;
  const hl=o=>highlightRank(dayIdx,o.key,o.spot);
  const belongs=(o)=> hl(o)>=0 ? listType==='main' : listType==='life' ? (o.spot.life || cats.includes(o.spot.cat)) : (!o.spot.life && cats.includes(o.spot.cat));
  let result=allFixed.filter(belongs).concat(allCustom.filter(belongs)).filter(o=>!master.has(o.key));
  if(listType==='life'){
    result=result.concat(plannedEntriesFor(dayIdx).filter(o=>hl(o)<0));
    result.sort((a,b)=>(a.spot.cat==='hotel')-(b.spot.cat==='hotel'));
  }else if(DAY_HIGHLIGHTS[dayIdx]){
    result=result.concat(plannedEntriesFor(dayIdx).filter(o=>hl(o)>=0));
    const r=o=>hl(o)<0?99:hl(o);result.sort((a,b)=>r(a)-r(b));
  }
  if(listType==='main'&&dayIdx===5)result.sort((a,b)=>(a.key==='d5-m3')-(b.key==='d5-m3'));   /* hk85：展望台只留介紹，放最後 */
  return withCancelled?result:result.filter(o=>!isCancelledSpot(o.key,o.spot));
}
function afterPlanChange(){
  renderDayChips();renderDayContent();
  if(document.getElementById('spotDetailSheet'))renderSpotDetail(false);
}
function openPlanModal(key){
  const cur=planOf(key);
  const name=(spotByKey(key)||{}).name||key;
  openFormModal({title:'排入哪一天：'+name,fields:[{id:'day',label:'日期（排入後，會出現在該日的「食衣住」）',type:'select',value:cur==null?'':String(cur),options:[{value:'',label:'不排入行程'},...days.map((d,i)=>({value:String(i),label:`D${d.dayNum}・${d.date}（週${d.weekday}）${d.title}`}))]}],
    onSave:v=>{eatPlanStore[key]=v.day===''?'none':Number(v.day);persistEatPlan();afterPlanChange();}});
}
function unplanItem(key){
  const prev=eatPlanStore[key];
  eatPlanStore[key]='none';persistEatPlan();afterPlanChange();
  offerUndo('已移出當天，資料仍保留在吃·逛北海道',()=>{if(prev===undefined)delete eatPlanStore[key];else eatPlanStore[key]=prev;persistEatPlan();afterPlanChange();});
}
function planTodayQuick(key,dayIdx){eatPlanStore[key]=dayIdx;persistEatPlan();afterPlanChange();}

/* ---------- 吃·逛北海道：畫廊卡片與詳情頁 ---------- */
/* (v56 已改寫) */
function renderEatShopView(kind){
  const isEat=kind==='eat',word=isEat?'吃':'逛';
  const F=gallF[kind],on=x=>gallPass(x,F);
  const items=collectEatShop(kind).filter(o=>on({...o,kind}));
  const custom=eatShopStore.filter(x=>x.kind===kind&&on({...esCardData(x),kind,hours:esCardData(x).hours}));
  const filtered=gallFOn(F),nShow=items.length+custom.length;
  const used=new Set();
  const sections=allEatAreas().map((a,gi)=>{
    const its=items.filter(it=>it.area===a),cus=custom.filter(c=>customArea(c)===a);
    cus.forEach(c=>used.add(c.id));
    const emptyArea=!its.length&&!cus.length;
    if(emptyArea&&(!isCustomArea(a)||filtered))return '';
    const cards=its.map(it=>gallCardHTML({...it,kind,areaKey:it.key,rate:isEat})).join('')
      +cus.map(c=>gallCardHTML({...esCardData(c),kind,area:customArea(c),editId:c.id,rate:isEat})).join('');
    const qa=jsQuote(a),nAreas=allEatAreas().length;
    const ctl=`<span class="edit-only area-ctl">${gi>0?`<button type="button" onclick="moveEatArea('${qa}',-1)" aria-label="往上移">▲ 上移</button>`:''}${gi<nAreas-1?`<button type="button" onclick="moveEatArea('${qa}',1)" aria-label="往下移">▼ 下移</button>`:''}${isCustomArea(a)?`<button type="button" onclick="renameEatArea('${qa}')">改名</button><button type="button" class="del" onclick="deleteEatArea('${qa}')">刪除</button>`:''}</span>`;
    return `<section class="eatshop-group${emptyArea?' empty-area':''}" id="eatshop-g${gi}"><h3><span>${escHtml(a)}</span><small>${its.length+cus.length} 個</small>${emptyArea?'':`<button type="button" class="area-map" onclick="openAreaOnMap('${qa}','${kind}')">看地圖</button>`}${ctl}</h3>${EAT_AREA_NOTE[a]?`<p class="area-note">${EAT_AREA_NOTE[a]}</p>`:''}${emptyArea?'<div class="dp-empty edit-only">這個區域還沒有項目：按下方「＋ 新增」，或在任一張卡片按「區域」改到這裡。</div>':`<div class="gall-grid">${cards}</div>`}</section>`;
  }).join('');
  const orphan=custom.filter(c=>!used.has(c.id));
  const orphanHTML=orphan.length?`<section class="eatshop-group"><h3><span>我的收藏（未分區）</span></h3><div class="gall-grid">${orphan.map(c=>gallCardHTML({...esCardData(c),kind,area:c.area,editId:c.id,rate:isEat})).join('')}</div></section>`:'';
  const flat=isEat&&F.sort?`<div class="gall-grid">${eatSorted([...items.map(it=>({...it,kind,areaKey:it.key,rate:true})),...custom.map(c=>({...esCardData(c),kind,area:customArea(c),editId:c.id,rate:true}))],F.sort).map(gallCardHTML).join('')}</div>`:'';
  const chips=allEatAreas().map((a,gi)=>({a,gi})).filter(({a})=>items.some(it=>it.area===a)||custom.some(c=>customArea(c)===a)).map(({a,gi})=>`<button type="button" onclick="document.getElementById('eatshop-g${gi}')?.scrollIntoView({behavior:'smooth',block:'start'})">${escHtml(a)}</button>`).join('');
  dayContent.innerHTML=`<div class="eatshop-hero"><img class="eh-ic" src="${isEat?NAV_IC.food:NAV_IC.shopping}" alt=""><h2>${word}·北海道</h2></div>
    <button type="button" class="pick-open" onclick="openPick('${kind}')">${GALL_IC('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8.5 11l2 2 3.5-4"/>')}<span><b>幫我選</b><small>${isEat?'選日期和哪一餐，挑出那時候有開的店':'選日期和時段，挑出那時候有開的店'}</small></span></button>
    ${chips&&!filtered?`<div class="eatshop-chips">${chips}</div>`:''}
    ${gallFilterHTML(kind,F,nShow)}
    <div id="gallList">${(nShow&&flat)||sections||(filtered?`<div class="gall-none"><b>沒有符合的店</b><button type="button" onclick="gallClear('${kind}')">清除篩選</button></div>`:emptyArtHTML('目前沒有候選項目。'))}${flat?'':orphanHTML}</div>
    ${removedEatShopHTML(kind)}
    <div class="edit-only eatshop-add"><button type="button" onclick="addEatShop('${kind}')">＋ 新增我的${isEat?'私房餐廳':'逛街地點'}</button><button type="button" onclick="addEatArea()">＋ 新增區域</button></div>
    <div class="end-mama">${mamaBtnHTML('list-'+kind,'wide')}<small>放不進任何店家的資訊，記在這裡</small></div>`;
}
/* 詳情頁：沿用景點卡的完整功能（評論與資訊、上傳照片、修正導航、MaMa…） */
function openSpotDetail(key){
  if(document.getElementById('spot-card-'+key)&&!document.getElementById('spotDetailSheet')){
    const p=planOf(key);if(p!=null){jumpToSearchResult(p,key,'more');return;}
  }
  if(!spotByKey(key))return;
  if(!document.getElementById('spotDetailSheet')){const c=findAnchor(key);window._detailFrom=c?{k:key,d:Math.round(c.getBoundingClientRect().top),v:activeDay}:null;}
  window._detailKey=key;renderSpotDetail(true);
}
function renderSpotDetail(fresh){
  const key=window._detailKey;if(!key)return;
  const spot=spotByKey(key);if(!spot){closeSpotDetail();return;}
  let wrap=document.getElementById('spotDetailSheet');
  const prevScroll=wrap?(wrap.querySelector('.detail-body')||{}).scrollTop||0:0;
  if(!wrap){wrap=document.createElement('div');wrap.id='spotDetailSheet';wrap.className='detail-sheet';document.body.appendChild(wrap);document.body.classList.add('detail-open');}
  const p=planOf(key);
  const name=currentFieldValue(key,'name',spot.name)||spot.name;
  const card=spotCardHTML(spot,key,false,null,null,null).replace('class="sub-spot-card','class="sub-spot-card open');
  wrap.innerHTML=`<div class="detail-top"><button type="button" class="detail-back" onclick="closeSpotDetail()">‹ 返回</button><div class="detail-title">${escHtml(name)}</div></div>
    <div class="detail-body">${spot.cat==='hotel'?'':exitFixHTML(key,name)}<div class="detail-plan"><div><small>排入行程</small><b>${p!=null?`D${days[p].dayNum}・${days[p].date}（週${days[p].weekday}）`:'尚未排入'}</b></div><button type="button" onclick="openPlanModal('${jsQuote(key)}')">${p!=null?'改日期':'選擇日期'}</button></div>${card}</div>`;
  const body=wrap.querySelector('.detail-body');if(body&&!fresh)body.scrollTop=prevScroll;
}
function closeSpotDetail(){
  document.getElementById('spotDetailSheet')?.remove();window._detailKey=null;document.body.classList.remove('detail-open');
  /* 看詳情時清單可能重畫過（排入日期、照片、同步），回來要停在原本那張卡 */
  const f=window._detailFrom;window._detailFrom=null;if(!f||f.v!==activeDay)return;
  const fix=()=>{if(f.v!==activeDay)return;const c=findAnchor(f.k);if(!c)return;const m=c.getBoundingClientRect().top-f.d;if(Math.abs(m)>2)window.scrollBy({top:m,behavior:'instant'});};
  fix();requestAnimationFrame(fix);
}
/* hk137：「吃」段落底下的幫我選，和已收藏、還沒排日期而且在當天那一區的店 */
const LIFE_GROUPS=[['food','吃'],['shopping','逛'],['hotel','住'],['other','其他']];
function lifeGroup(s){return ['food','shopping','hotel'].includes(s&&s.cat)?s.cat:'other';}
function dayPickHTML(i){
  const all=[...collectEatShop('eat',true).map(o=>({...o,kind:'eat'})),...collectEatShop('shop').map(o=>({...o,kind:'shop'})),...eatShopStore.map(c=>({...esCardData(c),kind:c.kind,editId:null}))];
  const here=o=>{const p=placePos(o.key,o.name).pos,r=p&&pmRegionAt(p),ck={sapporo:'Sapporo',otaru:'Otaru',toya:'Toya',zeni:'Zenibako'}[r];return !ck||(DAY_CITIES[i]||[]).includes(ck);};
  const cand=all.filter(o=>marksFor(o.key).fav&&planOf(o.key)==null&&here(o));
  return `<button type="button" class="day-pick" onclick="openPick('eat',${i})">${GALL_IC('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8.5 11l2 2 3.5-4"/>')}<span>幫我選 ${days[i].date} 有開的店</span><i class="gl-chev" aria-hidden="true"></i></button>
    ${cand.length?`<details class="day-cand"${window._candOpen?' open':''} ontoggle="window._candOpen=this.open"><summary>收藏了、還沒排日期 <em>${cand.length}</em></summary><div class="gall-grid">${cand.map(o=>gallCardHTML({...o,planDay:i})).join('')}</div></details>`:''}`;
}
/* 卡片上的「地圖」：直接打開地圖並停在這家店 */
function mapSpotBtn(key,name,cls){return placePos(key,name).pos?`<button type="button"${cls?` class="${cls}"`:''} onclick="event.stopPropagation();openPlaceOnMap('${jsQuote(key)}')">地圖</button>`:'';}

/* ---------- 購物清單：一個品項一張卡、多圖左右滑、說明文字在下方 ---------- */
function shopCardHTML(it,i){
  const imgs=shopImgs(it),meta=SHOP_CATS[it.cat||'supermarket']||SHOP_CATS.supermarket;
  const many=imgs.length>1;
  const slides=imgs.length?imgs.map(src=>`<div class="shop-car-slide" data-src="${escAttr(src)}" onclick="openAttachModal(this.dataset.src)"><img src="${escAttr(src)}" alt="${escAttr(it.name)}" loading="lazy" draggable="false"></div>`).join(''):`<div class="shop-car-slide ph"><img src="${NAV_IC.shopping}" alt=""></div>`;
  return `<article class="shop-card ${it.checked?'is-done':''}" data-shop="${i}"><div class="shop-car"><div class="shop-car-track">${slides}</div>${many?`<button type="button" class="shop-car-nav prev" onclick="shopCarMove(${i},-1)" aria-label="上一張">‹</button><button type="button" class="shop-car-nav next" onclick="shopCarMove(${i},1)" aria-label="下一張">›</button><div class="shop-car-dots">${imgs.map((_,k)=>`<i class="${k===0?'on':''}"></i>`).join('')}</div><span class="shop-car-count">1 / ${imgs.length}</span>`:''}<span class="shop-cat-tag" style="background:${meta.color}">${escHtml(meta.label)}</span></div><div class="shop-card-body"><label class="shop-card-title"><input type="checkbox" ${it.checked?'checked':''} onchange="toggleShop(${i})"><span>${escHtml(it.name)}</span><em>× ${Number(it.qty)||1}</em></label>${it.location?`<p class="shop-card-note">${escHtml(it.location)}</p>`:''}</div></article>`;
}
function shopCarMove(i,dir){
  const t=document.querySelector(`.shop-card[data-shop="${i}"] .shop-car-track`);if(!t)return;
  t.scrollBy({left:dir*t.clientWidth,behavior:'smooth'});
}
function bindShopCarousels(root){
  root.querySelectorAll('.shop-car-track').forEach(t=>{
    const car=t.parentElement,dots=car.querySelectorAll('.shop-car-dots i'),cnt=car.querySelector('.shop-car-count');
    if(!dots.length)return;
    t.addEventListener('scroll',()=>{
      const k=Math.round(t.scrollLeft/Math.max(1,t.clientWidth));
      dots.forEach((d,x)=>d.classList.toggle('on',x===k));
      if(cnt)cnt.textContent=`${k+1} / ${dots.length}`;
    },{passive:true});
  });
}
function setShopFilter(f){window._shopFilter=f;renderShopList();}
function shopGalleryHTML(){
  const filter=window._shopFilter||'all';
  const counts={all:shopData.length};Object.keys(SHOP_CATS).forEach(k=>counts[k]=shopData.filter(x=>(x.cat||'supermarket')===k).length);
  const chips=[['all','全部'],...Object.keys(SHOP_CATS).map(k=>[k,SHOP_CATS[k].label])].filter(([k])=>k==='all'||counts[k]>0).map(([k,l])=>`<button type="button" class="${filter===k?'on':''}" onclick="setShopFilter('${k}')">${escHtml(l)}<b>${counts[k]}</b></button>`).join('');
  const list=shopData.map((it,i)=>({it,i})).filter(x=>filter==='all'||(x.it.cat||'supermarket')===filter);
  const done=list.filter(x=>x.it.checked).length;
  if(!shopData.length)return '<div class="empty-art"><img src="images/art-shopping.webp" alt="" loading="lazy"><p>購物清單還是空的。<br>切到編輯模式新增項目與照片。</p></div>';
  return `<div class="shop-filter">${chips}</div><div class="shop-progress">已買 ${done} / ${list.length}</div><div class="shop-cards">${list.map(x=>shopCardHTML(x.it,x.i)).join('')}</div>`;
}
function shopItemEditHTML(it,i){
  const imgs=shopImgs(it);
  const photosHTML=imgs.length?`<div class="shop-photo-row">${imgs.map((src,pi)=>`<div class="shop-photo"><img src="${escAttr(src)}" data-src="${escAttr(src)}" onclick="openAttachModal(this.dataset.src)"><button onclick="removeShopImg(${i},${pi})">✕</button></div>`).join('')}</div>`:'';
  return `<div class="pack-item shop-item ${it.checked?'checked':''}"><input type="checkbox" ${it.checked?'checked':''} onchange="toggleShop(${i})"><div class="name shop-item-title">${escHtml(it.name)}</div><div class="qty"><button onclick="document.getElementById('shopFile-${i}').click()" class="camera-btn">照片</button><button onclick="changeShopQty(${i},-1)">－</button><span>${Number(it.qty)||1}</span><button onclick="changeShopQty(${i},1)">＋</button></div><button class="pack-edit-btn" onclick="editShopItem(${i})" title="修改名稱、分類與說明">✎</button><button class="del" onclick="delShop(${i})">✕</button><input type="file" id="shopFile-${i}" accept="image/*" multiple style="display:none" onchange="handleShopPhoto(event, ${i})">${it.location?`<div class="shop-note">${escHtml(it.location)}</div>`:''}<div class="shop-extra edit-only"><textarea rows="2" placeholder="說明：品牌、規格、想買的店…（旅行模式會顯示在圖片下方）" onchange="setShopLocation(${i}, this.value)">${escHtml(it.location||'')}</textarea></div>${photosHTML}</div>`;
}
function renderShopList(){
  const wrap=document.getElementById('shopListWrap');if(!wrap)return;
  const edit=Object.keys(SHOP_CATS).map(catKey=>{
    const meta=SHOP_CATS[catKey];
    const entries=shopData.map((it,i)=>({it,i})).filter(x=>(x.it.cat||'supermarket')===catKey);
    if(!entries.length)return '';
    const isOpen=listSectionOpen.shop[catKey]===true;
    const done=entries.filter(x=>x.it.checked).length;
    const itemsHTML=entries.length?entries.map(({it,i})=>shopItemEditHTML(it,i)).join(''):'<div class="empty compact">此清單目前沒有項目。</div>';
    return `<section class="checklist-group shop-group shop-${catKey}"><button class="checklist-group-head" onclick="toggleListSection('shop','${catKey}')" aria-expanded="${isOpen}"><span>${meta.label}</span><small>${done}/${entries.length}</small><b>${isOpen?'收合 ▲':'展開 ▼'}</b></button><div class="checklist-group-body ${isOpen?'open':''}">${itemsHTML}</div></section>`;
  }).join('');
  const addRow=`<div class="add-row shop-add-row"><select id="newShopCat" class="pill-select">${Object.keys(SHOP_CATS).map(k=>`<option value="${k}">${SHOP_CATS[k].label}</option>`).join('')}</select><input type="text" id="newShopItem" placeholder="新增購物項目..." onkeydown="if(event.key==='Enter')addShopItem()"><button onclick="addShopItem()">＋</button></div>`;
  const scroll=window.scrollY;
  wrap.innerHTML=`<div class="shop-edit-wrap">${edit}${addRow}</div><div class="shop-gallery-wrap">${shopGalleryHTML()}</div>`;
  bindShopCarousels(wrap);
  if(Math.abs(window.scrollY-scroll)>2)window.scrollTo({top:scroll,behavior:'auto'});
}

/* ---------- 天氣：每個地點可展開／收合 ---------- */
function weatherToggle(k,open){const s=window._weatherOpen||(window._weatherOpen=new Set());if(open)s.add(k);else s.delete(k);}
function weatherExpandAll(open){
  window._weatherOpen=new Set(open?Object.keys(CITIES):[]);
  document.querySelectorAll('#liveWeatherList details.wc-details').forEach(d=>{d.open=open;});
}

/* ---------- 離線：把所有圖片存到這台裝置（換版本也不會被清掉） ---------- */
const IMAGE_CACHE_NAME='hokkaido-images-persist';
function collectAllImageUrls(){
  const set=new Set();
  const isImg=v=>typeof v==='string'&&/^https?:\/\//i.test(v);
  const walk=v=>{if(!v)return;if(isImg(v)){set.add(v);return;}if(Array.isArray(v))v.forEach(walk);else if(typeof v==='object')Object.values(v).forEach(walk);};
  days.forEach(d=>[...(d.spots||[]),...(d.moreSpots||[])].forEach(s=>{if(isImg(s.img))set.add(s.img);}));
  [photoStore,coverStore,routeMapStore,foliageMapStore,transportExtrasStore].forEach(walk);
  (customSpotsStore&&Object.values(customSpotsStore)||[]).forEach(arr=>(arr||[]).forEach(s=>{if(s&&isImg(s.img))set.add(s.img);}));
  shopData.forEach(it=>walk([it.img,it.imgs]));
  rulesData.forEach(r=>walk([r.img,r.imgs]));
  if(typeof subSpotStore==='object')walk(subSpotStore);docsData.forEach(d=>walk(d.img));
  surprisesData.forEach(x=>walk(x.img));
  /* hk43：每日回顧、留言板、自己新增的吃逛店家照片也要能離線看 */
  try{walk(reviewStore);}catch(e){}
  try{walk(boardStore);}catch(e){}
  try{Object.values(notesStore||{}).forEach(arr=>(Array.isArray(arr)?arr:[]).forEach(t=>noteImgUrls(t).forEach(u=>{if(/^https?:\/\//i.test(u))set.add(u);})));}catch(e){}
  try{walk(eatShopStore);}catch(e){}
  try{return nwTodayFirst([...set]);}catch(e){}
  return [...set];
}
const precacheState={done:0,failed:0,total:0,running:false};
/* hk117：首頁卡片、設定頁、下載中，全部用這裡的同一組數字。
   雲端資料還沒同步完之前先沿用上次的數字，總數才不會一直變 */
const OFF_COUNT_KEY='hokkaido_off_count';
let _offWait=0;
async function offlineImageStatus(){
  if(precacheState.running)return {cached:precacheState.done,total:precacheState.total,supported:true};
  if(!window.caches)return {cached:0,total:collectAllImageUrls().length,supported:false};
  if(CLOUD_CONFIGURED&&navigator.onLine&&!cloudSync.ready&&!cloudSync.lastError){
    let old=null;try{old=JSON.parse(localStorage.getItem(OFF_COUNT_KEY));}catch(e){}
    if(!_offWait)_offWait=setTimeout(()=>{_offWait=0;updateOfflineRow();},3000);
    if(old&&old.total>=0)return {cached:old.cached,total:old.total,supported:true};
  }
  const urls=collectAllImageUrls(),c=await caches.open(IMAGE_CACHE_NAME),have=new Set((await c.keys()).map(r=>r.url));
  const cached=urls.filter(u=>{try{return have.has(new URL(u).href);}catch(e){return false;}}).length;
  try{localStorage.setItem(OFF_COUNT_KEY,JSON.stringify({cached,total:urls.length}));}catch(e){}
  return {cached,total:urls.length,supported:true};
}
function offCountText(st){return `照片已存 ${st.cached} / ${st.total} 張`;}
async function startOfflinePrecache(manual){
  if(!navigator.serviceWorker||!navigator.serviceWorker.controller){if(manual)alert('離線功能需要「重新整理一次」後才會啟用。請重新整理再試。');return;}
  if(!navigator.onLine){if(manual)alert('目前離線，無法下載。');return;}
  const urls=collectAllImageUrls();
  precacheState.running=true;precacheState.done=0;precacheState.failed=0;precacheState.total=urls.length;
  updateOfflineRow();
  navigator.serviceWorker.controller.postMessage({type:'PRECACHE_IMAGES',urls});
}
async function updateOfflineRow(){
  updateOffCard();
  const el=document.getElementById('offlineStatusRow');if(!el)return;
  const st=await offlineImageStatus();
  el.textContent=st.supported?(precacheState.running?'下載中・':'')+offCountText(st)+(precacheState.failed?`（${precacheState.failed} 張抓不到）`:precacheState.running?'':'（沒網路也看得到）'):'這個瀏覽器不支援離線圖片';
}
/* hk112：首頁的離線包提醒（出發前一直在；旅途中只有沒下載完才出現） */
let _offWas='';
async function updateOffCard(){
  const el=document.getElementById('offCard');if(!el)return;
  const now=localDateStr();if(now>'2027-02-14'){el.innerHTML='';return;}
  const put=(cls,h)=>{const s=cls+h;if(s===_offWas)return;_offWas=s;const a=el.offsetHeight,y=scrollY;el.innerHTML=`<div class="off-card ${cls}">${h}</div>`;if(cls!=='run')try{localStorage.setItem('hokkaido_off_card',el.innerHTML);}catch(e){}
    const m=el.offsetHeight-a;if(m&&y>el.offsetTop+a&&scrollY===y)window.scrollBy({top:m,behavior:'instant'});};
  const btn=t=>`<button type="button" onclick="startOfflinePrecache(true)">${t}</button>`;
  /* 下載完就整張收起來；之後家人新增的少量照片會自動補下載，不再跳出來 */
  let was=false;try{was=localStorage.getItem('hokkaido_off_card')==='';}catch(e){}
  const clear=()=>{_offWas='';el.innerHTML='';try{localStorage.setItem('hokkaido_off_card','');}catch(e){}};
  if(precacheState.running){if(was)return;const n=precacheState.done+precacheState.failed,t=precacheState.total||1;put('run',`<div><b>離線包下載中</b><small>${offCountText({cached:precacheState.done,total:precacheState.total})}，先別關掉</small><i><u style="width:${Math.round(n/t*100)}%"></u></i></div>`);return;}
  let st={supported:false},shell=false;
  try{st=await offlineImageStatus();shell=!!(await caches.match('app.js',{ignoreSearch:true}))&&!!(await caches.match('basemap.js',{ignoreSearch:true}));}catch(e){}
  if(precacheState.running)return;
  if(!st.supported){put('todo','<div><b>離線包</b><small>這個瀏覽器不能離線使用，請改用 Safari 或 Chrome，再加到主畫面</small></div>');return;}
  if(shell&&(st.cached>=st.total||(was&&st.total-st.cached<=20))){clear();return;}
  put('todo',`<div><b>出發前先下載離線包</b><small>${shell?offCountText(st):'行程、地圖還沒存好，重新整理一次再下載'}。用 Wi-Fi 下載，每支手機都要做</small></div>${shell?btn(precacheState.failed?'再試一次':'下載'):'<button type="button" onclick="location.reload()">重新整理</button>'}`);
}
/* 一開頁就先用上次的內容佔好位置，畫面才不會往下跳 */
(function(){const el=document.getElementById('offCard');if(!el||localDateStr()>'2027-02-03')return;let h=null;try{h=localStorage.getItem('hokkaido_off_card');}catch(e){}
  el.innerHTML=h!=null?h:'<div class="off-card todo"><div><b>出發前先下載離線包</b><small>檢查這台裝置存了多少…</small></div></div>';})();
document.addEventListener('DOMContentLoaded',()=>setTimeout(updateOffCard,2500));

/* ---------- hk112：旅途中首頁最上面固定「下一站＋出口＋導航」 ---------- */
let nsOff=0,nsBase='';
/* hk117：旅途中模式預覽。只改這支手機的畫面，不存檔、不同步，也不會觸發提醒 */
let tripPv=null,_pvMode='';
function tvDay(){return tripPv?tripPv.day:tripTodayIndex();}
function tvNow(){return tripPv?tripPv.time:nowHHMM();}
/* hk143：切日期會自動滑到行程那段，會把「現在怎麼辦？」滑出畫面；預覽時改停在最上面 */
function tripPvTop(){if(!nwOn())return;const f=()=>{if(tripPv)window.scrollTo({top:0,behavior:'instant'});};f();requestAnimationFrame(()=>requestAnimationFrame(f));setTimeout(f,120);}
function startTripPreview(){
  const d=typeof activeDay==='number'?activeDay:0,f=parseTimeline(timelineText(d)).find(r=>r.t);
  _pvMode=currentUiMode();if(_pvMode==='edit')setUiMode('travel',{persist:false});
  tripPv={day:d,time:f?f.t:'09:00'};setTab('itinerary');setActiveDay(d);drawTripPv();tripPvTop();
}
function setTripPv(k,v){if(!tripPv||v==='')return;tripPv[k]=k==='day'?Number(v):v;nsBase='';nsOff=0;
  if(k==='day'){const f=parseTimeline(timelineText(tripPv.day)).find(r=>r.t);tripPv.time=f?f.t:'09:00';setActiveDay(tripPv.day);}else safeRenderDayContent();drawTripPv();if(k==='day')tripPvTop();}
function stepTripPv(n){const L=parseTimeline(timelineText(tripPv.day)).filter(r=>r.t).map(r=>r.t),i=L.findIndex(x=>x>=tripPv.time),k=(i<0?L.length:i)+(n<0?-1:L[i]===tripPv.time?1:0);if(L[k])setTripPv('time',L[k]);}
function endTripPreview(){tripPv=null;nsBase='';nsOff=0;document.getElementById('tripPv')?.remove();if(_pvMode==='edit')setUiMode('edit',{persist:false});safeRenderDayContent();renderDayChips();updateNextStop();}
function drawTripPv(){
  let el=document.getElementById('tripPv');if(!el){el=document.createElement('div');el.id='tripPv';document.body.appendChild(el);}
  el.innerHTML=`<b>旅途中預覽</b><button type="button" class="end" onclick="endTripPreview()">結束</button><div><select aria-label="哪一天" onchange="setTripPv('day',this.value)">${days.map((d,i)=>`<option value="${i}"${i===tripPv.day?' selected':''}>${d.date}</option>`).join('')}</select><button type="button" onclick="stepTripPv(-1)" aria-label="前一個時間">‹</button><input type="time" aria-label="幾點" value="${tripPv.time}" onchange="setTripPv('time',this.value)"><button type="button" onclick="stepTripPv(1)" aria-label="下一個時間">›</button></div>`;
  renderDayChips();updateNextStop();
}
function tripNow(){return tvDay()>=0&&currentUiMode()!=='edit';}
/* 搭車的那幾行要導航到「上車的地方」，不是終點 */
const NS_BOARD=[[/「東町」|札幌洞爺湖線|→ 15:30 札幌站前/,'東町 バス停 洞爺湖温泉'],[/^JR (?:往錢函|快速)/,'JR札幌駅'],[/^JR 小樽/,'JR小樽駅'],[/^支笏湖出發/,'支笏湖 水の謌']];
function nextStops(i){
  const ds=dayStopsOf(i),rs=dayRouteStops(i),out=[];
  parseTimeline(timelineText(i)).forEach(r=>{
    if(!r.t)return;const title=r.text.split('｜')[0],b=rs.find(x=>x.t===r.t)||null;let a=ds.find(x=>x.t===r.t)||null;
    const bd=NS_BOARD.find(x=>x[0].test(title));if(bd){if((out[out.length-1]||{}).nav!==bd[1])out.push({t:r.t,title,name:title,at:bd[1]+' 上車',nav:bd[1]});return;}
    if(b&&/集合|巴士站/.test(title))a=null;   /* 集合點的名字裡有飯店名，不能導航去飯店 */
    if(!a&&!b)return;
    const o=a&&a.key?placeByKey(a.key):null;out.push({t:r.t,title,name:o?o.name:a?a.name:b.name,at:!a&&b.nav!==title?b.nav:'',key:a&&a.key,pos:(o&&o.pos)||(a&&a.pos),nav:(o&&o.nav)||(b&&b.nav)||title});});
  const s=dayStays(i)[0],l=out[out.length-1];
  if(s&&!(l&&l.key&&l.key===s.key))out.push({t:'',title:'今晚住宿',name:s.name,key:s.key,nav:s.nav||s.name});
  return out;
}
function updateNextStop(){
  const el=document.getElementById('nextStop');if(!el)return;
  const on=tripNow();document.body.classList.toggle('trip-now',on&&!nwOn());if(!on||nwOn())document.body.classList.remove('trip-more');
  const i=tvDay();let h='';
  if(on&&!nwOn()&&typeof activeDay==='number')try{
    const L=nextStops(i),n=hhmmToMin(tvNow())-10;let k=L.findIndex(x=>!x.t||hhmmToMin(x.t)>=n);if(k<0)k=L.length-1;
    if(nsBase!==i+':'+k){nsBase=i+':'+k;nsOff=0;}
    const j=Math.max(0,Math.min(L.length-1,k+nsOff));nsOff=j-k;const s=L[j];
    if(s){let x=null;try{x=placeExitInfo(s.key,s.name,s.pos);}catch(e){}
      let ex=x&&x.t&&!/沒有地下街|離地下街較遠/.test(x.t)?x.t:s.at||'';if(!s.key)ex=ex.replace('地下直達','出來就到');
      h=`<div class="ns"><div class="ns-t"><small>${j<k?'上一站':j===k?'下一站':'再下一站'}${s.t?'・'+s.t:''}</small><b>${wrapName(s.t?s.title:s.name)}</b>${ex?`<span>${GALL_EXIT}${wrapWords(ex)}</span>`:''}</div><a href="${escAttr(mapsLink(s.nav))}" target="_blank" rel="noopener">導航</a><div class="ns-step"><button type="button" onclick="nsStep(-1)" ${j?'':'disabled'} aria-label="看前一站">‹</button><button type="button" onclick="nsStep(1)" ${j<L.length-1?'':'disabled'} aria-label="看後一站">›</button></div></div>`;}
  }catch(e){console.warn(e);}
  if(el._h!==h){el._h=h;el.innerHTML=h;}
  try{nwHome();}catch(e){console.warn(e);}
  document.documentElement.style.setProperty('--ns-h',(h?el.offsetHeight:0)+'px');
}
function nsStep(d){nsOff+=d;updateNextStop();}
function toggleTripMore(){const on=document.body.classList.toggle('trip-more');document.getElementById('tripMore').setAttribute('aria-expanded',String(on));}
setInterval(()=>{if(!document.hidden)updateNextStop();},30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateNextStop();});
if(navigator.serviceWorker){
  navigator.serviceWorker.addEventListener('message',e=>{
    const d=e.data||{};
    if(d.type==='PRECACHE_PROGRESS'){
      precacheState.done=d.done;precacheState.failed=d.failed;precacheState.total=d.total;
      if(d.done+d.failed>=d.total){precacheState.running=false;try{localStorage.setItem('hokkaido_precache_at',String(Date.now()));}catch(_e){}}
      updateOfflineRow();
    }
  });
}
function maybeAutoPrecache(){
  try{
    const last=Number(localStorage.getItem('hokkaido_precache_at')||0);
    if(Date.now()-last<3*3600*1000)return; /* hk43：旅途中家人一直上傳新照片，3 小時補下載一次（已存的不會重抓） */
    if(navigator.connection&&navigator.connection.saveData)return;
    startOfflinePrecache(false);
  }catch(e){}
}
document.addEventListener('DOMContentLoaded',()=>{setTimeout(maybeAutoPrecache,9000);});
window.addEventListener('online',()=>setTimeout(maybeAutoPrecache,15000));

/* ---------- 內建景點順序護欄：萬一日後內建行程有調整，先自動備份 ---------- */
function builtinIndex(){
  const idx={};
  days.forEach((d,di)=>{(d.spots||[]).forEach((s,j)=>{idx[`d${di}-m${j}`]=s.name;});(d.moreSpots||[]).forEach((s,j)=>{idx[`d${di}-s${j}`]=s.name;});});
  return idx;
}
function checkBuiltinIndex(){
  try{
    const now=builtinIndex(),raw=localStorage.getItem('hokkaido_builtin_index_v1');
    if(raw){
      const old=JSON.parse(raw);let changed=0;
      Object.keys(old).forEach(k=>{if(now[k]!==old[k])changed++;});
      if(changed){try{saveSnapshot('內建行程調整前備份（'+changed+' 處）',true);}catch(e){}window._builtinChanged=changed;}
    }
    localStorage.setItem('hokkaido_builtin_index_v1',JSON.stringify(now));
  }catch(e){}
}
checkBuiltinIndex();

/* =====================================================================
   v54：照片管理（封面／展開大圖／新增／刪除）、住宿空白卡、天氣整齊、小驚喜分類、紅葉地圖主次
   ===================================================================== */
let detailCoverStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_detail_covers'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
let hiddenOrigStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_hidden_orig'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistDetailCovers(){safeSetItem('hokkaido_detail_covers',detailCoverStore);}
function persistHiddenOrig(){safeSetItem('hokkaido_hidden_orig',hiddenOrigStore);}

/* 一個景點可用的照片：原圖（可隱藏）＋你上傳的照片 */
function spotPhotoList(idx,spot){
  const list=[];
  if(spot&&spot.img&&!hiddenOrigStore[idx])list.push({url:spot.img,kind:'orig'});
  (photoStore[idx]||[]).forEach((u,i)=>list.push({url:u,kind:'user',i}));
  return list;
}
function pickPhotoBySel(sel,idx,spot){
  if(sel==null)return null;
  const list=spotPhotoList(idx,spot);
  if(sel==='original')return list.find(p=>p.kind==='orig')?spot.img:null;
  if(typeof sel==='number'){const p=list.find(x=>x.kind==='user'&&x.i===sel);return p?p.url:null;}
  if(typeof sel==='string'){const p=list.find(x=>x.url===sel);return p?p.url:null;}
  return null;
}
/* hk72：同一張卡片出現在好幾天（alsoDays，例如冰濤祭 2/4、2/5）時，封面／大圖可以每天設不一樣；
   沒有另外設的那天沿用共用的設定。照片、評論還是共用。 */
function coverDayKey(idx,spot){spot=spot||spotByKey(idx);return (spot&&Array.isArray(spot.alsoDays)&&spot.alsoDays.length&&typeof activeDay==='number')?`${idx}@d${activeDay}`:null;}
function coverUrlFor(idx,spot){
  const l=spotPhotoList(idx,spot);const dk=coverDayKey(idx,spot);
  return (dk&&pickPhotoBySel(coverStore[dk],idx,spot))||pickPhotoBySel(coverStore[idx],idx,spot)||(l[0]&&l[0].url)||'';
}
function detailUrlFor(idx,spot){
  const dk=coverDayKey(idx,spot);
  return (dk&&pickPhotoBySel(detailCoverStore[dk],idx,spot))||pickPhotoBySel(detailCoverStore[idx],idx,spot)||coverUrlFor(idx,spot);
}
function spotCoverFor(key,spot){return coverUrlFor(key,spot)||'';}
function reopenCard(idx){setTimeout(()=>{const card=document.getElementById('spot-card-'+idx);if(card){card.classList.add('open');openSpotCardKeys.add(String(idx));}},50);}
function selValueFor(p){return p.kind==='orig'?'original':p.url;}
function setCoverPhoto(key,sel){coverStore[coverDayKey(key)||key]=sel;persistCover();renderDayContent();reopenCard(key);}
function setDetailPhoto(key,sel){detailCoverStore[coverDayKey(key)||key]=sel;persistDetailCovers();renderDayContent();reopenCard(key);}
function hideOrigPhoto(idx){
  const prev={hidden:hiddenOrigStore[idx],cover:coverStore[idx],big:detailCoverStore[idx]};
  hiddenOrigStore[idx]=1;
  if(coverStore[idx]==='original')delete coverStore[idx];
  if(detailCoverStore[idx]==='original')delete detailCoverStore[idx];
  persistHiddenOrig();persistCover();persistDetailCovers();renderDayContent();reopenCard(idx);
  offerUndo('已隱藏原圖',()=>{if(prev.hidden===undefined)delete hiddenOrigStore[idx];else hiddenOrigStore[idx]=prev.hidden;if(prev.cover!==undefined)coverStore[idx]=prev.cover;if(prev.big!==undefined)detailCoverStore[idx]=prev.big;persistHiddenOrig();persistCover();persistDetailCovers();renderDayContent();reopenCard(idx);});
}
function restoreOrigPhoto(e,idx){if(e)e.stopPropagation();delete hiddenOrigStore[idx];persistHiddenOrig();renderDayContent();reopenCard(idx);}
function pmAct(e,idx,i,act){
  if(e)e.stopPropagation();
  const spot=spotByKey(idx)||{};
  const p=spotPhotoList(idx,spot)[i];if(!p)return;
  if(act==='cover')return setCoverPhoto(idx,selValueFor(p));
  if(act==='big')return setDetailPhoto(idx,selValueFor(p));
  if(act==='pos')return openPhotoPosEditor(e,{dataset:{src:p.url}});
  if(act==='del')return p.kind==='orig'?hideOrigPhoto(idx):removePhoto(e,idx,p.i);
  if(act==='left')return movePhoto(e,idx,p.i,-1);
  if(act==='right')return movePhoto(e,idx,p.i,1);
}
function photoManagerHTML(idx,spot){
  const list=spotPhotoList(idx,spot);
  const hidden=!!(spot&&spot.img&&hiddenOrigStore[idx]);
  if(!list.length&&!hidden)return '';
  const cover=coverUrlFor(idx,spot),big=detailUrlFor(idx,spot),q=jsQuote(idx);
  const userCount=list.filter(p=>p.kind==='user').length;
  const tiles=list.map((p,i)=>{
    const isC=p.url===cover,isB=p.url===big;
    const mv=(p.kind==='user'&&userCount>1)?`<div class="pm-order edit-only">${p.i>0?`<button type="button" onclick="pmAct(event,'${q}',${i},'left')">◀ 往前</button>`:''}${p.i<userCount-1?`<button type="button" onclick="pmAct(event,'${q}',${i},'right')">往後 ▶</button>`:''}</div>`:'';
    return `<div class="pm-tile ${isC?'is-cover':''}"><div class="pm-img" data-src="${escAttr(p.url)}" onclick="event.stopPropagation();openAttachModal(this.dataset.src)"><img src="${escAttr(p.url)}"${photoPosAttr(p.url)} alt="" loading="lazy" onerror="imageErrorFallback(this)">${isC?'<span class="pm-b c">封面</span>':''}${isB?'<span class="pm-b b">大圖</span>':''}${p.kind==='orig'?'<span class="pm-b o">原圖</span>':''}</div>${mv}<div class="pm-btns edit-only"><button type="button" class="${isC?'on':''}" onclick="pmAct(event,'${q}',${i},'cover')">封面</button><button type="button" class="${isB?'on':''}" onclick="pmAct(event,'${q}',${i},'big')">大圖</button><button type="button" onclick="pmAct(event,'${q}',${i},'pos')">位置</button><button type="button" class="del" onclick="pmAct(event,'${q}',${i},'del')">${p.kind==='orig'?'隱藏':'刪除'}</button></div></div>`;
  }).join('');
  const add=`<button type="button" class="pm-add edit-only" onclick="event.stopPropagation();document.getElementById('file-${escAttr(idx)}').click()">＋ 新增照片</button>`;
  return `<div class="pm" onclick="event.stopPropagation()"><div class="pm-head"><b>照片（${list.length}）</b><span class="pm-hint edit-only">「封面」＝卡片縮圖，「大圖」＝展開後最上方的圖${coverDayKey(idx,spot)&&days[activeDay]?`；這張卡片好幾天都有，封面和大圖只改 ${days[activeDay].date} 這天`:''}</span>${hidden?`<button type="button" class="pm-restore edit-only" onclick="restoreOrigPhoto(event,'${q}')">還原原圖</button>`:''}</div><div class="pm-grid">${tiles}${add}</div></div>`;
}
function removePhoto(e,idx,photoIdx){
  if(e)e.stopPropagation();
  const removed=photoStore[idx].splice(photoIdx,1)[0];
  const oldCover=coverStore[idx],oldBig=detailCoverStore[idx];
  const fix=(store,persist)=>{const sel=store[idx];if(typeof sel==='number'){if(sel===photoIdx)delete store[idx];else if(sel>photoIdx)store[idx]=sel-1;persist();}else if(sel===removed){delete store[idx];persist();}};
  fix(coverStore,persistCover);fix(detailCoverStore,persistDetailCovers);
  persistPhotos();renderDayContent();reopenCard(idx);
  offerUndo('已刪除照片',()=>{if(!photoStore[idx])photoStore[idx]=[];photoStore[idx].splice(photoIdx,0,removed);if(oldCover!==undefined){coverStore[idx]=oldCover;persistCover();}if(oldBig!==undefined){detailCoverStore[idx]=oldBig;persistDetailCovers();}persistPhotos();renderDayContent();reopenCard(idx);});
}
function coverImgHTML(cls,url){return `<img class="${cls}" src="${escAttr(url)}"${photoPosAttr(url)} alt="" loading="lazy" onerror="imageErrorFallback(this)">`;}

/* ---------- 今晚住宿：還沒新增時顯示空白卡，可直接新增，之後自動變成住宿卡 ---------- */
function addStayForDay(dayIdx){
  openFormModal({title:'新增住宿',fields:[{id:'name',label:'住宿名稱',value:'',placeholder:'例：JR Tower Hotel Nikko Sapporo'},{id:'nav',label:'導航位置（地址、Google Maps 網址或關鍵字；留空＝用名稱）',value:''}],saveText:'新增',
    onSave:v=>{
      if(!v.name){alert('請輸入住宿名稱');return false;}
      const g=generateAutoDesc(v.name,'hotel','',null);
      const spot=S(v.name,'hotel',g.short,{fullDesc:g.full,genSource:'offline'});
      if(!customSpotsStore[dayIdx])customSpotsStore[dayIdx]=[];
      customSpotsStore[dayIdx].push(spot);persistCustomSpots();
      if(v.nav){fieldOverrideStore[fieldOverrideKey(`d${dayIdx}-c${customSpotsStore[dayIdx].length-1}`,'mapQuery')]=v.nav;persistFieldOverrides();}
      renderDayContent();updateSpotCount();
    }});
}
function copyPrevStay(dayIdx){
  const prev=dayStays(dayIdx-1);if(!prev.length)return;
  if(!customSpotsStore[dayIdx])customSpotsStore[dayIdx]=[];
  prev.forEach(p=>{
    const src=spotByKey(p.key)||{};
    const spot=S(p.name,'hotel',src.desc||'',{fullDesc:src.fullDesc||'',genSource:'offline'});
    customSpotsStore[dayIdx].push(spot);
    const nk=`d${dayIdx}-c${customSpotsStore[dayIdx].length-1}`;
    if(p.nav&&p.nav!==p.name)fieldOverrideStore[fieldOverrideKey(nk,'mapQuery')]=p.nav;
    ['cin','cout'].forEach(f=>{const v=currentFieldValue(p.key,f,null);if(v)fieldOverrideStore[fieldOverrideKey(nk,f)]=v;});
    HOTEL_AMENITIES.forEach(a=>{const v=currentFieldValue(p.key,'amen_'+a.id,null);if(v)fieldOverrideStore[fieldOverrideKey(nk,'amen_'+a.id)]=v;});
  });
  persistCustomSpots();persistFieldOverrides();renderDayContent();updateSpotCount();
}
function emptyStayCardHTML(dayIdx){
  const last=dayIdx===days.length-1;
  const prev=dayIdx>0?dayStays(dayIdx-1):[];
  return `<div class="stay-quick-card empty"><div class="stay-quick-top"><div class="stay-quick-icon art"><img src="images/art-lodging.webp" alt="" width="56" height="56"></div><div class="stay-quick-copy"><small>今晚住宿</small><strong>${last?'返程日（不需住宿）':'尚未新增住宿'}</strong></div></div><div class="stay-quick-amen edit-only"><button type="button" class="stay-add" onclick="addStayForDay(${dayIdx})">＋ 新增住宿</button>${prev.length?`<button type="button" class="stay-add ghost" onclick="copyPrevStay(${dayIdx})">沿用前一晚：${escHtml(prev.map(x=>x.name).join('、'))}</button>`:''}</div></div>`;
}

/* ---------- 天氣列：整齊的欄位 ---------- */
/* （樣式在 CSS：名稱 | 圖示 | 溫度＋天氣 | 箭頭） */

/* ---------- 小驚喜：分類權重與「溫柔提醒」 ---------- */
SURPRISE_LABEL.care='溫柔提醒';
const SURPRISE_CARE_SEED=[
  {id:'sd-c01',type:'care',text:'今天走了不少路，記得多喝水，也記得找個地方坐下來休息一下。'},
  {id:'sd-c02',type:'care',text:'行程只是參考，累了就放慢一點，留一點空白也是旅行的一部分。'},
  {id:'sd-c03',type:'care',text:'出門前摸摸口袋：護照、手機、Kitaca，都在嗎？'},
  {id:'sd-c04',type:'care',text:'天氣轉涼，記得圍上圍巾、貼好暖暖包，別讓自己著涼。'},
  {id:'sd-c05',type:'care',text:'在神社裡放輕腳步、輕聲說話，把安靜留給每一個人。'},
  {id:'sd-c06',type:'care',text:'腳痠的時候，換一雙乾爽的襪子會舒服很多。'},
  {id:'sd-c07',type:'care',text:'拍照時留意身後的人和車，安全比一張好照片更重要。'},
  {id:'sd-c08',type:'care',text:'山路和海邊風大，天黑前先回到溫暖的地方。'},
  {id:'sd-c09',type:'care',text:'今天辛苦了，晚上泡個熱水澡，好好睡一覺。'}
];
SURPRISE_SEED.push(...SURPRISE_CARE_SEED);
/* hk36：使用者提供的 80 則雪雀小驚喜；days＝對應第幾天（0＝2/4…10＝2/14），沒有 days 的每天都可能出現 */
const SURPRISE_TRIP_SEED=[
  {"id": "sd-u01", "type": "tip", "text": "支笏湖水深高達 363 公尺，是全日本第二深的湖泊。冬天時表層湖水變冷下沉、底層較暖的湖水會不斷上升對流，讓它即使在零下十幾度的嚴冬也不會結冰，成為日本最北端的「不凍湖」。", "days": [0, 1, 2]},
  {"id": "sd-u02", "type": "tip", "text": "支笏湖冰瀑祭的巨大冰雕，全都是工作人員直接抽取支笏湖水噴灑結冰而成的。因為支笏湖水質透明度極高，白天在陽光照射下會自然透出夢幻的「支笏湖藍」，晚上打上燈光後又會變成另一種奇幻的冰宮氛圍。", "days": [1]},
  {"id": "sd-u03", "type": "tip", "text": "支笏湖溫泉屬於富含碳酸氫鈉的「美肌之湯」，水質摸起來滑潤溫和。逛完冷呼呼的冰瀑祭後，回到「水之謌」泡進溫泉裡，不只全身瞬間回暖，泡完皮膚還會像剛敷完保濕面膜一樣水嫩。", "days": [0, 1]},
  {"id": "sd-u04", "type": "tip", "text": "北海道廳舊本廳舍用了約 250 萬塊紅磚建造，是明治時代的代表建築。當年為了抵禦北海道的嚴冬，它率先採用了「雙層玻璃窗」來隔絕冷空氣，屋頂也特別設計了防止厚重積雪滑落砸傷路人的結構，藏著滿滿的防寒智慧。", "days": [2]},
  {"id": "sd-u05", "type": "tip", "text": "札幌車站一帶擁有非常發達的地下步行空間（チ・カ・ホ），從 JR Tower Hotel Nikko Sapporo 出發，幾乎可以一路靠地下通道串聯大通公園與狸小路周邊，在飄雪或結冰的日子裡，能少吹很多冷風。", "days": [2, 5, 9]},
  {"id": "sd-u06", "type": "tip", "text": "洞爺湖其實是約 11 萬年前火山大噴發後塌陷形成的「破火山口湖」，湖中央浮現的四座島嶼（統稱中島）也是火山活動的產物。坐在湖畔飯店望出去，眼前的寧靜湖景其實是大地劇烈運動後留下的傑作。", "days": [3, 4]},
  {"id": "sd-u07", "type": "tip", "text": "洞爺湖溫泉街的冬夜花火雖然只有短短幾分鐘，但在 2 月晴朗乾燥的夜空下，空氣中水氣少、能見度極高，煙火炸開時的色彩會比夏天更加銳利清澈，倒映在平靜的湖面上特別迷人。", "days": [3, 4]},
  {"id": "sd-u08", "type": "tip", "text": "洞爺湖旁邊的昭和新山，到現在還在冒白煙。這座山非常年輕，是在 1943 年才突然從一片平坦的麥田裡隆起長出來的活火山，也是世界罕見的地質奇觀。", "days": [4]},
  {"id": "sd-u09", "type": "tip", "text": "洞爺湖溫泉光廊（Illumination Tunnel）用了超過 40 萬顆 LED 燈泡打造，全長約 70 公尺。冬天走在鋪滿白雪的溫泉街上，穿過這條被暖色燈光包圍的隧道，就像走進一條會發光的冬日雪隧。", "days": [4]},
  {"id": "sd-u10", "type": "tip", "text": "莫埃來沼公園充滿極簡幾何美感，但它的前身其實是札幌的垃圾掩埋場！世界知名雕塑家野口勇以「將整座公園化為一件巨大的雕塑作品」為概念設計，把原本的廢棄土地變成了四季都美得像畫的藝術公園。", "days": [-1]},
  {"id": "sd-u11", "type": "tip", "text": "莫埃來沼公園的地標玻璃金字塔「HIDAMARI」，不只外觀前衛，還是一座超聰明的環保建築。它會把冬天積累的大量白雪儲存在地下室，到了夏天再引進冷空氣當作整棟建築的天然冷氣系統。", "days": [-1]},
  {"id": "sd-u12", "type": "tip", "text": "札幌場外市場緊鄰中央批發市場，每天清晨拍賣完最新鮮的漁獲與蔬果都會直接送到這裡。北海道的冬季海水特別冰冷，許多魚貝類與螃蟹為了過冬會累積更豐富的油脂，這時候來尋鮮正好是最甜美的季節。", "days": [5, 6]},
  {"id": "sd-u13", "type": "tip", "text": "2/10 入住的「錢函（Zenibako）」，地名真的跟錢有關！江戶到明治時期這裡的鯡魚捕撈業極為興盛，當時漁獲量驚人，每家每戶門口都堆滿了裝著大把銀錢的木箱（錢箱），地名便由此而來，住一晚說不定能順便沾點財氣。", "days": [6]},
  {"id": "sd-u14", "type": "tip", "text": "小樽老字號和菓子店「元祖雷除志ん古」，招牌點心聽起來很霸氣，其實名字源自「避雷、消災解厄」的寓意。過去人們會吃這款傳統點心祈求航海平安與生活順遂，咬下去是樸實溫柔的老味道。", "days": [7]},
  {"id": "sd-u15", "type": "tip", "text": "小樽花窗博物館（似鳥美術館）收藏了許多 19 世紀末至 20 世紀初、真正曾在英國教堂裡使用過的彩繪玻璃。因為當年教堂拆毀，這些珍貴作品才飄洋過海來到小樽，在微暗的展廳裡看光線穿透玻璃，氣氛非常靜謐神聖。", "days": [7]},
  {"id": "sd-u16", "type": "tip", "text": "小樽超人氣甜點店「LeTAO」的名字其實藏了浪漫巧思，它取自法文「親愛的小樽之塔（La Tour Amitié Otaru）」的字首縮寫，同時也巧妙地把小樽的羅馬拼音「OTARU」藏在裡面，去運河店吃起司蛋糕時可以順便看一下招牌。", "days": [7]},
  {"id": "sd-u17", "type": "tip", "text": "小樽的「南樽市場」被稱為小樽市民的廚房。這裡早上九點才開門，在市場買的海膽或生魚片，還可以帶去場內的食堂做成海鮮丼。", "days": [7, 8]},
  {"id": "sd-u18", "type": "tip", "text": "小樽堺町通兩旁充滿異國風情的石造建築，很多都是明治到大正時期留下的銀行與倉庫。當時小樽是北海道的金融與貿易中心，甚至被稱為「北方華爾街」，如今這些老建築華麗轉身，成了玻璃工藝店與甜點鋪。", "days": [7, 8]},
  {"id": "sd-u19", "type": "tip", "text": "你們在小樽入住的「OMO5 小樽 by 星野集團」，其中一棟建築本身就是小樽市指定的歷史建築——它是 1933 年建成的「舊小樽商工會議所」改建而成，保留了復古的石造外觀與優雅的圓弧窗框，住進去就像睡在古蹟裡。", "days": [7, 8]},
  {"id": "sd-u20", "type": "tip", "text": "2/13 安排的圓山公園、北海道神宮與中島公園，全都是札幌市區最有名的野生雪雀（シマエナガ）出沒熱點！想遇見本尊的秘訣是早上入園、放慢腳步抬頭聽樹梢傳來細碎高音的「ジュリリ、チーチー」叫聲，看到一團白色小毛球在枝頭跳動就是牠了。", "days": [8, 9]},
  {"id": "sd-u21", "type": "tip", "text": "被稱為「雪之妖精」的野生雪雀（銀喉長尾山雀），其實體重只有約 8 公克，大概跟一顆小草莓差不多重。冬天之所以看起來圓滾滾得像一顆麻糬大福，是因為牠們會把羽毛蓬起來鎖住空氣保暖，可愛全是為了生存。"},
  {"id": "sd-u22", "type": "tip", "text": "在北海道神宮參拜散步時，除了抬頭找雪雀，也別忘了低頭看看雪地，這裡很常巧遇「蝦夷松鼠（エゾリス）」。牠們冬天不冬眠，耳朵上會長出長長的冬毛保暖，常常忙著在雪堆裡翻找秋天埋起來的堅果。", "days": [9]},
  {"id": "sd-u23", "type": "tip", "text": "札幌與長崎、北九州並列「日本新三大夜景」。2 月登上標高 531 公尺的藻岩山山頂展望台，因為冬天空氣乾燥澄澈，加上地面厚厚的白雪會反射城市燈光，整片夜景的通透度與亮度都會比夏天更令人驚豔。", "days": [9]},
  {"id": "sd-u24", "type": "tip", "text": "白色戀人餅乾誕生於 1976 年，據說當時創辦人在滑雪回家的路上，看著天空飄落的白雪脫口說出一句「白色戀人們降落了」，這句浪漫的話後來就成了北海道最經典伴手禮的名字，在 2/14 情人節當天造訪更是應景。", "days": [9, 10]},
  {"id": "sd-u25", "type": "tip", "text": "日本其他城市習慣在聚餐或喝酒後吃一碗拉麵當作收尾（Shime），但札幌卻獨創了「締パフェ（Shime Parfait）」文化——用精緻華麗的聖代為夜晚畫下句點！清單裡的「パフェ、珈琲、酒、佐々木」正是這股夜生活風潮的超人氣代表店。", "days": [2, 5, 9]},
  {"id": "sd-u26", "type": "tip", "text": "札幌名物「湯咖哩」其實是 1970 年代從當地喫茶店的「藥膳咖哩」演變而來的。後來各家店陸續加入北海道產的大塊甜美蔬菜與濃郁高湯，才發展出這種既能喝湯、又能配飯的獨特美食。", "days": [2, 5, 9]},
  {"id": "sd-u27", "type": "tip", "text": "你們清單裡的五家湯咖哩其實各有絕活：奧芝商店以用大量甜蝦熬煮的濃郁蝦湯聞名，GARAKU 主打加入和風高湯的鮮美層次，拉邁（Ramai）帶著迷人的印尼香料氣息，而 Soul Store 則以超強的炸蔬菜與牛蒡讓老饕念念不忘。", "days": [2, 5, 9]},
  {"id": "sd-u28", "type": "tip", "text": "清單裡的拉麵名店「雨は、やさしく」，最大的特色是在清爽的煮干（小魚乾）魚介湯頭上，放了一球特製的「雞肝醬」。吃法是先喝一口原味湯頭，再把雞肝醬慢慢拌開，整碗湯會瞬間從清爽轉變為濃郁滑順，像在吃兩碗不同的拉麵。", "days": [2, 5, 9]},
  {"id": "sd-u29", "type": "tip", "text": "北海道冬天雖然室外冰天雪地，但室內暖氣通常開得非常強，因此當地人反而超愛在冬天吃冰淇淋和義式雪酪！這也是為什麼像 GELATERIA La Giostra 和 White Cosy 這類冰品聖代店，在零下的 2 月依然人氣滿滿。", "days": [2, 5, 9]},
  {"id": "sd-u30", "type": "tip", "text": "北海道冬天日落非常早，2 月大約下午 5 點天就會全黑，雖然白天感覺變短了，但也因此能更早迎接點燈、光廊、花火與魔幻的藍調雪景。最後一天別忘了多留點時間給新千歲機場，那裡集結了幾乎所有北海道限定甜點，被公認為「全日本最容易買到忘記登機的機場」。", "days": [9, 10]},
  {"id": "sd-u31", "type": "joke", "text": "抵達新千歲機場的第一件事不是領行李，是先確認手上的甜點雷達有沒有開機。", "days": [0]},
  {"id": "sd-u32", "type": "joke", "text": "往支笏湖的路上窗外一片雪白，我以為螢幕當機了，結果那是北海道的預設桌布。", "days": [0]},
  {"id": "sd-u33", "type": "joke", "text": "冰瀑祭的冰雕很壯觀，但我的鼻子比冰雕更早紅。", "days": [1]},
  {"id": "sd-u34", "type": "joke", "text": "泡完「湖の栖」的露天溫泉，我覺得自己已經正式成為洞爺湖的常駐居民。", "days": [3, 4]},
  {"id": "sd-u35", "type": "joke", "text": "洞爺湖溫泉光廊亮起來的時候，我決定假裝自己是偶像劇主角，只是身高不太夠。", "days": [4]},
  {"id": "sd-u36", "type": "joke", "text": "莫埃來沼公園的雪地很大，大到我覺得自己今天走了半個北海道。", "days": [-1]},
  {"id": "sd-u37", "type": "joke", "text": "場外市場的老闆還沒喊歡迎光臨，我的眼神已經點完一輪海鮮丼了。", "days": [6]},
  {"id": "sd-u38", "type": "joke", "text": "去「三上商店」本來只想逛一下，結果出來時覺得自己像批發商。", "days": [6]},
  {"id": "sd-u39", "type": "joke", "text": "住在錢函的山鄉春 Villa，氣氛太安靜，安靜到我都聽見自己想吃宵夜的聲音。", "days": [6]},
  {"id": "sd-u40", "type": "joke", "text": "在「元祖雷除志ん古」買點心，我覺得它不只除雷，還能除掉我今天走太多路的疲勞。", "days": [7]},
  {"id": "sd-u41", "type": "joke", "text": "小樽堺町通有一種魔力，會讓「已經逛過了」變成「再進去看看也沒關係」。", "days": [8]},
  {"id": "sd-u42", "type": "joke", "text": "住在古蹟改建的 OMO5 小樽，連我打哈欠都覺得自己很有歷史感。", "days": [7, 8]},
  {"id": "sd-u43", "type": "joke", "text": "圓山公園的雪很厚，如果我走一走突然不見了，請往雪堆裡撈一顆白色毛球。", "days": [9]},
  {"id": "sd-u44", "type": "joke", "text": "在中島公園散步的時候，我決定把今天的步數全數兌換成晚上的冰淇淋。", "days": [9]},
  {"id": "sd-u45", "type": "joke", "text": "去「世壱屋」吃海膽的時候，請保持安靜，我要專心聽幸福融化的聲音。", "days": [2, 5, 9]},
  {"id": "sd-u46", "type": "joke", "text": "吃「とんかつ檍」炸豬排的原則：卡路里在零下的氣溫裡會自動結冰，不算數。", "days": [2, 5, 9]},
  {"id": "sd-u47", "type": "joke", "text": "去「四季花まる」吃壽司，我本來想數自己吃了幾盤，後來決定不要為難自己。", "days": [2, 5, 9]},
  {"id": "sd-u48", "type": "joke", "text": "冬天在「GELATERIA La Giostra」吃義式冰淇淋，這叫以毒攻毒，以冷制冷。", "days": [2, 5, 9]},
  {"id": "sd-u49", "type": "joke", "text": "去「春楡珈琲」喝杯熱咖啡，覺得自己瞬間從雪地探險家變成了文青雪雀。", "days": [2, 5, 9]},
  {"id": "sd-u50", "type": "joke", "text": "最後一天在白色戀人公園，我對著餅乾發誓：這真的是這趟旅程最後一盒（大概吧）。", "days": [10]},
  {"id": "sd-u51", "type": "care", "text": "提醒一下：看到結冰的路面請拿出最高敬意，不要用平地的自信挑戰北海道的摩擦力。"},
  {"id": "sd-u52", "type": "care", "text": "提醒一下：進出室內外溫差很大，圍巾跟手套脫下來記得收好，不然它們會決定留在北海道定居。"},
  {"id": "sd-u53", "type": "care", "text": "提醒一下：相機從寒冷的室外進到溫暖的室內容易起霧，先放進包包回溫一下再拿出來喔。"},
  {"id": "sd-u54", "type": "care", "text": "提醒一下：冬天日落很快，想拍雪景藍調的話，下午四點半左右就可以開始找好角度了。"},
  {"id": "sd-u55", "type": "care", "text": "提醒一下：北海道的室內暖氣很熱情，護唇膏跟護手霜請放在隨手拿得到的地方。"},
  {"id": "sd-u56", "type": "care", "text": "提醒一下：泡完溫泉不要馬上衝去吹冷風，不然剛剛累積的暖氣會瞬間被風搶走。", "days": [0, 1, 3, 4]},
  {"id": "sd-u57", "type": "care", "text": "提醒一下：去場外市場這種早起行程，前一晚請對飯店的床保持適當距離。", "days": [5, 6, 7, 8]},
  {"id": "sd-u58", "type": "care", "text": "提醒一下：排隊吃湯咖哩或拉麵時，記得偶爾動動腳趾，確認它們還跟你有保持聯繫。", "days": [2, 5, 9]},
  {"id": "sd-u59", "type": "care", "text": "提醒一下：逛小樽運河和藻岩山夜景時風特別大，帽子和暖暖包請務必全員到齊。", "days": [7, 8, 9]},
  {"id": "sd-u60", "type": "care", "text": "提醒一下：搭 CI131 回程前記得再檢查一次隨身包包，免得把北海道的零錢或滿滿的回憶忘在候機室。", "days": [10]},
  {"id": "sd-u61", "type": "joke", "text": "支笏湖的冰瀑很藍，我的手也很藍，但那是因為我忘了戴手套。", "days": [1]},
  {"id": "sd-u62", "type": "joke", "text": "水之謌的溫泉太舒服了，我決定今天先不當雪雀，改當一顆溫泉蛋。", "days": [0, 1]},
  {"id": "sd-u63", "type": "joke", "text": "洞爺湖的花火只有幾分鐘，但我在湖畔吹風的記憶可以留一年。", "days": [3, 4]},
  {"id": "sd-u64", "type": "joke", "text": "今天的行程是泡湯、睡覺、再泡湯，我決定認真執行。", "days": [4]},
  {"id": "sd-u65", "type": "joke", "text": "莫埃來沼公園大到像沒有邊界，還好我的散步速度也沒有上限。", "days": [-1]},
  {"id": "sd-u66", "type": "joke", "text": "住在「錢函」的那一晚，我夢到自己的錢包也變成了裝滿銀錢的木箱。", "days": [6]},
  {"id": "sd-u67", "type": "joke", "text": "在小樽花窗博物館看彩繪玻璃，覺得光很有氣質，但我下一秒就想到 LeTAO。", "days": [7]},
  {"id": "sd-u68", "type": "joke", "text": "南樽市場九點才開，但我對海鮮的愛比鬧鐘更早起。", "days": [8]},
  {"id": "sd-u69", "type": "joke", "text": "圓山公園的樹上可能有我的親戚，看到圓圓白白的請先禮貌打招呼。", "days": [9]},
  {"id": "sd-u70", "type": "joke", "text": "在北海道神宮許願的時候，我決定把「吃不胖」排在第一順位。", "days": [9]},
  {"id": "sd-u71", "type": "joke", "text": "藻岩山山頂的風很大，但為了夜景，我願意暫時放棄瀏海。", "days": [9]},
  {"id": "sd-u72", "type": "joke", "text": "2 月 14 日去白色戀人公園，我不是在過情人節，我是在進行伴手禮的最後衝刺。", "days": [10]},
  {"id": "sd-u73", "type": "joke", "text": "湯咖哩清單有五家，這不是選擇障礙，這是對札幌的尊重。", "days": [2, 5, 9]},
  {"id": "sd-u74", "type": "joke", "text": "吃完大餐再去「佐々木」吃聖代，這叫入境隨俗，不叫貪吃。", "days": [2, 5, 9]},
  {"id": "sd-u75", "type": "care", "text": "冬天在雪地裡走路要學企鵝小步走，不要學我用滑的。"},
  {"id": "sd-u76", "type": "care", "text": "北海道室外像冷凍庫，室內像暖爐，請用洋蔥式穿搭保護好自己的體溫。"},
  {"id": "sd-u77", "type": "care", "text": "手機和相機在零下很容易突然想睡覺，記得幫它們準備暖暖包和行動電源。"},
  {"id": "sd-u78", "type": "care", "text": "看到紅磚廳舍和運河別急著一直按快門，記得也用眼睛存檔。", "days": [2, 7, 8]},
  {"id": "sd-u79", "type": "joke", "text": "排隊吃名店的時候腳很冷，但想到下一口是海膽和炸豬排，腳就暖了。", "days": [2, 5, 9]},
  {"id": "sd-u80", "type": "joke", "text": "新千歲機場有一種結界，會讓「我只是去看看」變成「多買一盒好了」。", "days": [0, 10]}
];
SURPRISE_SEED.push(...SURPRISE_TRIP_SEED);
function mergeNewSeeds(){
  let seen=[];try{seen=JSON.parse(localStorage.getItem('hokkaido_seed_seen_v1'))||[];}catch(e){}
  const ids=new Set(surprisesData.map(x=>x.id));let added=0;
  SURPRISE_SEED.forEach(x=>{if(!seen.includes(x.id)){if(!ids.has(x.id)){surprisesData.push(structuredClone(x));added++;}seen.push(x.id);}});
  try{localStorage.setItem('hokkaido_seed_seen_v1',JSON.stringify(seen));}catch(e){}
  if(added)persistSurprises();
}
function pickWeightedType(mode){
  const has=t=>surprisesData.some(x=>x.type===t);
  const w=mode==='more'?{tip:75,joke:25}:{tip:40,care:25,joke:20,photo:15};
  const opts=Object.entries(w).filter(([t])=>has(t));
  if(!opts.length){const any=surprisesData[0];return any?any.type:null;}
  const sum=opts.reduce((a,[,v])=>a+v,0);let r=Math.random()*sum;
  for(const [t,v] of opts){r-=v;if(r<=0)return t;}
  return opts[0][0];
}
/* hk36：小驚喜盡量配合行程。旅行中看「今天」，出發前看「正在看的那一天」；
   標了別天的不會出現，配得上今天的優先（約 7 成），其餘是每天都適合的。 */
function surpriseDayCtx(){
  try{const ti=tripTodayIndex();if(ti>=0)return ti;}catch(e){}
  return typeof activeDay==='number'?activeDay:-1;
}
function surpriseFits(x,ctx){return !Array.isArray(x.days)||!x.days.length||ctx<0||x.days.includes(ctx);}
function nextSurprise(mode){
  if(!surprisesData.length)return null;
  const acct=accountKey(),ctx=surpriseDayCtx();
  let seen=new Set(tipsSeen[acct]||[]);
  const ok=surprisesData.filter(x=>surpriseFits(x,ctx));
  const matched=ctx>=0?ok.filter(x=>Array.isArray(x.days)&&x.days.includes(ctx)&&x.type!=='photo'&&!seen.has(x.id)):[];
  let pick=null;
  if(matched.length&&Math.random()<0.7)pick=matched[Math.floor(Math.random()*matched.length)];
  if(!pick){
    const type=pickWeightedType(mode);
    let ofType=ok.filter(x=>x.type===type);if(!ofType.length)ofType=surprisesData.filter(x=>x.type===type);
    let pool=ofType.filter(x=>!seen.has(x.id));
    if(!pool.length){ofType.forEach(x=>seen.delete(x.id));pool=ofType.slice();}   /* 這一類看完一輪才重新開始 */
    pick=pool[Math.floor(Math.random()*pool.length)];
  }
  if(!pick)return null;
  seen.add(pick.id);
  tipsSeen[acct]=[...seen];
  safeSetItem('hokkaido_tips_seen',tipsSeen);
  return pick;
}
function surpriseDaysText(x){return Array.isArray(x.days)&&x.days.length?x.days.filter(i=>days[i]).map(i=>days[i].date).join(','):'';}
function parseSurpriseDays(s){
  const out=[];String(s||'').split(/[,，、\s]+/).map(z=>z.trim()).filter(Boolean).forEach(z=>{const m=z.match(/^(\d{1,2})[\/.月-](\d{1,2})/);if(!m)return;const i=days.findIndex(d=>{const [mm,dd]=String(d.date).split('/').map(Number);return mm===+m[1]&&dd===+m[2];});if(i>=0&&!out.includes(i))out.push(i);});
  return out.sort((a,b)=>a-b);
}
function showSurprise(mode){
  const m=(mode==='more')?'more':'first';
  const item=nextSurprise(m);
  if(!item){alert('還沒有小驚喜內容。請在編輯模式的指南頁新增。');return;}
  closeSurprise();
  const card=document.createElement('div');card.id='surpriseCard';card.className='surprise-card';
  const img=item.img?`<img class="sc-img" src="${escAttr(item.img)}" alt="" loading="lazy">`:'';
  card.innerHTML=`<div class="sc-head"><span class="sc-tag ${item.type}">${SURPRISE_LABEL[item.type]||'小驚喜'}</span><button type="button" class="sc-x" aria-label="關閉">✕</button></div>${(typeof SURPRISE_ART!=='undefined'&&SURPRISE_ART[item.type]&&!item.img)?`<img class="sc-art" src="${SURPRISE_ART[item.type]}" alt="">`:''}${img}${item.text?`<p>${escHtml(item.text)}</p>`:''}<div class="sc-actions"><button type="button" class="sc-more">再來一則</button></div>`;
  document.body.appendChild(card);
  card.querySelector('.sc-x').onclick=closeSurprise;
  card.querySelector('.sc-more').onclick=()=>showSurprise('more');
  requestAnimationFrame(()=>card.classList.add('in'));
  clearTimeout(window._surpriseTimer);window._surpriseTimer=setTimeout(closeSurprise,25000);
}
function surpriseFields(x){
  return [{id:'type',label:'類型',type:'select',value:x.type,options:[{value:'tip',label:'小知識'},{value:'joke',label:'笑話'},{value:'care',label:'溫柔提醒'},{value:'photo',label:'旅程照片'}]},{id:'text',label:'文字（照片可寫一句說明）',type:'textarea',rows:4,value:x.text||''},{id:'file',label:x.img?'更換照片（不選則保留原本的）':'旅程照片（選填）',type:'file'},{id:'days',label:'配合哪幾天出現（例如 2/5,2/13；留空＝每天都可能出現）',value:surpriseDaysText(x),placeholder:'留空＝每天'}];
}
function critterTick(){const ok=spawnPeek();critter.timer=setTimeout(critterTick,ok?(90000+Math.random()*60000):15000);}   /* 約每 1.5–2.5 分鐘一次；被擋住時 15 秒後再試 */
function startCritters(){
  if(critter.timer||reducedMotion())return;
  critter.timer=setTimeout(critterTick,25000+Math.random()*20000);                                        /* 開啟後約 25–45 秒第一次 */
}

/* ---------- 雪況與祭典地圖：自己決定哪幾張明顯、哪幾張縮小 ---------- */
function foliageIsFeatured(m,i){
  const explicit=foliageMapStore.some(x=>x.featured!==undefined);
  return explicit?!!m.featured:i===0;
}
function toggleFoliageFeatured(i){
  const wasFeat=foliageIsFeatured(foliageMapStore[i],i);
  const states=foliageMapStore.map((m,k)=>foliageIsFeatured(m,k));   /* 先把目前的狀態全部固定下來 */
  foliageMapStore.forEach((m,k)=>{m.featured=states[k];});
  foliageMapStore[i].featured=!wasFeat;
  persistFoliageMaps();renderFoliageMaps();
}
function renderFoliageMaps(){
  const el=document.getElementById('foliageMapGallery');if(!el)return;
  if(!foliageMapStore.length){el.innerHTML='<div class="empty edit-only">尚未上傳雪況與祭典地圖。</div>';return;}
  const feat=[],rest=[];
  foliageMapStore.forEach((m,i)=>(foliageIsFeatured(m,i)?feat:rest).push({m,i}));
  const actions=i=>`<div class="foliage-map-actions"><button onclick="editFoliageMap(${i})" aria-label="改名">✎</button><button onclick="document.getElementById('foliageReplace-${i}').click()" aria-label="更換">↻</button><button onclick="removeFoliageMap(${i})" aria-label="刪除">✕</button></div><input type="file" id="foliageReplace-${i}" accept="image/*" style="display:none" onchange="replaceFoliageMap(event,${i})">`;
  const big=feat.map(({m,i})=>`<div class="fm-feature"><img src="${escAttr(m.url)}" data-src="${escAttr(m.url)}" onclick="openAttachModal(this.dataset.src)" alt="${escAttr(m.title||'雪況與祭典地圖')}"><div class="fm-row"><span class="fm-title">${escHtml(m.title||`雪況地圖 ${i+1}`)}</span><button type="button" class="fm-feat on" onclick="toggleFoliageFeatured(${i})">改為縮圖</button></div>${actions(i)}</div>`).join('');
  const small=rest.length?`<h4 class="fm-sub">其他地圖（點一下放大）</h4><div class="fm-thumbs">${rest.map(({m,i})=>`<div class="fm-thumb"><img src="${escAttr(m.url)}" data-src="${escAttr(m.url)}" onclick="openAttachModal(this.dataset.src)" alt="${escAttr(m.title||'雪況與祭典地圖')}" loading="lazy"><span class="fm-title">${escHtml(m.title||`雪況地圖 ${i+1}`)}</span><button type="button" class="fm-feat" onclick="toggleFoliageFeatured(${i})">設為明顯</button>${actions(i)}</div>`).join('')}</div>`:'';
  el.innerHTML=big+small;
}
function openAttachModal(src){
  const m=document.getElementById('attachModal'),img=document.getElementById('attachModalImg');
  img.src=src;m.classList.remove('zoomed');img.classList.remove('zoomed');m.classList.add('active');
}
/* 圖片檢視：點圖片放大到細節、再點縮回（用捕獲階段，不受 img 上原有 onclick 影響） */
document.addEventListener('click',e=>{
  const t=e.target;
  if(t&&t.id==='attachModalImg'){const z=!t.classList.contains('zoomed');t.classList.toggle('zoomed',z);document.getElementById('attachModal').classList.toggle('zoomed',z);}
},true);
/* hk38：修正 hk36 的 id 撞號（使用者的 80 則用了 sd-c01…，和舊的溫柔提醒 sd-c01–c09 重複，前 9 則沒進來）。
   改成 sd-u01…；已經存了 hk36 版的裝置，把那些舊 id 的副本清掉，再由 mergeNewSeeds 補進新的。
   同時把舊內建小知識補上對應日子、把「寺院」改成「神社」。 */
function migrateSurprisesHk38(){
  try{if(localStorage.getItem('hokkaido_surp_mig_hk38'))return;}catch(e){}
  const tripTexts=new Set(SURPRISE_TRIP_SEED.map(x=>x.text));
  const seedById=Object.fromEntries(SURPRISE_SEED.filter(x=>!/^sd-u/.test(x.id)).map(x=>[x.id,x]));
  const before=JSON.stringify(surprisesData);
  surprisesData=surprisesData.filter(x=>!(/^sd-c\d\d$/.test(x.id)&&tripTexts.has(x.text)));
  const have=new Set(surprisesData.map(x=>x.id));
  SURPRISE_CARE_SEED.forEach(x=>{if(!have.has(x.id))surprisesData.push(structuredClone(x));});
  surprisesData.forEach(x=>{const s=seedById[x.id];if(!s)return;
    if(s.days&&!(Array.isArray(x.days)&&x.days.length))x.days=s.days.slice();
    if(x.text==='在寺院裡放輕腳步、輕聲說話，把安靜留給每一個人。')x.text=s.text;});
  /* 讓 mergeNewSeeds 重新考慮新的 sd-u 項目 */
  try{const seen=JSON.parse(localStorage.getItem('hokkaido_seed_seen_v1'))||[];localStorage.setItem('hokkaido_seed_seen_v1',JSON.stringify(seen.filter(id=>!/^sd-u/.test(id))));}catch(e){}
  if(JSON.stringify(surprisesData)!==before)persistSurprises();
  try{localStorage.setItem('hokkaido_surp_mig_hk38','1');}catch(e){}
}
document.addEventListener('DOMContentLoaded',()=>{migrateSurprisesHk38();mergeNewSeeds();renderSurpriseAdmin();});

/* =====================================================================
   v55：MaMa 標題與可見的編輯／刪除、卡片收合、開啟畫面
   ===================================================================== */
function mamaEntryTitle(e){
  const t=(e.title||'').trim();
  if(t)return t;
  const first=String(e.text||'').split('\n').find(l=>l.trim())||'（無標題）';
  const s=first.trim();return s.length>48?s.slice(0,48)+'…':s;
}
function openMama(key){
  closeMama(true);
  mamaUI.key=key;mamaUI.editing=null;mamaUI.open=new Set();
  const wrap=document.createElement('div');wrap.id='mamaModal';wrap.className='mama-page';
  const name=markLabel(key);
  wrap.innerHTML=`<div class="mama-top"><button type="button" class="mama-back" data-close>‹ 返回</button><div class="mama-title"><span>MaMa 的筆記</span><b>${escHtml(name)}</b></div></div>
    <div class="mama-body"><div class="mama-compose"><input id="mamaTitleInput" class="mama-title-input" type="text" maxlength="60" placeholder="標題（選填，例如：餐廳心得、交通提醒）"><textarea id="mamaText" rows="6" placeholder="在這裡貼上或輸入資訊（可以整篇部落格文章直接貼上）"></textarea><div class="mama-compose-row"><small id="mamaCount">0 字</small><button type="button" class="mama-cancel" id="mamaCancel" hidden>取消編輯</button><button type="button" class="mama-save" id="mamaSave">儲存</button></div></div><div id="mamaList"></div></div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('mama-open');
  const ta=wrap.querySelector('#mamaText');
  ta.addEventListener('input',()=>{wrap.querySelector('#mamaCount').textContent=ta.value.length.toLocaleString()+' 字';});
  wrap.querySelector('[data-close]').onclick=()=>closeMama();
  wrap.querySelector('#mamaSave').onclick=saveMama;
  wrap.querySelector('#mamaCancel').onclick=resetMamaCompose;
  renderMamaList();
}
function resetMamaCompose(){
  mamaUI.editing=null;
  const ta=document.getElementById('mamaText'),ti=document.getElementById('mamaTitleInput');
  if(ta){ta.value='';ta.dispatchEvent(new Event('input'));}
  if(ti)ti.value='';
  const c=document.getElementById('mamaCancel'),s=document.getElementById('mamaSave');
  if(c)c.hidden=true;if(s)s.textContent='儲存';
  document.querySelector('.mama-compose')?.classList.remove('editing');
}
function renderMamaList(){
  const list=document.getElementById('mamaList');if(!list||!mamaUI.key)return;
  const arr=mamaStore[mamaUI.key]||[];
  if(!arr.length){list.innerHTML=emptyArtHTML('還沒有內容。<br>把想記的資訊貼在上面，按「儲存」。');return;}
  list.innerHTML=arr.slice().reverse().map(e=>{
    const open=mamaUI.open.has(e.id);
    const when=e.at?new Date(e.at).toLocaleString('zh-TW',{hour12:false,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
    const editing=mamaUI.editing===e.id;
    return `<article class="mama-entry ${open?'open':''} ${editing?'is-editing':''}"><div class="me-top"><button type="button" class="mama-entry-head" data-toggle="${e.id}"><span class="me-title">${escHtml(mamaEntryTitle(e))}</span><span class="me-meta">${when}${e.edited?'・已編輯':''}・${(e.text||'').length.toLocaleString()} 字</span></button><div class="me-acts"><button type="button" data-edit="${e.id}">編輯</button><button type="button" class="del" data-del="${e.id}">刪除</button></div></div>${open?`<div class="mama-entry-text">${linkifyText(e.text)}</div>`:''}</article>`;
  }).join('');
  list.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>{const id=b.dataset.toggle;mamaUI.open.has(id)?mamaUI.open.delete(id):mamaUI.open.add(id);renderMamaList();});
  list.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{
    const e=(mamaStore[mamaUI.key]||[]).find(x=>x.id===b.dataset.edit);if(!e)return;
    mamaUI.editing=e.id;
    const ta=document.getElementById('mamaText'),ti=document.getElementById('mamaTitleInput');
    ta.value=e.text||'';ta.dispatchEvent(new Event('input'));ti.value=e.title||'';
    document.getElementById('mamaCancel').hidden=false;document.getElementById('mamaSave').textContent='儲存修改';
    document.querySelector('.mama-compose')?.classList.add('editing');
    renderMamaList();
    ti.scrollIntoView({behavior:'smooth',block:'center'});ta.focus();
  });
  list.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>deleteMamaEntry(b.dataset.del));
}
function saveMama(){
  const ta=document.getElementById('mamaText'),ti=document.getElementById('mamaTitleInput');
  const text=ta.value.replace(/\r\n/g,'\n').trim(),title=(ti?ti.value:'').trim();
  if(!text){alert('請先輸入或貼上內容。');return;}
  const key=mamaUI.key;const arr=mamaStore[key]=mamaStore[key]||[];
  if(mamaUI.editing){const e=arr.find(x=>x.id===mamaUI.editing);if(e){e.text=text;e.title=title;e.edited=1;e.editedAt=new Date().toISOString();}}
  else{arr.push({id:newItemId('mm'),title,text,at:new Date().toISOString()});}
  const ok=persistMama();
  if(ok===false)return;
  resetMamaCompose();
  renderMamaList();refreshMamaButtons(key);
}

/* ---------- 卡片收合：展開後標題列會黏在畫面上方，另外卡片最下方也有「收合」鈕 ---------- */
function collapseBtnHTML(idx){return `<button type="button" class="collapse-btn" onclick="event.stopPropagation();toggleSpotDetails('${jsQuote(idx)}')">收合 ▲</button>`;}
function toggleSpotDetails(key){
  const card=document.getElementById('spot-card-'+key);
  if(!card)return;
  const willOpen=!card.classList.contains('open');
  card.classList.toggle('open',willOpen);
  if(willOpen)openSpotCardKeys.add(String(key));else openSpotCardKeys.delete(String(key));
  if(!willOpen){
    /* 收合後若卡片標題已經被捲到畫面上方，就把它帶回畫面，不必再往上找 */
    const top=card.getBoundingClientRect().top;
    if(top<0)window.scrollTo({top:Math.max(0,window.scrollY+top-8),behavior:'auto'});
  }
}

/* ---------- 開啟畫面：用標頭插圖與網站字體（安裝成 App 時才顯示） ---------- */
/* 開場動畫：只在符合 show-splash 條件（安裝成 App 後開啟，或 ?splash=1）時，
   且這個瀏覽階段（session）還沒播過，才播放；不會擋住頁面本身的資料請求。 */
/* hk13：改由 index.html 開頭與 splash.js 在頁面一開始就播放，這裡不再等 load */

/* =====================================================================
   v56：訂位連結、營業時間、照片縮圖＋大圖檢視、交通新增／刪除／圖片、修正導航視窗、新插圖
   ===================================================================== */
const ART={lying:'images/bird-onsen.webp',suitcase:'images/bird-suitcase.webp',photo:'images/bird-tram.webp',heart:'images/bird-cookie.webp',rain:'images/bird-bow.webp',search:'images/bird-snowball.webp',car:'images/bird-gondola.webp',sleep:'images/bird-onsen.webp'};
function emptyArtHTML(text,art){return `<div class="empty-art"><img src="${art||ART.lying}" alt="" loading="lazy"><p>${text}</p></div>`;}

/* ---------- 網址整理 ---------- */
function normalizeUrl(v){
  v=String(v||'').trim();if(!v)return '';
  if(/^https?:\/\//i.test(v))return v;
  if(/^[\w-]+(\.[\w-]+)+(\/|\?|#|$)/.test(v))return 'https://'+v;
  return '';
}

/* ---------- 修正導航：貼 Google 地圖網址、地址或座標 ---------- */
function openNavFixModal(idx){
  const orig=(window._spotFieldOriginals||{})[idx]||{};
  const sp=spotByKey(idx)||{};
  const name=currentFieldValue(idx,'name',orig.name||sp.name||'')||'';
  const cur=currentFieldValue(idx,'mapQuery',null)||'';
  const key=fieldOverrideKey(idx,'mapQuery');
  const finish=()=>{persistFieldOverrides();safeRenderDayContent();reopenCard(idx);};
  openFormModal({title:'修正導航'+(name?'：'+name:''),
    fields:[{id:'q',label:'貼上 Google 地圖網址（地圖 App：點店家 →「分享」→「複製連結」），也可以貼地址或座標；留空＝用名稱搜尋',type:'textarea',rows:3,value:cur,placeholder:'例：https://maps.app.goo.gl/xxxx　或　北海道小樽市堺町 6-10'}],
    saveText:'儲存',
    onSave:v=>{
      let q=v.q.replace(/\s+/g,' ').trim();
      if(q&&!/^https?:\/\//i.test(q)){const u=normalizeUrl(q);if(u&&/maps|goo\.gl|google/i.test(q))q=u;}
      fieldOverrideStore[key]=q||null;finish();
    },
    onDelete:cur?()=>{fieldOverrideStore[key]=null;finish();}:null});
  const wrap=document.getElementById('formModal');
  if(wrap){
    const link=document.createElement('a');link.className='nav-test';link.target='_blank';link.rel='noopener';link.textContent='用這個位置開啟 Google 地圖（測試）↗';
    const ta=wrap.querySelector('[data-f=q]');
    const upd=()=>{link.href=mapsLink(ta.value.trim()||name||cur);};upd();ta.addEventListener('input',upd);
    wrap.querySelector('.spot-edit-modal-body').appendChild(link);
  }
}

/* ---------- 訂位連結（吃） ---------- */
function resvUrl(key){return normalizeUrl(currentFieldValue(key,'resv',null)||'');}
function editResvLink(key){
  const sp=spotByKey(key)||{};
  const name=currentFieldValue(key,'name',sp.name||'')||'';
  const cur=currentFieldValue(key,'resv',null)||'';
  const k=fieldOverrideKey(key,'resv');
  const done=()=>{persistFieldOverrides();safeRenderDayContent();reopenCard(key);if(document.getElementById('spotDetailSheet'))renderSpotDetail(false);};
  openFormModal({title:'訂位連結'+(name?'：'+name:''),fields:[{id:'url',label:'訂位網址（Tabelog、Google 地圖、店家官網、預約系統…）',value:cur,placeholder:'https://…'}],saveText:'儲存',
    onSave:v=>{const u=normalizeUrl(v.url);if(v.url&&!u){alert('請貼上網址（以 https:// 開頭）');return false;}fieldOverrideStore[k]=u||null;done();},
    onDelete:cur?()=>{fieldOverrideStore[k]=null;done();}:null});
}
/* hk106：食べログ（評分、評價）。內建店家直接開店家頁；家人自己加的店用店名搜尋 */
const TABELOG={
 "Nouvelle Vague LeTAO Chocolatier": "A0106/A010601/1003941",
 "SoupCurry HLAHAL-ハラハル-": "A0108/A010801/1062136",
 "市場食堂 味処たけだ": "A0106/A010601/1006902",
 "Un délice アンデリス": "A0106/A010601/1005496",
 "北菓楼 小樽本館": "A0106/A010601/1006906",
 "いか太郎本舗": "A0106/A010601/1047321",
 "Fromage Danish Dani LeTAO": "A0106/A010601/1009176",
 "鮨処 なごやか亭 発寒店": "A0101/A010204/1000276",
 "牛しゃぶ 牛すき 禅 Zen": "A0101/A010103/1003634",
 "cafe BAAL カフェバール": "A0106/A010601/1052877",
 "北大 Marche Café & Labo": "A0101/A010101/1056554",
 "円山教授。北円山店": "A0101/A010105/1073542",
 "厚鬆餅 円山Pancake 円山ぱんけーき": "A0101/A010102/1043091",
 "MarieLaurencin 喫茶店 マリーローランサン喫茶店": "A0106/A010601/1019597",
 "Donguriどんぐり 大通店": "A0101/A010102/1050116",
 "22%MARKET": "A0101/A010102/1071412",
 "22%MARKET SIROYA": "A0101/A010102/1071412",
 "スープカレーGARAKU sitatte sapporo店": "A0101/A010102/1077964",
 "極上だしスープカレー おだし食堂 札幌大通狸小路 本店": "A0101/A010102/1066496",
 "Soul Store Sapporo Odori": "A0101/A010103/1058838",
 "ラマイ 札幌中央店": "A0101/A010102/1029827",
 "スープカレー奥芝商店 駅前創成寺": "A0101/A010101/1041930",
 "シハチ鮮魚店 狸COMICHI店": "A0101/A010102/1072346",
 "海膽專門店 世壱屋 札幌南二條店": "A0101/A010103/1081892",
 "海膽專門店 世壱屋 小樽店": "A0106/A010601/1070911",
 "とんかつ檍 札幌すすきの店": "A0101/A010103/1060980",
 "Trattoria KUJIRA sapporo": "A0101/A010102/1064246",
 "雨は、やさしく NO,2": "A0101/A010202/1055806",
 "春楡珈琲": "A0101/A010103/1070435",
 "寿司と炉端焼 四季花まる 北口店": "A0101/A010101/1055235",
 "GELATERIA La Giostra": "A0101/A010103/1052414",
 "Milk & Parfait White Cosy": "A0101/A010101/1070120",
 "パフェ、珈琲、酒、佐々木": "A0101/A010102/1057627",
 "MÓNT・JÉLI. CAKE SHOP": "A0101/A010104/1010297",
 "スープカレーGARAKU 札幌本店": "A0101/A010102/1082918",
 "スープカレーKING セントラル店": "A0101/A010102/1055662",
 "奥芝商店 実家店": "A0101/A010102/1074595",
 "奥芝商店 おくしばぁちゃん": "A0101/A010105/1047363",
 "Hiri hiri 2號店": "A0101/A010101/1004285",
 "Hiri hiri OH! Do-Ri": "A0101/A010102/1007888",
 "Rojiura Curry SAMURAI. アピア店": "A0101/A010101/1065396",
 "Curry YA! CONG": "A0101/A010104/1029696",
 "Tiger Curry 赤れんがテラス店": "A0101/A010102/1067505",
 "Soup Curry SHO-RIN": "A0101/A010103/1000615",
 "シハチ鮮魚店 北24条本店": "A0101/A010201/1056041",
 "できたて屋 Stellar Place店": "A0101/A010101/1070212",
 "根室花まる Stellar Place店": "A0101/A010101/1001102",
 "札幌かに家 本店": "A0101/A010103/1003312",
 "二條市場 大磯": "A0101/A010103/1035973",
 "二條市場 丼兵衛": "A0101/A010103/1071658",
 "二條市場 DONBURI茶屋": "A0101/A010103/1000272",
 "二條市場 寿司処けいらん": "A0101/A010103/1006849",
 "二條市場 蟹工船": "A0101/A010102/1065701",
 "場外市場 根室杉山水產 うめぇ堂": "A0101/A010105/1026592",
 "場外市場 北の漁場 3號店": "A0101/A010105/1035738",
 "拉麵寳龍 アピア店": "A0101/A010101/1006249",
 "ラーメン札幌 一粒庵": "A0101/A010101/1001190",
 "札幌沾麵 風來堂": "A0101/A010102/1079264",
 "十勝豚丼いっぴん Stellar Place店": "A0101/A010101/1047152",
 "味覺園 南3条店": "A0101/A010103/1045222",
 "焼肉徳寿 しんら亭": "A0101/A010103/1000347",
 "炭や徳寿 南2条店": "A0101/A010102/1037876",
 "個室焼肉 むらさわ": "A0101/A010103/1057275",
 "焼肉bar 田村 赤れんがテラス店": "A0101/A010102/1046367",
 "成吉思汗だるま 本店": "A0101/A010103/1000007",
 "極厚ジンギスカン 羊庭": "A0101/A010103/1064257",
 "ジンギスカン羊八 札幌本店": "A0101/A010103/1074314",
 "KINOTOYA cafe 大通公園店": "A0101/A010102/1028252",
 "La Maison ensoleille table Stellar Place店": "A0101/A010101/1001336",
 "森彦 本店": "A0101/A010105/1000080",
 "小樽 若鶏時代なると 本店": "A0106/A010601/1000906",
 "小樽 三角市場": "A0106/A010601/PS275/rstLst",
 "元祖雷除志ん古": "A0106/A010601/1005337",
 "岡田屋（白いおしるこ）": "A0108/A010801/1003343",
 "LeTAO 運河店": "A0106/A010601/1079454"
};
function tabelogUrl(key,name){
  const sp=spotByKey(key),p=TABELOG[(sp&&sp.name)||name];
  if(p)return `https://tabelog.com/hokkaido/${p}/`;
  const u=resvUrl(key);if(/^https?:\/\/([a-z]+\.)?tabelog\.com\//i.test(u))return u;
  const n=currentFieldValue(key,'name',(sp&&sp.name)||name)||name;
  return n?'https://tabelog.com/hokkaido/rstLst/?sk='+encodeURIComponent(n):'';
}
function tabelogBtn(key,name,cls=''){const u=tabelogUrl(key,name);return u?`<a class="${cls} tabelog" href="${escAttr(u)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">食べログ評價</a>`:'';}
function resvButtonsHTML(idx,spot){
  if(!spot||spot.cat!=='food')return '';
  const u=resvUrl(idx);
  return tabelogBtn(idx,spot.name,'btn btn-photo')+(u?`<a class="btn btn-resv" href="${escAttr(u)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">訂位</a>`:'')+`<button type="button" class="btn btn-photo edit-only" onclick="event.stopPropagation();editResvLink('${jsQuote(idx)}')">${u?'改訂位連結':'＋ 訂位連結'}</button>`;
}

/* ---------- 吃·逛北海道卡片：營業時間直接顯示、訂位連結（hk105：「步行」和「導航」都是開 Google 地圖，併成「導航」） ---------- */
/* hk110：卡片上的營業時間排成一行一段，公休另外標；L.O. 和資料來源說明留在「詳情」看完整的 */
const GALL_IC=d=>`<svg class="gall-ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const GALL_CLOCK=GALL_IC('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),GALL_EXIT=GALL_IC('<path d="M4 20h5v-5h5v-5h5V5"/><path d="M4 12l6-6M10 10V6H6"/>');
/* hk111：以「詞」為單位換行（配合 CSS keep-all），不會把 打烊、出口、咖哩 拆成兩行 */
const _seg=(()=>{try{return new Intl.Segmenter('zh-Hant',{granularity:'word'});}catch(e){return null;}})();
const WRAP_WORDS=/（[^（）]{1,6}）|南\d+西\d+(?:側|条店)?|佐々木|ポールタウン|オーロラタウン|チ・カ・ホ|商店|狸小路|走地面|中島公園站|幌平橋站|札幌站前|站前|宮之森|成吉思汗|迴轉壽司|壽司店|海鮮丼|燒肉店|咖啡店|義式|一定要|人氣店|名店|湯咖哩|打烊|公休|不定休|無休|[^\s，。、；：（）]{0,3}店|北海道|札幌站|小樽站|地下街|地下直達|(?:約 ?)?\d+(?:[–-]\d+)?[ \u00a0]?(?:號出口|分|條|樓|丁目|點|個|盞|月|日)|\d{1,2}:\d\d(?:–\d{1,2}:\d\d)?/g;
function wrapWords(t){
  t=String(t||'');if(!_seg)return `<span class="wb">${escHtml(t)}</span>`;
  const cut=new Set([..._seg.segment(t)].map(x=>x.index));
  for(const m of t.matchAll(WRAP_WORDS))for(let i=m.index+1;i<m.index+m[0].length;i++)cut.delete(i);
  let h='',s=0;const put=e=>{h+=escHtml(t.slice(s,e));s=e;};
  [...cut].sort((a,b)=>a-b).forEach(i=>{if(!i||/[，。、；：！？）」』〉》・ー–\s]/.test(t[i])||/[（「『〈《–]/.test(t[i-1]))return;put(i);h+='<wbr>';});put(t.length);
  return `<span class="wb">${h.replace(/(\d)–(?=\d)/g,'$1–\u2060').replace(/(\d) (?=(?:號出口|分|條|樓|丁目|點|個|盞|月|日))/g,'$1\u00a0')}</span>`;
}
function wrapName(t){return String(t||'').split(/\s+/).filter(Boolean).map(x=>`<span class="nm">${wrapWords(x)}</span>`).join(' ');}
function hoursRows(text){
  const s=String(text||'').replace(/（([^（）]*)）/g,(m,x)=>/L\.?O|點餐|資料|官網|公告|確認|看|不同|入場|入館/.test(x)?'':/^週.*\d:\d\d/.test(x)?'；'+x:m).replace(/ ?關門|也開/g,'').replace(/(\d:\d\d)，([^，；\d]*休)/g,'$1（$2）');
  const groups=[],off=[];
  s.split(/[；;]/).map(x=>x.trim()).filter(Boolean).forEach(g=>{
    if(!/\d:\d\d/.test(g)){if(/休/.test(g))off.push(...(/\d/.test(g)?[g]:g.split('，')));else groups.push([g]);return;}
    const rows=[],m=g.match(/^((?:(?:只有)?週[^\d]*?|平日|假日)[^\d午晚約到只]*(?:到週[一二三四五六日])?)\s*(?=午|晚|約|到|只|\d)/);
    let rest=g;if(m&&m[1].trim()){rows.push({d:m[1].trim()});rest=g.slice(m[0].length);}
    rest.split(/[、，／/](?=\s*(?:午|晚|約)?\s*\d{1,2}:\d\d|\s*[^、，\d]{1,12}\d{1,2}:\d\d)/).forEach(x=>x.trim()&&rows.push(x.trim()));
    if(rows.length===2&&rows[0].d&&/^到/.test(rows[1]))rows.splice(0,2,rows[0].d+rows[1]);
    groups.push(rows);});
  return {groups,off};
}
function hoursRowsHTML(text){
  const {groups,off}=hoursRows(text),line=r=>r.d?`<em>${wrapWords(r.d)}</em>`:`<b>${wrapWords(r)}</b>`;
  const n=groups.reduce((a,g)=>a+g.length,0),fold=n>6&&groups.length>1,all=groups.map(g=>g.map(line).join(''));
  return `<div class="gall-hours">${GALL_CLOCK}<div>${fold?all[0]+`<details><summary>其他日子</summary>${all.slice(1).join('')}</details>`:all.join('')}${off.map(x=>`<u>${wrapWords(x)}</u>`).join('')}</div></div>`;
}
/* hk110：每張卡片都寫走哪個地下出口；沒有地下街的地方寫最近的車站 */
function cardExitHTML(o){let t='';try{t=placeExitText(o.key,o.name);}catch(e){console.warn(e);}return t?`<div class="gall-exit">${GALL_EXIT}<div>${t.replace(/(\d+) 號出口/,'$1\u00a0號出口').replace(/ (?=南側|4丁目|[東西]側|[南北]口)/,'\u00a0').split(/・(?=地面|地下直達)/).map(wrapWords).join('<br><wbr>')}</div></div>`:'';}
/* hk112：詳情、展開的卡片、地圖小卡最上面固定一塊「出口＋地面幾分」 */
function exitFixHTML(key,name,info){
  let x=info;try{if(!x)x=placeExitInfo(key,name);}catch(e){console.warn(e);}
  if(!x||!x.t||/沒有地下街/.test(x.t))return '';const [a,...b]=x.t.split(/・(?=地面|地下直達)/);
  return `<div class="exit-fix">${GALL_EXIT}<div><b>${wrapWords(a)}</b>${b.length?`<strong>${wrapWords(b.join('・'))}</strong>`:''}${x.sub?`<small>${wrapWords(x.sub)}</small>`:''}</div></div>`;
}
function cardExitTop(key,spot,name){return ['food','shopping','attraction','activity'].includes(spot.cat)?exitFixHTML(key,name):'';}
/* hk115：吃逛改成一列一家，點一下才展開時間與按鈕；上方固定篩選；「幫我選」依日期與時段挑店 */
const gallOpen=new Set();
function toggleGall(row){
  const c=row.closest('.gall-card'),on=c.classList.toggle('open');row.setAttribute('aria-expanded',String(on));
  on?gallOpen.add(c.dataset.key):gallOpen.delete(c.dataset.key);
}
const GALL_CATS={
  eat:[['湯咖哩',/スープカレー|湯咖哩|curry|ラマイ|奥芝/i],['拉麵',/ラーメン|拉麵/],['甜點咖啡',/咖啡|珈琲|芭菲|冰淇淋|cafe|洋菓子|和菓子|草莓塔|甜點|蛋糕|麻糬|志ん古|鬆餅|ぱんけーき|ローランサン|麵包店|紅豆湯|おしるこ|LeTAO|ルタオ|KINOTOYA|きのとや|BARISTART|パフェ|parfait|森彦/i],['成吉思汗・燒肉',/ジンギスカン|成吉思汗|焼肉|燒肉|炭や/],['壽司・海鮮',/壽司|寿司|海鮮|螃蟹|海膽|蟹|かに|鮮魚|烤魚|市場/],['其他',/./]],
  shop:[['玻璃・音樂盒',/玻璃|硝子|音樂盒/],['甜點伴手禮',/六花亭|北菓|伴手禮區|Seicomart|LeTAO/i],['百貨商場',/百貨|購物中心|商場|大丸/],['藥妝・商店街',/藥妝|唐吉訶德|商店街/],['其他',/./]]};
function gallCat(o){
  const L=GALL_CATS[o.kind],v=currentFieldValue(o.key,'gcat',null);if(v&&L.some(x=>x[0]===v))return v;
  if(o.kind==='eat'&&/円山教授|しゃぶ|すき焼|trattoria|ristorante|osteria|義式|義大利|イタリア/i.test(o.name+' '+((spotByKey(o.key)||{}).tags||[]).join(' ')))return '其他';
  const s=o.name+' '+(o.desc||'');return (L.find(x=>x[1].test(o.name)&&x[0]!=='其他')||L.find(x=>x[1].test(s))||L[L.length-1])[0];
}
function editGallCat(key,kind){
  const o=[...collectEatShop(kind,true),...eatShopStore.map(esCardData)].find(x=>x.key===key);if(!o)return;
  openFormModal({title:'種類：'+o.name,fields:[{id:'c',label:'篩選時算哪一種',type:'select',value:gallCat({...o,kind}),options:GALL_CATS[kind].map(x=>({value:x[0],label:x[0]}))}],saveText:'儲存',
    onSave:v=>{fieldOverrideStore[fieldOverrideKey(key,'gcat')]=v.c;persistFieldOverrides();renderDayContent();}});
}
const gallF={eat:{sort:'',cat:'',open:false,ug:false,fav:false},shop:{cat:'',open:false,ug:false,fav:false}};
function gallFOn(f){return !!(f.sort||f.cat||f.open||f.ug||f.fav);}
function gallExitT(o){try{return placeExitInfo(o.key,o.name).t||'';}catch(e){return '';}}
function gallPass(o,f){
  return (!f.cat||gallCat(o)===f.cat)&&(!f.fav||!!marksFor(o.key).fav)&&(!f.open||openState(o.hours||'').s==='open')&&(!f.ug||/直達/.test(gallExitT(o)));
}
/* hk116：篩選平常只有右下角一顆按鈕，按了才從下面跳出來 */
function gallFilterHTML(kind,f,n){
  const on=[f.sort&&ER_SORT.find(x=>x[0]===f.sort)[1],f.cat,f.open&&'現在有開',f.ug&&'不用走地面',f.fav&&'已收藏'].filter(Boolean);
  return `${on.length?`<div class="gf-now"><span>${on.map(escHtml).join('＋')}<b>${n} 家</b></span><button type="button" onclick="gallClear('${kind}')">清除</button></div>`:''}<button type="button" class="gf-fab${on.length?' on':''}" onclick="openGallFilter('${kind}')">${GALL_IC('<path d="M4 6h16M7 12h10M10 18h4"/>')}${kind==='eat'?'篩選・排序':'篩選'}${on.length?`<b>${n} 家</b>`:''}</button>`;
}
function openGallFilter(kind){
  let el=document.getElementById('gallSheet');
  if(!el){el=document.createElement('div');el.id='gallSheet';el.className='gf-sheet';el.onclick=ev=>{if(ev.target===el)closeGallFilter();};document.body.appendChild(el);}
  const f=gallF[kind],n=document.querySelectorAll('#gallList .gall-card').length,b=(on,js,x)=>`<button type="button" class="${on?'on':''}" aria-pressed="${!!on}" onclick="${js}">${x}</button>`;
  el.innerHTML=`<div class="gf-box" role="dialog" aria-label="篩選">${kind==='eat'?`<h5>排序</h5><div>${ER_SORT.map(([v,t])=>b((f.sort||'')===v,`gallSet('eat','sort','${v}')`,t)).join('')}</div>`:''}<h5>種類</h5><div>${b(!f.cat,`gallSet('${kind}','cat','')`,'全部')}${GALL_CATS[kind].map(([c])=>b(f.cat===c,`gallSet('${kind}','cat','${c}')`,c)).join('')}</div>
    <h5>條件（可以一起選）</h5><div>${b(f.open,`gallSet('${kind}','open')`,'現在有開')}${b(f.ug,`gallSet('${kind}','ug')`,'不用走地面')}${b(f.fav,`gallSet('${kind}','fav')`,'已收藏')}</div>
    <footer><button type="button" onclick="gallClear('${kind}');openGallFilter('${kind}')"${gallFOn(f)?'':' disabled'}>清除</button><button type="button" class="go" onclick="closeGallFilter()">${n?`看這 ${n} 家`:'沒有符合的店'}</button></footer></div>`;
}
function closeGallFilter(){document.getElementById('gallSheet')?.remove();}
function gallSet(kind,k,v){
  const f=gallF[kind];f[k]=k==='cat'||k==='sort'?v:!f[k];window._eatFavOnly=f.fav;renderDayContent();
  if(document.getElementById('gallSheet'))openGallFilter(kind);
  /* 已經往下滑了：換條件後從第一家開始看 */
  const go=()=>{const s=document.querySelector('#dayContent .gf-now')||document.getElementById('gallList');if(!s)return;
    const y=s.getBoundingClientRect().top+window.scrollY-(parseFloat(getComputedStyle(s).scrollMarginTop)||0);if(window.scrollY>y)window.scrollTo({top:Math.max(0,y),behavior:'instant'});};
  go();requestAnimationFrame(go);
}
function gallClear(kind){Object.assign(gallF[kind],{sort:'',cat:'',open:false,ug:false,fav:false});window._eatFavOnly=false;renderDayContent();}
/* 「幫我選」不用開編輯也能排入／移出 */
function pickPlan(key){
  const had=Object.prototype.hasOwnProperty.call(eatPlanStore,key),prev=eatPlanStore[key],out=planOf(key)===pick.day,done=()=>{persistEatPlan();afterPlanChange();renderPick();};
  eatPlanStore[key]=out?'none':pick.day;done();
  offerUndo(`${out?'已移出':'已排入'} ${days[pick.day].date}`,()=>{if(had)eatPlanStore[key]=prev;else delete eatPlanStore[key];done();});
}

/* ---------- 幫我選 ---------- */
const PICK_T={eat:[['早餐','08:30'],['午餐','12:30'],['下午茶','15:00'],['晚餐','18:30'],['宵夜','21:30']],shop:[['上午','10:30'],['下午','14:30'],['晚上','19:00']]};
const pick={kind:'eat',day:0,slot:'晚餐',cat:'',area:'',rate:0,less:false,page:0};
const PICK_RATE=[[0,'都可以'],[4,'4.0 以上'],[4.2,'4.2 以上']];
function pickAreaOf(i){return i===7||i===8?'小樽':'sap';}
function openPick(kind,day){
  const nl=nwLive(),n=nl?tvDay():tripTodayIndex(),d=day!=null?day:n>=0?n:2,h=nl?+tvNow().slice(0,2):new Date().getHours(),live=n>=0&&d===n;pick.now=nl&&live;pick.adv=false;
  const slot=kind==='eat'?(live?(h<10?'早餐':h<14?'午餐':h<17?'下午茶':h<21?'晚餐':'宵夜'):'晚餐'):(live?(h<12?'上午':h<18?'下午':'晚上'):'下午');
  Object.assign(pick,{kind,day:d,slot,cat:'',area:pickAreaOf(d),rate:0,less:false,page:0});gallOpen.clear();renderPick(true);
}
/* hk120：「幫我選」點到湯咖哩，雪雀飛出來問要不要看美食指南圖 */
function curryBird(on){
  document.getElementById('curryBird')?.remove();const h=document.getElementById('pickSheet');if(!on||!h)return;
  const el=document.createElement('div');el.id='curryBird';el.setAttribute('role','dialog');el.setAttribute('aria-label','聰明的雪雀');
  el.innerHTML=`<button type="button" class="cb-ask" onclick="askCurryBird()"><img src="images/mood-excited.webp" alt=""><span><i>你要問問</i><i>聰明的雪雀嗎？</i><small>點我看湯咖哩指南</small></span></button><button type="button" class="cb-x" aria-label="不用了" onclick="curryBird(false)">✕</button>`;
  document.body.appendChild(el);
}
function askCurryBird(){curryBird(false);openAttachModal('images/soupcurry-guide-v2.webp');document.getElementById('attachModalImg').alt='札幌湯咖哩雪雀美食指南';}
function closePick(){curryBird(false);document.getElementById('pickSheet')?.remove();document.body.classList.remove('pick-on');}
function pickSet(k,v){if(k==='day'||k==='slot')pick.now=false;pick[k]=v;pick.page=0;if(k==='day')pick.area=pickAreaOf(v);renderPick();if(k==='cat')curryBird(v==='湯咖哩');}
function pickWhen(){if(pick.now&&nwLive())return nwWhen();const [m,d]=days[pick.day].date.split('/').map(Number),[h,mi]=PICK_T[pick.kind].find(x=>x[0]===pick.slot)[1].split(':').map(Number);return new Date(Date.UTC(2027,m-1,d,h,mi));}
function pickList(){
  const live=pick.now&&nwLive(),org=live?nwOrg(nwAnchor()):null,w=pickWhen(),K=pick.kind,all=[...collectEatShop(K),...eatShopStore.filter(c=>c.kind===K).map(c=>({...esCardData(c),area:customArea(c),hours:esCardData(c).hours,editId:c.id}))].map(o=>({...o,kind:K}));
  const out=[];all.forEach(o=>{
    const a=o.area||'';if(pick.area==='sap'?/小樽|機場/.test(a):pick.area&&a!==pick.area)return;
    const cat=gallCat(o);if(pick.cat&&cat!==pick.cat)return;const s=openState(o.hours||'',w);if(s.s==='closed')return;
    const x=gallExitT(o),m=/直達/.test(x)?0:(+(/地面 (?:約 )?(?:\d+–)?(\d+) 分/.exec(x)||[])[1]||(a==='小樽'?6:20));if(pick.less&&m>5)return;
    const rt=K==='eat'?eatRate(o.name):null;if(rt&&pick.rate&&!(rt.s>=pick.rate))return;
    const p=planOf(o.key),fav=!!marksFor(o.key).fav;
    out.push({...o,rate:K==='eat',rs:rt?rt.s||0:0,rc:rt?rt.c:'',cat,when:1,pickDay:pick.day,why:s.s==='?'?'時間要先確認':(s.t==='24 小時'?'24 小時':`${live?'現在':pick.slot}有開，${s.t}`),sc:(s.s==='?'?40:0)+(s.soon?12:0)+(live?Math.min(nwMin(org,placeByKey(o.key)||{}),90):m)-(fav?15:0)+(isBackupShop(o.key)?25:0)+(p!=null&&p!==pick.day?30:0)+(K==='eat'&&(cat==='甜點咖啡')!==(pick.slot==='下午茶')?60:0)});});
  /* hk142：吃的一律照合成評分高到低，同分信心高的先；沒指定種類時，正餐把甜點咖啡放後面，下午茶相反 */
  if(K==='eat'){const g=o=>!pick.cat&&(o.cat==='甜點咖啡')!==(pick.slot==='下午茶')?1:0,c={高:0,中:1,低:2};return out.sort((a,b)=>g(a)-g(b)||b.rs-a.rs||(c[a.rc]??3)-(c[b.rc]??3)||a.sc-b.sc);}
  out.sort((a,b)=>a.sc-b.sc);
  if(!pick.cat){const c={};out.forEach(o=>{c[o.cat]=(c[o.cat]||0)+1;o.rk=Math.floor((c[o.cat]-1)/2);});out.sort((a,b)=>(a.sc>=60)-(b.sc>=60)||a.rk-b.rk||a.sc-b.sc);}   /* 沒指定種類時，同一種最多兩家排在前面 */
  return out;
}
function renderPick(fresh){
  let el=document.getElementById('pickSheet');if(!el){if(!fresh)return;el=document.createElement('div');el.id='pickSheet';el.className='pick-sheet';document.body.appendChild(el);document.body.classList.add('pick-on');}
  const old=el.querySelector('.pick-body'),y=!fresh&&old?old.scrollTop:0,sx=[...el.querySelectorAll('.pick-chips')].map(e=>e.scrollLeft);
  const K=pick.kind,L=pickList(),N=10,pages=Math.max(1,Math.ceil(L.length/N)),pg=pick.page%pages,show=L.slice(pg*N,pg*N+N);
  const chips=(k,list)=>`<div class="pick-chips">${list.map(([v,t])=>`<button type="button" class="${pick[k]===v?'on':''}" aria-pressed="${pick[k]===v}" onclick="pickSet('${k}',${typeof v==='number'?v:`'${jsQuote(v)}'`})">${t}</button>`).join('')}</div>`;
  const have=new Set([...collectEatShop(K).map(o=>o.area),...eatShopStore.filter(c=>c.kind===K).map(c=>customArea(c))]),areas=allEatAreas().filter(a=>have.has(a));
  el.innerHTML=`<div class="detail-top"><button type="button" class="detail-back" onclick="closePick()">‹ 返回</button><div class="detail-title">幫我選${K==='eat'?'吃的':'逛的'}</div></div><div class="pick-body">${nwLive()?`<details class="nw-filter"${pick.adv?' open':''} ontoggle="pick.adv=this.open"><summary>${days[pick.day].date} ${pick.now?'現在':pick.slot}・${pick.cat||'都可以'}${pick.rate?'・'+pick.rate.toFixed(1)+' 以上':''}（點這裡改條件）</summary>`:''}
    <h5>哪一天</h5>${chips('day',days.map((d,i)=>[i,d.date]))}
    <h5>${K==='eat'?'哪一餐':'什麼時候'}</h5>${chips('slot',PICK_T[K].map(x=>[x[0],x[0]]))}
    <h5>${K==='eat'?'想吃什麼':'想逛什麼'}</h5>${chips('cat',[['','都可以'],...GALL_CATS[K].map(x=>[x[0],x[0]])])}
    ${K==='eat'?`<h5>評分</h5>${chips('rate',PICK_RATE)}`:''}
    <h5>在哪一區</h5>${chips('area',[['sap','札幌都可以'],...areas.map(a=>[a,escHtml(a)]),['','全部']])}
    <label class="pick-less"><input type="checkbox" ${pick.less?'checked':''} onchange="pickSet('less',this.checked)">少走雪地（地面 5 分以內）</label>${nwLive()?'</details>':''}
    <div class="pick-res"><b>${L.length?`${days[pick.day].date} ${pick.now&&nwLive()?'現在':pick.slot}・有 ${L.length} 家`:'沒有符合的店'}</b>${pages>1?`<button type="button" onclick="pick.page=${(pg+1)%pages};renderPick()">換一批</button>`:''}</div>
    ${show.length?`<div class="gall-grid">${show.map(gallCardHTML).join('')}</div>`:`<p class="pick-none">換一個種類或區域${pick.rate?'，或把評分改成「都可以」':''}${pick.less?'，或取消「少走雪地」':''}試試。</p>`}
    <p class="pick-none">${K==='eat'?'有開的店，照評分高到低排；缺評分的排最後。':'依營業時間挑的。'}雪祭期間可能臨時改，去之前再確認。</p></div>`;
  const b=el.querySelector('.pick-body');b.scrollTop=y;el.querySelectorAll('.pick-chips').forEach((e,i)=>{if(!fresh&&sx[i])e.scrollLeft=sx[i];const o=e.querySelector('.on');if(o&&fresh)e.scrollLeft=Math.max(0,o.offsetLeft-e.offsetLeft-60);});
}
function gallCardHTML(o){
  const ph=o.kind==='shop'?NAV_IC.shopping:NAV_IC.food;
  const cover=o.img?`<img src="${escAttr(o.img)}"${photoPosAttr(o.img)} loading="lazy" alt="" onerror="this.onerror=null;this.src='${ph}';this.className='ph';this.removeAttribute('style')">`:`<img class="ph" src="${ph}" alt="">`;
  const p=planOf(o.key);
  const planTag=p!=null?`<span class="gall-day">排入 D${days[p].dayNum}</span>`:(o.editId?'<span class="gall-day mine">我的</span>':'');
  const q=jsQuote(o.key);
  const hrs=o.hours||currentFieldValue(o.key,'hours',null)||'';
  const hoursHTML=hrs?hoursRowsHTML(hrs):`<button type="button" class="gall-hours-add edit-only" onclick="editSpotField(event,'${q}','hours','營業／開放時間')">＋ 營業時間</button>`;
  const rurl=o.kind==='eat'?resvUrl(o.key):'';
  const resv=o.kind==='eat'?(rurl?`<a class="resv" href="${escAttr(rurl)}" target="_blank" rel="noopener">訂位</a>`:'')+`<button type="button" class="edit-only wide" onclick="editResvLink('${q}')">${rurl?'改訂位連結':'＋ 訂位連結'}</button>`:'';
  let planBtn='';
  if(o.planDay!=null)planBtn=(p===o.planDay)?`<button type="button" class="on" onclick="unplanItem('${q}')">移出今天</button>`:`<button type="button" class="pri" onclick="planTodayQuick('${q}',${o.planDay})">排入今天</button>`;
  else planBtn=`<button type="button" class="${p!=null?'on':'pri'}" onclick="openPlanModal('${q}')">${p!=null?'改日期':'排入日期'}</button>`;
  const edit=o.editId?`<button type="button" class="edit-only" onclick="editEatShop('${o.editId}')">修改</button><button type="button" class="edit-only" onclick="deleteEatShop('${o.editId}')">刪除</button>`:(o.areaKey?`<button type="button" class="edit-only" onclick="editEatArea('${o.areaKey}')">區域</button>`:'');
  const st=o.when?null:openState(hrs),state=o.why?`<span class="gl-st ok">${escHtml(o.why)}</span>`:hrs&&st.s!=='?'?`<span class="gl-st ${st.s==='open'?(st.soon?'soon':'ok'):'no'}">${st.s==='open'?(st.soon?'快打烊':'營業中')+' '+st.t:(/^(今天|停駛)/.test(st.t)?st.t:'現在沒開・'+st.t)}</span>`:'<span class="gl-st">時間看詳情</span>';
  let pickBtn='';if(o.pickDay!=null){planBtn='';pickBtn=`<button type="button" class="${p===o.pickDay?'on':'pri'}" onclick="pickPlan('${q}')">${p===o.pickDay?'移出':p!=null?`已排 ${days[p].date}，改到`:'排入'} ${days[o.pickDay].date}</button>`;}
  const open=gallOpen.has(o.key),cat=o.kind==='eat'||o.kind==='shop'?gallCat(o):'';
  const catBtn=`<button type="button" class="edit-only" onclick="editGallCat('${q}','${o.kind}')">種類</button>`;
  return `<article class="gall-card gl${open?' open':''}" data-key="${escAttr(o.key)}"><div class="gl-row" role="button" tabindex="0" aria-expanded="${open}" onclick="toggleGall(this)" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();toggleGall(this)}"><div class="gall-img">${cover}</div><div class="gall-body"><strong>${wrapName(o.sub?o.name.replace(/^二條市場\s*/,''):o.name)}${statusChipHTML(o.key)}</strong><div class="gl-meta">${cat?`<em>${escHtml(cat)}</em>`:''}${state}${planTag}</div>${o.rate?eatRateRow(o):''}${cardExitHTML(o)}</div><i class="gl-chev" aria-hidden="true"></i></div>${favBtnHTML(o.key,'gl-star')}<div class="gl-more">${o.rate?eatRateMore(o):''}${o.sub&&o.desc?`<p class="gl-desc">${escHtml(o.desc)}</p>`:''}${bookPeekHTML(o.key)}${hoursHTML}${shopFact(o.name)?`<p class="gl-addr">${factAddrHTML(shopFact(o.name))}</p>`:''}<div class="gall-actions">${nwQueueBtn(o.key,o.kind==='eat')}${pickBtn}<a href="${escAttr(mapsLink(o.nav))}" target="_blank" rel="noopener">導航</a>${mapSpotBtn(o.key,o.name)}<button type="button" onclick="openSpotDetail('${q}')">詳情</button>${o.kind==='eat'?tabelogBtn(o.key,o.name):''}${resv}${planBtn}${edit}${catBtn}</div></div></article>`;
}
/* ---------- 照片：大圖＋縮圖列（點縮圖換大圖，可左右切換），管理按鈕在編輯模式 ---------- */
function photoViewerHTML(idx,spot){
  const list=spotPhotoList(idx,spot);
  if(!list.length)return `<div class="pm-empty edit-only"><img src="${ART.photo}" alt=""><span>還沒有照片，按下方「上傳照片」新增</span></div>`;
  const big=detailUrlFor(idx,spot),many=list.length>1;
  const cur=Math.max(0,list.findIndex(p=>p.url===big));
  return `<div class="pv"><div class="pv-main"><img class="detail-cover" src="${escAttr(big)}"${photoPosAttr(big)} alt="" loading="lazy" onclick="openAttachModal(this.src)" onerror="imageErrorFallback(this)">${many?`<button type="button" class="pv-nav prev" onclick="pvStep(event,this,-1)" aria-label="上一張">‹</button><button type="button" class="pv-nav next" onclick="pvStep(event,this,1)" aria-label="下一張">›</button><span class="pv-count">${cur+1} / ${list.length}</span>`:''}</div>${many?`<div class="pv-strip">${list.map(p=>`<button type="button" class="pv-th ${p.url===big?'on':''}" data-src="${escAttr(p.url)}" onclick="pvShow(event,this)"><img src="${escAttr(p.url)}"${photoPosAttr(p.url)} alt="" loading="lazy"></button>`).join('')}</div>`:''}</div>`;
}
function pvShow(e,btn){
  if(e)e.stopPropagation();
  const pv=btn.closest('.pv');if(!pv)return;
  const img=pv.querySelector('.detail-cover'),ths=[...pv.querySelectorAll('.pv-th')];
  img.src=btn.dataset.src;
  const pos=photoPosStore[btn.dataset.src];
  img.style.cssText=pos?`object-fit:${pos.fit==='contain'?'contain':'cover'};object-position:${Number(pos.x)||50}% ${Number(pos.y)||50}%;`:'';
  ths.forEach(b=>b.classList.toggle('on',b===btn));
  const c=pv.querySelector('.pv-count');if(c)c.textContent=`${ths.indexOf(btn)+1} / ${ths.length}`;
  try{btn.scrollIntoView({block:'nearest',inline:'center'});}catch(_e){}
}
function pvStep(e,el,d){
  e.stopPropagation();
  const pv=el.closest('.pv'),ths=[...pv.querySelectorAll('.pv-th')];
  let k=ths.findIndex(b=>b.classList.contains('on'));k=(k+d+ths.length)%ths.length;pvShow(null,ths[k]);
}

/* ---------- 每日「交通」：不再有交通摘要；可新增步驟、刪除、加文字與圖片 ---------- */
let transportCustomStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_transport_custom'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistTransportCustom(){safeSetItem('hokkaido_transport_custom',transportCustomStore);}
function customTransportHTML(dayIdx){
  const list=transportCustomStore[dayIdx]||[];
  if(!list.length)return '';
  return `<h4 class="tp-sub">我新增的交通</h4><div class="transport-steps">${list.map((r,i)=>`<div class="transport-step"><span class="transport-step-no">${i+1}</span><div class="transport-step-main"><div class="transport-points"><strong>${escHtml(r.from||'')}</strong><span>→</span><strong>${escHtml(r.to||'')}</strong></div><div class="transport-meta"><b>${escHtml(r.mode||'')}</b>${r.time?`<span>${escHtml(r.time)}</span>`:''}</div>${r.note?`<small>${escHtml(r.note)}</small>`:''}<div class="edit-only tp-step-actions"><button type="button" onclick="editCustomTransport(${dayIdx},'${r.id}')">修改</button><button type="button" onclick="deleteCustomTransport(${dayIdx},'${r.id}')">刪除</button></div>${transportSegmentExtrasHTML(dayIdx,'custom-'+r.id)}</div></div>`).join('')}</div>`;
}
function transportStepFields(r){return [{id:'from',label:'起點',value:r.from||''},{id:'to',label:'終點',value:r.to||''},{id:'mode',label:'交通方式／路線',value:r.mode||'',placeholder:'例：JR 函館本線快速、巴士、步行'},{id:'time',label:'預估時間',value:r.time||'',placeholder:'例：約 30 分鐘'},{id:'note',label:'備註',type:'textarea',rows:3,value:r.note||''}];}
function addTransportStep(dayIdx){
  const r={id:newItemId('ts'),from:'',to:'',mode:'',time:'',note:''};
  openFormModal({title:`新增交通（D${days[dayIdx].dayNum}）`,fields:transportStepFields(r),saveText:'新增',onSave:v=>{if(!v.from&&!v.to&&!v.mode){alert('請至少填寫起點、終點或交通方式');return false;}Object.assign(r,v);(transportCustomStore[dayIdx]=transportCustomStore[dayIdx]||[]).push(r);persistTransportCustom();renderDayContent();}});
}
function editCustomTransport(dayIdx,id){
  const r=(transportCustomStore[dayIdx]||[]).find(x=>x.id===id);if(!r)return;
  openFormModal({title:'修改交通',fields:transportStepFields(r),onSave:v=>{Object.assign(r,v);persistTransportCustom();renderDayContent();},onDelete:()=>deleteCustomTransport(dayIdx,id,true)});
}
function deleteCustomTransport(dayIdx,id,skip){
  if(!skip&&!confirm('確定刪除這個交通步驟？（5 秒內可復原）'))return;
  const arr=transportCustomStore[dayIdx]||[],i=arr.findIndex(x=>x.id===id);if(i<0)return;
  const removed=arr.splice(i,1)[0];if(!arr.length)delete transportCustomStore[dayIdx];
  persistTransportCustom();renderDayContent();
  offerUndo('已刪除交通步驟',()=>{(transportCustomStore[dayIdx]=transportCustomStore[dayIdx]||[]).splice(Math.min(i,(transportCustomStore[dayIdx]||[]).length),0,removed);persistTransportCustom();renderDayContent();});
}
/* hk11：每段交通直接「導航到目的地」；搭計程車的段落多一個「給司機看」大字卡 */
function tpDestination(dayIdx,toText,isLast){
  const raw=String(toText||'').trim();
  const core=raw.replace(/[（(][^）)]*[）)]/g,'').trim();
  if(/^(飯店|住宿|旅館|回飯店)$/.test(core)){
    /* 一天最後一段「回飯店」＝今晚住的；白天中途「回飯店」＝昨晚住的那間 */
    const tonight=dayStays(dayIdx)[0],lastNight=dayIdx>0?dayStays(dayIdx-1)[0]:null;
    const st=isLast?(tonight||lastNight):(lastNight||tonight);
    if(st)return {name:st.name,nav:st.nav};
  }
  if(!core)return null;
  const list=[...getNaturalList(dayIdx,'main'),...getNaturalList(dayIdx,'life'),...(dayIdx>0?getNaturalList(dayIdx-1,'life').filter(o=>o.spot.cat==='hotel'):[])].filter(o=>o.spot&&!o.spot.pool&&o.spot.cat!=='transport');
  const hit=list.find(o=>{const n=currentFieldValue(o.key,'name',o.spot.name)||o.spot.name;return n===core||n.includes(core)||core.includes(n);});
  if(hit){const n=currentFieldValue(hit.key,'name',hit.spot.name)||hit.spot.name;return {name:n,nav:currentFieldValue(hit.key,'mapQuery',null)||hit.spot.mapQuery||n};}
  return {name:core,nav:core};
}
function tpTravelMode(mode){
  const m=String(mode||'');
  if(/步行|🚶/.test(m))return 'walking';
  if(/計程車|自駕|開車|🚕|🚗|🚙/.test(m))return 'driving';
  return 'transit';
}
function tpDirLink(nav,travelmode){
  const v=navFix(nav);
  if(/^https?:\/\//i.test(v))return v;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(/^[-+]?\d/.test(v)?v:v+' Japan')}&travelmode=${travelmode}`;
}
function tpGoButtonsHTML(dayIdx,r,isLast){
  if(/✈️|航空|飛機/.test(String(r.mode||'')))return '';
  const dest=tpDestination(dayIdx,r.to,isLast);if(!dest)return '';
  const tm=tpTravelMode(r.mode);
  const taxi=/計程車|🚕/.test(String(r.mode||'')+' '+String(r.note||''));
  return `<div class="tp-go"><a href="${escAttr(tpDirLink(dest.nav,tm))}" target="_blank" rel="noopener">導航到 ${escHtml(dest.name)}</a>${taxi?`<button type="button" data-name="${escAttr(dest.name)}" data-nav="${escAttr(dest.nav)}" onclick="showDriverCard(this.dataset.name,this.dataset.nav)">給司機看</button>`:''}</div>`;
}
/* 給司機看的日文資料（日文名稱、在哪裡下車）。可在編輯模式修改，修改會同步給家人。
   地址只放有確認過的；不確定的就不寫，避免讓司機開錯地方。比對時名稱包含關鍵字即可。 */
const DRIVER_INFO=[
  ['水之謌',{ja:'しこつ湖鶴雅リゾートスパ 水の謌',drop:'ホテルの正面入口までお願いします。',dropZh:'到飯店正門口。'}],
  ['日航札幌',{ja:'JRタワーホテル日航札幌',drop:'札幌駅南口、ホテルの正面入口までお願いします。',dropZh:'到札幌站南口、飯店正門口。'}],
  ['湖の栖',{ja:'ザ レイクスイート 湖の栖（洞爺湖温泉）',drop:'ホテルの正面入口までお願いします。',dropZh:'到飯店正門口。'}],
  ['OMO5',{ja:'OMO5小樽 by 星野リゾート',drop:'ホテルの正面入口までお願いします。',dropZh:'到飯店正門口。'}],
  ['山鄉春',{drop:'宿の入口までお願いします。',dropZh:'到住宿入口。'}],
  ['新千歲',{ja:'新千歳空港',drop:'国際線ターミナルでお願いします。',dropZh:'到國際線航廈。'}],
  ['北海道廳',{ja:'北海道庁旧本庁舎（赤れんが庁舎）'}],
  ['莫埃來沼',{ja:'モエレ沼公園',drop:'ガラスのピラミッドの近くの駐車場でお願いします。',dropZh:'到玻璃金字塔附近的停車場。'}],
  ['二條市場',{ja:'札幌二条市場'}],
  ['場外市場',{ja:'札幌場外市場'}],
  ['三上商店',{ja:'マルサン三上商店（札幌場外市場）'}],
  ['花窗玻璃',{ja:'小樽芸術村 ステンドグラス美術館'}],
  ['鱗友朝市',{ja:'鱗友朝市（小樽）'}],
  ['南樽市場',{ja:'南樽市場（小樽市新富町12-1）'}],
  ['堺町',{ja:'小樽 堺町通り'}],
  ['圓山公園',{ja:'円山公園'}],
  ['北海道神宮',{ja:'北海道神宮'}],
  ['中島公園',{ja:'中島公園'}],
  ['藻岩山',{ja:'もいわ山ロープウェイ 山麓駅',drop:'もいわ山ロープウェイの山麓駅でお願いします。',dropZh:'到藻岩山纜車山麓站。'}],
  ['昭和新山',{ja:'昭和新山熊牧場',drop:'熊牧場の入口までお願いします。',dropZh:'到熊牧場入口。'}],
  ['住吉神社',{ja:'住吉神社（小樽市住ノ江）'}],
  ['諏訪神社',{ja:'札幌諏訪神社'}],
  ['志ん古',{ja:'雷除志ん古（小樽市若松1-5-13）'}],
  ['有珠山',{ja:'有珠山ロープウェイ 山麓駅'}],
  ['白色戀人',{ja:'白い恋人パーク',addr:'札幌市西区宮の沢2条2丁目11-36'}],
  ['洞爺湖溫泉',{ja:'洞爺湖温泉'}],
  ['札幌站',{ja:'JR札幌駅'}],
  ['南小樽',{ja:'JR南小樽駅'}],
  ['小樽站',{ja:'JR小樽駅'}],
  ['錢函站',{ja:'JR銭函駅'}],
  ['千歲站',{ja:'JR千歳駅'}]
];
const DRIVER_FIELDS=['ja','addr','drop','dropZh'];
function driverInfo(name){
  const hit=DRIVER_INFO.find(([k])=>String(name).includes(k));
  const base=hit?hit[1]:{};const key='drv:'+name,out={};
  DRIVER_FIELDS.forEach(f=>{const v=currentFieldValue(key,f,base[f]||null);if(v)out[f]=v;});
  return out;
}
function showDriverCard(name,nav){
  document.getElementById('driverCard')?.remove();
  const info=driverInfo(name);
  const el=document.createElement('div');el.id='driverCard';el.className='driver-card';
  el.innerHTML=`<div class="driver-card-inner">
    <p class="driver-ja">ここまでお願いします</p><p class="driver-zh">（請載我到這裡）</p>
    <div class="driver-name${String(info.ja||name).length>12?' long':''}">${escHtml(info.ja||name)}</div>${info.ja&&info.ja!==name?`<div class="driver-name-zh">${escHtml(name)}</div>`:''}
    ${info.addr?`<div class="driver-addr"><small>住所</small>${escHtml(info.addr)}</div>`:''}
    ${info.drop?`<div class="driver-drop"><small>降りる場所</small><b>${escHtml(info.drop)}</b>${info.dropZh?`<span>${escHtml(info.dropZh)}</span>`:''}</div>`:''}
    <a class="driver-map" href="${escAttr(mapsLink(nav))}" target="_blank" rel="noopener">打開地圖給司機看</a>
    <button type="button" class="driver-edit edit-only">修改日文名稱／下車地點</button>
    <button type="button" class="driver-close">關閉</button></div>`;
  el.querySelector('.driver-close').onclick=()=>el.remove();
  el.querySelector('.driver-edit').onclick=()=>{el.remove();editDriverInfo(name,nav);};
  el.addEventListener('click',e=>{if(e.target===el)el.remove();});
  document.body.appendChild(el);
}
function editDriverInfo(name,nav){
  const info=driverInfo(name),key='drv:'+name;
  openFormModal({title:'給司機看：'+name,fields:[
    {id:'ja',label:'日文名稱（司機看的大字）',value:info.ja||'',placeholder:'例：JRタワーホテル日航札幌'},
    {id:'addr',label:'日文地址（選填）',value:info.addr||''},
    {id:'drop',label:'在哪裡下車（日文，給司機看）',type:'textarea',rows:2,value:info.drop||'',placeholder:'例：正面入口までお願いします。'},
    {id:'dropZh',label:'在哪裡下車（中文，給自己看）',type:'textarea',rows:2,value:info.dropZh||''}],saveText:'儲存',
    onSave:v=>{DRIVER_FIELDS.forEach(f=>{fieldOverrideStore[fieldOverrideKey(key,f)]=v[f]||'';});persistFieldOverrides();showDriverCard(name,nav);}});
}
function transportAddBarHTML(dayIdx){
  return `<div class="tp-add edit-only"><button type="button" onclick="addTransportStep(${dayIdx})">＋ 新增交通步驟</button></div>${transportSegmentExtrasHTML(dayIdx,'panel')}`;
}

/* ---------- 新插圖用在合適的地方 ---------- */
const SURPRISE_ART={tip:ART.search,joke:ART.photo,care:ART.heart};
(function extendArt(){
  CRITTER_IMGS.push(ART.suitcase,ART.photo,ART.heart,ART.rain,ART.search,ART.car);
})();

/* 每日「天氣提示條」左側圖示：原本直接顯示系統 emoji（尤其船槳／茶杯等圖示很花俏、跟手繪插畫風格不搭），
   改成統一風格的線條小圖示，顏色跟其他圖示一致。 */
const DAY_ICON_PATHS={
  '\ud83c\udf41':'<path d="M12 2c.8 2 2 3.1 3.6 3.6-1 .9-1.6 1.9-1.8 3 1.7-.3 3-.1 4.2.7-1.4 1-2 2.2-2 3.7 1.7 0 3 .6 4 2-1.6.9-3.1.9-4.6.1.3 1.6 0 3-1 4.3-1-.9-1.6-1.9-1.8-3.1-.6 1.1-.5 2.3.1 3.7-1.7-.2-2.9-1-3.7-2.4-.4 1.4-1.3 2.3-2.8 2.8.2-1.6.9-2.8 2.1-3.7-1.6-.1-2.9.4-4 1.6-.4-1.7.1-3.1 1.4-4.3-1.6-.3-3.1.1-4.4 1.1.2-1.8 1.2-3 3-3.7-1-.9-2.3-1.2-3.9-.9 1-1.4 2.4-2.1 4.2-2C9.8 5.5 10.8 4 12 2z" fill="currentColor" stroke="none"/><path d="M12 11v9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  '\ud83c\udf42':'<path d="M12 2c.8 2 2 3.1 3.6 3.6-1 .9-1.6 1.9-1.8 3 1.7-.3 3-.1 4.2.7-1.4 1-2 2.2-2 3.7 1.7 0 3 .6 4 2-1.6.9-3.1.9-4.6.1.3 1.6 0 3-1 4.3-1-.9-1.6-1.9-1.8-3.1-.6 1.1-.5 2.3.1 3.7-1.7-.2-2.9-1-3.7-2.4-.4 1.4-1.3 2.3-2.8 2.8.2-1.6.9-2.8 2.1-3.7-1.6-.1-2.9.4-4 1.6-.4-1.7.1-3.1 1.4-4.3-1.6-.3-3.1.1-4.4 1.1.2-1.8 1.2-3 3-3.7-1-.9-2.3-1.2-3.9-.9 1-1.4 2.4-2.1 4.2-2C9.8 5.5 10.8 4 12 2z" fill="currentColor" stroke="none" opacity=".82"/><path d="M12 11v9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  '\ud83c\udf75':'<path d="M4 9h13v2a6.5 6.5 0 0 1-6.5 6.5H10A6 6 0 0 1 4 11.5V9z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M17 10h1.5a2.3 2.3 0 0 1 0 4.6H17" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 3.5c.6.8.6 1.4 0 2.2M11.3 3.5c.6.8.6 1.4 0 2.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M3.5 19.5h15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  '\ud83d\udea3':'<path d="M4.5 12.5h15l-2.3 4.3a2 2 0 0 1-1.8 1.1H8.6a2 2 0 0 1-1.8-1.1z" fill="currentColor" stroke="none"/><path d="M9.3 12.5V4M9.3 4l2.4 1.5M9.3 4 6.9 5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M3 19.3c1.6 1 3.2 1 4.8 0 1.6-1 3.2-1 4.8 0 1.6 1 3.2 1 4.8 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity=".55"/>',
  '\ud83c\udf0a':'<path d="M2 13.5c1.6 1.4 3.2 1.4 4.8 0 1.6-1.4 3.2-1.4 4.8 0 1.6-1.4 3.2-1.4 4.8 0 1.6-1.4 3.2-1.4 4.8 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M2 17.8c1.6 1.4 3.2 1.4 4.8 0 1.6-1.4 3.2-1.4 4.8 0 1.6-1.4 3.2-1.4 4.8 0 1.6-1.4 3.2-1.4 4.8 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" opacity=".5"/>',
  '\ud83d\ude97':'<path d="M4 16.5V13l1.6-4.2A2 2 0 0 1 7.5 7.5h9a2 2 0 0 1 1.9 1.3L20 13v3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 13h16" stroke="currentColor" stroke-width="1.6"/><circle cx="7.5" cy="16.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="16.5" cy="16.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  '\ud83c\udf09':'<path d="M3 17.5c4-9 14-9 18 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M3 17.5v-9M21 17.5v-9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M6.5 17.5v-6M12 17.5v-7.6M17.5 17.5v-6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  '\u2693':'<circle cx="12" cy="5.2" r="1.7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 7v13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M7 9.5h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M5 14c0 3.5 3 6 7 6s7-2.5 7-6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  '\u2708\ufe0f':'<path d="M12 2.5c.7 0 1.2.6 1.2 1.4v6l6.8 4v2l-6.8-2v3.8l2 1.6v1.5l-3.2-1-3.2 1v-1.5l2-1.6v-3.8l-6.8 2v-2l6.8-4v-6c0-.8.5-1.4 1.2-1.4z" fill="currentColor" stroke="none"/>'
};
function dayIconSVG(emoji){
  const d=DAY_ICON_PATHS[emoji];
  if(!d)return escHtml(emoji||'');
  return `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${d}</svg>`;
}

/* 每日交通提示條的圖示：改用你提供的主題插畫（依當天路線挑選），沒有對應插畫的日子維持線條小圖示。 */
const DAY_ICON_IMG=Object.fromEntries(Array.from({length:11},(_,i)=>[i,`images/day${String(i+1).padStart(2,'0')}.webp`]));
DAY_ICON_IMG[5]='images/day06-v2.webp';DAY_ICON_IMG[10]='images/day11-v2.webp'; /* hk85：2/9 白色戀人、2/14 莫埃來沼的新圖 */
/* hk85：行程頁最上面的大圖 */
const DAY_HERO_IMG=['airport','ice','doucho','fireworks','gondola','koibito','crab','cheesecake','market','shrine','moerenuma'].map(k=>SCENE[k]);
function dayIconHTML(dayIdx,emoji){
  const img=DAY_ICON_IMG[dayIdx];
  if(img)return `<img src="${img}" alt="" loading="lazy">`;
  return dayIconSVG(emoji);
}


/* =====================================================================
   hk11：移植自京丹雅行 v73–v76——評論多行編輯、吃逛自訂區域與排序、副景點（含照片）、景點改日期
   ===================================================================== */
function editBuiltInInfo(key){
  const fallback=window._spotCustomInfoOriginals[key]||null;
  const current=currentBuiltInInfo(key,fallback);
  openFormModal({title:'修改評論與資訊',fields:[{id:'t',label:'內容（可以換行、貼上長文字）',type:'textarea',rows:12,value:String(current==null?'':current).replace(/<br\s*\/?>/gi,'\n')}],saveText:'儲存',
    onSave:v=>{infoOverrideStore[key]=v.t.trim()||null;persistInfoOverrides();renderDayContent();reopenCard(key);},
    onDelete:()=>{deleteBuiltInInfo(key);}});
}
function editNote(key,noteIdx){
  if(!notesStore[key]||typeof notesStore[key][noteIdx]==='undefined')return;
  openFormModal({title:'修改評論與資訊',fields:[{id:'t',label:'內容（可以換行、貼上長文字；圖片是 [[圖:…]] 那一行，刪掉就移除圖片）',type:'textarea',rows:12,value:notesStore[key][noteIdx]}],saveText:'儲存',
    onSave:v=>{if(!v.t){alert('內容不能是空的；要刪掉請按「刪除」。');return false;}notesStore[key][noteIdx]=v.t;persistNotes();renderDayContent();reopenCard(key);},
    onDelete:()=>{deleteNote(key,noteIdx);}});
}

/* ---------- 吃·逛北海道：自訂區域 ---------- */
function addEatArea(){
  openFormModal({title:'新增區域',fields:[{id:'name',label:'區域名稱（例如：二條市場、薄野、小樽運河）',value:''}],saveText:'新增',
    onSave:v=>{
      if(!v.name){alert('請輸入區域名稱');return false;}
      if(allEatAreas().includes(v.name)){alert('已經有同名的區域了');return false;}
      eatAreaCustom.push(v.name);persistEatAreaCustom();
      if(v.origin){AREA_ORIGIN[v.name]=v.origin;const o=readAreaOrigins();o[v.name]=v.origin;try{localStorage.setItem('hokkaido_area_origin',JSON.stringify(o));}catch(e){}}
      safeRenderDayContent();
    }});
}
function readAreaOrigins(){try{return JSON.parse(localStorage.getItem('hokkaido_area_origin'))||{};}catch(e){return {};}}
Object.assign(AREA_ORIGIN,readAreaOrigins());
function renameEatArea(name){
  openFormModal({title:'區域改名',fields:[{id:'name',label:'新的區域名稱',value:name}],saveText:'儲存',
    onSave:v=>{
      if(!v.name){alert('請輸入名稱');return false;}
      if(v.name!==name&&allEatAreas().includes(v.name)){alert('已經有同名的區域了');return false;}
      eatAreaCustom=eatAreaCustom.map(x=>x===name?v.name:x);persistEatAreaCustom();
      if(eatAreaOrder.includes(name)){eatAreaOrder=eatAreaOrder.map(x=>x===name?v.name:x);persistEatAreaOrder();}
      Object.keys(eatAreaStore).forEach(k=>{if(eatAreaStore[k]===name)eatAreaStore[k]=v.name;});persistEatArea();
      eatShopStore.forEach(c=>{if(c.area===name)c.area=v.name;});persistEatShop();
      if(AREA_ORIGIN[name]){AREA_ORIGIN[v.name]=AREA_ORIGIN[name];delete AREA_ORIGIN[name];}
      safeRenderDayContent();
    }});
}
function deleteEatArea(name){
  if(!confirm(`刪除「${name}」這個區域？裡面的項目不會被刪掉，會移到「未分區」。`))return;
  eatAreaCustom=eatAreaCustom.filter(x=>x!==name);persistEatAreaCustom();
  safeRenderDayContent();
}

/* ---------- 副景點：在景點卡片展開後，可再新增掛在底下的小景點 ---------- */
let subSpotStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_sub_spots'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistSubSpots(){safeSetItem('hokkaido_sub_spots',subSpotStore);}
function subSpotsFor(key){return Array.isArray(subSpotStore[key])?subSpotStore[key]:[];}
function subSpotFields(r){return [
  {id:'name',label:'副景點名稱（必填）',value:r.name||'',placeholder:'例：六花亭 神宮茶屋'},
  {id:'dur',label:'建議停留時間（選填）',value:r.dur||'',placeholder:'例：約 40 分鐘'},
  {id:'note',label:'介紹／備註（選填，可換行）',type:'textarea',rows:6,value:r.note||'',placeholder:'例：境內茶屋可以吃剛烤好的判官餅，冬天限定。'},
  {id:'nav',label:'導航位置（選填：Google 地圖網址、地址或座標；留空＝用名稱搜尋）',value:r.nav||''},
  {id:'files',label:(r.imgs&&r.imgs.length?`照片（目前 ${r.imgs.length} 張；選擇的照片會再加上去，可一次選多張）`:'照片（選填，可一次選多張）'),type:'files'}];}
async function uploadSubSpotFiles(files){
  const urls=[];
  for(const f of files||[]){try{urls.push(await uploadMediaFile(f,'sub-spots'));}catch(err){reportUploadError(err);break;}}
  return urls;
}
function subSpotImgsHTML(key,r){
  const imgs=Array.isArray(r.imgs)?r.imgs:[];
  const q=jsQuote(key);
  const th=imgs.map((u,i)=>`<div class="sub2-ph"><img src="${escAttr(u)}" data-src="${escAttr(u)}" alt="" loading="lazy" onclick="event.stopPropagation();openAttachModal(this.dataset.src)"><button type="button" class="edit-only" aria-label="移除這張照片" onclick="event.stopPropagation();removeSubSpotImg('${q}','${r.id}',${i})">✕</button></div>`).join('');
  const add=`<label class="sub2-ph-add edit-only" onclick="event.stopPropagation()">＋ 照片<input type="file" accept="image/*" multiple hidden onchange="addSubSpotImgs(event,'${q}','${r.id}')"></label>`;
  return `<div class="sub2-phs${imgs.length?'':' no-img'}">${th}${add}</div>`;
}
async function addSubSpotImgs(e,key,id){
  const files=[...(e.target.files||[])];e.target.value='';if(!files.length)return;
  updateSyncStatus(null,'saving');
  const urls=await uploadSubSpotFiles(files);if(!urls.length)return;
  const r=subSpotsFor(key).find(x=>x.id===id);if(!r)return;
  r.imgs=[...(Array.isArray(r.imgs)?r.imgs:[]),...urls];persistSubSpots();afterSubSpotChange(key);
}
function removeSubSpotImg(key,id,i){
  const r=subSpotsFor(key).find(x=>x.id===id);if(!r||!Array.isArray(r.imgs))return;
  if(!confirm('移除這張照片？（5 秒內可復原）'))return;
  const removed=r.imgs.splice(i,1)[0];persistSubSpots();afterSubSpotChange(key);
  offerUndo('已移除照片',()=>{const t=subSpotsFor(key).find(x=>x.id===id);if(!t)return;t.imgs=Array.isArray(t.imgs)?t.imgs:[];t.imgs.splice(Math.min(i,t.imgs.length),0,removed);persistSubSpots();afterSubSpotChange(key);});
}
function subSpotsHTML(idx){
  const list=subSpotsFor(idx);
  const q=jsQuote(idx);
  const items=list.map(r=>`<div class="sub2"><div class="sub2-main"><b>${escHtml(r.name)}</b>${r.dur?`<span class="sub2-dur">${escHtml(r.dur)}</span>`:''}${r.note?`<p>${escHtml(r.note)}</p>`:''}${subSpotImgsHTML(idx,r)}</div><div class="sub2-acts"><a class="sub2-nav" href="${escAttr(mapsLink(r.nav||r.name))}" target="_blank" rel="noopener" onclick="event.stopPropagation()">導航</a><span class="edit-only sub2-edit"><button type="button" onclick="event.stopPropagation();editSubSpot('${q}','${r.id}')">編輯</button><button type="button" class="del" onclick="event.stopPropagation();deleteSubSpot('${q}','${r.id}')">刪除</button></span></div></div>`).join('');
  const shops=Object.keys(SUB_OF).filter(k=>SUB_OF[k]===idx),fixed=shops.length?`<div class="gall-grid sub-shops">${collectEatShop('eat',true).filter(o=>shops.includes(o.key)).map(o=>gallCardHTML({...o,kind:'eat',sub:true})).join('')}</div>`:'';
  if(!items&&!fixed)return `<div class="subspots edit-only" onclick="event.stopPropagation()"><button type="button" class="subspots-add" onclick="event.stopPropagation();addSubSpot('${q}')">＋ 新增副景點</button></div>`;
  return `<div class="subspots" onclick="event.stopPropagation()"><div class="subspots-head"><b>副景點</b><em>${list.length+shops.length}</em></div>${fixed}${items}<button type="button" class="subspots-add edit-only" onclick="event.stopPropagation();addSubSpot('${q}')">＋ 新增副景點</button></div>`;
}
function afterSubSpotChange(key){renderDayContent();reopenCard(key);if(document.getElementById('spotDetailSheet'))renderSpotDetail(false);}
function addSubSpot(key){
  const parent=(spotByKey(key)||{}).name||'';
  openFormModal({title:'新增副景點'+(parent?'：'+parent:''),fields:subSpotFields({}),saveText:'新增',
    onSave:v=>{
      if(!v.name){alert('請輸入副景點名稱');return false;}
      return (async()=>{
        const imgs=v.files&&v.files.length?await uploadSubSpotFiles(v.files):[];
        (subSpotStore[key]=subSpotStore[key]||[]).push({id:newItemId('ss'),name:v.name,dur:v.dur,note:v.note,nav:v.nav,imgs});
        persistSubSpots();afterSubSpotChange(key);
      })();
    }});
}
function editSubSpot(key,id){
  const r=subSpotsFor(key).find(x=>x.id===id);if(!r)return;
  openFormModal({title:'編輯副景點',fields:subSpotFields(r),saveText:'儲存',
    onSave:v=>{if(!v.name){alert('名稱不能是空的');return false;}
      return (async()=>{
        const add=v.files&&v.files.length?await uploadSubSpotFiles(v.files):[];
        const cur=subSpotsFor(key).find(x=>x.id===id)||r;
        Object.assign(cur,{name:v.name,dur:v.dur,note:v.note,nav:v.nav,imgs:[...(Array.isArray(cur.imgs)?cur.imgs:[]),...add]});persistSubSpots();afterSubSpotChange(key);
      })();},
    onDelete:()=>deleteSubSpot(key,id,true)});
}
function deleteSubSpot(key,id,skipConfirm){
  const arr=subSpotsFor(key),i=arr.findIndex(x=>x.id===id);if(i<0)return;
  if(!skipConfirm&&!confirm(`刪除副景點「${arr[i].name}」？（5 秒內可復原）`))return;
  const removed=arr.splice(i,1)[0];if(!arr.length)delete subSpotStore[key];
  persistSubSpots();afterSubSpotChange(key);
  offerUndo('已刪除副景點',()=>{(subSpotStore[key]=subSpotStore[key]||[]).splice(Math.min(i,(subSpotStore[key]||[]).length),0,removed);persistSubSpots();afterSubSpotChange(key);});
}

/* ---------- 景點改日期 ---------- */
var spotDayStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_spot_day'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistSpotDay(){safeSetItem('hokkaido_spot_day',spotDayStore);}
/* hk84：莫埃來沼改到 2/14、白色戀人公園改到 2/9（卡片編號不變，照片、筆記、評論都跟著走） */
const SPOT_DAY_DEFAULT={'d5-m0':10,'d10-m0':5,[NIJO_KEY]:6,'d7-m0':8};   /* d7-m0 志ん古：主要排在 2/12，2/11 也看得到 */
function naturalDayOf(key){if(Object.prototype.hasOwnProperty.call(SPOT_DAY_DEFAULT,key))return SPOT_DAY_DEFAULT[key];const m=String(key).match(/^d(\d+)-[msc]\d+$/);return m&&days[Number(m[1])]?Number(m[1]):null;}
function spotDayOf(key){
  const v=(spotDayStore||{})[key];
  if(typeof v==='number'&&days[v])return v;
  return naturalDayOf(key);
}
function isSpotMoved(key){const n=naturalDayOf(key),e=spotDayOf(key);return n!=null&&e!==n;}
/* 所有「放在 dayIdx 這天」的內建與自訂景點（含從別天移過來的） */
function spotsShownOnDay(dayIdx){
  const fixed=[],custom=[];
  days.forEach((d,di)=>{
    d.spots.forEach((s,i)=>{const key=`d${di}-m${i}`;if(s.removed)return;const sd=spotDayOf(key);
      /* hk68：alsoDays＝同一張卡片也出現在別天（例如冰濤祭 2/4 晚＋2/5 上午），資料、照片、評論共用；被改日期的就只放新日期 */
      if(sd===dayIdx||(sd===naturalDayOf(key)&&Array.isArray(s.alsoDays)&&s.alsoDays.includes(dayIdx)))fixed.push({spot:s,key,fixedMeta:{dayIdx}});});
    (d.moreSpots||[]).forEach((s,i)=>{const raw=`d${di}-s${i}`;if(spotGone(s)||spotDayOf(raw)!==dayIdx)return;const key=moreKey(di,i);if(s.pool&&eatAreaStore[key]==='none')return;/* hk148：口袋名單移出後不要掉回當天 */if(fixed.some(o=>o.key===key))return;fixed.push({spot:spotByKey(key)||s,key,rawKey:raw,fixedMeta:{dayIdx}});});
    getCustomSpots(di).forEach((s,i)=>{const key=`d${di}-c${i}`;if(!s.deleted&&spotDayOf(key)===dayIdx)custom.push({spot:s,key,customMeta:{dayIdx:di,i}});});
  });
  return {fixed,custom};
}
function openSpotDayModal(key){
  const spot=spotByKey(key);if(!spot)return;
  const cur=spotDayOf(key),nat=naturalDayOf(key);
  const name=currentFieldValue(key,'name',spot.name)||spot.name;
  openFormModal({title:'改日期：'+name,fields:[{id:'day',label:'要放在哪一天？（筆記、照片、評論都會一起搬過去）',type:'select',value:String(cur),options:days.map((d,i)=>({value:String(i),label:`D${d.dayNum}・${d.date}（週${d.weekday}）${d.title}${i===nat?'　← 原本':''}`}))}],saveText:'搬過去',
    onSave:v=>{
      const to=Number(v.day);if(!days[to]||to===cur)return;
      const prev=Object.prototype.hasOwnProperty.call(spotDayStore,key)?spotDayStore[key]:undefined;
      if(to===nat)delete spotDayStore[key];else spotDayStore[key]=to;
      persistSpotDay();
      if(hiddenFixedSpotsStore[to]&&hiddenFixedSpotsStore[to].includes(key)){hiddenFixedSpotsStore[to]=hiddenFixedSpotsStore[to].filter(k=>k!==key);persistHiddenFixedSpots();}
      renderDayChips();renderDayContent();updateSpotCount&&updateSpotCount();
      offerUndo(`已把「${name}」搬到 D${days[to].dayNum}・${days[to].date}`,()=>{if(prev===undefined)delete spotDayStore[key];else spotDayStore[key]=prev;persistSpotDay();renderDayChips();renderDayContent();});
    }});
}

/* ============ hk19（移植京丹雅行 v85）：出發前待辦（全家共用，誰勾的會顯示名字） ============ */
const TODO_SEED=[
  {id:'todo-vjw',text:'每個人填好 Visit Japan Web（入境與海關資料），截圖 QR Code',due:'2027-01-28'},
  {id:'todo-insurance',text:'保旅遊平安險＋旅遊不便險（大雪航班延誤、行李延誤）',due:'2027-01-21'},
  {id:'todo-gear',text:'雪地裝備：防滑雪靴或冰爪、發熱衣、手套、毛帽、圍巾、暖暖包',due:'2027-01-21'},
  {id:'todo-mizu',text:'預約水之謌免費接駁（0123-25-2212，3 天前 19:00 截止）：2/4 新千歲機場 16:30 → 飯店、2/6 飯店 → JR 千歲站',due:'2027-01-21'},
  {id:'todo-toya-late',text:'問湖の栖：2/9 11:00 退房後，大行李能不能寄在櫃台到 12:10 左右',due:'2027-01-21'},
  {id:'todo-shiroi',text:'白色戀人公園網路預約 2/9 16:00 左右入場（付費區 16:30 最後入場；官網 shiroikoibitopark.jp）。如果已經訂了 2/14，要改日期',due:'2027-02-01'},
  {id:'todo-toya-back',text:'預約 2/9 道南巴士 札幌洞爺湖線：東町 12:40 上車 → 15:30 札幌站前。1/9 起可訂；電話 0142-75-2351（9:00–17:00）或道南巴士網站，也可請湖の栖櫃台協助',due:'2027-01-21'},
  {id:'todo-toya',text:'打 0142-82-4121 預約湖の栖接駁車：2/7 札幌 13:00 出發（12:45 大通西 1 丁目カナモトホール集合）；2/9 回程接駁已經沒有，改搭道南巴士',due:'2027-01-21'},
  {id:'todo-shun',text:'山鄉春 Villa：約好 2/10 錢函站接駁、2/11 送到錢函站的時間',due:'2027-01-21'},
  {id:'todo-hokuto',text:'如果 2/7 改搭 JR 特急北斗：先劃位',due:'2027-01-28'},
  {id:'todo-dinner',text:'晚餐訂位：吃·北海道裡標「預約」的店',due:'2027-01-21'},
  {id:'todo-festival',text:'看官網確認小樽雪あかりの路的點燈時間（日期已公布：2/6–2/13，我們 2/11、2/12 看得到）',due:'2027-01-28'},
  {id:'todo-usuzan',text:'2/8 整天在洞爺湖泡湯：先問湖の栖 大浴場幾點打掃、中間幾點不能泡',due:'2027-01-28'},
  {id:'todo-ice-premium',text:'問水之謌怎麼買冰濤祭「旅泊者限定券」（Premium Time Ticket）：2/4 晚 20:15–21:15＋2/5 上午 10:00–12:00，每人 ¥1,500 含入場（只在平日）',due:'2027-01-21'},
  {id:'todo-ice',text:'確認洞爺湖溫泉冬季花火 2027 日期（活動網站寫 2/3–2/12，觀光協會 0142-75-2446）；冰濤祭已確定 16:30–20:00 點燈',due:'2027-01-21'},
  {id:'todo-ic',text:'準備 Kitaca／Suica（手機或實體卡），先儲值',due:'2027-01-28'},
  {id:'todo-sim',text:'買網卡／eSIM，或開通漫遊',due:'2027-01-28'},
  {id:'todo-yen',text:'換日幣（小額現金：市場、巴士、小店）',due:'2027-01-28'},
  {id:'todo-taxi',text:'手機下載 GO 叫車 App，綁好信用卡（雪天叫車方便）',due:'2027-01-28'},
  {id:'todo-hotel',text:'確認每間飯店的入住時間、行李寄放與早晚餐',due:'2027-01-28'},
  {id:'todo-check-snow',text:'出發前一週看雪況與 JR 運行，決定 2/7 走接駁還是 JR',due:'2027-01-31'},
  {id:'todo-login',text:'每位家人都用自己的手機登入這個網站一次，並在 ⚙️ 下載離線圖片',due:'2027-02-01'},
  {id:'todo-flight',text:'CI130 線上報到（2/4 08:35 桃園出發）',due:'2027-02-03'}
].map(t=>({...t,done:false,note:''}));
let todoData=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_todos'));return Array.isArray(v)?normalizeStructuredList('hokkaido_todos',v):structuredClone(TODO_SEED);}catch(e){return structuredClone(TODO_SEED);}})();
function persistTodos(){safeSetItem('hokkaido_todos',todoData);}
/* hk46：回程只留兩個方案，舊文字一併更新 */
(function(){try{const x=todoData.find(x=>x&&x.id==='todo-toya-back');if(x&&/直達巴士/.test(x.text||'')){x.text=TODO_SEED.find(s=>s.id==='todo-toya-back').text;if(localStorage.getItem('hokkaido_todos'))persistTodos();}}catch(e){}})();
/* hk55：行程健檢後更新待辦文字、補「白色戀人公園預約」（沒勾完成的才改；只做一次） */
(function(){try{if(localStorage.getItem('hokkaido_todo_mig_hk55'))return;localStorage.setItem('hokkaido_todo_mig_hk55','1');let ch=false;
  [['todo-mizu',/確認 2\/4 新千歲機場 16:30/],['todo-ice',/確認支笏湖冰濤祭點燈時間/]].forEach(([id,re])=>{const x=todoData.find(x=>x&&x.id===id);const seed=TODO_SEED.find(s=>s.id===id);if(x&&seed&&!x.done&&re.test(x.text||'')){x.text=seed.text;ch=true;}});
  if(!todoData.some(x=>x&&x.id==='todo-shiroi')){todoData.push(structuredClone(TODO_SEED.find(s=>s.id==='todo-shiroi')));ch=true;}
  if(ch&&localStorage.getItem('hokkaido_todos'))persistTodos();}catch(e){}})();
/* hk68：冰濤祭旅泊者限定券待辦 */
(function(){try{if(localStorage.getItem('hokkaido_todo_mig_hk68'))return;localStorage.setItem('hokkaido_todo_mig_hk68','1');if(!todoData.some(x=>x&&x.id==='todo-ice-premium')){todoData.push(structuredClone(TODO_SEED.find(s=>s.id==='todo-ice-premium')));if(localStorage.getItem('hokkaido_todos'))persistTodos();}}catch(e){}})();
/* hk64：湖の栖 11:00 退房（使用者確認），待辦只留寄行李 */
(function(){try{const x=todoData.find(x=>x&&x.id==='todo-toya-late');const seed=TODO_SEED.find(s=>s.id==='todo-toya-late');if(x&&seed&&!x.done&&/退房時間幾點/.test(x.text||'')){x.text=seed.text;if(localStorage.getItem('hokkaido_todos'))persistTodos();}}catch(e){}})();
/* hk63：2/9 在飯店待到退房時間，13:01 在サイロ展望台上車 */
(function(){try{let ch=false;[['todo-toya-back',/東町（湖の栖旁）12:40 → 15:30/],['todo-toya-late',/能不能延到 12:00 退房/]].forEach(([id,re])=>{const x=todoData.find(x=>x&&x.id===id);const seed=TODO_SEED.find(s=>s.id===id);if(x&&seed&&!x.done&&re.test(x.text||'')){x.text=seed.text;ch=true;}});if(ch&&localStorage.getItem('hokkaido_todos'))persistTodos();}catch(e){}})();
/* hk62：2/9 不提早退房 → 加「延後退房」待辦 */
(function(){try{if(localStorage.getItem('hokkaido_todo_mig_hk62'))return;localStorage.setItem('hokkaido_todo_mig_hk62','1');if(!todoData.some(x=>x&&x.id==='todo-toya-late')){todoData.push(structuredClone(TODO_SEED.find(s=>s.id==='todo-toya-late')));if(localStorage.getItem('hokkaido_todos'))persistTodos();}}catch(e){}})();
/* hk60：道南巴士官方時刻表核對：湖の栖最近的站是東町 12:40，15:30 到札幌站前 */
(function(){try{const x=todoData.find(x=>x&&x.id==='todo-toya-back');const seed=TODO_SEED.find(s=>s.id==='todo-toya-back');if(x&&seed&&/洞爺湖溫泉 13:00/.test(x.text||'')){x.text=seed.text;if(localStorage.getItem('hokkaido_todos'))persistTodos();}}catch(e){}})();
/* hk59：2/9 改搭道南巴士、上午留在洞爺湖；莫埃來沼公園從當天隱藏（資料、照片、筆記都保留，可在當天「還原隱藏項目」找回） */
(function(){try{if(localStorage.getItem('hokkaido_mig_hk59'))return;localStorage.setItem('hokkaido_mig_hk59','1');let ch=false;
  ['todo-toya-back','todo-toya'].forEach(id=>{const x=todoData.find(x=>x&&x.id===id);const seed=TODO_SEED.find(s=>s.id===id);if(x&&seed&&/北斗 3 號|改搭 JR/.test(x.text||'')){x.text=seed.text;if(id==='todo-toya-back')x.done=false;ch=true;}});
  if(ch&&localStorage.getItem('hokkaido_todos'))persistTodos();}catch(e){}})();
/* hk57：2/9 回程飯店接駁沒有了，改 JR；待辦文字更新，已勾的「預約接駁」改回未完成 */
(function(){try{if(localStorage.getItem('hokkaido_todo_mig_hk57'))return;localStorage.setItem('hokkaido_todo_mig_hk57','1');let ch=false;
  ['todo-toya-back','todo-toya'].forEach(id=>{const x=todoData.find(x=>x&&x.id===id);const seed=TODO_SEED.find(s=>s.id===id);if(x&&seed&&/9:45/.test(x.text||'')){x.text=seed.text;if(id==='todo-toya-back')x.done=false;ch=true;}});
  if(ch&&localStorage.getItem('hokkaido_todos'))persistTodos();}catch(e){}})();
/* hk53：2/9 回程確定搭接駁，待辦文字一起更新（沒勾完成的才改） */
(function(){try{let ch=false;['todo-toya-back','todo-toya'].forEach(id=>{const x=todoData.find(x=>x&&x.id===id);const seed=TODO_SEED.find(s=>s.id===id);if(x&&seed&&!x.done&&/決定 2\/9|如果選 A/.test(x.text||'')){x.text=seed.text;ch=true;}});if(ch&&localStorage.getItem('hokkaido_todos'))persistTodos();}catch(e){}})();
/* hk50：接駁車待辦換成查到的時間與電話 */
(function(){try{const x=todoData.find(x=>x&&x.id==='todo-toya');if(x&&!x.done&&/要不要預約、上車地點與時間/.test(x.text||'')){x.text=TODO_SEED.find(s=>s.id==='todo-toya').text;if(localStorage.getItem('hokkaido_todos'))persistTodos();}}catch(e){}})();
/* hk49：補「確認有珠山纜車」、更新雪祭待辦文字（只做一次） */
(function(){try{if(localStorage.getItem('hokkaido_todo_mig_hk49'))return;localStorage.setItem('hokkaido_todo_mig_hk49','1');let ch=false;
  if(!todoData.some(x=>x&&x.id==='todo-usuzan')){const t=TODO_SEED.find(s=>s.id==='todo-usuzan');if(t){todoData.push(structuredClone(t));ch=true;}}
  const f=todoData.find(x=>x&&x.id==='todo-festival');if(f&&!f.done&&/札幌雪祭、小樽/.test(f.text||'')){f.text=TODO_SEED.find(s=>s.id==='todo-festival').text;ch=true;}
  if(ch&&localStorage.getItem('hokkaido_todos'))persistTodos();}catch(e){}})();
/* hk45：已經存過待辦的裝置補上新項目（只補一次，刪掉的不會再出現） */
(function(){try{if(localStorage.getItem('hokkaido_todo_mig_hk45'))return;localStorage.setItem('hokkaido_todo_mig_hk45','1');
  if(!todoData.some(x=>x&&x.id==='todo-toya-back')){todoData.push({id:'todo-toya-back',text:TODO_SEED.find(s=>s.id==='todo-toya-back').text,due:'2027-01-21'});if(localStorage.getItem('hokkaido_todos'))persistTodos();}}catch(e){}})();
/* hk91：纜車確定停駛 */
(function(){try{const x=todoData.find(x=>x&&x.id==='todo-usuzan'),seed=TODO_SEED.find(t=>t.id==='todo-usuzan');if(x&&!x.done&&["打電話確認 2/8 有珠山纜車有沒有開（0142-75-2401）：有消息說 2027/1/12–3/7 整備停駛。沒開就到 2/8 時間表選「B 纜車停駛」", "打電話確認 2/8 有珠山纜車有沒有開（0142-75-2401）：有消息說 2027/1/12–3/7 整備停駛"].includes(x.text)){x.text=seed.text;x.due=seed.due;if(localStorage.getItem('hokkaido_todos'))persistTodos();}}catch(e){}})();
/* hk75：雪燈之路日期已公布、纜車停駛有備案：沒勾完成、也沒改過文字的才更新 */
(function(){try{let ch=false;[['todo-festival','查 2027 小樽雪あかりの路的日期（札幌雪祭已確定 2/4–2/11）'],['todo-usuzan','打電話確認 2/8 有珠山纜車有沒有開（0142-75-2401）：有消息說 2027/1/12–3/7 整備停駛']].forEach(([id,old])=>{const x=todoData.find(x=>x&&x.id===id),seed=TODO_SEED.find(s=>s.id===id);if(x&&seed&&!x.done&&x.text===old){x.text=seed.text;if(id==='todo-festival'&&x.due==='2027-01-15')x.due=seed.due;ch=true;}});if(ch&&localStorage.getItem('hokkaido_todos'))persistTodos();}catch(e){}})();
function todoWho(){
  try{const e=(familyAuthSession&&familyAuthSession.email)||(readAuthSession()&&readAuthSession().email)||'';return e?e.split('@')[0]:'';}catch(e){return '';}
}
function todoDaysLeft(due){
  if(!due)return null;const m=String(due).match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return null;
  const d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]));const t=new Date();t.setHours(0,0,0,0);
  return Math.round((d-t)/86400000);
}
function todoDueHTML(due,done){
  const n=todoDaysLeft(due);if(n==null)return '';
  const m=due.slice(5).replace('-','/').replace(/^0/,'');
  if(done)return `<span class="td-due">${m}</span>`;
  const cls=n<0?'late':n<=3?'soon':'';
  const txt=n<0?`${m}・已過 ${-n} 天`:n===0?`${m}・今天`:`${m}・還有 ${n} 天`;
  return `<span class="td-due ${cls}">${txt}</span>`;
}
function todoSorted(){
  const key=t=>t.due||'9999-99-99';
  return todoData.map((t,i)=>({t,i})).sort((a,b)=>(a.t.done-b.t.done)||key(a.t).localeCompare(key(b.t))||(a.i-b.i));
}
function renderTodos(){
  const wrap=document.getElementById('todoListWrap');
  const left=todoData.filter(t=>!t.done).length,total=todoData.length;
  if(wrap){
    const rows=todoSorted();
    const row=({t})=>`<div class="td-item${t.done?' done':''}"><label class="td-check"><input type="checkbox" ${t.done?'checked':''} onchange="toggleTodo('${jsQuote(t.id)}',this.checked)"><span class="td-box" aria-hidden="true"></span></label><div class="td-main"><div class="td-text">${escHtml(t.text)}</div>${t.note?`<div class="td-note">${brText(t.note)}</div>`:''}<div class="td-meta">${todoDueHTML(t.due,t.done)}${t.done&&t.doneBy?`<span class="td-by">✓ ${escHtml(t.doneBy)} 完成</span>`:''}</div></div><div class="td-acts edit-only"><button type="button" onclick="editTodo('${jsQuote(t.id)}')">修改</button><button type="button" class="del" onclick="deleteTodo('${jsQuote(t.id)}')">刪除</button></div></div>`;
    const undone=rows.filter(x=>!x.t.done),done=rows.filter(x=>x.t.done);
    wrap.innerHTML=`<div class="td-progress"><div class="td-bar"><i style="width:${total?Math.round((total-left)/total*100):0}%"></i></div><b>${left?`還有 ${left} 項`:'全部完成 🎉'}</b><small>已完成 ${total-left} / ${total}</small></div>
      <div class="td-list">${undone.map(row).join('')||'<div class="empty compact">都完成了！</div>'}</div>
      ${done.length?`<details class="td-done"><summary>已完成（${done.length}）</summary>${done.map(row).join('')}</details>`:''}
      <button type="button" class="td-add" onclick="addTodo()">＋ 新增待辦</button>`;
  }
  /* 收合時標題下仍顯示進度 */
  const sec=document.getElementById('todoSection');
  if(sec&&!sec.dataset.init){sec.dataset.init='1';let o=null;try{o=localStorage.getItem('hokkaido_todo_open');}catch(e){}sec.open=o==='1';}
  const sum=document.getElementById('todoSumLine');
  if(sum){const soon=todoData.filter(t=>!t.done&&(n=>n!=null&&n<=3)(todoDaysLeft(t.due))).length;sum.textContent=left?`還有 ${left} 項／共 ${total} 項${soon?`・${soon} 項快到期`:''}`:`全部完成 🎉（${total} 項）`;sum.classList.toggle('alert',!!soon);}
  renderTodoBanner();
}
function toggleTodo(id,checked){
  const t=todoData.find(x=>x.id===id);if(!t)return;
  t.done=!!checked;if(checked){t.doneBy=todoWho();t.doneAt=new Date().toISOString();}else{delete t.doneBy;delete t.doneAt;}
  persistTodos();renderTodos();
}
function todoFields(t){return [
  {id:'text',label:'要做什麼',type:'textarea',rows:2,value:t.text||'',placeholder:'例：預約洞爺湖飯店接駁'},
  {id:'due',label:'最晚哪天前完成（選填）',type:'date',value:t.due||''},
  {id:'note',label:'備註（選填：預約編號、網址、誰負責…）',type:'textarea',rows:3,value:t.note||''}];}
function addTodo(){
  openFormModal({title:'新增出發前待辦',fields:todoFields({}),saveText:'新增',onSave:v=>{
    if(!v.text){alert('請輸入要做什麼');return false;}
    todoData.push({id:newItemId('todo'),text:v.text,due:v.due,note:v.note,done:false});persistTodos();renderTodos();}});
}
function editTodo(id){
  const t=todoData.find(x=>x.id===id);if(!t)return;
  openFormModal({title:'修改待辦',fields:todoFields(t),saveText:'儲存',onSave:v=>{
    if(!v.text){alert('內容不能是空的');return false;}
    Object.assign(t,{text:v.text,due:v.due,note:v.note});persistTodos();renderTodos();},onDelete:()=>deleteTodo(id,true)});
}
function deleteTodo(id,skipConfirm){
  const i=todoData.findIndex(x=>x.id===id);if(i<0)return;
  if(!skipConfirm&&!confirm(`刪除待辦「${todoData[i].text}」？（8 秒內可復原）`))return;
  const removed=todoData.splice(i,1)[0];persistTodos();renderTodos();
  offerUndo('已刪除待辦',()=>{todoData.splice(Math.min(i,todoData.length),0,removed);persistTodos();renderTodos();});
}
/* 行程頁頂端：出發前才顯示「出發前待辦還有幾項」，點了直接跳到清單 */
function renderTodoBanner(){
  const host=document.getElementById('view-itinerary');if(!host)return;
  let el=document.getElementById('todoBanner');
  const left=todoData.filter(t=>!t.done);
  const beforeTrip=new Date()<new Date(2027,1,4);
  if(!beforeTrip||!left.length){el?.remove();return;}
  const late=left.filter(t=>{const n=todoDaysLeft(t.due);return n!=null&&n<=3;}).length;
  if(!el){el=document.createElement('button');el.type='button';el.id='todoBanner';el.className='todo-banner';el.onclick=goToTodos;host.prepend(el);}
  el.innerHTML=`<span class="tb-ic">✅</span><span class="tb-txt"><b>出發前待辦還有 ${left.length} 項</b>${late?`<small>${late} 項快到期或已過期</small>`:'<small>點這裡查看、勾選</small>'}</span><em>›</em>`;
}
function goToTodos(){const sec=document.getElementById('todoSection');if(sec)sec.open=true;setTab('guide');setTimeout(()=>document.getElementById('todoSection')?.scrollIntoView({behavior:'smooth',block:'start'}),80);}

/* v99：自己按的按鈕一定立即重畫（不走背景同步的「正在打字」保護） */
function userRender(){const go=()=>{if(document.getElementById('formModal'))return void setTimeout(go,60);window._dayRemoteRenderPending=false;renderDayContent();};go();}
/* ============ hk34（移植京丹雅行 v92–v99）：今日時間表（每天一張，點一行就能改，同步給家人） ============ */
const DAY_TIMELINE=[
`08:35 桃園起飛｜中華航空 CI130
13:20 抵達新千歲機場｜入境、領行李
14:30 新千歲機場逛逛｜國內線美食街、甜點、伴手禮
16:30 前往支笏湖｜水之謌免費接駁約 50 分（3 天前 19:00 前要預約）
17:30 入住支笏湖 水之謌｜泡湯
18:30 旅館晚餐
20:05 走到冰濤祭會場｜水之謌就在旁邊；全身防寒、防滑鞋
20:15 冰濤祭 旅泊者限定夜間場｜20:15–21:15（一般閉場後才開放，人少）；每人 ¥1,500 含入場，票留著明天上午再用
21:15 回旅館泡湯暖身`,
`08:00 旅館早餐、晨間泡湯
10:00 冰濤祭白天重遊｜10:00–12:00 憑昨晚同一張旅泊者限定券再入場，看白天的「支笏湖藍」
12:00 溫泉街午餐｜熱食暖身
13:30 支笏湖溫泉街散步、遊客中心
15:00 回旅館休息、泡湯
19:00 旅館晚餐｜想再看一次點燈：一般場 16:30–20:00，要另買門票（平日 ¥1,000）`,
`08:00 早餐、泡湯
10:00 水之謌退房｜行李先寄櫃台，溫泉街喝杯熱飲
13:35 支笏湖出發往 JR 千歲站｜水之謌接駁（免費、要預約）或中央巴士；時間以預約為準
15:15 抵達札幌，入住日航札幌｜札幌站直結
16:00 北海道廳舊本廳舍（紅磚廳舍）｜從飯店步行約 8 分
17:00 札幌雪祭 大通會場｜點燈後最漂亮
19:00 晚餐｜札幌吃逛地圖
21:00 回飯店休息`,
`09:00 早餐
11:00 退房，札幌站附近午餐｜行李可先寄在飯店
12:15 拿行李，計程車到大通西 1 丁目「カナモトホール」｜帶大行李搭計程車最省力
12:45 湖の栖接駁車集合（乘車券 12:30 起發）｜13:00 出發，免費、要先打電話預約
15:30 抵達湖の栖，入住｜泡湯、休息
18:00 晚餐
20:30 洞爺湖溫泉花火｜約 8 分鐘，湖畔或房間看`,
'',
'',
`08:00 早餐｜想在市場吃海鮮丼就少吃一點
09:00 計程車往二條市場｜約 10 分；走地下也可以，約 25 分，從大通站 34 號出口出來
09:15 二條市場｜海鮮丼、看螃蟹和海產；大磯本店週三公休，可以吃丼兵衛或蟹工船。10:30 前往回走，趕 11:00 退房。想改去札幌場外市場也可以，二選一
11:00 日航札幌退房｜行李先寄櫃台，札幌站附近走走
12:15 大丸札幌店｜地下 1 樓買甜點、便當，帶去 Villa 當晚餐
13:10 回日航札幌拿行李
13:30 JR 往錢函站｜約 25–30 分
14:20 錢函站搭住宿接駁車
15:00 入住 山鄉春 Villa -SHUN
18:00 晚餐，享受山鄉的夜`,
`09:00 早餐、退房
10:30 錢函站搭 JR 往小樽
11:15 OMO5小樽寄放行李｜小樽站走路約 9 分，行李多就搭計程車；志ん古今天國定假日可能休息，改明天早上去
12:00 午餐
13:30 花窗玻璃美術館（舊高橋倉庫）｜冬季 16:00 關門，15:30 停止入館；2/11 是日本國定假日，人會比較多
15:00 LeTAO 運河店｜下午茶
16:00 入住 OMO5小樽
17:30 小樽雪あかりの路｜運河、手宮線點燈
19:30 晚餐`,
`07:00 飯店早餐｜6:30–10:00 供應；先吃一點，留肚子吃海鮮丼
07:40 走路往三角市場｜約 10 分，路滑慢慢走
07:50 小樽 三角市場 早餐｜海鮮丼；武田約 7:00 開、滝波食堂 8:00 開
08:30 計程車往元祖雷除志ん古｜先去買，賣完就收
08:45 元祖雷除志ん古｜麻糬、和菓子
09:05 往南樽市場｜都在南小樽這一帶，路滑就搭計程車
09:15 南樽市場｜9:00 開；逛市場、買點小吃
10:20 往小樽住吉神社｜搭計程車最省力；坡道和石階結冰會滑
10:35 小樽住吉神社｜紅色鳥居參道、看海；可以求御朱印
11:25 往堺町通｜走路或計程車，下坡路滑慢慢走
11:45 小樽堺町通り商店街｜玻璃、音樂盒、甜點
13:30 午餐
14:30 回飯店休息
17:30 雪あかりの路再逛一次（可選）
19:00 晚餐`,
'',
`07:30 早餐、退房｜行李寄櫃台
08:25 計程車往莫埃來沼公園｜約 30–40 分；前一天請飯店幫忙約好，連回程一起約
09:00 莫埃來沼公園｜玻璃金字塔 9:00 開；下大雪就不去，直接往機場
10:05 計程車回日航札幌｜公園不好臨時叫車，一定要先約
10:55 日航札幌拿行李
11:30 JR 快速エアポート往新千歲｜約 40 分；大雪改搭更早的班次
12:15 新千歲機場報到、逛伴手禮
14:40 起飛 → 18:15 抵達桃園｜中華航空 CI131`
];
var timelineStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_timeline'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistTimeline(){safeSetItem('hokkaido_timeline',timelineStore);}
/* 京都 v96：有多個方案的日子（晴天版／大雪備案）。決定的方案存在 timelineStore['5_plan']，全家同步；各方案的時間表各自可改 */
const DAY_PLANS={4:[ /* hk91：有珠山纜車 2027/1/12–3/7 確定停駛，hk100 起改成洞爺湖泡湯（沿用 id B，家人改過的內容不會不見） */
  {id:'B',name:'洞爺湖泡湯',sub:'白天泡湯休息、逛溫泉街，晚上看燈光隧道與花火',level:'輕鬆的一天',tl:`08:30 早餐
10:00 飯店泡湯、房間休息｜房間有露天溫泉，大浴場打掃時間先問櫃台
12:00 溫泉街午餐
13:30 湖畔散步，泡免費足湯｜帶小毛巾；風大就直接回飯店
14:30 回飯店泡湯、午睡
18:00 晚餐
19:30 洞爺湖溫泉 燈光隧道｜17:00–22:00 點燈，免費
20:30 洞爺湖溫泉花火｜約 8 分鐘，天候不佳取消`}],
5:[
  {id:'A',name:'白色戀人公園',
    legs:['東町 → 札幌站前：巴士約 2 小時 50 分','札幌站前 → 日航札幌：計程車約 5 分','日航札幌 → 白色戀人：計程車約 20–30 分','白色戀人 → AEON 發寒：計程車約 15 分','白色戀人 → 日航札幌：計程車約 20–30 分；地下鐵約 40 分'],
    late:{when:[['15:40 前到札幌','照表走'],['15:40–15:55 才到','不去日航，行李放計程車上，從札幌站前直接去白色戀人'],['15:55 以後才到','付費區趕不上（16:30 最後入場），只逛商店、咖啡和庭園，開到 19:00']],cut:['AEON 發寒','薄野冰雕','回日航寄行李','白色戀人付費區'],keep:'東町 12:40 的巴士不能錯過'},sub:'溫泉街泡足湯，東町搭巴士回札幌，傍晚去白色戀人公園',level:'付費區 16:30 前要到',tl:`08:00 早餐
08:45 飯店泡湯、房間休息｜在飯店待到退房時間
11:00 退房，大行李寄櫃台｜湖の栖 11:00 退房
11:10 溫泉街散步，泡免費足湯、手湯｜帶小毛巾
11:30 岡田屋 白色紅豆湯、溫泉街午餐｜岡田屋不定休，先請飯店確認
12:15 回飯店拿行李
12:30 到「東町」巴士站｜湖の栖最近的站，提早幾分鐘到
12:40 道南巴士 札幌洞爺湖線 → 15:30 札幌站前｜車程約 2 小時 50 分；要預約，上車站選「東町」
15:40 計程車到日航札幌寄行李｜車程約 5 分；先不進房間，放好就出門
15:55 計程車往白色戀人公園｜車程約 20–30 分，下雪會更久
16:20 白い恋人パーク｜付費區 16:30 最後入場，先網路預約；來不及就逛商店、咖啡和庭園燈飾，開到 19:00
17:40 AEON Mall 札幌發寒店（可選）｜17:25 從白色戀人出發，計程車約 15 分；購物、晚餐都在室內；去的話晚餐在那裡吃，薄野冰雕看體力
17:45 回日航札幌入住｜計程車約 20–30 分；或走 7 分到宮の沢站，搭地下鐵東西線到大通轉南北線，全程約 40 分。去 AEON 的話從那裡回來，計程車約 30 分
18:45 晚餐｜札幌吃逛地圖
20:00 札幌雪祭 薄野會場冰雕（可選）｜地下鐵 さっぽろ → すすきの 約 4 分，走地下約 20 分；南 4–6 條，點燈到 23:00；大通到 22:00。累了就不去`},
  {id:'B',name:'大雪・札幌站室內逛',sub:'溫泉街足湯與甜點，東町搭巴士回札幌逛地下街，不去白色戀人公園',level:'全程少走雪地',tl:`08:30 早餐
09:15 飯店泡湯、房間休息｜在飯店待到退房時間
11:00 退房，大行李寄櫃台｜湖の栖 11:00 退房
11:10 溫泉街泡足湯、手湯｜雪太大就留在飯店大廳
11:30 岡田屋 白色紅豆湯、溫泉街午餐
12:15 回飯店拿行李
12:30 到「東町」巴士站｜湖の栖最近的站
12:40 道南巴士 → 15:30 札幌站前｜中山峠封路巴士停駛：改計程車到 JR 洞爺站，北斗 14:09 → 16:03 或 15:30 → 17:30
15:45 日航札幌入住｜札幌站正上方
16:30 札幌站地下街、Stellar Place、大丸｜全程室內
19:00 晚餐｜札幌吃逛地圖「只看不用走雪地」
20:30 札幌雪祭 薄野會場冰雕（可選）｜南 4–6 條，點燈到 23:00；大通到 22:00。風雪大就不去`}],
8:[
  {id:'A',name:'先去志ん古',sub:'飯店和三角市場吃早餐，先買麻糬，再去南樽市場、住吉神社，中午逛堺町通',level:'麻糬最買得到',tl:`07:00 飯店早餐｜6:30–10:00 供應；先吃一點，留肚子吃海鮮丼
07:40 走路往三角市場｜約 10 分，路滑慢慢走
07:50 小樽 三角市場 早餐｜海鮮丼；武田約 7:00 開、滝波食堂 8:00 開
08:30 計程車往元祖雷除志ん古｜先去買，賣完就收
08:45 元祖雷除志ん古｜麻糬、和菓子
09:05 往南樽市場｜都在南小樽這一帶，路滑就搭計程車
09:15 南樽市場｜9:00 開；逛市場、買點小吃
10:20 往小樽住吉神社｜搭計程車最省力；坡道和石階結冰會滑
10:35 小樽住吉神社｜紅色鳥居參道、看海；可以求御朱印
11:25 往堺町通｜走路或計程車，下坡路滑慢慢走
11:45 小樽堺町通り商店街｜玻璃、音樂盒、甜點
13:30 午餐
14:30 回飯店休息
17:30 雪あかりの路再逛一次（可選）
19:00 晚餐`},
  {id:'B',name:'先看煤油燈點燈',sub:'三角市場吃早餐，開門時看北一硝子三號館點燈，再去志ん古、南樽市場',level:'志ん古可能賣完',tl:`07:00 飯店早餐｜6:30–10:00 供應；先吃一點，留肚子吃海鮮丼
07:40 走路往三角市場｜約 10 分，路滑慢慢走
07:50 小樽 三角市場 早餐｜海鮮丼；武田約 7:00 開、滝波食堂 8:00 開
08:25 計程車往北一硝子三號館｜約 5–10 分
08:40 北一硝子三號館 門口等開門
08:45 北一硝子三號館 煤油燈點燈｜約 8:45 開門開始點，167 盞燈一盞一盞點亮；坐下來喝飲料、吃栗子蒙布朗
10:00 計程車往元祖雷除志ん古｜賣完就收，可能買不到
10:10 元祖雷除志ん古｜麻糬、和菓子
10:30 南樽市場｜逛市場、買點小吃
11:35 往小樽住吉神社｜搭計程車最省力；坡道和石階結冰會滑
11:45 小樽住吉神社｜紅色鳥居參道、看海；可以求御朱印
12:30 往堺町通｜走路或計程車，下坡路滑慢慢走
12:45 小樽堺町通り商店街｜玻璃、音樂盒、甜點；餓了就在這裡吃點心
14:30 回飯店休息
17:30 雪あかりの路再逛一次（可選）
19:00 晚餐`}],
9:[
  {id:'A',name:'晴天・藻岩山',sub:'諏訪神社、圓山公園、北海道神宮、中島公園、藻岩山夜景',level:'纜車要天氣好',tl:`09:00 早餐、退房｜飯店這天沒有含早餐，前一晚先買好
10:00 JR 小樽 → 札幌｜約 40 分
11:00 日航札幌寄放行李
11:15 計程車往諏訪神社｜約 5 分；走路約 15–20 分，路滑慢慢走
11:25 札幌諏訪神社｜參拜、求御朱印；社務所 9:00–17:00
12:00 午餐
13:00 圓山公園｜雪林散步
13:45 北海道神宮｜雪中參拜
15:30 中島公園
17:00 藻岩山 山頂展望台｜纜車＋迷你纜車，看夜景
19:30 晚餐
21:00 回飯店`},
  {id:'B',name:'風雪・JR塔',sub:'纜車停駛時：諏訪神社、北海道神宮＋JR塔 T38 展望室夜景',level:'室內為主',tl:`09:00 早餐、退房｜飯店這天沒有含早餐，前一晚先買好
10:00 JR 小樽 → 札幌｜大雪時可能延誤，出發前查運行
11:00 日航札幌寄放行李
11:15 計程車往諏訪神社｜約 5 分；走路約 15–20 分，路滑慢慢走
11:25 札幌諏訪神社｜參拜、求御朱印；社務所 9:00–17:00
12:00 午餐
13:30 北海道神宮｜地下鐵圓山公園站，雪大就縮短
15:30 回札幌站，地下街逛逛
17:00 JR塔 T38 展望室｜飯店同一棟，10:00–22:00（最後入場 21:30），大人 ¥740
19:00 晚餐｜札幌吃逛地圖「只看不用走雪地」`}]};
const tlViewPlan={};
function dayPlanDecided(i){const v=timelineStore[i+'_plan'];return (DAY_PLANS[i]||[]).some(p=>p.id===v)?v:'';}
function dayPlanView(i){const ps=DAY_PLANS[i];if(!ps)return '';return ps.some(p=>p.id===tlViewPlan[i])?tlViewPlan[i]:(dayPlanDecided(i)||ps[0].id);}
function tlKey(i){const p=dayPlanView(i);return p?i+'_'+p:String(i);}
/* hk75：2/8 以前只有一張時間表（存在 '4'），改成 A／B 後，家人改過的內容接到 A，不會不見 */
function legacyTimeline(i){const ps=DAY_PLANS[i];return ps&&ps.length>1&&dayPlanView(i)===ps[0].id&&typeof timelineStore[i]==='string'?timelineStore[i]:null;}
function timelineSeed(i){const p=dayPlanView(i);return p?DAY_PLANS[i].find(x=>x.id===p).tl:(DAY_TIMELINE[i]||'');}
function timelineText(i){const k=tlKey(i);if(typeof timelineStore[k]==='string')return timelineStore[k];const old=legacyTimeline(i);return old!==null?old:timelineSeed(i);}
function viewDayPlan(i,id){tlViewPlan[i]=id;userRender();}
function decideDayPlan(i,id){
  const prev=timelineStore[i+'_plan'];timelineStore[i+'_plan']=id;tlViewPlan[i]=id;persistTimeline();userRender();
  const p=DAY_PLANS[i].find(x=>x.id===id);
  offerUndo(`決定了：${p.id} ${p.name}！全家都會看到 ❄️`,()=>{if(prev===undefined)delete timelineStore[i+'_plan'];else timelineStore[i+'_plan']=prev;persistTimeline();userRender();});
}
function dayPlanBarHTML(i){
  const ps=DAY_PLANS[i];if(!ps||ps.length<2)return '';
  const view=dayPlanView(i),dec=dayPlanDecided(i),cur=ps.find(p=>p.id===view);
  return `<div class="tl-plans"><div class="tl-plan-status">${dec?`✅ 已決定：<b>${dec} ${escHtml(ps.find(p=>p.id===dec).name)}</b>`:i===8?'還沒決定，前一天晚上再選':'🤔 還沒決定，看當天天氣再選'}</div><div class="tl-plan-tabs" role="tablist">${ps.map(p=>`<button type="button" role="tab" aria-selected="${p.id===view}" class="tl-plan-tab${p.id===view?' on':''}${p.id===dec?' decided':''}" onclick="viewDayPlan(${i},'${p.id}')"><b>${p.id} ${escHtml(p.name)}</b><small>${escHtml(p.level)}</small>${p.id===dec?'<i>已選</i>':''}</button>`).join('')}</div><div class="tl-plan-sub">${escHtml(cur.sub)}</div>${view!==dec?`<button type="button" class="tl-plan-decide" onclick="decideDayPlan(${i},'${view}')">✅ 就決定 ${view} ${escHtml(cur.name)}！</button>`:''}</div>`;
}
function parseTimeline(text){
  return String(text||'').split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{
    const m=l.match(/^(\d{1,2})[:：](\d{2})\s*(.*)$/);
    return m?{t:`${m[1].padStart(2,'0')}:${m[2]}`,text:m[3]}:{t:'',text:l};
  });
}
function nowHHMM(){const d=new Date();return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');}
/* 時間表的一行對到當天哪一張卡片：比對店名／景點名，對不到就不能點 */
const TL_GENERIC=/^(京都站|奈良站|札幌站|小樽站|洞爺湖溫泉|洞爺湖|支笏湖|小樽運河店|商店街|北海道|溫泉街|新千歲機場|關西機場|四條烏丸|烏丸四條|\d.*)$/;
function tlSpot(i,title){
  let best='',top=0;
  [['main','main'],['life','more']].forEach(([l,tab])=>getNaturalList(i,l).forEach(o=>{
    if(o.spot.cat==='transport'||o.spot.removed)return;
    const name=currentFieldValue(o.key,'name',o.spot.name)||o.spot.name;
    name.split(/[（）()・｜|\/／\s→～~：:]+/).forEach(w=>{if(w.length>=3&&!TL_GENERIC.test(w)&&title.includes(w)&&w.length>top){top=w.length;best=[o.key,tab];}});
  }));
  return best;
}
function tlAct(i,k,title,canEdit){
  const t=canEdit?null:tlSpot(i,title);if(!canEdit&&!t)return '';
  const f=canEdit?`editTimelineRow(${i},${k})`:`jumpToSearchResult(${i},'${t[0]}','${t[1]}')`;
  return `role="button" tabindex="0" title="${canEdit?'點一下修改這一項':'點一下看介紹'}" onclick="${f}" onkeydown="if(event.key==='Enter')${f}"`;
}
function dayTimelineHTML(i){
  const canEdit=currentUiMode()==='edit';
  const rows=parseTimeline(timelineText(i));if(!rows.length&&!DAY_PLANS[i])return '';
  const isToday=typeof tvDay==='function'&&tvDay()===i;
  let nextIdx=-1;
  if(isToday){const now=tvNow();nextIdx=rows.findIndex(r=>r.t&&r.t>=now);}
  const closeSpots=(()=>{try{return closingSpotsFor(i);}catch(e){return [];}})();
  const sun=daySun(i);
  const items=rows.map((r,k)=>{
    const cls=isToday?(nextIdx>=0&&k<nextIdx-1?' past':k===nextIdx-1&&nextIdx>0?' now':k===nextIdx?' next':(nextIdx<0&&r.t?' past':'')):'';
    const [title,...rest]=r.text.split('｜');
    return `<li class="tl-row${cls}" ${tlAct(i,k,title,canEdit)}><span class="tl-time">${escHtml(r.t||'')}</span><span class="tl-dot" aria-hidden="true"></span><span class="tl-text"><b>${escHtml(title)}</b>${rest.length?`<small>${escHtml(rest.join('｜'))}</small>`:''}${timelineCloseWarn(closeSpots,r)}${sunWarnFor(rows,k,sun)}${cls===' now'?'<em>進行中</em>':cls===' next'?'<em>下一個</em>':''}</span>${canEdit?'<span class="tl-pen" aria-hidden="true">✏️</span>':''}</li>`;
  });
  if(sun){const sm=hhmmToMin(sun.set);let pos=rows.findIndex(r=>r.t&&hhmmToMin(r.t)>sm);if(pos<0)pos=items.length;
    items.splice(pos,0,`<li class="tl-sun" aria-label="日落" title="天黑後氣溫下降、路面更滑"><span class="tl-time">${sun.set}</span><span class="tl-dot" aria-hidden="true"></span><span class="tl-text">🌇 日落<small>（日出 ${sun.rise}）</small></span></li>`);}
  const itemsHTML=items.join('');
  const edited=timelineText(i)!==timelineSeed(i);
  const closed=!tlOpened.has(i);   /* hk91：預設收合；點開後只在這次使用期間維持展開 */
  const peek=(nextIdx>=0&&rows[nextIdx])||rows.find(r=>r.t)||rows[0];
  return `<div class="day-timeline${closed?' closed':''}" data-tl-day="${i}"><button type="button" class="tl-head" aria-expanded="${!closed}" onclick="toggleTimeline(this)"><span class="tl-head-title"><img class="tl-icon" src="images/bird-suitcase.webp" alt="" width="34" height="34">今日時間表</span><span class="tl-head-hint"><span class="tl-when-open">收起 ▲</span><span class="tl-when-closed">點開看 ▼</span></span></button><div class="tl-peek">${peek?`${nextIdx>=0?'下一個：':''}${escHtml(peek.t||'')} ${escHtml(peek.text.split('｜')[0])}… 共 ${rows.length} 項`:''}</div><div class="tl-body">${dayPlanBarHTML(i)}<div class="bp-chips">${backChipHTML(i)}</div><ol class="tl-list">${itemsHTML}</ol>${lateBoxHTML(i,edited)}<div class="tl-foot"><span>${canEdit?'點任一行就能修改；':''}時間是建議，依現場與天氣調整。</span><span class="tl-btns"><button type="button" class="tl-back" onclick="openBackPlanner(${i})">⏰ 倒推起床時間</button><button type="button" class="tl-add" onclick="editTimelineRow(${i},-1)">＋ 新增一項</button><button type="button" onclick="editTimeline(${i})">整張修改</button>${edited?`<button type="button" class="tl-reset" onclick="resetTimeline(${i})">還原建議</button>`:''}</span></div></div></div>`;
}
/* hk112：每段車程與遲到先砍哪站。家人改過時間表時，車程另外列出來 */
function lateBoxHTML(i,edited){
  const p=(DAY_PLANS[i]||[]).find(x=>x.id===dayPlanView(i));if(!p||!p.late)return '';const L=p.late;
  return `<div class="tl-late">${edited?`<h5>每段車程</h5><ul>${p.legs.map(x=>`<li>${wrapWords(x)}</li>`).join('')}</ul>`:''}<h5>遲到了，先砍哪站</h5><ol>${L.cut.map(x=>`<li>${wrapWords(x)}</li>`).join('')}</ol><dl>${L.when.map(([a,b])=>`<dt>${wrapWords(a)}</dt><dd>${wrapWords(b)}</dd>`).join('')}</dl><p>${wrapWords(L.keep)}</p></div>`;
}
const tlOpened=new Set();
function toggleTimeline(btn){
  const card=btn.closest('.day-timeline');if(!card)return;
  const closed=!card.classList.contains('closed');card.classList.toggle('closed',closed);btn.setAttribute('aria-expanded',String(!closed));
  const d=Number(card.dataset.tlDay);closed?tlOpened.delete(d):tlOpened.add(d);
}
function editTimeline(i){
  openFormModal({title:`修改時間表：D${days[i].dayNum}・${days[i].date}`,fields:[{id:'t',label:'一行一項，開頭寫時間，例如「07:20 搭計程車出發」。想加小字說明，用「｜」隔開。',type:'textarea',rows:14,value:timelineText(i)}],saveText:'儲存',
    onSave:v=>{if(!v.t){alert('時間表不能是空的；要回到建議版請按「還原建議」。');return false;}const k=tlKey(i),prev=timelineStore[k];timelineStore[k]=v.t;persistTimeline();userRender();offerUndo('已更新時間表',()=>{if(prev===undefined)delete timelineStore[k];else timelineStore[k]=prev;persistTimeline();userRender();});}});
}
/* 單行修改：時間＋內容＋小字說明；k=-1 代表新增 */
function timelineLine(r){return (r.t?r.t+' ':'')+r.text;}
function saveTimelineRows(i,rows,msg){
  // 依時間排序（沒寫時間的行跟著前一行），保持原本相對順序
  let last='';const keyed=rows.map((r,n)=>{if(r.t)last=r.t;return {r,n,key:r.t||last};});
  keyed.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:a.n-b.n);
  const text=keyed.map(x=>timelineLine(x.r)).join('\n');
  const k=tlKey(i),prev=timelineStore[k];timelineStore[k]=text;persistTimeline();userRender();
  offerUndo(msg,()=>{if(prev===undefined)delete timelineStore[k];else timelineStore[k]=prev;persistTimeline();userRender();});
}
function hhmmToMin(t){const m=/^(\d{1,2}):(\d{2})$/.exec(t||'');return m?(+m[1])*60+(+m[2]):null;}
function minToHHMM(n){n=((n%1440)+1440)%1440;return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
/* 京都 v94：直觀的時間調整器：大大的時間、± 按鈕、前後項目即時預覽、可整段往後挪 */
function timeAdjHTML(t,hasLater){
  const steps=[[-60,'−1 小時'],[-30,'−30 分'],[-10,'−10 分'],[-5,'−5 分'],[5,'+5 分'],[10,'+10 分'],[30,'+30 分'],[60,'+1 小時']];
  return `<input type="hidden" data-f="t" value="${escAttr(t)}"><div class="ta">
    <div class="ta-ctx ta-prev"></div>
    <div class="ta-clock"><button type="button" class="ta-big" aria-label="點一下用轉盤選時間"><span class="ta-val">${t||'--:--'}</span><small>點這裡用轉盤選</small></button><input type="time" class="ta-native" tabindex="-1" aria-hidden="true" value="${escAttr(t)}"></div>
    <div class="ta-steps">${steps.map(([d,l])=>`<button type="button" data-d="${d}" class="${d<0?'minus':'plus'}">${l}</button>`).join('')}</div>
    <div class="ta-ctx ta-next"></div>
    <div class="ta-opts"><button type="button" class="ta-clear">不寫時間</button>${hasLater?'<label class="ta-shift"><input type="checkbox" data-f="shift"> <span>後面時間一起挪<b class="ta-delta"></b></span></label>':''}</div>
  </div>`;
}
function initTimeAdj(wrap,rows,k,origT){
  const hid=wrap.querySelector('[data-f="t"]'),val=wrap.querySelector('.ta-val'),nat=wrap.querySelector('.ta-native');
  const prevEl=wrap.querySelector('.ta-prev'),nextEl=wrap.querySelector('.ta-next'),delta=wrap.querySelector('.ta-delta');
  const others=rows.map((r,n)=>({r,n})).filter(x=>x.n!==k&&x.r.t);
  const label=r=>escHtml(r.text.split('｜')[0]);
  const refresh=()=>{
    const t=hid.value,m=hhmmToMin(t);val.textContent=t||'--:--';nat.value=t||'';
    const before=m==null?null:others.filter(x=>hhmmToMin(x.r.t)<=m).pop();
    const after=m==null?null:others.find(x=>hhmmToMin(x.r.t)>m);
    prevEl.innerHTML=before?`<span>前一項</span><b>${before.r.t}</b> ${label(before.r)}`:(m==null?'沒寫時間的話，會留在原本的位置':'<span>這會是今天第一項</span>');
    nextEl.innerHTML=after?`<span>下一項</span><b>${after.r.t}</b> ${label(after.r)}`:(m==null?'':'<span>這會是今天最後一項</span>');
    if(delta){const o=hhmmToMin(origT),d=(o==null||m==null)?0:m-o;delta.textContent=d?`（${d>0?'+':'−'}${Math.abs(d)} 分）`:'';wrap.querySelector('.ta-shift').classList.toggle('dim',!d);}
  };
  wrap.querySelectorAll('.ta-steps button').forEach(b=>b.onclick=()=>{const m=hhmmToMin(hid.value);hid.value=minToHHMM((m==null?hhmmToMin(origT)??540:m)+Number(b.dataset.d));refresh();});
  nat.addEventListener('click',()=>{try{nat.showPicker&&nat.showPicker();}catch(e){}});
  nat.addEventListener('input',()=>{if(nat.value){hid.value=nat.value.slice(0,5);refresh();}});
  nat.addEventListener('change',()=>{if(nat.value){hid.value=nat.value.slice(0,5);refresh();}});
  wrap.querySelector('.ta-clear').onclick=()=>{hid.value='';refresh();};
  refresh();
}
function editTimelineRow(i,k){
  const rows=parseTimeline(timelineText(i));const isNew=k<0||!rows[k];
  const cur=isNew?{t:'',text:''}:rows[k];const [title,...rest]=cur.text.split('｜');
  let startT=cur.t;
  if(isNew){const last=[...rows].reverse().find(r=>r.t);startT=last?minToHHMM(hhmmToMin(last.t)+30):'09:00';}
  const hasLater=!isNew&&!!cur.t&&rows.some((r,n)=>n>k&&r.t);
  openFormModal({title:isNew?'＋ 新增一項':'✏️ 修改這一項',fields:[
    {id:'title',label:'要做什麼',value:isNew?'':title,placeholder:'例如：搭 JR 去小樽'},
    {id:'t',type:'custom',label:'幾點？',html:timeAdjHTML(startT,hasLater),init:w=>initTimeAdj(w,rows,isNew?-1:k,cur.t),noFocus:!isNew},
    {id:'note',label:'小字說明（選填）',value:rest.join('｜'),placeholder:'例如：約 40 分、¥750'}],saveText:'儲存',
    onDelete:isNew?null:()=>{if(rows.length<=1){alert('至少要留一項；要回到建議版請按「還原建議」。');return;}rows.splice(k,1);saveTimelineRows(i,rows,'已刪除這一項');},
    onSave:v=>{
      const t=(v.title||'').replace(/[\n｜]/g,' ').trim();if(!t){alert('請寫上要做什麼。');return false;}
      const note=(v.note||'').replace(/\n/g,' ').trim();
      const tm=/^\d{1,2}:\d{2}/.test(v.t||'')?v.t.slice(0,5).padStart(5,'0'):'';
      const row={t:tm,text:note?`${t}｜${note}`:t};
      let msg=isNew?'已新增一項':'已修改這一項';
      if(!isNew&&v.shift&&cur.t&&tm){
        const d=hhmmToMin(tm)-hhmmToMin(cur.t);
        if(d){let moved=0;rows.forEach((r,n)=>{if(n>k&&r.t){r.t=minToHHMM(hhmmToMin(r.t)+d);moved++;}});msg=`已修改，後面 ${moved} 項也${d>0?'延後':'提早'} ${Math.abs(d)} 分`;}
      }
      if(isNew)rows.push(row);else rows[k]=row;
      saveTimelineRows(i,rows,msg);
    }});
}
function resetTimeline(i){
  if(!confirm('把這天的時間表還原成建議版本？'))return;
  const k=tlKey(i),prev=timelineStore[k];if(legacyTimeline(i)!==null)timelineStore[k]=timelineSeed(i);else delete timelineStore[k];persistTimeline();userRender();
  offerUndo('已還原建議時間表',()=>{if(prev===undefined)delete timelineStore[k];else timelineStore[k]=prev;persistTimeline();userRender();});
}

/* ============ hk22（移植京丹雅行 v92–v95）：每日回顧（每個帳號各寫一則，全家都看得到） ============ */
var reviewStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_reviews'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistReviews(){safeSetItem('hokkaido_reviews',reviewStore);}
/* v94：小雪雀心情（圖片 icon）；舊版的 great/good/ok/tired 自動對應 */
const REVIEW_MOODS=[
  ['happy','開心','今天真開心'],
  ['excited','興奮','還想再玩一次'],
  ['relaxed','放鬆','慢慢走也很好'],
  ['moved','感動','想把這一刻留下'],
  ['content','吃飽暖呼呼','湯咖哩、海鮮都好好吃'],
  ['touched','被雪景感動了','雪落下來的時候好安靜'],
  ['surprised','發現小驚喜！','撿到意外的風景'],
  ['accomplished','任務完成！','今天的風景都收進相機了'],
  ['tired','累累','電量剩一格'],
  ['snowtired','走到腳軟…','雪地好難走，但很值得'],
  ['sleepy','想睡','先讓我睡一下'],
  ['disappointed','有點可惜','天氣不給力，下次再來！']];
/* hk26：拿掉「低落」「不順心」，改成「有點可惜」；更早期的心情代碼自動對應 */
const OLD_MOOD_MAP={great:'happy',good:'relaxed',ok:'relaxed',sad:'disappointed',frustrated:'disappointed'};
function moodInfo(m){m=OLD_MOOD_MAP[m]||m;const x=REVIEW_MOODS.find(z=>z[0]===m);return x?{key:x[0],label:x[1],sub:x[2],img:`images/mood-${x[0]}.webp`}:null;}
/* v95：心情可複選，存成 "excited,touched"（舊的單一值也相容） */
function moodList(m){const seen=new Set();return String(m||'').split(',').map(x=>OLD_MOOD_MAP[x.trim()]||x.trim()).filter(x=>x&&!seen.has(x)&&seen.add(x)&&REVIEW_MOODS.some(z=>z[0]===x));}
function myReviewName(){const w=todoWho();return w||'這支手機';}
function myEmail(){try{return (familyAuthSession&&familyAuthSession.email)||(readAuthSession()&&readAuthSession().email)||'';}catch(e){return '';}}
function dayReviewHTML(i){
  const day=reviewStore[i]||{},me=accountKey();
  const entries=Object.entries(day).filter(([,r])=>r&&(r.text||r.img||r.mood)).sort((a,b)=>(a[0]===me?-1:b[0]===me?1:String(a[1].at||'').localeCompare(String(b[1].at||''))));
  const card=([k,r])=>{const ms=moodList(r.mood).map(moodInfo);const mi=ms[0];return `<div class="rv-item${k===me?' mine':''}"><div class="rv-head">${mi?`<img class="rv-deer" src="${mi.img}" alt="${escAttr(mi.label)}" width="56" height="56">`:`<span class="rv-av">${escHtml(String(r.name||'?').slice(0,1).toUpperCase())}</span>`}<div class="rv-who"><b>${escHtml(r.name||'家人')}${k===me?'<em>（我）</em>':''}</b></div></div>${ms.length?`<div class="rv-moods">${ms.map((x,n)=>`<span class="rv-mood">${n?`<img src="${x.img}" alt="" width="26" height="26">`:''}${escHtml(x.label)}</span>`).join('')}</div>`:''}${r.text?`<p>${brText(r.text)}</p>`:''}${r.img?`<img class="rv-img" src="${escAttr(r.img)}" data-src="${escAttr(r.img)}" alt="" loading="lazy" onclick="openAttachModal(this.dataset.src)">`:''}${k===me?`<div class="rv-acts"><button type="button" onclick="editMyReview(${i})">修改</button><button type="button" class="rv-del" onclick="deleteMyReview(${i})">刪除</button></div>`:''}</div>`;};
  const mine=day[me]&&(day[me].text||day[me].img||day[me].mood);
  const email=myEmail();
  return `<section class="day-review"><h3><img src="images/mood-happy.webp" alt="" width="40" height="40">今日回顧</h3><p class="rv-sub">今天過得怎麼樣呀？選幾隻小雪雀代表你的心情，再說說今天最喜歡的瞬間～全家都看得到喔 ❄️</p>${entries.map(card).join('')||'<div class="rv-empty">還沒有人寫喔～<br>睡前來跟小雪雀說說今天吧！</div>'}${mine?'':`<button type="button" class="rv-add" onclick="editMyReview(${i})">＋ 寫我的回顧</button>`}<button type="button" class="rv-mem" onclick="openMemories()">📸 看整趟旅行回憶 ›</button>${CLOUD_CONFIGURED?'':'<!--'}<p class="rv-acct">${email?`目前用 <b>${escHtml(email)}</b> 寫`:'目前沒有登入'}・<button type="button" class="rv-switch" onclick="logoutFamily()">不是你？換帳號</button></p>${CLOUD_CONFIGURED?'':'-->'}</section>`;
}
function moodPickerHTML(cur){
  const sel=moodList(cur);
  return `<input type="hidden" data-f="mood" value="${escAttr(sel.join(','))}"><div class="mood-grid" role="group">${REVIEW_MOODS.map(([k,l,sub])=>`<button type="button" class="mood-opt${sel.includes(k)?' on':''}" data-mood="${k}" role="checkbox" aria-checked="${sel.includes(k)}"><i class="mood-check" aria-hidden="true">✓</i><img src="images/mood-${k}.webp" alt="" width="64" height="64"><b>${escHtml(l)}</b><small>${escHtml(sub)}</small></button>`).join('')}</div>`;
}
function initMoodPicker(wrap){
  const hid=wrap.querySelector('[data-f="mood"]');
  wrap.querySelectorAll('.mood-opt').forEach(b=>b.onclick=()=>{const on=!b.classList.contains('on');b.classList.toggle('on',on);b.setAttribute('aria-checked',on);
    let sel=moodList(hid.value).filter(x=>x!==b.dataset.mood);if(on)sel.push(b.dataset.mood);hid.value=sel.join(',');});
}
function editMyReview(i){
  const me=accountKey(),cur=(reviewStore[i]||{})[me]||{};
  openFormModal({title:`🐦 D${days[i].dayNum}・${days[i].date} 的我`,fields:[
    {id:'mood',type:'custom',label:'今天的心情是哪幾隻小雪雀？（可以選好幾隻喔）',html:moodPickerHTML(cur.mood),init:initMoodPicker,noFocus:true},
    {id:'text',label:'今天最喜歡的瞬間是…？',type:'textarea',rows:5,value:cur.text||'',placeholder:'例如：冰濤祭的冰柱在夜裡發著藍光！'},
    {id:'file',label:cur.img?'換一張照片（選填；不選就保留原本的）':'放一張今天最喜歡的照片（選填）',type:'file'},
    {id:'name',label:'大家看到的名字',value:cur.name||myReviewName()}],saveText:'存起來 ❄️',
    onSave:v=>{
      if(!v.mood&&!v.text&&!v.file&&!cur.img){alert('先選一隻小雪雀，或寫一句話吧～');return false;}
      return (async()=>{
        let img=cur.img||'';
        if(v.file){try{img=await uploadMediaFile(v.file,'reviews');}catch(err){reportUploadError(err);return false;}}
        (reviewStore[i]=reviewStore[i]||{})[me]={name:v.name||myReviewName(),mood:v.mood||'',text:v.text,img,at:new Date().toISOString()};
        persistReviews();userRender();
        showToast('記下來了！今天辛苦了 🐦');
      })();
    }});
}
/* v94：晚上 22:00–24:00 打開 app，若今天（旅行中）還沒寫回顧，小雪雀會來提醒 */
function maybeNightReviewPrompt(){
  try{
    if(document.body.classList.contains('family-locked'))return;
    const now=new Date();if(now.getHours()<22)return;
    const i=tripTodayIndex(now);if(i<0)return;
    const mine=(reviewStore[i]||{})[accountKey()];if(mine&&(mine.text||mine.img||mine.mood))return;
    const k='hokkaido_rv_nag_'+i,snooze=Number(localStorage.getItem(k)||0);if(Date.now()<snooze)return;
    if(document.getElementById('formModal')||document.getElementById('nightReview'))return;
    const w=document.createElement('div');w.id='nightReview';w.className='night-rv';
    w.innerHTML=`<div class="night-rv-card" role="dialog" aria-label="寫今日回顧"><img src="images/mood-sleepy.webp" alt="" width="150" height="100"><h3>今天辛苦了～</h3><p>睡覺前，跟小雪雀說說今天吧！<br>選個心情、寫一句話就好 ❄️</p><button type="button" class="night-go">好呀，現在寫</button><button type="button" class="night-later">等一下再說</button></div>`;
    document.body.appendChild(w);
    const close=()=>w.remove();
    w.querySelector('.night-go').onclick=()=>{close();if(typeof setActiveDay==='function'&&activeDay!==i)setActiveDay(i);editMyReview(i);};
    w.querySelector('.night-later').onclick=()=>{try{localStorage.setItem(k,String(Date.now()+30*60000));}catch(e){}close();};
  }catch(e){}
}
document.addEventListener('DOMContentLoaded',()=>setTimeout(maybeNightReviewPrompt,2500));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')setTimeout(maybeNightReviewPrompt,800);});
/* v94：登出／換帳號（先把還沒上傳的改動送出，再清掉登入） */
async function logoutFamily(){
  const email=myEmail();
  if(!confirm(`${email?`目前登入：${email}\n\n`:''}要登出，換成別的帳號嗎？\n行程資料會留在這支手機上，不會不見。`))return;
  try{if(typeof cloudSync!=='undefined'&&cloudSync.enabled&&navigator.onLine)await Promise.race([flushCloudPush(),new Promise(r=>setTimeout(r,4000))]);}catch(e){}
  saveAuthSession(null);
  try{localStorage.removeItem('hokkaido_rv_nag_'+tripTodayIndex());}catch(e){}
  location.reload();
}
function deleteMyReview(i){
  const me=accountKey(),day=reviewStore[i];if(!day||!day[me])return;
  if(!confirm('刪除我這天的回顧？（8 秒內可復原）'))return;
  const prev=day[me];delete day[me];persistReviews();userRender();
  offerUndo('已刪除回顧',()=>{(reviewStore[i]=reviewStore[i]||{})[me]=prev;persistReviews();userRender();});
}


/* =====================================================================
   hk35：家庭留言板（不用再去群組講，也不會混在行程資訊裡）
   每則留言用自己的 id 存成一個項目，同步時逐項合併：兩個人同時留言不會互相蓋掉。
   置頂📌、標記已處理✓、回覆、附照片；有新留言時右上角 💬 會出現紅色數字。
   ===================================================================== */
var boardStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_board'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistBoard(){safeSetItem('hokkaido_board',boardStore);}
let boardFilter='all';
function boardSeen(){try{return localStorage.getItem('hokkaido_board_seen')||'';}catch(e){return '';}}
function markBoardSeen(){try{localStorage.setItem('hokkaido_board_seen',new Date().toISOString());}catch(e){}updateBoardBadge();}
function boardMsgs(){return Object.entries(boardStore).filter(([,m])=>m&&(m.text||m.img)).map(([id,m])=>({id,...m}));}
function boardUnread(){const seen=boardSeen(),me=accountKey();return boardMsgs().filter(m=>m.acct!==me&&String(m.at||'')>seen).length;}
function updateBoardBadge(){
  const n=boardUnread();
  document.querySelectorAll('.board-badge').forEach(b=>{b.textContent=n>9?'9+':String(n);b.style.display=n?'':'none';});
}
function boardWhen(iso){
  const t=new Date(iso);if(isNaN(t))return '';
  const diff=(Date.now()-t)/60000;
  if(diff<1)return '剛剛';if(diff<60)return Math.floor(diff)+' 分鐘前';
  const hm=String(t.getHours()).padStart(2,'0')+':'+String(t.getMinutes()).padStart(2,'0');
  const today=new Date();if(t.toDateString()===today.toDateString())return '今天 '+hm;
  const y=new Date(Date.now()-86400000);if(t.toDateString()===y.toDateString())return '昨天 '+hm;
  return `${t.getMonth()+1}/${t.getDate()} ${hm}`;
}
function boardAvatar(name){return `<span class="bd-av">${escHtml(String(name||'?').trim().slice(0,1)||'?')}</span>`;}
function boardItemHTML(m,replies,seen,me){
  const isNew=m.acct!==me&&String(m.at||'')>seen;
  const reps=replies.map(r=>{const rn=r.acct!==me&&String(r.at||'')>seen;return `<div class="bd-reply${rn?' new':''}">${boardAvatar(r.name)}<div class="bd-rbody"><div class="bd-meta"><b>${escHtml(r.name||'家人')}</b><span>${boardWhen(r.at)}</span>${rn?'<em>新</em>':''}</div>${r.text?`<p>${escHtml(r.text)}</p>`:''}${r.img?`<img class="bd-img" src="${escAttr(r.img)}" alt="" loading="lazy" onclick="openAttachModal('${escAttr(r.img)}')">`:''}${r.acct===me?`<div class="bd-mine"><button type="button" onclick="editBoardMsg('${r.id}')">修改</button><button type="button" class="del" onclick="deleteBoardMsg('${r.id}')">刪除</button></div>`:''}</div></div>`;}).join('');
  return `<article class="bd-item${m.pin?' pinned':''}${m.done?' done':''}${isNew?' new':''}" id="bd-${m.id}">
    <div class="bd-head">${boardAvatar(m.name)}<div class="bd-meta"><b>${escHtml(m.name||'家人')}</b><span>${boardWhen(m.at)}${m.edited?'・已修改':''}</span></div>${isLostMsg(m)?(m.found||m.done?'<i class="bd-tag bd-tok">🎉 已找到</i>':'<i class="bd-tag bd-tlost">🆘 找人中</i>'):''}${m.pin?'<i class="bd-tag bd-tpin">📌 重要</i>':''}${m.done?`<i class="bd-tag bd-tok">✓ 已處理</i>`:''}${isNew?'<em class="bd-new">新</em>':''}</div>
    ${m.text?`<p class="bd-text">${escHtml(m.text)}</p>`:''}
    ${m.img?`<img class="bd-img" src="${escAttr(m.img)}" alt="" loading="lazy" onclick="openAttachModal('${escAttr(m.img)}')">`:''}
    ${m.done?`<div class="bd-done-by">✓ ${escHtml(m.done.by||'')} ${boardWhen(m.done.at)}標記已處理</div>`:''}
    ${reps?`<div class="bd-replies">${reps}</div>`:''}
    <div class="bd-acts"><button type="button" onclick="replyBoardMsg('${m.id}')">💬 回覆${replies.length?` ${replies.length}`:''}</button><button type="button" onclick="toggleBoardDone('${m.id}')">${m.done?'↩ 改回未處理':'✓ 已處理'}</button><button type="button" onclick="toggleBoardPin('${m.id}')">${m.pin?'取消置頂':'📌 置頂'}</button>${m.acct===me?`<button type="button" onclick="editBoardMsg('${m.id}')">修改</button><button type="button" class="del" onclick="deleteBoardMsg('${m.id}')">刪除</button>`:''}</div>
  </article>`;
}
function renderBoard(){
  const body=document.querySelector('#boardPage .bd-list');if(!body)return;
  const all=boardMsgs(),me=accountKey(),seen=body.dataset.seen||boardSeen();
  const tops=all.filter(m=>!m.re||!boardStore[m.re]);
  const repliesOf=id=>all.filter(r=>r.re===id).sort((a,b)=>String(a.at).localeCompare(String(b.at)));
  const last=m=>repliesOf(m.id).reduce((x,r)=>String(r.at)>x?String(r.at):x,String(m.at||''));
  let list=tops;
  if(boardFilter==='pin')list=list.filter(m=>m.pin);
  if(boardFilter==='todo')list=list.filter(m=>!m.done);
  list.sort((a,b)=>(b.pin?1:0)-(a.pin?1:0)||last(b).localeCompare(last(a)));
  const cnt={all:tops.length,pin:tops.filter(m=>m.pin).length,todo:tops.filter(m=>!m.done).length};
  document.querySelectorAll('#boardPage .bd-filter button').forEach(b=>{b.classList.toggle('on',b.dataset.f===boardFilter);const em=b.querySelector('em');if(em)em.textContent=cnt[b.dataset.f];});
  body.innerHTML=list.length?list.map(m=>boardItemHTML(m,repliesOf(m.id),seen,me)).join(''):`<div class="bd-empty"><img src="images/bird-bow.webp" alt="" width="110" height="110"><p>${boardFilter==='all'?'還沒有留言～<br>有事情要跟大家說，寫在上面就好！':'這裡目前沒有留言。'}</p></div>`;
}
function openBoard(){
  closeBoard();
  const wrap=document.createElement('div');wrap.id='boardPage';wrap.className='board-page';
  wrap.innerHTML=`<div class="bd-top"><button type="button" class="bd-back" onclick="closeBoard()" aria-label="關閉">‹ 返回</button><b>💬 家庭留言板</b><span class="bd-sync">${CLOUD_CONFIGURED?'全家同步':'只存在這台裝置'}</span></div>
  <div class="bd-scroll">
    <div class="bd-compose"><textarea id="bdText" rows="3" placeholder="有什麼要跟大家說？例如：明天 8 點大廳集合、我先去買藥…"></textarea>
      <div class="bd-compose-row"><label class="bd-photo"><input type="file" id="bdFile" accept="image/*" hidden onchange="boardPickFile(this)">📷 <span id="bdFileName">附照片</span></label><label class="bd-pin-opt"><input type="checkbox" id="bdPin"> 📌 重要</label><button type="button" class="bd-send" id="bdSend" onclick="sendBoardMsg()">送出</button></div>
      <div class="bd-as">用「<b>${escHtml(myReviewName())}</b>」的名字留言・<button type="button" onclick="renameBoardMe()">改名字</button></div></div>
    <div class="bd-filter" role="tablist"><button type="button" data-f="all" onclick="setBoardFilter('all')">全部 <em></em></button><button type="button" data-f="todo" onclick="setBoardFilter('todo')">未處理 <em></em></button><button type="button" data-f="pin" onclick="setBoardFilter('pin')">📌 重要 <em></em></button></div>
    <div class="bd-list" data-seen="${escAttr(boardSeen())}"></div>
  </div>`;
  document.body.appendChild(wrap);document.body.classList.add('board-open');
  renderBoard();markBoardSeen();
}
function closeBoard(){const w=document.getElementById('boardPage');if(w){w.remove();document.body.classList.remove('board-open');markBoardSeen();}}
function setBoardFilter(f){boardFilter=f;renderBoard();}
function boardPickFile(inp){const n=document.getElementById('bdFileName');if(n)n.textContent=inp.files&&inp.files[0]?'已選 1 張':'附照片';}
function renameBoardMe(){
  const n=prompt('留言時大家看到的名字：',myReviewName());if(n==null)return;const v=n.trim();if(!v)return;
  try{localStorage.setItem('hokkaido_board_name',v);}catch(e){}
  openBoard();
}
function boardName(){try{return localStorage.getItem('hokkaido_board_name')||myReviewName();}catch(e){return myReviewName();}}
function newBoardId(){return 'm'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);}
async function sendBoardMsg(){
  const ta=document.getElementById('bdText'),fi=document.getElementById('bdFile'),btn=document.getElementById('bdSend');
  const text=(ta.value||'').trim(),file=fi.files&&fi.files[0];
  if(!text&&!file){ta.focus();return;}
  btn.disabled=true;btn.textContent='送出中…';
  let img='';
  if(file){try{img=await uploadMediaFile(file,'board');}catch(err){reportUploadError(err);btn.disabled=false;btn.textContent='送出';return;}}
  const id=newBoardId();
  boardStore[id]={name:boardName(),acct:accountKey(),text,img,at:new Date().toISOString(),pin:!!document.getElementById('bdPin').checked};
  persistBoard();
  ta.value='';fi.value='';boardPickFile(fi);document.getElementById('bdPin').checked=false;
  btn.disabled=false;btn.textContent='送出';
  boardFilter='all';renderBoard();showToast('留言送出了 💬');
}
function replyBoardMsg(id){
  const m=boardStore[id];if(!m)return;
  openFormModal({title:`💬 回覆 ${m.name||'家人'}`,fields:[{id:'text',label:`「${String(m.text||'照片').slice(0,40)}」`,type:'textarea',rows:4,placeholder:'例如：好，我知道了！'},{id:'file',label:'附照片（選填）',type:'file'}],saveText:'回覆',
    onSave:v=>{if(!v.text&&!v.file){alert('寫一句話或附一張照片吧～');return false;}
      return (async()=>{let img='';if(v.file){try{img=await uploadMediaFile(v.file,'board');}catch(err){reportUploadError(err);return false;}}
        boardStore[newBoardId()]={name:boardName(),acct:accountKey(),text:v.text,img,at:new Date().toISOString(),re:id};persistBoard();renderBoard();showToast('回覆了 💬');})();}});
}
function editBoardMsg(id){
  const m=boardStore[id];if(!m||m.acct!==accountKey())return;
  openFormModal({title:'✏️ 修改留言',fields:[{id:'text',label:'內容',type:'textarea',rows:5,value:m.text||''}],saveText:'儲存',
    onSave:v=>{if(!v.text&&!m.img){alert('內容不能是空的；不要了請按「刪除」。');return false;}const prev={...m};boardStore[id]={...m,text:v.text,edited:new Date().toISOString()};persistBoard();renderBoard();
      offerUndo('已修改留言',()=>{boardStore[id]=prev;persistBoard();renderBoard();});}});
}
function deleteBoardMsg(id){
  const m=boardStore[id];if(!m||m.acct!==accountKey())return;
  if(!confirm('刪除這則留言？（8 秒內可復原）'))return;
  const removed={};removed[id]=m;
  if(!m.re)Object.entries(boardStore).forEach(([k,r])=>{if(r&&r.re===id)removed[k]=r;});
  Object.keys(removed).forEach(k=>delete boardStore[k]);persistBoard();renderBoard();
  offerUndo('已刪除留言',()=>{Object.assign(boardStore,removed);persistBoard();renderBoard();});
}
function toggleBoardPin(id){const m=boardStore[id];if(!m)return;boardStore[id]={...m,pin:!m.pin};persistBoard();renderBoard();}
function toggleBoardDone(id){const m=boardStore[id];if(!m)return;boardStore[id]={...m,done:m.done?null:{by:boardName(),at:new Date().toISOString()}};persistBoard();renderBoard();}
/* 雲端帶來家人的新留言：右上角數字更新，並跳出一行提示 */
function onBoardRemote(prev){
  const me=accountKey();
  const fresh=boardMsgs().filter(m=>!prev[m.id]&&m.acct!==me).sort((a,b)=>String(a.at).localeCompare(String(b.at)));
  if(document.getElementById('boardPage'))renderBoard();
  updateBoardBadge();
  try{checkLostAlerts();}catch(e){}
  if(fresh.length&&!document.getElementById('boardPage')){
    const m=fresh[fresh.length-1];
    offerUndo(`💬 ${m.name||'家人'}${m.re?'回覆':'留言'}：${String(m.text||'📷 照片').slice(0,30)}${fresh.length>1?`（共 ${fresh.length} 則新留言）`:''}`,null);
  }
}
document.addEventListener('DOMContentLoaded',()=>setTimeout(updateBoardBadge,300));
setInterval(()=>{if(document.getElementById('boardPage'))renderBoard();},60000);

/* =====================================================================
   hk44：日落時間、集合點＋我走散了、JR 停駛備案、倒推起床時間
   ===================================================================== */
/* ---------- 日出日落（不用網路，用天文公式算；誤差約 1–2 分） ---------- */
function sunTimes(lat,lon,iso){
  const r=Math.PI/180,d=new Date(iso+'T03:00:00Z');
  const n=Math.round((d-Date.UTC(2000,0,1,12))/864e5);
  const Js=n-lon/360,M=(357.5291+0.98560028*Js)%360;
  const C=1.9148*Math.sin(M*r)+0.02*Math.sin(2*M*r)+0.0003*Math.sin(3*M*r);
  const L=(M+C+180+102.9372)%360;
  const Jt=2451545+Js+0.0053*Math.sin(M*r)-0.0069*Math.sin(2*L*r);
  const dec=Math.asin(Math.sin(L*r)*Math.sin(23.44*r));
  const cw=(Math.sin(-0.833*r)-Math.sin(lat*r)*Math.sin(dec))/(Math.cos(lat*r)*Math.cos(dec));
  if(cw<-1||cw>1)return null;
  const w=Math.acos(cw)/r;
  const toJST=J=>{const ms=(J-2440587.5)*864e5;const t=new Date(ms+9*3600e3);return String(t.getUTCHours()).padStart(2,'0')+':'+String(t.getUTCMinutes()).padStart(2,'0');};
  return {rise:toJST(Jt-w/360),set:toJST(Jt+w/360)};
}
function daySun(i){
  try{const cs=DAY_CITIES[i]||['Sapporo'];const c=CITIES[cs[cs.length-1]];return sunTimes(c.lat,c.lon,dayISO(i));}catch(e){return null;}
}
const SUN_OUTDOOR=/公園|散步|雪原|神社|神宮|湖畔|纜車|山頂|雪林|冰濤祭（白天）|冰濤祭白天|溫泉街/;
const SUN_NIGHT_OK=/夜|燈|點燈|花火|夜景|あかり|晚餐|入住|休息|回飯店|回旅館/;
/* 時間表上：戶外行程（非夜間活動）在天黑後還沒結束，就提醒 */
function sunWarnFor(rows,k,sun){
  if(!sun)return '';const r=rows[k];if(!r.t)return '';
  const title=r.text.split('｜')[0];
  if(!SUN_OUTDOOR.test(title)||SUN_NIGHT_OK.test(title))return '';
  const next=rows.slice(k+1).find(x=>x.t);const end=next?hhmmToMin(next.t):hhmmToMin(r.t)+90;
  const set=hhmmToMin(sun.set);
  if(end>set+10)return `<i class="tl-warn sun">🌇 ${sun.set} 天黑，這段後半會在天黑後：路面更滑，帶手機手電筒</i>`;
  return '';
}

/* ---------- 集合點＋我走散了 ---------- */
const MEET_SUGGEST={
  0:'新千歲機場 國內線航廈 2F 中央綜合服務台',
  1:'冰濤祭 會場入口（售票處旁）',
  2:'札幌電視塔正下方（大通西 1 丁目）',
  3:'湖の栖 飯店大廳',
  4:'湖の栖 飯店大廳',
  5:'湖の栖 飯店大廳（上午）／白色戀人公園 鐘塔正門（傍晚）',
  6:'日航札幌 飯店大廳（去二條市場時：大通站 34 號出口）',
  7:'小樽運河 淺草橋（運河觀光案內所前）',
  8:'南樽市場 入口',
  9:'北海道神宮 本殿前的手水舍',
  10:'莫埃來沼公園 玻璃金字塔 1 樓大廳'
};
var meetStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_meet'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistMeet(){safeSetItem('hokkaido_meet',meetStore);}
function meetFor(i){const m=meetStore[i]||{};return {place:m.place||MEET_SUGGEST[i]||'今晚住的飯店大廳',time:m.time||'',note:m.note||'',custom:!!m.place};}
function meetCardHTML(i){
  if(typeof i!=='number'||!days[i])return '';
  const m=meetFor(i);
  return `<div class="meet-card"><div class="mc-main"><span class="mc-ico">📍</span><div class="mc-text"><small>走散了就回這裡${m.custom?'':'（建議）'}</small><b>${escHtml(m.place)}</b>${m.time||m.note?`<span>${m.time?`⏰ ${escHtml(m.time)} 集合`:''}${m.time&&m.note?'・':''}${escHtml(m.note)}</span>`:''}</div></div>
  <div class="mc-btns"><a class="mc-map" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(m.place.replace(/（.*?）/g,' '))}" target="_blank" rel="noopener">🗺 地圖</a><button type="button" onclick="editMeet(${i})">✏️ 改</button><button type="button" class="mc-lost" onclick="iAmLost(${i})">📣 我走散了</button></div></div>`;
}
function editMeet(i){
  const m=meetFor(i);
  openFormModal({title:`集合點：D${days[i].dayNum}・${days[i].date}`,fields:[
    {id:'place',label:'走散了就回哪裡（越具體越好：哪個門、哪個招牌下）',value:m.custom?m.place:'',placeholder:m.place},
    {id:'time',label:'約幾點集合（可空白）',value:m.time,placeholder:'例如 16:30'},
    {id:'note',label:'補充（可空白）',value:m.note,placeholder:'例如 雪祭人很多，30 分鐘沒找到就先回飯店'}],saveText:'儲存',
    onSave:v=>{const prev=meetStore[i];if(!v.place&&!v.time&&!v.note)delete meetStore[i];else meetStore[i]={place:v.place||'',time:v.time||'',note:v.note||''};persistMeet();refreshMeetCard();
      offerUndo('已更新集合點',()=>{if(prev===undefined)delete meetStore[i];else meetStore[i]=prev;persistMeet();refreshMeetCard();});}});
}
/* hk82：「走散了」不再每天出現在行程上，改成 ⚙️ 裡的功能；旅行中自動開今天，其他時候開正在看的那天 */
let _meetDay=0;
function refreshMeetCard(){const s=document.getElementById('meetPanelSlot');if(!s)return;const d=days[_meetDay];document.getElementById('meetPanelDay').textContent=`${d.date}（${d.weekday}）`;s.innerHTML=meetCardHTML(_meetDay);}
function closeMeetPanel(){document.getElementById('meetPanel')?.remove();}
function openMeetPanel(){
  closeMeetPanel();
  const t=tripTodayIndex();_meetDay=t>=0?t:(typeof activeDay==='number'?activeDay:lastNumericDay);
  const w=document.createElement('div');w.id='meetPanel';w.className='edit-confirm meet-panel';
  w.innerHTML='<div class="ec-card" role="dialog" aria-modal="true" aria-label="走散了怎麼辦"><div class="mp-head"><b>走散了怎麼辦</b><button type="button" data-close>關閉</button></div><div class="mp-day"><button type="button" data-step="-1">‹ 前一天</button><strong id="meetPanelDay"></strong><button type="button" data-step="1">後一天 ›</button></div><div id="meetPanelSlot"></div><p>按「我走散了」，會把訊息傳到留言板，家人的畫面會跳紅色提醒。</p></div>';
  document.body.appendChild(w);
  w.addEventListener('click',e=>{if(e.target===w||e.target.closest('[data-close]'))return closeMeetPanel();const s=e.target.closest('[data-step]');if(s){_meetDay=Math.min(days.length-1,Math.max(0,_meetDay+Number(s.dataset.step)));refreshMeetCard();}});
  refreshMeetCard();
}
function iAmLost(i){
  const m=meetFor(i);
  if(!confirm('要把你現在的位置傳給家人嗎？\n\n會發在「家庭留言板」，也可以再轉傳到 LINE。'))return;
  showToast('正在找你的位置…（請允許「位置」權限）');
  const post=(loc)=>{
    const lines=['📍 我走散了！'];
    if(loc)lines.push(`我現在在這裡：https://www.google.com/maps/search/?api=1&query=${loc.lat.toFixed(6)},${loc.lng.toFixed(6)}`,`（誤差約 ${Math.round(loc.acc)} 公尺）`);
    else lines.push('（抓不到位置）');
    lines.push(`我會往集合點走：${m.place}`);
    const text=lines.join('\n');
    const id=newBoardId();boardStore[id]={name:boardName(),acct:accountKey(),text,img:'',at:new Date().toISOString(),pin:true,lost:true,loc:loc?{lat:+loc.lat.toFixed(6),lng:+loc.lng.toFixed(6),acc:Math.round(loc.acc)}:null,meet:m.place};persistBoard();
    try{updateBoardBadge();}catch(e){}
    const after=navigator.onLine?'已發到留言板':'目前沒網路，有網路時會自動送出；也可以直接打電話';
    if(navigator.share){navigator.share({text}).then(()=>showToast(after)).catch(()=>showToast(after));}
    else{try{navigator.clipboard&&navigator.clipboard.writeText(text).catch(()=>{});}catch(e){}alert(after+'。\n\n位置訊息也已複製，可以貼到 LINE。');}
  };
  if(!navigator.geolocation){post(null);return;}
  navigator.geolocation.getCurrentPosition(p=>post({lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy}),()=>post(null),{enableHighAccuracy:true,timeout:15000,maximumAge:60000});
}

/* ---------- JR 停駛／交通中斷備案（時間、價格皆為估計，以當天公告為準） ---------- */
const BK_LINKS={jr:['JR 運行情報','https://www3.jrhokkaido.co.jp/webunkou/'],road:['道路情報','https://northern-road.ceri.go.jp/navi/'],chuo:['中央巴士','https://www.chuo-bus.co.jp/'],hokto:['北都交通','https://www.hokto.co.jp/'],donan:['道南巴士','https://www.donanbus.co.jp/'],cts:['新千歲機場航班','https://www.new-chitose-airport.jp/']};
const BACKUP_LEGS={
  0:[{leg:'新千歲機場 → 支笏湖',main:'水之謌免費接駁 約 50 分（要預約）',alts:['計程車：約 45 分，約 ¥10,000–13,000（機場計程車招呼站）','中央巴士「支笏湖線」：班次很少，先查時刻','大雪時山路慢，跟旅館說一聲會晚到'],links:['chuo','road']}],
  2:[{leg:'千歲站 → 札幌（JR）',main:'JR 約 30–40 分',alts:['JR 停駛：改到新千歲機場搭「機場連絡巴士」到札幌站前，約 70–80 分（中央巴士・北都交通）','計程車：千歲 → 札幌約 1 小時，約 ¥16,000–20,000','巴士站會大排長龍，長輩先找地方坐，一人去排隊'],links:['jr','chuo','hokto']}],
  3:[{leg:'札幌 → 洞爺湖（接駁車）',main:'湖の栖接駁車 約 2.5–3 小時（經中山峠）',alts:['接駁車停駛（中山峠大雪封路）：JR 特急北斗 札幌 → 洞爺 約 1 小時 50 分，再搭道南巴士到洞爺湖溫泉約 20 分（或問飯店能不能到洞爺站接）','JR 也停：不要硬走，先在札幌多住一晚，打給「湖の栖」改日期','計程車太遠（約 4 萬日圓以上），不建議'],links:['jr','donan','road']}],
  5:[{leg:'洞爺湖 → 札幌（道南巴士）',main:'12:40 東町上車，15:30 到札幌站前',alts:['中山峠大雪封路、巴士停駛：計程車到 JR 洞爺站（約 10–20 分，¥2,300–3,000）＋JR 特急北斗到札幌（每人 ¥6,690；14:09、15:30 等班次）','JR 也停：請「湖の栖」協助延住，札幌的飯店打電話說明','當天改走「B 大雪・札幌站室內逛」計畫'],links:['donan','jr','road']}],
  6:[{leg:'札幌 → 錢函（JR）',main:'JR 函館本線 約 30 分',alts:['JR 停駛：計程車 札幌 → 錢函 約 35–45 分，約 ¥9,000–12,000（日航札幌樓下就有計程車）','JR 只開到手稻：手稻站搭計程車約 15–20 分，約 ¥4,000–5,000','先打給 山鄉春 Villa，請他們調整接駁時間'],links:['jr','road']}],
  7:[{leg:'錢函 → 小樽（JR）',main:'JR 約 25 分',alts:['JR 停駛：請 Villa 幫忙叫計程車，錢函 → 小樽 約 30 分，約 ¥6,000–8,000','行李多時直接坐計程車到 OMO5 寄放，再去逛'],links:['jr','road']}],
  9:[{leg:'小樽 → 札幌（JR）',main:'JR 約 40 分',alts:['JR 停駛：中央巴士「高速おたる号」小樽站前 → 札幌站前，約 60–70 分，班次多','計程車：約 1 小時，約 ¥15,000–18,000','下午的藻岩山可能也停，改「B 風雪・JR塔」計畫'],links:['jr','chuo','road']}],
  10:[{leg:'札幌 → 新千歲機場（JR）',main:'JR 快速エアポート 約 40 分',alts:['JR 停駛：機場巴士（中央巴士・北都交通）札幌站前 → 新千歲，約 70–80 分；巴士站會排很長，比原定再提早 1.5–2 小時出門','計程車：約 1 小時，約 ¥17,000–20,000','先查華航 CI131 航班是否延誤；大雪時航班常延誤或取消'],links:['jr','chuo','hokto','cts']}]
};
function backupCardHTML(i){
  const legs=BACKUP_LEGS[i];if(!legs)return '';
  const lv=(()=>{try{return snowLevel(daySnowInfo(i));}catch(e){return 0;}})();
  const open=lv>=2;
  return `<details class="backup-card${open?' hi':''}"${open?' open':''}><summary><span>🚃 JR 停駛怎麼辦</span><small>${open?'這天預報大雪，先看一下':'移動日備案・點開看'}</small></summary>
  ${legs.map(l=>`<div class="bk-leg"><b>${escHtml(l.leg)}</b><p class="bk-main">平常：${escHtml(l.main)}</p><ul>${l.alts.map(a=>`<li>${escHtml(a)}</li>`).join('')}</ul><div class="bk-links">${l.links.map(k=>`<a href="${BK_LINKS[k][1]}" target="_blank" rel="noopener">${BK_LINKS[k][0]} ›</a>`).join('')}</div></div>`).join('')}
  <p class="bk-note">時間與車資都是估計，以當天公告與現場為準。</p></details>`;
}

/* ---------- 倒推起床時間 ---------- */
const BACK_PRESET={
  0:{place:'桃園機場第二航廈（華航報到）',target:'06:05',travel:60,wait:0,checkout:0,bf:0,ready:40,tip:'國際線建議起飛前 2.5 小時到機場；從家裡到機場要多久請自己改'},
  1:{place:'冰濤祭會場（旅泊者限定券 白天重遊）',target:'10:00',travel:10,wait:0,checkout:0,tip:'從水之謌走過去很近；憑 2/4 晚上同一張票入場，10:00–12:00'},
  3:{place:'カナモトホール前（湖の栖接駁車，大通西 1 丁目）',target:'12:45',travel:15,wait:10,checkout:15,tip:'12:45 集合、13:00 出發（以飯店確認為準）；從日航搭計程車約 10 分，已多留 10 分提早到'},
  5:{place:'湖の栖 早餐',target:'08:00',travel:0,wait:0,checkout:0,bf:0,tip:'這天在飯店待到退房時間，不用早起；退房後逛溫泉街，12:40 在東町搭巴士'},
  6:{place:'二條市場',target:'09:15',travel:10,wait:5,checkout:0,tip:'計程車約 10 分，走地下約 25 分。改去場外市場的話，地下鐵＋走路約 25 分'},
  7:{place:'錢函站（搭 JR 往小樽）',target:'10:30',travel:15,wait:10,checkout:15,tip:'住宿接駁車到車站；在車站買票、等車留 10 分'},
  8:{place:'元祖雷除志ん古',target:'08:45',travel:15,wait:0,checkout:0,bf:90,tip:'早餐先在飯店吃一點（6:30 開始），7:40 走去三角市場吃海鮮丼；計程車約 10 分；南樽市場 9:00 才開。選 B（先看煤油燈）的話，目標改成 08:40 北一硝子三號館'},
  9:{place:'小樽站（JR 往札幌）',target:'10:00',travel:15,wait:10,checkout:15,tip:'飯店這天沒有含早餐，前一晚先買好；OMO5 走到小樽站約 15 分，下雪路滑'},
  10:{place:'飯店大門（計程車往莫埃來沼公園）',target:'08:25',travel:0,wait:5,checkout:15,tip:'莫埃來沼公園玻璃金字塔 9:00 開；最晚 11:30 要搭 JR 去機場，下大雪就不去'}
};
var backplanStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_backplan'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistBackplan(){safeSetItem('hokkaido_backplan',backplanStore);}
function backSnowMin(i){try{const lv=snowLevel(daySnowInfo(i));return lv>=2?20:lv>=1?10:0;}catch(e){return 0;}}
function backDefaults(i){
  const p=BACK_PRESET[i]||{};
  let target=p.target,place=p.place;
  if(!target){const r=parseTimeline(timelineText(i)).find(r=>r.t&&r.t>='08:30'&&!/早餐/.test(r.text));target=r?r.t:'09:00';place=r?r.text.split('｜')[0]:'';}
  return {place:place||'',target,travel:p.travel??15,wait:p.wait??5,checkout:p.checkout??0,bf:p.bf??45,ready:p.ready??50,snow:backSnowMin(i),tip:p.tip||''};
}
function calcBack(v){
  const T=hhmmToMin(v.target);if(T==null)return null;
  const depart=T-(+v.travel||0)-(+v.wait||0)-(+v.snow||0);
  const coStart=depart-(+v.checkout||0);
  const bfStart=coStart-(+v.bf||0);
  const wake=bfStart-(+v.ready||0);
  return {wake:minToHHMM(wake),bf:+v.bf?minToHHMM(bfStart):'',checkout:+v.checkout?minToHHMM(coStart):'',depart:minToHHMM(depart),target:v.target,bfStart};
}
function backResultHTML(i,v){
  const c=calcBack(v);if(!c)return '<p class="bp-err">請填目標時間，例如 10:00</p>';
  const rows=[['⏰','起床',c.wake,`梳洗、穿雪衣 ${v.ready} 分`]];
  if(c.bf)rows.push(['🍳','早餐',c.bf,`${v.bf} 分`]);
  if(c.checkout)rows.push(['🧳','退房',c.checkout,`${v.checkout} 分（檢查房間、保險箱、充電器）`]);
  rows.push(['🚪','出發',c.depart,`交通 ${v.travel} 分${+v.wait?`＋等車／買票 ${v.wait} 分`:''}${+v.snow?`＋下雪多留 ${v.snow} 分`:''}`]);
  rows.push(['📍','抵達',c.target,escHtml(v.place||'')]);
  const warn=[];
  if(c.bf&&c.bfStart<hhmmToMin('06:30'))warn.push('飯店早餐多半 6:30 或 7:00 才開：可以前一晚買便利商店早餐，或問飯店能不能準備早餐盒。');
  if(hhmmToMin(c.wake)<hhmmToMin('05:30'))warn.push('很早起：前一晚把衣服、證件、行李先準備好。');
  return `<ol class="bp-list">${rows.map(r=>`<li><span class="bp-ico">${r[0]}</span><b>${r[2]}</b><span class="bp-lab">${r[1]}</span><small>${r[3]}</small></li>`).join('')}</ol>${warn.map(w=>`<p class="bp-warn">${w}</p>`).join('')}`;
}
function openBackPlanner(i){
  document.getElementById('backPlanSheet')?.remove();
  const saved=backplanStore[i];const d=backDefaults(i);const v={...d,...(saved||{})};
  if(!saved)v.snow=d.snow;
  const f=(id,label,val,unit,attr='')=>`<label class="bp-f"><span>${label}</span><span class="bp-in"><input data-k="${id}" ${attr} value="${escAttr(String(val??''))}">${unit?`<em>${unit}</em>`:''}</span></label>`;
  const w=document.createElement('div');w.id='backPlanSheet';w.className='sheet-wrap';
  w.innerHTML=`<div class="sheet" role="dialog" aria-label="倒推起床時間"><div class="sheet-grab"></div><div class="sheet-head"><b>⏰ 倒推幾點起床・D${days[i].dayNum} ${days[i].date}</b><button type="button" data-close aria-label="關閉">✕</button></div><div class="sheet-body bp-body">
    <p class="bp-intro">填「幾點一定要到哪裡」，自動算出幾點起床、吃早餐、退房、出門。</p>
    <div class="bp-form">${f('target','幾點要到',v.target,'',`type="time" step="300"`)}${f('place','要到哪裡',v.place,'','type="text"')}
    ${f('travel','路上要多久',v.travel,'分','type="number" inputmode="numeric" min="0" step="5"')}${f('wait','等車／買票',v.wait,'分','type="number" inputmode="numeric" min="0" step="5"')}
    ${f('snow','下雪多留',v.snow,'分','type="number" inputmode="numeric" min="0" step="5"')}${f('checkout','退房',v.checkout,'分','type="number" inputmode="numeric" min="0" step="5"')}
    ${f('bf','早餐',v.bf,'分','type="number" inputmode="numeric" min="0" step="5"')}${f('ready','起床到能出門',v.ready,'分','type="number" inputmode="numeric" min="0" step="5"')}</div>
    ${d.tip?`<p class="bp-tip">💡 ${escHtml(d.tip)}</p>`:''}${d.snow&&!saved?`<p class="bp-tip">❄ 這天預報${d.snow>=20?'大雪':'會下雪'}，已自動多留 ${d.snow} 分。</p>`:''}
    <div class="bp-result" id="bpResult"></div>
    <div class="bp-actions"><button type="button" class="sheet-btn primary" data-act="save">存起來（家人也看得到）</button><button type="button" class="sheet-btn" data-act="tl">寫進這天時間表</button>${saved?'<button type="button" class="sheet-btn" data-act="del">刪掉這個計畫</button>':''}</div>
  </div></div>`;
  const read=()=>{const o={};w.querySelectorAll('[data-k]').forEach(x=>{o[x.dataset.k]=x.type==='number'?Math.max(0,parseInt(x.value||'0',10)||0):x.value.trim();});return o;};
  const upd=()=>{w.querySelector('#bpResult').innerHTML=backResultHTML(i,read());};
  w.addEventListener('input',upd);
  w.addEventListener('click',ev=>{
    if(ev.target===w||ev.target.closest('[data-close]')){w.remove();return;}
    const a=ev.target.closest('[data-act]');if(!a)return;const o=read();const c=calcBack(o);if(!c){alert('請先填目標時間');return;}
    if(a.dataset.act==='save'||a.dataset.act==='tl'){const prev=backplanStore[i];backplanStore[i]={...o,wake:c.wake,depart:c.depart};persistBackplan();
      if(a.dataset.act==='tl')writeBackToTimeline(i,o,c);else{showToast(`已存：${c.wake} 起床、${c.depart} 出發`);offerUndo('已存倒推計畫',()=>{if(prev===undefined)delete backplanStore[i];else backplanStore[i]=prev;persistBackplan();userRender();});}
      w.remove();userRender();}
    if(a.dataset.act==='del'){if(!confirm('刪掉這天的倒推計畫？（時間表不會改）'))return;delete backplanStore[i];persistBackplan();w.remove();userRender();}
  });
  document.body.appendChild(w);upd();
}
function writeBackToTimeline(i,o,c){
  const T=hhmmToMin(o.target);
  let rows=parseTimeline(timelineText(i)).filter(r=>!(r.t&&hhmmToMin(r.t)<T&&/^(旅館)?早餐|^退房|^起床/.test(r.text)));
  const add=[{t:c.wake,text:'起床｜倒推計畫'}];
  if(c.bf)add.push({t:c.bf,text:'早餐'});
  if(c.checkout)add.push({t:c.checkout,text:'退房｜檢查房間、保險箱、充電器'});
  add.push({t:c.depart,text:`出發${o.place?' → '+o.place:''}｜${o.target} 要到`});
  if(!rows.some(r=>r.t===o.target))add.push({t:o.target,text:o.place||'抵達'});
  saveTimelineRows(i,rows.concat(add),'已寫進時間表');
}
function backChipHTML(i){
  const out=[];const b=backplanStore[i];
  if(b&&b.wake)out.push(`<button type="button" class="bp-chip" onclick="openBackPlanner(${i})">⏰ 今天 <b>${escHtml(b.wake)}</b> 起床・<b>${escHtml(b.depart)}</b> 出發${b.place?` → ${escHtml(b.place)}`:''}</button>`);
  const n=backplanStore[i+1];
  if(n&&n.wake&&days[i+1])out.push(`<button type="button" class="bp-chip tomorrow" onclick="openBackPlanner(${i+1})">🌙 明天 <b>${escHtml(n.wake)}</b> 起床（${escHtml(n.depart)} 出發），今晚早點睡、先整理行李</button>`);
  return out.join('');
}

/* =====================================================================
   hk42：加到主畫面——手機上主動提示＋依手機／瀏覽器顯示步驟
   ===================================================================== */
function installEnv(){
  const ua=navigator.userAgent||'';
  const ios=/iphone|ipad|ipod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const inApp=/Line\/|FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|; wv\)/i.test(ua);
  const samsung=/SamsungBrowser/i.test(ua);
  const iosOther=ios&&/CriOS|FxiOS|EdgiOS/i.test(ua);
  const mobile=ios||/Android/i.test(ua);
  return {ios,inApp,samsung,iosOther,mobile,android:/Android/i.test(ua)};
}
function installStepsHTML(){
  const e=installEnv();
  const li=a=>`<ol class="inst-steps">${a.map(s=>`<li>${s}</li>`).join('')}</ol>`;
  let head='',steps;
  if(e.inApp){
    head='<p class="inst-warn">你現在是在 LINE／Facebook 裡面開的網頁，這裡沒辦法加到主畫面。</p>';
    steps=e.ios?li(['點右下角（或右上角）的 <b>⋯</b> 或 <b>分享</b>','選「<b>用 Safari 開啟</b>」','到 Safari 後，再按下面的步驟加到主畫面']):li(['點右上角的 <b>⋮</b>','選「<b>用其他瀏覽器開啟</b>」或「<b>以 Chrome 開啟</b>」','到 Chrome 後，再按下面的步驟加到主畫面']);
  }else if(e.ios){
    steps=li([`點畫面${e.iosOther?'右上角':'最下面'}的 <b>分享</b> <span class="inst-ico">⬆︎</span>（方框加向上箭頭）`,'往下滑，點「<b>加入主畫面</b>」','右上角點「<b>新增</b>」，主畫面就會出現小山雀圖示']);
  }else if(e.samsung){
    steps=li(['點右下角的 <b>☰</b> 選單','點「<b>新增頁面至</b>」→「<b>主畫面</b>」','點「<b>新增</b>」']);
  }else{
    steps=li(['點右上角的 <b>⋮</b>','點「<b>加到主畫面</b>」或「<b>安裝應用程式</b>」','點「<b>安裝</b>」或「<b>新增</b>」']);
  }
  return head+steps+'<p class="inst-why">加到主畫面後，點小山雀圖示就能打開，像一般 App 一樣全螢幕，沒有網路時也能看行程；也才能收到打烊提醒的通知。</p>';
}
function openInstallGuide(){
  if(deferredInstall){doNativeInstall();return;}
  document.getElementById('installGuide')?.remove();
  const w=document.createElement('div');w.id='installGuide';w.className='sheet-wrap';
  w.innerHTML=`<div class="sheet" role="dialog" aria-label="加到主畫面"><div class="sheet-grab"></div><div class="sheet-head"><b>📲 加到主畫面</b><button type="button" data-close aria-label="關閉">✕</button></div><div class="sheet-body inst-body"><div class="inst-icon"><img src="images/icon-192.png" alt=""><span>雪羽慢旅</span></div>${installStepsHTML()}</div></div>`;
  w.addEventListener('click',ev=>{if(ev.target===w||ev.target.closest('[data-close]'))w.remove();});
  document.body.appendChild(w);
}
async function doNativeInstall(){
  if(!deferredInstall){openInstallGuide();return;}
  const p=deferredInstall;deferredInstall=null;
  try{p.prompt();const r=await p.userChoice;if(r&&r.outcome==='accepted')showToast('好了！主畫面會出現小山雀圖示 🐦');}catch(e){openInstallGuide();}
  closeToolsSheet();
}
window.addEventListener('appinstalled',()=>showToast('已加到主畫面 🐦'));

/* =====================================================================
   hk40：打烊提醒（6）＋旅行回憶頁（5）
   ===================================================================== */
/* ---------- 打烊提醒：時間取自景點的「營業／開放時間」欄位（可在景點卡上自己改） ---------- */
function closeTimeOf(text){
  const s=String(text||'');if(!s)return null;
  const T='(\\d{1,2})[:：](\\d{2})';
  let m=s.match(new RegExp('(末班|最後入場|最後入館|入場截止)[^\\d]{0,4}'+T));
  if(m)return {t:`${m[2].padStart(2,'0')}:${m[3]}`,label:m[1]==='末班'?'末班':'最後入場'};
  m=s.match(new RegExp('(打烊|閉館|關門|營業至)[^\\d]{0,4}'+T));
  if(m)return {t:`${m[2].padStart(2,'0')}:${m[3]}`,label:'打烊'};
  m=s.match(new RegExp(T+'\\s*[–\\-~〜～至]\\s*'+T));
  if(m)return {t:`${m[3].padStart(2,'0')}:${m[4]}`,label:'打烊'};
  return null;
}
function closingSpotsFor(dayIdx){
  if(typeof dayIdx!=='number'||!days[dayIdx])return [];
  const out=[];
  ['main','life'].forEach(lt=>getNaturalList(dayIdx,lt).forEach(o=>{
    if(['hotel','transport'].includes(o.spot.cat))return;
    const c=closeTimeOf(currentFieldValue(o.key,'hours',o.spot.hours));if(!c)return;
    const name=currentFieldValue(o.key,'name',o.spot.name)||o.spot.name;
    if(!out.some(x=>x.key===o.key))out.push({key:o.key,name,short:String(name).replace(/[（(].*$/,'').trim(),...c});
  }));
  return out.sort((a,b)=>a.t.localeCompare(b.t));
}
function closeMatchRow(spots,title){
  const t=String(title||'');
  return spots.find(s=>s.short&&(t.includes(s.short)||(s.short.length>=4&&t.includes(s.short.slice(0,4)))));
}
function remainText(min){if(min<=0)return '已過';const h=Math.floor(min/60),m=min%60;return h?`還有 ${h} 小時${m?` ${m} 分`:''}`:`還有 ${m} 分鐘`;}
function closingCardHTML(dayIdx){
  try{
    if(typeof tripTodayIndex!=='function'||tripTodayIndex()!==dayIdx)return '';
    const list=closingSpotsFor(dayIdx);if(!list.length)return '';
    const now=hhmmToMin(nowHHMM());
    const rows=list.map(s=>{const rem=hhmmToMin(s.t)-now;const cls=rem<=0?'gone':rem<=60?'soon':'';
      return `<li class="${cls}"><b>${escHtml(s.short)}</b><span class="cc-t">${s.label==='末班'?'末班 ':'約 '}${s.t}${s.label==='末班'?'':' '+s.label}</span><em>${rem<=0?(s.label==='末班'?'已過末班':'已打烊'):remainText(rem)}</em></li>`;}).join('');
    const urgent=list.some(s=>{const r=hhmmToMin(s.t)-now;return r>0&&r<=60;});
    return `<div class="close-card${urgent?' urgent':''}"><div class="cc-head">⏰ 今天會打烊的地方<small>時間是參考，出發前確認</small></div><ul>${rows}</ul></div>`;
  }catch(e){return '';}
}
function refreshClosingCard(){const s=document.getElementById('dayCloseSlot');if(s&&typeof activeDay==='number')s.innerHTML=closingCardHTML(activeDay);}
/* 時間表上：排的時間太接近打烊（30 分內）或已經過了，就標出來 */
function timelineCloseWarn(spots,r){
  if(!r.t)return '';const s=closeMatchRow(spots,r.text.split('｜')[0]);if(!s)return '';
  const gap=hhmmToMin(s.t)-hhmmToMin(r.t);
  if(gap<0)return `<i class="tl-warn bad">⚠️ ${s.label==='末班'?'末班':'約'} ${s.t}${s.label==='末班'?'':' 打烊'}，排的時間已經過了</i>`;
  if(gap<=30)return `<i class="tl-warn">⏰ ${s.label==='末班'?'末班':'約'} ${s.t}${s.label==='末班'?'':' 打烊'}，只剩 ${gap} 分鐘</i>`;
  return '';
}
function closeAlertOn(){try{return localStorage.getItem('hokkaido_close_alert')!=='0';}catch(e){return true;}}
function toggleCloseAlert(){
  const on=!closeAlertOn();try{localStorage.setItem('hokkaido_close_alert',on?'1':'0');}catch(e){}
  showToast(on?'打烊提醒：開':'打烊提醒：關');
  const b=document.querySelector('#toolsSheet [data-act="closealert"]');if(b)b.textContent='打烊提醒：'+(on?'開':'關');
}
async function askNotifyPermission(){
  if(!('Notification' in window)){alert('這支手機的瀏覽器不支援通知。iPhone 請先「加入主畫面」，從主畫面打開再試一次。');return;}
  try{const r=await Notification.requestPermission();showToast(r==='granted'?'好的！打烊、家人走散時會跳通知':'沒有開啟通知，提醒會只顯示在畫面上');}catch(e){}
  const b=document.querySelector('#toolsSheet [data-act="notify"]');if(b)b.textContent=notifyBtnText();
}
function notifyBtnText(){if(!('Notification' in window))return '這支手機不支援跳通知';return Notification.permission==='granted'?'✅ 已允許跳通知':'允許手機跳通知';}
function fireCloseAlert(msg){
  showToast(msg);
  try{if('Notification' in window&&Notification.permission==='granted'){
    const opt={body:msg,icon:'images/icon-192.png',badge:'images/icon-192.png',tag:'close-'+msg.slice(0,12)};
    if(navigator.serviceWorker&&navigator.serviceWorker.ready)navigator.serviceWorker.ready.then(r=>r.showNotification('⏰ 快打烊了',opt)).catch(()=>{try{new Notification('⏰ 快打烊了',opt);}catch(e){}});
    else new Notification('⏰ 快打烊了',opt);}}catch(e){}
}
function checkClosingAlerts(){
  try{
    refreshClosingCard();
    if(!closeAlertOn())return;
    const ti=tripTodayIndex();if(ti<0)return;
    const spots=closingSpotsFor(ti);if(!spots.length)return;
    const now=hhmmToMin(nowHHMM()),iso=dayISO(ti);
    let fired={};try{fired=JSON.parse(localStorage.getItem('hokkaido_close_fired'))||{};}catch(e){}
    if(fired.day!==iso)fired={day:iso,keys:[]};
    const rows=parseTimeline(timelineText(ti));
    spots.forEach(s=>{
      const rem=hhmmToMin(s.t)-now;
      /* 時間表上這一項早就排過了（開始超過 90 分鐘），大概已經去過，就不吵 */
      const row=rows.find(r=>r.t&&closeMatchRow([s],r.text.split('｜')[0]));
      if(row&&hhmmToMin(row.t)+90<now)return;
      [60,30].forEach(th=>{const k=s.key+'@'+th;
        if(rem<=th&&rem>th-15&&!fired.keys.includes(k)){fired.keys.push(k);
          fireCloseAlert(`${s.short}${s.label==='末班'?' 末班 ':' 約 '}${s.t}${s.label==='末班'?'':' 打烊'}，還剩 ${rem} 分鐘`);}
      });
    });
    try{localStorage.setItem('hokkaido_close_fired',JSON.stringify(fired));}catch(e){}
  }catch(e){}
}
setInterval(checkClosingAlerts,60000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')setTimeout(checkClosingAlerts,1500);});
document.addEventListener('DOMContentLoaded',()=>setTimeout(checkClosingAlerts,4000));

/* ---------- 旅行回憶頁：每天的回顧、景點照片、路線圖、留言板照片，可列印／存成 PDF ---------- */
function tokyoDateOf(iso){const t=new Date(iso);if(isNaN(t))return '';return new Date(t.getTime()+9*3600e3).toISOString().slice(0,10);}
/* hk80：只收旅行期間上傳的照片（出發前放在景點卡上的是參考圖，不算回憶）；同一張只出現一次 */
function photoDay(u){const m=String(u||'').match(/\/(20\d\d-\d\d-\d\d)\//);return m?m[1]:'';}
function isTripPhoto(u){
  if(!u||/^images\/|^snowbird\//.test(String(u)))return false;
  const d=photoDay(u);if(d)return d>='2027-02-03';   /* 上傳日期是 UTC，2/4 清晨會算成 2/3 */
  return Date.now()>=Date.UTC(2027,1,3,16);
}
function photoId(u){return String(u||'').split(/[?#]/)[0].split('/').pop()||String(u);}
function memoriesFor(d,seen=new Set()){
  const photos=[];const add=(url,cap)=>{const id=String(url).startsWith('data:')?url:photoId(url);if(seen.has(id))return;seen.add(id);photos.push({url,cap});};
  const reviews=Object.values(reviewStore[d]||{}).filter(r=>r&&(r.text||r.img||r.mood)).sort((a,b)=>String(a.at||'').localeCompare(String(b.at||'')));
  reviews.forEach(r=>{if(r.img)seen.add(photoId(r.img));});
  Object.entries(photoStore||{}).forEach(([k,arr])=>{
    if(!Array.isArray(arr)||!arr.length)return;
    let day=null;try{day=spotDayOf(k);if(day==null&&typeof planOf==='function')day=planOf(k);}catch(e){}
    if(day!==d)return;
    const sp=spotByKey(k);const nm=sp?(currentFieldValue(k,'name',sp.name)||sp.name):'';
    arr.filter(isTripPhoto).forEach(u=>add(u,nm));
  });
  (routeMapStore[d]||[]).filter(isTripPhoto).forEach(u=>add(u,'路線圖'));
  const iso=dayISO(d);
  boardMsgs().filter(m=>m.img&&tokyoDateOf(m.at)===iso).forEach(m=>add(m.img,`${m.name||'家人'}・留言板`));
  return {reviews,photos};
}
function memoriesAll(){const seen=new Set();return days.map((_,d)=>memoriesFor(d,seen));}
/* 只在標點後面換行，地名不會被切開 */
function memPh(t){return (String(t||'').match(/[^，、・。]+[，、・。]*/g)||[]).map(x=>`<i class="mem-ph">${escHtml(x)}</i>`).join('');}
function memDayHTML(d,mem){
  const day=days[d],{reviews,photos}=mem;
  const has=reviews.length||photos.length;
  const rv=reviews.map(r=>{const ms=moodList(r.mood).map(moodInfo).filter(Boolean);
    return `<div class="mem-rv"><div class="mem-rv-head">${ms.length?ms.map(mi=>`<img src="${mi.img}" alt="${escAttr(mi.label)}" title="${escAttr(mi.label)}">`).join(''):''}<b>${escHtml(r.name||'家人')}</b>${ms.length?`<small>${ms.map(mi=>escHtml(mi.label)).join('、')}</small>`:''}</div>${r.text?`<p>${escHtml(r.text)}</p>`:''}${r.img?`<img class="mem-rv-img" src="${escAttr(r.img)}" alt="" loading="lazy" onclick="openAttachModal('${escAttr(r.img)}')">`:''}</div>`;}).join('');
  const ph=photos.length?`<div class="mem-grid">${photos.map(x=>`<figure><img src="${escAttr(x.url)}" alt="${escAttr(x.cap)}" loading="lazy" onclick="openAttachModal('${escAttr(x.url)}')">${x.cap?`<figcaption>${escHtml(x.cap)}</figcaption>`:''}</figure>`).join('')}</div>`:'';
  return `<section class="mem-day${has?'':' empty'}"><div class="mem-day-head"><img src="${DAY_ICON_IMG[d]}" alt="" loading="lazy"><div><small>DAY ${String(day.dayNum).padStart(2,'0')}・${day.date}（${day.weekday}）</small><b>${memPh(day.title)}</b>${day.dayDesc?`<span>${memPh(day.dayDesc)}</span>`:''}${has?'':'<em class="mem-none">還沒有回顧或照片</em>'}</div></div>${has?rv+ph:''}</section>`;
}
function openMemories(){
  closeMemories();
  const w=document.createElement('div');w.id='memoriesPage';w.className='board-page mem-page';
  const mems=memoriesAll();let nR=0,nP=0;mems.forEach(m=>{nR+=m.reviews.length;nP+=m.photos.length;});
  w.innerHTML=`<div class="bd-top"><button type="button" class="bd-back" onclick="closeMemories()" aria-label="關閉">‹ 返回</button><b>📸 旅行回憶</b><button type="button" class="mem-print" onclick="printMemories()">🖨️ <span class="mem-pl">列印／</span>存 PDF</button></div>
  <div class="bd-scroll"><div class="mem-cover"><img src="images/logo.webp" alt="" onerror="this.remove()"><h2>雪羽慢旅・北海道 2027</h2><p>2/4 – 2/14・${nR} 篇回顧・${nP} 張照片</p>${(nR||nP)?'':'<p class="mem-hint">'+(new Date()<new Date(2027,1,4)?'還沒出發，所以這裡先空著。':'')+'2/4 開始，每天寫的「今日回顧」、旅途中上傳的照片和留言板的照片，都會自動整理到這裡。出發前放在景點卡上的參考圖不會算進來。</p>'}<label class="mem-toggle"><input type="checkbox" id="memHideEmpty" ${nR||nP?'checked':''}> 只顯示有內容的日子</label></div>
  <div class="mem-days">${days.map((_,d)=>memDayHTML(d,mems[d])).join('')}</div></div>`;
  document.body.appendChild(w);document.body.classList.add('board-open','mem-open');
  const t=w.querySelector('#memHideEmpty');const apply=()=>w.classList.toggle('hide-empty',t.checked);t.onchange=apply;apply();
}
function closeMemories(){const w=document.getElementById('memoriesPage');if(w){w.remove();document.body.classList.remove('mem-open');if(!document.getElementById('boardPage')&&!document.getElementById('surpriseSheet'))document.body.classList.remove('board-open');}}
function printMemories(){
  const w=document.getElementById('memoriesPage');if(!w)return;
  /* 先讓所有照片載入完再列印 */
  const imgs=[...w.querySelectorAll('img')];imgs.forEach(i=>i.loading='eager');
  Promise.race([Promise.all(imgs.map(i=>i.complete?1:new Promise(r=>{i.onload=i.onerror=r;}))),new Promise(r=>setTimeout(r,6000))]).then(()=>window.print());
}

/* 逛吃地圖在 placemap.js */
/* ---- 初次渲染 ---- */
renderDayChips();
renderDayContent();
renderPackList();
renderShopList();
renderTodos();

/* ============ 頁面初始化 ============ */
renderRulesList();
renderDocsList();
updateNetStatus();
simplifyMetServiceButton();
removeUnneededUtilityUI();
renderWeatherFromCache();
loadLiveWeather();



/* 雪況與祭典地圖：可新增、改名、替換與刪除。 */
let foliageMapStore = JSON.parse(localStorage.getItem('hokkaido_foliage_maps')) || [];
foliageMapStore = foliageMapStore.map((item,i)=> typeof item==='string' ? {url:item,title:`雪況地圖 ${i+1}`} : item);
function persistFoliageMaps(){ safeSetItem('hokkaido_foliage_maps',foliageMapStore); }
/* (v54 已改寫) */
async function handleFoliageMapUpload(e){
  const files=[...(e.target.files||[])];
  for(const f of files){ try{foliageMapStore.push({url:await uploadMediaFile(f,'foliage-maps'),title:f.name.replace(/\.[^.]+$/,'')});}catch(err){reportUploadError(err);} }
  try{persistFoliageMaps();}catch(err){alert('圖片容量過大，請先刪除舊地圖或改用較小截圖。');}
  e.target.value=''; renderFoliageMaps();
}
function editFoliageMap(i){ const next=prompt('修改地圖名稱',foliageMapStore[i].title||''); if(next===null)return; foliageMapStore[i].title=next.trim()||`雪況地圖 ${i+1}`; persistFoliageMaps(); renderFoliageMaps(); }
async function replaceFoliageMap(e,i){ const f=e.target.files&&e.target.files[0]; e.target.value=''; if(!f)return; try{foliageMapStore[i].url=await uploadMediaFile(f,'foliage-maps');persistFoliageMaps();renderFoliageMaps();}catch(err){reportUploadError(err);} }
function removeFoliageMap(i){ if(!confirm('刪除這張雪況地圖？'))return;const removed=foliageMapStore.splice(i,1)[0];persistFoliageMaps();renderFoliageMaps();offerUndo('已刪除雪況地圖',()=>{foliageMapStore.splice(i,0,removed);persistFoliageMaps();renderFoliageMaps();});}
document.addEventListener('DOMContentLoaded',renderFoliageMaps);




/* ============ hk8：環線頁「11 天一覽」 ============ */
function renderRouteTimeline(){
  const el=document.getElementById('routeTimeline');if(!el)return;
  el.innerHTML=days.map((d,i)=>{
    const hotel=(d.moreSpots||[]).find(s=>s.cat==='hotel');
    const hotelName=hotel?(currentFieldValue(moreKey(i,(d.moreSpots||[]).indexOf(hotel)),'name',hotel.name)||hotel.name):'返家';
    return `<button type="button" class="rt-day" onclick="setTab('itinerary');setActiveDay(${i})">
      <img class="rt-ic" src="${DAY_ICON_IMG[i]}" alt="" loading="lazy">
      <span class="rt-body"><span class="rt-date">DAY ${String(d.dayNum).padStart(2,'0')} · ${d.date}（${d.weekday}）</span>
      <strong class="rt-title">${escHtml(d.title)}</strong>
      <span class="rt-route">${wrapWords(d.enRegion)}</span>
      <span class="rt-hotel">🛏 <span class="rt-hn">${wrapName(hotelName)}</span></span></span></button>`;}).join('');
}
renderRouteTimeline();

/* hk9：單機預覽模式啟動時，把以前存在 localStorage 的 Base64 照片搬進 Cache Storage，釋放空間 */
if(!CLOUD_CONFIGURED&&'caches' in window){
  window.addEventListener('load',()=>setTimeout(async()=>{
    try{
      const hasB64=Object.keys(localStorage).some(k=>k.startsWith('hokkaido_')&&/data:image\//.test(localStorage.getItem(k)||''));
      if(!hasB64)return;
      if(navigator.serviceWorker&&!navigator.serviceWorker.controller)return; /* 等 Service Worker 接手後的下一次開啟再搬 */
      await migrateLegacyMediaToCloud();
      if(typeof safeRenderDayContent==='function')safeRenderDayContent();
    }catch(e){console.warn('本機照片搬移失敗',e);}
  },1500));
}
/* 行程頁最下方的小雪雀換成新的角落小雪雀插圖 */
CRITTER_IMGS.length=0;for(let i=1;i<=8;i++)CRITTER_IMGS.push(`snowbird/assets/snowbird-0${i}.webp`);

/* 11 天一覽：記住收合狀態 */
(function(){const d=document.querySelector('.route-timeline-card');if(!d)return;
  try{if(localStorage.getItem('hokkaido_rt_open')==='0')d.open=false;}catch(e){}
  d.addEventListener('toggle',()=>{try{localStorage.setItem('hokkaido_rt_open',d.open?'1':'0')}catch(e){}});})();

/* 京都 v106：上方工具列（★／編輯／字放大／⚙️）捲動後固定在畫面最上面；
   下方導覽列依瀏覽器實際可見範圍往上抬（Samsung 瀏覽器有時會被手機導覽列蓋住） */
(function pinToolsAndNav(){
  function init(){
    const top=document.querySelector('#main-header .header-top');if(!top||!('IntersectionObserver' in window))return;
    const sentinel=document.createElement('div');sentinel.className='tools-sentinel';top.parentNode.insertBefore(sentinel,top);
    const holder=document.createElement('div');holder.className='tools-holder';top.parentNode.insertBefore(holder,top.nextSibling);
    let pinned=false;
    const place=()=>{if(!pinned)return;const app=document.querySelector('.app')||document.body;const r=app.getBoundingClientRect();
      const bar=document.querySelector('.edit-mode-bar');let bh=0;if(bar&&getComputedStyle(bar).display!=='none'){const br=bar.getBoundingClientRect();bh=br.height;}
      top.style.left=r.left+'px';top.style.width=r.width+'px';const st=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sys-top'))||0;top.style.top=(bh+st)+'px';document.documentElement.style.setProperty('--pin-top',Math.round(bh+st+top.offsetHeight)+'px');};
    const setPinned=on=>{if(on===pinned)return;pinned=on;
      if(on){holder.style.height=top.offsetHeight+'px';document.body.classList.add('tools-pinned');place();}
      else{document.body.classList.remove('tools-pinned');holder.style.height='0';top.style.left=top.style.width=top.style.top='';document.documentElement.style.removeProperty('--pin-top');}};
    new IntersectionObserver(es=>es.forEach(e=>setPinned(!e.isIntersecting&&e.boundingClientRect.top<0)),{threshold:0}).observe(sentinel);
    let raf=0;const later=()=>{if(raf)return;raf=requestAnimationFrame(()=>{raf=0;place();});};
    window.addEventListener('resize',later);window.addEventListener('scroll',later,{passive:true});document.addEventListener('click',()=>setTimeout(place,50),true);
  }
  function navGap(){
    const vv=window.visualViewport;if(!vv)return;
    const gap=window.innerHeight-(vv.height+vv.offsetTop);
    /* 太大的差距通常是鍵盤打開，不跟著抬 */
    document.documentElement.style.setProperty('--vv-gap',(gap>0&&gap<140?Math.round(gap):0)+'px');
  }
  if(window.visualViewport){visualViewport.addEventListener('resize',navGap);visualViewport.addEventListener('scroll',navGap);}
  window.addEventListener('resize',navGap);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{init();navGap();});else{init();navGap();}
})();

/* 京都 v108：有些手機（例如 Samsung）把安裝的 App 畫到狀態列和底部按鈕下面，卻不告訴網頁要留多少空間。
   偵測到「App 高度＝整個螢幕高度」且瀏覽器回報 0 時，自己留出上下空間；⚙️ 裡也可以手動開關。 */
function sysPadMode(){try{return localStorage.getItem('hokkaido_sys_pad')||'auto';}catch(e){return 'auto';}}
function applySysInsets(){
  const root=document.documentElement;
  const probe=document.createElement('div');probe.style.cssText='position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);';
  document.body.appendChild(probe);const cs=getComputedStyle(probe);const envT=parseFloat(cs.paddingTop)||0,envB=parseFloat(cs.paddingBottom)||0;probe.remove();
  const portrait=window.innerHeight>window.innerWidth;
  const fullScreen=portrait&&screen.height&&Math.abs(window.innerHeight-screen.height)<=6;
  const mode=sysPadMode();
  const on=mode==='on'||(mode==='auto'&&fullScreen&&envT<1&&envB<1);
  root.style.setProperty('--sys-top',on?'32px':'0px');
  root.style.setProperty('--sys-bottom',on?'48px':'0px');
  document.body.classList.toggle('sys-pad',on);
}
function cycleSysPad(){
  const order={auto:'on',on:'off',off:'auto'};const next=order[sysPadMode()]||'auto';
  try{localStorage.setItem('hokkaido_sys_pad',next);}catch(e){}
  applySysInsets();
  const lbl={auto:'自動',on:'開（一定留空間）',off:'關'};if(typeof showToast==='function')showToast('上下留空間：'+lbl[next]);
  const b=document.querySelector('#toolsSheet [data-act="syspad"]');if(b)b.textContent='上下留空間：'+lbl[next];
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',applySysInsets);else applySysInsets();
window.addEventListener('resize',()=>setTimeout(applySysInsets,100));

/* hk14：主程式跑完的記號（給 index.html 的啟動檢查用） */
window.__appReady=true;

/* =====================================================================
   hk47：家人按「我走散了」→ 其他人跳紅色提醒＋震動＋通知；可按「已經找到了」
   ===================================================================== */
function mediaMissingNote(){let n=0;try{n=+localStorage.getItem('hokkaido_media_missing')||0;}catch(e){}
  return n?`<p class="sheet-note">ℹ️ 有 ${n} 張很早以前的照片，原檔在另一台手機／電腦上，這台看不到。資料都保留著；那台裝置打開網站時會自動補上傳，不用處理。</p>`:'';}
function isLostMsg(m){return !!(m&&(m.lost||/^📍 我走散了/.test(String(m.text||''))));}
function lostAck(){try{return JSON.parse(localStorage.getItem('hokkaido_lost_ack')||'{}')||{};}catch(e){return {};}}
function setLostAck(id){const a=lostAck();a[id]=Date.now();try{localStorage.setItem('hokkaido_lost_ack',JSON.stringify(a));}catch(e){}}
function activeLostAlerts(){
  const me=accountKey(),ack=lostAck(),now=Date.now();
  return boardMsgs().filter(m=>isLostMsg(m)&&!m.found&&!m.done&&m.acct!==me&&!ack[m.id]&&now-new Date(m.at).getTime()<6*3600000)
    .sort((a,b)=>String(b.at).localeCompare(String(a.at)));
}
function lostMapUrl(m){if(m.loc)return `https://www.google.com/maps/search/?api=1&query=${m.loc.lat},${m.loc.lng}`;const x=String(m.text||'').match(/https:\/\/www\.google\.com\/maps\/[^\s]+/);return x?x[0]:'';}
function checkLostAlerts(){
  if(document.body.classList.contains('family-locked'))return;
  const list=activeLostAlerts();
  const cur=document.getElementById('lostAlert');
  if(!list.length){if(cur)cur.remove();return;}
  const m=list[0];
  if(cur&&cur.dataset.id===m.id)return;
  if(cur)cur.remove();
  showLostAlert(m);
}
function showLostAlert(m){
  const map=lostMapUrl(m);
  const meet=m.meet||((String(m.text||'').match(/我會往集合點走：(.+)/)||[])[1]||'');
  const mins=Math.max(0,Math.round((Date.now()-new Date(m.at).getTime())/60000));
  const w=document.createElement('div');w.id='lostAlert';w.className='lost-alert';w.dataset.id=m.id;w.setAttribute('role','alertdialog');
  w.innerHTML=`<div class="lost-box">
    <div class="lost-title">📍 ${escHtml(m.name||'家人')} 走散了！</div>
    <div class="lost-time">${mins<1?'剛剛':mins+' 分鐘前'}發出</div>
    ${meet?`<div class="lost-meet">會往集合點走：<b>${escHtml(meet)}</b></div>`:''}
    ${m.loc?`<div class="lost-acc">位置誤差約 ${m.loc.acc} 公尺</div>`:(map?'':'<div class="lost-acc">（沒有抓到位置）</div>')}
    <div class="lost-actions">
      ${map?`<a class="lost-btn primary" href="${escHtml(map)}" target="_blank" rel="noopener">🗺️ 看位置（地圖）</a>`:''}
      <button type="button" class="lost-btn found">✅ 已經找到了</button>
      <button type="button" class="lost-btn ok">我知道了（我去找）</button>
    </div></div>`;
  w.querySelector('.found').onclick=()=>{if(boardStore[m.id]){boardStore[m.id].found=true;boardStore[m.id].done={by:boardName(),at:new Date().toISOString()};persistBoard();}setLostAck(m.id);w.remove();showToast('已通知大家：找到了 🎉');checkLostAlerts();};
  w.querySelector('.ok').onclick=()=>{setLostAck(m.id);w.remove();checkLostAlerts();};
  document.body.appendChild(w);
  try{navigator.vibrate&&navigator.vibrate([400,200,400,200,700]);}catch(e){}
  try{if('Notification' in window&&Notification.permission==='granted'){
    const body=`${meet?'會往集合點走：'+meet+'。':''}點開看位置`;
    const opt={body,icon:'images/icon-192.png',badge:'images/icon-192.png',tag:'lost-'+m.id,requireInteraction:true,vibrate:[400,200,400]};
    const t=`📍 ${m.name||'家人'} 走散了！`;
    if(navigator.serviceWorker&&navigator.serviceWorker.ready)navigator.serviceWorker.ready.then(r=>r.showNotification(t,opt)).catch(()=>{try{new Notification(t,opt);}catch(e){}});
    else new Notification(t,opt);}}catch(e){}
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')setTimeout(()=>{try{checkLostAlerts();}catch(e){}},1200);});
window.addEventListener('load',()=>setTimeout(()=>{try{checkLostAlerts();}catch(e){}},2500));

/* hk52：啟動時把同一間住宿的舊資料補到共用那份 */
window.addEventListener('load',()=>setTimeout(()=>{try{if(mergeHotelAliasData()&&typeof safeRenderDayContent==='function')safeRenderDayContent();}catch(e){console.warn(e);}},1200));
window.addEventListener('load',()=>setTimeout(()=>{try{if(!SUPABASE_URL&&hideRetiredSpotsOnce())safeRenderDayContent();}catch(e){console.warn(e);}},1300));

/* =====================================================================
   hk80：唯讀模式真正鎖定。只看行程時，會改到全家資料的動作一律擋下並把按鈕藏起來。
   仍可使用：勾選清單、收藏、留言板、今日回顧、MaMa 新增筆記、我走散了。
   ===================================================================== */
const LOCKED_ACTIONS=['editStayTimes','addPackItem','addShopItem','addRuleItem','delPack','delShop','delRule','changeQty','changeShopQty','handleShopPhoto','removeShopImg','setShopCat','setShopLocation','handleRulePhoto','removeRuleImg','toggleDocConfirmed','handleDocPhoto','removeDocImg','editSpotField','clearSpotField','openSpotEditModal','saveSpotEditModal','resetSpotEditModal','deleteBuiltInInfo','editBuiltInInfo','toggleEditNote','toggleEditSpot','addNote','editNote','deleteNote','addNoteImage','addNoteCardImages','moveNote','hideFixedSpot','restoreFixedSpots','addCustomSpot','delCustomSpot','saveSpotEdit','moveSpot','moveBlock','handleRouteMapUpload','removeRouteMap','addTransportExtra','removeTransportExtra','handleTransportImageUpload','renameTransportImage','removeTransportImage','handlePhoto','movePhoto','removePhoto','setCoverPhoto','setDetailPhoto','hideOrigPhoto','restoreOrigPhoto','openPhotoPosEditor','editTransportCard','deleteTransportCard','addTransportCard','restoreTransportCards','editTransportStep','deleteTransportStep','restoreTransportSteps','addTransportStep','editCustomTransport','deleteCustomTransport','addEatShop','addEatShopAt','editEatShop','deleteEatShop','moveEatArea','editEatArea','addEatArea','renameEatArea','deleteEatArea','restoreEatShopItem','editShopItem','editPackItem','editLive','deleteLive','addLive','restoreLive','deleteMamaEntry','saveSurpriseFromForm','deleteSurprise','restoreSurprises','openPlanModal','unplanItem','planTodayQuick','addStayForDay','copyPrevStay','openNavFixModal','editResvLink','editDriverInfo','addSubSpot','editSubSpot','deleteSubSpot','addSubSpotImgs','removeSubSpotImg','openSpotDayModal','addTodo','editTodo','deleteTodo','decideDayPlan','editTimeline','editTimelineRow','resetTimeline','writeBackToTimeline','editMeet','setPlacePos','clearPlacePos','placePickFor','editPlaceUg','editMarks','handleFoliageMapUpload','editFoliageMap','replaceFoliageMap','removeFoliageMap','toggleFoliageFeatured','restoreBackupFile','restoreBackupFromObject'];
(function lockReadOnly(){
  const hide=[];
  LOCKED_ACTIONS.forEach(n=>{
    const fn=window[n];if(typeof fn!=='function'){console.warn('鎖定清單找不到',n);return;}
    window[n]=function(...a){
      if(currentUiMode()!=='edit'){
        const ev=a.find(x=>x&&x.preventDefault&&x.target);if(ev&&ev.target.type==='file')ev.target.value='';
        showToast('🔒 現在只能看。要修改請按上面的「✎ 編輯」');return;
      }
      return fn.apply(this,a);
    };
    hide.push(`body.mode-travel button[onclick*="${n}("]`);
  });
  hide.push(`body.mode-travel button[onclick*="getElementById('file-"]`,'body.mode-travel .bp-actions [data-act]','body.mode-travel #toolsSheet [data-act="restore"]');
  const st=document.createElement('style');st.id='lockStyle';st.textContent=hide.join(',')+'{display:none!important}';document.head.appendChild(st);
  safeRenderDayContent();
})();
try{routeInit();}catch(e){console.warn(e);window._routeReady=true;}
