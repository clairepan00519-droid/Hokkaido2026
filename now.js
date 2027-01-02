/* hk140：旅途中「現在怎麼辦？」（試用版）。
   整個功能都看這支手機的開關，預設關閉；關掉就是原本的畫面。不存雲端、不改行程資料。 */
const NW_KEY='hokkaido_now_v1';
function nwOn(){try{return localStorage.getItem(NW_KEY)==='1';}catch(e){return false;}}
function nwLive(){return nwOn()&&tripNow();}
function nwSet(on){
  try{on?localStorage.setItem(NW_KEY,'1'):localStorage.removeItem(NW_KEY);}catch(e){}
  nwClose();nwCloseQueue();
  if(on){
    setTab('itinerary');
    if(tripTodayIndex()<0){if(!tripPv){setActiveDay(7);startTripPreview();}setTripPv('day',7);setTripPv('time','12:00');showToast('已打開試用版，先用 2/11 中午預覽');}
    else{if(currentUiMode()==='edit')setUiMode('travel');setActiveDay(tripTodayIndex());showToast('已打開試用版');}
    setTimeout(()=>window.scrollTo({top:0,behavior:'instant'}),120);
  }else{if(tripPv)endTripPreview();showToast('已回到上一版');}
  safeRenderDayContent();updateNextStop();
}
/* 預覽時用預覽的日期和時間，平常用日本現在時間（欄位都用 getUTC* 讀） */
function nwWhen(add=0){
  let d=jstNow();
  if(tripPv){const [m,dd]=days[tripPv.day].date.split('/').map(Number),[h,mi]=tripPv.time.split(':').map(Number);d=new Date(Date.UTC(2027,m-1,dd,h,mi));}
  return new Date(d.getTime()+add*60000);
}
const nwHM=d=>`${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;

/* ---------- 起點 ---------- */
const NW_ST=[['札幌站',43.0683,141.3515],['大通站',43.0606,141.3545],['薄野站',43.0556,141.3536],['JR 小樽站',43.19812,140.9938],['JR 南小樽站',43.1869,141.0078],['JR 錢函站',43.1436,141.1575],['洞爺湖溫泉 巴士總站',42.56475,140.8178],['新千歲機場站',42.78765,141.6805]];
const nw={tab:'',from:''};
function nwStop(){
  const i=tvDay(),L=nextStops(i).map(s=>({...s,pos:s.pos||(placeByKey(s.key)||{}).pos||(geoOf(s.name)||{}).pos})),n=hhmmToMin(tvNow())-10;
  let k=L.findIndex(x=>!x.t||hhmmToMin(x.t)>=n);if(k<0)k=L.length-1;
  return L.slice(k).find(x=>x.pos)||L.slice(0,k).reverse().find(x=>x.pos)||null;
}
function nwStay(){return dayStays(tvDay())[0]||null;}
function nwAnchors(){
  const s=nwStop(),c=!tripPv&&pmMeUsable()?myLoc:s?s.pos:{lat:PM_REGION.sapporo[1][0],lng:PM_REGION.sapporo[1][1]},out={};
  if(!tripPv&&pmMeUsable())out.me={pos:myLoc,label:'目前位置'};
  if(s)out.next={pos:s.pos,label:s.name};
  const st=[...NW_ST.map(x=>({n:x[0],pos:{lat:x[1],lng:x[2]}})),...ST_EXITS.map(e=>({n:exitName(e).split(' ')[0],pos:e.pos}))].map(x=>({...x,m:distM(c,x.pos)})).sort((a,b)=>a.m-b.m)[0];
  if(st&&st.m<8000)out.stn={pos:st.pos,label:st.n};
  const h=pmHotelNear(c);if(h&&distM(h.pos,c)<20000)out.hotel={pos:h.pos,label:hotelShort(h)};
  return out;
}
function nwAnchor(){const A=nwAnchors(),k=nw.from&&A[nw.from]?nw.from:A.me?'me':A.next?'next':Object.keys(A)[0];return {...A[k],k,all:A};}
const nwOrg=a=>({me:true,pos:a.pos,label:a.label});

/* ---------- 挑地點：到達時還開著、走得到的，最多三個 ---------- */
const NW_MAX=20;
const NW_MALL=/百貨|東急|大丸|Stellar Place（|moyuk|モユク|AEON|地下街|BISSE|ビッセ|PARCO|三越|購物中心|商場/i;
const NW_IN_SPOT=/紅磚|舊本廳舍|恋人パーク|美術館|三號館|玻璃金字塔|水族/;
const NW_SEAT=/珈琲|喫茶|cafe|café|カフェ|森彦|岡田屋|LeTAO|White Cosy|おしるこ|ぱんけーき/i,NW_STAND=/BAKE|ポールタウン店|どんぐり/i;
function nwMin(org,o){const m=goMin(org,o);return m==null?999:m;}
function nwPool(org,f,max=NW_MAX,skip=[]){
  const seen=new Set(),out=[];
  placeAll().forEach(o=>{
    if(!o.pos||o.kind==='stay'||skip.includes(o.key)||isCancelledSpot(o.key,spotByKey(o.key))||distM(org.pos,o.pos)>max*80)return;
    const nm=sn(o.name);if(seen.has(nm))return;
    const x=f(o);if(!x)return;const m=nwMin(org,o);if(m>max)return;
    const st=openState(o.hours,nwWhen(m));if(st.s==='closed')return;
    seen.add(nm);out.push({o,m,st,why:x.why,sc:m+(x.sc||0)+(st.s==='?'?15:0)+(st.soon?8:0)});
  });
  return out.sort((a,b)=>a.sc-b.sc);
}
const nwCat=o=>o.kind==='eat'||o.kind==='shop'?gallCat(o):'';
const NW_PICK={
  weather:org=>nwPool(org,o=>{
    if(!(o.kind==='shop'&&!/堺町通|Seicomart|狸小路商店街/.test(o.name))&&!(o.kind==='spot'&&NW_IN_SPOT.test(o.name)))return null;
    let ug=false;if(pmRegionAt(o.pos)==='sapporo')try{ug=/地下直達/.test(placeExitText(o.key,o.name));}catch(e){}
    const mall=NW_MALL.test(o.name);return {why:ug?'走地下就到，不用淋雪':mall?'室內很大，可以慢慢逛':'在室內，等雪小一點再走',sc:(ug?-8:0)+(mall?-5:0)};}),
  sit:org=>nwPool(org,o=>{
    if(o.kind!=='eat'||nwCat(o)!=='甜點咖啡'||NW_STAND.test(o.name))return null;
    const s=NW_SEAT.test(o.name);return {why:s?'咖啡甜點店，可以坐下休息':'甜點店，進去先看有沒有位子',sc:s?0:6};}),
  queue:org=>{const s=nwStop(),h=nwWhen().getUTCHours(),tea=h>=14&&h<17;
    return nwPool(org,o=>{if(o.kind!=='eat')return null;const c=nwCat(o),sweet=c==='甜點咖啡';return {why:c==='其他'?'走得到，現在有開':`改吃${c}`,sc:sweet&&!tea?25:0};},NW_MAX,s&&s.key?[s.key]:[]);}
};
function nwVary(L,same){   /* 三張盡量不同種類 */
  const out=[],c={};L.forEach(x=>{const k=nwCat(x.o)||x.o.kind;if(out.length<3&&(same||!c[k])){c[k]=1;out.push(x);}});
  L.forEach(x=>{if(out.length<3&&!out.includes(x))out.push(x);});return out.sort((a,b)=>a.sc-b.sc);
}
function nwStText(st){return st.s==='open'?`<em class="${st.soon?'soon':'ok'}">${st.soon?'快打烊':'營業中'}・${escHtml(st.t)}</em>`:'<em>時間要先確認</em>';}
function nwCard(x){
  const q=jsQuote(x.o.key);
  return `<article class="nw-card"><button type="button" class="nw-c-main" onclick="nwDetail('${q}')"><b>${wrapName(x.o.name)}</b><span><strong>走路 ${x.m} 分</strong>${nwStText(x.st)}</span><small>${wrapWords(x.why)}</small></button><a href="${escAttr(mapsLink(x.o.nav||x.o.name))}" target="_blank" rel="noopener">導航</a></article>`;
}
function nwDetail(key){nwClose();nwCloseQueue();openSpotDetail(key);}
const nwRow=(t,sub,btn)=>`<article class="nw-card"><div class="nw-c-main"><b>${wrapName(t)}</b><small>${wrapWords(sub)}</small></div>${btn}</article>`;
function nwWcUrl(a){return a.k==='me'?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent('トイレ'):`https://www.google.com/maps/search/${encodeURIComponent('トイレ')}/@${a.pos.lat},${a.pos.lng},17z`;}
function nwNearUrl(a,q){return `https://www.google.com/maps/search/${encodeURIComponent(q)}/@${a.pos.lat},${a.pos.lng},16z`;}

/* ---------- 底部面板 ---------- */
const NW_IC={
  weather:'<path d="M7 15a4 4 0 1 1 .8-7.9A5 5 0 0 1 17.5 9 3 3 0 0 1 17 15M8 19h.01M12 18v3M16 19h.01"/>',
  sit:'<path d="M5 9h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10h2a2 2 0 0 1 0 5h-2M8 3v3M12 3v3"/>',
  queue:'<circle cx="6" cy="7" r="2"/><circle cx="12" cy="7" r="2"/><circle cx="18" cy="7" r="2"/><path d="M4 19v-6h4v6M10 19v-6h4v6M16 19v-6h4v6"/>',
  wc:'<circle cx="7" cy="5" r="2"/><circle cx="17" cy="5" r="2"/><path d="M5 20v-6H4V9h6v5H9v6M17 9l-3 7h2v4h2v-4h2zM12 3v18"/>',
  lost:'<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.500-6 11-6 11zM10.300 8.500a1.800 1.800 0 1 1 2.500 1.700c-.6.3-.8.6-.8 1.100M12 13.600h.01"/>',
  hotel:'<path d="M4 11l8-7 8 7v9H4zM10 20v-6h4v6"/>'
};
const NW_TABS=[['weather','天氣變差'],['sit','想坐下'],['queue','排太長<wbr>店沒開'],['wc','廁所'],['lost','迷路走散'],['hotel','回飯店']];
function nwOpen(){
  nwClose();nw.tab='';nw.from='';const w=document.createElement('div');w.id='nwSheet';w.className='sheet-wrap nw-wrap';
  w.addEventListener('click',e=>{if(e.target===w)nwClose();});document.body.appendChild(w);nwDraw();
  /* 已經允許過定位的手機才自動抓；沒允許過的，按「目前位置」才會問 */
  if(!tripPv&&navigator.permissions&&navigator.geolocation)navigator.permissions.query({name:'geolocation'}).then(r=>{if(r.state==='granted')nwLocate(true);}).catch(()=>{});
}
function nwClose(){document.getElementById('nwSheet')?.remove();}
function nwTab(k){nw.tab=k;nwDraw();document.getElementById('nwOut')?.scrollIntoView({block:'nearest'});}
function nwFrom(k){if(k==='me'&&!nwAnchors().me){nwLocate();return;}nw.from=k;nwDraw();}
let _nwLocT=0;
function nwLocate(quiet){
  if(tripPv){showToast('預覽中不抓你的位置，出發後才會用');return;}
  if(!navigator.geolocation){if(!quiet)showToast('這支手機的瀏覽器不能定位');return;}
  const id=++_nwLocT;if(!quiet)showToast('正在找你的位置…');
  navigator.geolocation.getCurrentPosition(p=>{
    myLoc={lat:p.coords.latitude,lng:p.coords.longitude,acc:Math.round(p.coords.accuracy||0),at:Date.now()};
    if(id!==_nwLocT||!document.getElementById('nwSheet'))return;
    if(!pmMeUsable()){if(!quiet)showToast('你現在離行程地點很遠，先用下一站當起點');return;}
    if(!quiet)nw.from='me';nwDraw();
  },()=>{if(!quiet)showToast('抓不到位置。請允許定位，或先選車站、飯店');},{enableHighAccuracy:true,timeout:12000,maximumAge:60000});
}
function nwOut(a){
  const org=nwOrg(a),t=nw.tab;
  if(t==='lost'){
    const m=meetFor(tvDay()),s=nwStay();
    return nwRow(m.place,`先回集合點${m.time?'，'+m.time+' 集合':'，在那裡等家人'}`,`<a href="${escAttr(mapsLink(m.place.replace(/（.*?）/g,' ')))}" target="_blank" rel="noopener">導航</a>`)
      +nwRow('通知家人我走散了','把你的位置傳到留言板，家人會看到提醒','<button type="button" class="warn" onclick="nwLost()">通知</button>')
      +(s?nwRow('給司機看飯店','真的找不到就搭計程車回飯店','<button type="button" onclick="nwDriver()">打開</button>'):'');
  }
  if(t==='hotel'){
    const s=nwStay();if(!s)return nwRow('新千歲機場','今天回家，直接去機場',`<a href="${escAttr(mapsLink('新千歳空港 国内線ターミナル'))}" target="_blank" rel="noopener">導航</a>`);
    const o=placeByKey(s.key),p=(o&&o.pos)||(geoOf(s.name)||{}).pos,go=(mode)=>`https://www.google.com/maps/dir/?api=1&travelmode=${mode}&destination=${encodeURIComponent((DRIVER_INFO.find(([k,v])=>s.name.includes(k)&&v.ja)||[0,{}])[1].ja||s.nav||s.name)}`;
    const m=p?nwMin(org,{key:s.key,pos:p,name:s.name}):null,far=m!=null&&m>PM_WALK_MAX,dr=p?driveMin(org.pos,p):null;
    const A=[[far?99:m||15,nwRow(m==null?'走路回去':far?'走路太遠':`走路 ${m} 分`,far?'建議搭車或計程車':daySnowy(tvDay())?'今天雪大，走慢一點':'看地圖走回去',`<a href="${go('walking')}" target="_blank" rel="noopener">導航</a>`)],
      [far?20:30,nwRow('搭電車、巴士','看下一班幾點、在哪裡上車',`<a href="${go('transit')}" target="_blank" rel="noopener">導航</a>`)],
      [far?25:31,nwRow(`計程車${dr!=null&&dr<=60?`約 ${dr} 分`:''}`,'把飯店名稱和地址拿給司機看','<button type="button" onclick="nwDriver()">打開</button>')]].sort((x,y)=>x[0]-y[0]);
    return `<p class="nw-note">今晚住：${wrapName(s.name)}</p>`+A.map(x=>x[1]).join('');
  }
  let P=NW_PICK[t](org);if(t==='weather')P=P.filter((x,i)=>!P.slice(0,i).some(y=>distM(x.o.pos,y.o.pos)<25));   /* 同一棟只出現一次 */
  const L=nwVary(P);
  const q=t==='sit'?'カフェ':t==='queue'?'レストラン':'ショッピングセンター';
  let h=L.length?L.map(nwCard).join(''):`<p class="nw-note">走路 ${NW_MAX} 分內，我們的清單裡沒有現在開著的店。</p>`;
  /* 溫泉區、錢函附近店很少：清單不夠時，補「回飯店休息」 */
  const s=nwStay(),hp=s&&((placeByKey(s.key)||{}).pos||(geoOf(s.name)||{}).pos);
  if(t!=='queue'&&L.length<3&&hp){const m=nwMin(org,{key:s.key,pos:hp,name:s.name});if(m<=NW_MAX){const c=nwRow(hotelShort(s),`走路 ${m} 分，回飯店裡休息`,`<a href="${escAttr(mapsLink(s.nav))}" target="_blank" rel="noopener">導航</a>`);h=L.length?h+c:c;}}
  if(t==='queue'){const e=nwQueueAt(a);if(e)h+=`<button type="button" class="nw-more" onclick="nwQueue('${jsQuote(e.key)}')">還是想吃 ${escHtml(e.name.split(/[\s（(]/)[0])}：分工排隊</button>`;}
  if(t==='weather')h+=`<a class="nw-more" href="${BK_LINKS.jr[1]}" target="_blank" rel="noopener">看 JR 有沒有停駛</a>`;
  return h+`<a class="nw-more" href="${escAttr(nwNearUrl(a,q))}" target="_blank" rel="noopener">用 Google 地圖找附近其他的</a>`;
}
function nwDraw(){
  const w=document.getElementById('nwSheet');if(!w)return;const a=nwAnchor(),A=a.all,y=(w.querySelector('.sheet')||{}).scrollTop||0;
  const chip=(k,t)=>k!=='me'&&!A[k]?'':`<button type="button" class="${a.k===k?'on':''}" aria-pressed="${a.k===k}" onclick="nwFrom('${k}')">${t}</button>`;
  w.innerHTML=`<div class="sheet" role="dialog" aria-modal="true" aria-label="現在怎麼辦"><div class="sheet-grab"></div><div class="sheet-head"><b>現在怎麼辦？</b><button type="button" onclick="nwClose()" aria-label="關閉">✕</button></div>
    <div class="nw-grid">${NW_TABS.map(([k,t])=>k==='wc'?`<a href="${escAttr(nwWcUrl(a))}" target="_blank" rel="noopener">${GALL_IC(NW_IC[k])}<span>${t}</span></a>`:`<button type="button" class="${nw.tab===k?'on':''}" aria-pressed="${nw.tab===k}" onclick="nwTab('${k}')">${GALL_IC(NW_IC[k])}<span>${t}</span></button>`).join('')}</div>
    <div class="nw-from"><small>從哪裡算：<b>${escHtml(a.label)}</b></small><div>${chip('me','目前位置')}${chip('next','下一站')}${chip('stn','車站')}${chip('hotel','飯店')}</div></div>
    <div id="nwOut">${nw.tab?nwOut(a):''}</div>
    <button type="button" class="nw-back" onclick="nwSet(false)">這是試用版，按這裡回上一版</button></div>`;
  w.querySelector('.sheet').scrollTop=y;
}
function nwLost(){if(tripPv){showToast('預覽中不會真的通知家人');return;}nwClose();iAmLost(tvDay());}
function nwDriver(){const s=nwStay();if(!s)return;nwClose();showDriverCard(s.name,s.nav);}

/* ---------- 餐廳「排太長了」：換一家，或分工排隊 ---------- */
function nwQueueAt(a){
  const near=a.k==='me'?placeAll().filter(o=>o.kind==='eat'&&o.pos).map(o=>({o,m:distM(o.pos,a.pos)})).sort((x,y)=>x.m-y.m)[0]:null;
  if(near&&near.m<80)return near.o;
  const s=nwStop(),o=s&&s.key?placeByKey(s.key):null;return o&&o.kind==='eat'?o:null;
}
function nwQueueBtn(key,isFood){return isFood&&nwLive()?`<button type="button" class="nw-q" onclick="event.stopPropagation();nwQueue('${jsQuote(key)}')">排太長了</button>`:'';}
const nwq={key:'',mode:'a',at:null,plan:[]};
function nwQueue(key){const o=placeByKey(key);if(!o)return;if(!o.pos){showToast('這家還沒有地圖位置，沒辦法找附近的店');return;}nwClose();nwq.key=key;nwq.mode='a';nwq.at=nwWhen();nwQDraw();}
function nwCloseQueue(){document.getElementById('nwQueue')?.remove();}
function nwSplit(o){
  const org={me:true,pos:o.pos,label:o.name},used=new Set(),L=nwPool(org,x=>x.kind==='shop'||x.kind==='spot'||nwCat(x)==='甜點咖啡'?{why:'',sc:x.kind==='eat'?4:0}:null,10,[o.key]).filter(x=>x.st.s==='open');
  return [10,20,30].map(n=>{
    const lim=n*.3,x=L.filter(y=>y.m<=lim&&!used.has(y.o.key)).sort((p,q)=>(q.m-(q.sc-q.m))-(p.m-(p.sc-p.m)))[0]||null;if(x)used.add(x.o.key);
    const t=nwHM(new Date(nwq.at.getTime()+n*60000)),stay=x?n-x.m*2:0;
    return {n,x,t,stay,msg:x?`一人在「${o.name}」排隊，其他人去「${x.o.name}」（走路 ${x.m} 分），${t} 回店門口集合。`:`一人在「${o.name}」排隊，其他人在附近室內等，${t} 回店門口集合。`};
  });
}
function nwQDraw(){
  const o=placeByKey(nwq.key);if(!o)return;let w=document.getElementById('nwQueue');
  if(!w){w=document.createElement('div');w.id='nwQueue';w.className='sheet-wrap nw-wrap';w.addEventListener('click',e=>{if(e.target===w)nwCloseQueue();});document.body.appendChild(w);}
  const c=nwCat(o);let b='';
  if(nwq.mode==='a'){
    const L=nwVary(nwPool({me:true,pos:o.pos,label:o.name},x=>{if(x.kind!=='eat')return null;const k=nwCat(x),same=k===c;return {why:same&&c!=='其他'?`一樣是${c}`:k==='其他'?'走得到，現在有開':`改吃${k}`,sc:same?-6:k==='甜點咖啡'||c==='甜點咖啡'?25:0};},15,[o.key]),true);
    b=L.length?L.map(nwCard).join(''):'<p class="nw-note">走路 15 分內，我們的清單裡沒有其他開著的店，可以試試分工排隊。</p>';
  }else{
    nwq.plan=nwSplit(o);
    b=`<p class="nw-note">一個人排隊，其他人看要等多久選一個：</p>`+nwq.plan.map((p,i)=>`<article class="nw-card"><div class="nw-c-main"><b>等 ${p.n} 分</b><span><strong>${p.x?wrapName(p.x.o.name):'附近室內等就好'}</strong></span><small>${p.x?`走路 ${p.x.m} 分，可以逛 ${p.stay} 分，`:''}${p.t} 回店門口</small></div><button type="button" onclick="nwCopy(${i})">複製</button></article>`).join('');
  }
  w.innerHTML=`<div class="sheet" role="dialog" aria-modal="true" aria-label="排太長了"><div class="sheet-grab"></div><div class="sheet-head"><b>排太長了</b><button type="button" onclick="nwCloseQueue()" aria-label="關閉">✕</button></div><p class="nw-note">${wrapName(o.name)}</p>
    <div class="nw-seg"><button type="button" class="${nwq.mode==='a'?'on':''}" onclick="nwq.mode='a';nwQDraw()">換一家</button><button type="button" class="${nwq.mode==='b'?'on':''}" onclick="nwq.mode='b';nwq.at=nwWhen();nwQDraw()">分工排隊</button></div>${b}</div>`;
}
async function nwCopy(i){
  const t=(nwq.plan[i]||{}).msg;if(!t)return;
  try{await navigator.clipboard.writeText(t);showToast('已複製，可以貼到 LINE');}
  catch(e){nwCloseQueue();openFormModal({title:'集合訊息',fields:[{id:'t',label:'請長按文字，全選後複製',type:'textarea',rows:4,value:t}],saveText:'關閉',onSave:()=>{}});}
}

/* ---------- 首頁第一屏：今天在哪＋天氣、下一站、今晚住哪、現在怎麼辦 ---------- */
function nwWeather(i){
  const r=daySnowInfo(i);if(!r)return '預報還沒出來，出門前再看一次';
  const t=r.tmin!=null&&r.tmax!=null?`${Math.round(r.tmin)}～${Math.round(r.tmax)}°C，`:'';
  return t+(r.snow>=10?'大雪，出門前先看 JR 有沒有開':r.gust>=50?'風很大，纜車先查有沒有開':r.snow>=3?'會下雪，走路多留 10 分':r.tmin!=null&&r.tmin<=-10?'很冷，帽子手套都要戴':'雪不大，路滑慢慢走');
}
function nwHome(){
  const on=nwLive(),show=on&&typeof activeDay==='number';document.body.classList.toggle('nw-on',on);
  let a=document.getElementById('nwTop'),b=document.getElementById('nwMore');
  if(!show){a?.remove();b?.remove();return;}
  const ns=document.getElementById('nextStop');if(!ns)return;
  if(!a){a=document.createElement('div');a.id='nwTop';ns.before(a);}if(!b){b=document.createElement('div');b.id='nwMore';ns.after(b);}
  const i=tvDay(),d=days[i],s=nwStay(),put=(el,h)=>{if(el._h!==h){el._h=h;el.innerHTML=h;}};
  put(a,`<b>今天 ${d.date}（${d.weekday}）・${wrapName(d.region)}</b><span>${wrapWords(nwWeather(i))}</span>`);
  put(b,`<div class="nw-stay"><div><small>今晚住</small><b>${s?wrapName(s.name):'今天回家'}</b></div>${s?`<a href="${escAttr(mapsLink(s.nav))}" target="_blank" rel="noopener">導航</a>`:''}</div><button type="button" class="nw-go" onclick="nwOpen()">現在怎麼辦？</button>`);
}

/* ---------- 搜尋：當天城市優先，附走路時間和營業狀態 ---------- */
function nwSearchSort(L){
  const a=nwAnchor(),org=nwOrg(a),rg=pmRegionAt(a.pos);
  L.forEach(x=>{const o=placeByKey(x.key);x.nwO=o;x.nwR=o&&o.pos?pmRegionAt(o.pos):null;x.nwM=o&&o.pos&&x.nwR===rg?nwMin(org,o):null;x.nwS=o&&o.hours?openState(o.hours,nwWhen(x.nwM!=null?Math.min(x.nwM,60):0)):{s:'?'};});
  const k=x=>(x.nwR===rg?0:x.nwR?2000:1000)+(x.nwS.s==='open'?0:x.nwS.s==='?'?100:400)+(x.nwM==null?60:Math.min(x.nwM,300));
  return L.map((x,i)=>[x,k(x),i]).sort((p,q)=>p[1]-q[1]||p[2]-q[2]).map(x=>x[0]);
}
function nwSearchLine(x){
  if(!x.nwO||x.nwO.kind==='stay')return '';
  const w=x.nwM!=null?(x.nwM>PM_WALK_MAX?driveText(driveMin(nwAnchor().pos,x.nwO.pos)):`走路 ${x.nwM} 分`):x.nwR?`在${PM_REGION[x.nwR][0]}`:'';
  const s=x.nwS.s==='open'?'營業中・'+x.nwS.t:x.nwS.s==='closed'?'現在沒開・'+x.nwS.t:'';
  return w||s?`<small class="nw-sr">${[w,s].filter(Boolean).map(escHtml).join('・')}</small>`:'';
}
function nwSearchQuick(raw){
  const q=sn(raw),r=(t,sub,act)=>`<button type="button" class="search-result-item nw-quick" onclick="clearSearch();${act}"><span class="search-result-copy"><strong>${t}</strong><small>${sub}</small></span></button>`;
  let h='';
  if(/廁所|厠所|洗手|といれ|toilet|wc|化妝室/.test(q))h+=`<a class="search-result-item nw-quick" href="${escAttr(nwWcUrl(nwAnchor()))}" target="_blank" rel="noopener"><span class="search-result-copy"><strong>找附近的廁所</strong><small>打開 Google 地圖</small></span></a>`;
  if(/走散|迷路|走丟|集合/.test(q))h+=r('迷路、走散了','看集合點、通知家人',"nwOpen();nwTab('lost')");
  if(/飯店|酒店|住宿|回去/.test(q))h+=r('回今晚的飯店','走路、搭車、給司機看',"nwOpen();nwTab('hotel')");
  if(/離線|沒網路|下載/.test(q))h+=r('離線使用','下載照片，沒網路也能看','openToolsSheet();document.getElementById(\'offlineStatusRow\').scrollIntoView({block:\'center\'})');
  return h;
}
/* 離線下載：今天用得到的照片先抓 */
function nwTodayFirst(urls){
  if(!nwLive())return urls;
  const have=new Set(urls),first=[],i=tvDay(),add=v=>{if(typeof v==='string'){if(have.has(v))first.push(v);}else if(Array.isArray(v))v.forEach(add);else if(v&&typeof v==='object')Object.values(v).forEach(add);};
  try{['main','life'].forEach(t=>getNaturalList(i,t).forEach(({key,spot})=>{add(spot&&spot.img);add(photoStore[key]);add(coverStore[key]);}));add(routeMapStore[i]);add(transportExtrasStore[i]);}catch(e){}
  return [...new Set([...first,...urls])];
}
