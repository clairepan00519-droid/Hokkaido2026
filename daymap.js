/* 今日路線圖：編號照當天順序，線條沿著真正的道路與鐵路；不使用定位 */
const dayMap={map:null,layer:null,day:null,sel:null,view:null};
let _dmLoad=null;
const DM_V=(document.querySelector('script[src*="daymap.js"]')?.src.split('?')[1])||'';
function loadDayMap(){
  if(window.L&&window.L.map&&window.DAY_ROUTES)return Promise.resolve();
  if(_dmLoad)return _dmLoad;
  const js=src=>new Promise((ok,no)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>{s.remove();no(new Error(src));};document.head.appendChild(s);});
  _dmLoad=Promise.all([loadLeaflet(),js('routes.js?'+DM_V),js('basemap.js?'+DM_V)]).catch(e=>{_dmLoad=null;throw e;});
  return _dmLoad;
}
function dmDecode(s,k=1e5){
  const o=[];let i=0,a=0,b=0;
  const next=()=>{let r=0,h=0,c;do{c=s.charCodeAt(i++)-63;r|=(c&31)<<h;h+=5;}while(c>=32);return r&1?~(r>>1):r>>1;};
  while(i<s.length){a+=next();b+=next();o.push([a/k,b/k]);}
  return o;
}
/* 停靠點讀自今日時間表：改了時間表，地圖會跟著變。沒有事先算好的路段就畫直線虛線 */
function dmRoute(i){
  const R=window.DAY_ROUTES;if(!R)return null;
  const s=[],skip=[];let ids=[];
  dayRouteStops(i).forEach(x=>{
    const k=R.P.findIndex(p=>p[0]===x.nav),q=k<0&&typeof parseLatLng==='function'?parseLatLng(x.nav):null;
    if(k<0&&!q){skip.push(x);return;}
    s.push([x.name.replace(/^今晚住：/,'今晚住 '),x.nav,k<0?q.lat:R.P[k][1],k<0?q.lng:R.P[k][2],x.t]);ids.push(k);
  });
  if(!s.length)return null;
  /* 回程沒有另外算的，用去程倒著走 */
  const leg=(a,b)=>R.L[a+'>'+b]||(R.L[b+'>'+a]?[...R.L[b+'>'+a],1]:['x',0,'']);
  return {s,skip,g:s.slice(1).map((_,n)=>leg(ids[n],ids[n+1]))};
}
function dmTime(i,r,n){return r.s[n][4]||'';}
/* 同一個地點（例如早上出發、晚上回來）共用一個圖釘 */
function dmPins(r){
  const pins=[];
  r.s.forEach((s,n)=>{const p=pins.find(x=>x.lat===s[2]&&x.lng===s[3]);p?p.n.push(n):pins.push({lat:s[2],lng:s[3],n:[n]});});
  return pins;
}
const DM_MODE={d:'開車',c:'計程車',b:'巴士',w:'走路',t:'電車',k:'地下鐵',z:'新幹線',s:'搭船',f:'飛行',x:''};
function dmMode(g){const m=DM_MODE[g[0]]||'',k=g[1];return !m?'':g[0]==='f'||(k<.5&&/[bcd]/.test(g[0]))?m:`${m} ${k<1?Math.max(1,Math.round(k*10))*100+' 公尺':(k<10&&g[0]==='w'?k:Math.round(k))+' 公里'}`;}
function dmGmaps(r){
  /* Google 地圖一次最多 10 個點；飛行段不放 */
  const pts=[];r.s.forEach((s,n)=>{if((r.g[n-1]&&r.g[n-1][0]!=='f')||(r.g[n]&&r.g[n][0]!=='f'))pts.push(s[2]+','+s[3]);});
  const u=pts.filter((p,n)=>p!==pts[n-1]);
  return u.length<2?'':'https://www.google.com/maps/dir/'+u.slice(0,10).join('/')+'/data=!4m2!4m1!3e0';
}
function dayMapBody(i){
  const r=dmRoute(i);
  if(!r)return '<div class="empty">今天沒有排路線。</div>';
  const g=dmGmaps(r);
  return `<div class="dm-box"><div id="dayMap" role="img" aria-label="今日路線地圖"></div><p class="dm-cap" id="dmCap" hidden></p></div>
  <div class="dm-bar"><button type="button" onclick="dayMap.map?.zoomOut()" aria-label="縮小">－</button><button type="button" onclick="dayMap.map?.zoomIn()" aria-label="放大">＋</button><button type="button" class="dm-all" onclick="dmFit()">看整天</button></div>
  <p class="dm-off" id="dmOff" hidden>沒有網路，先用簡單地圖。</p>
  <ol class="dm-list">${r.s.map((s,n)=>{const t=dmTime(i,r,n),m=r.g[n]?dmMode(r.g[n]):'';return `<li><button type="button" class="dm-go" data-n="${n}" onclick="dmSelect(${n})"><i>${n+1}</i><span><b>${escHtml(s[0])}</b>${t?`<small>${escHtml(t)}</small>`:''}</span></button><a class="dm-nav" href="${escAttr(mapsLink(s[1]))}" target="_blank" rel="noopener" aria-label="導航到 ${escAttr(s[0])}">導航</a>${m?`<p class="dm-leg">${m}</p>`:''}</li>`;}).join('')}${(r.skip||[]).map(x=>`<li class="dm-skip"><span>${x.t?`${escHtml(x.t)}　`:''}${escHtml(x.name)}<small>地圖上還沒有位置</small></span><a class="dm-nav" href="${escAttr(mapsLink(x.nav))}" target="_blank" rel="noopener">導航</a></li>`).join('')}</ol>
  ${g?`<a class="dm-g" href="${escAttr(g)}" target="_blank" rel="noopener">用 Google 地圖開整天路線</a>`:''}`;
}
function dayMapHTML(){
  return '<section class="section-card dm" id="dayMapCard"><h3 class="dm-h">今日路線</h3><div id="dmBody"><div class="dm-box dm-wait">地圖載入中…</div></div></section>';
}
function dmDrop(){if(dayMap.map){try{dayMap.map.remove();}catch(e){}}dayMap.map=dayMap.layer=null;}
async function showDayMap(i){
  try{await loadDayMap();}catch(e){const b=document.getElementById('dmBody');if(b)b.innerHTML=`<div class="empty">地圖沒有載入成功。<br><button type="button" class="dp-link" onclick="showDayMap(${i})">再試一次</button></div>`;return;}
  const body=document.getElementById('dmBody');
  if(!body||activeDay!==i||activeSubTabStore[i]!=='routemap')return;
  /* 背景同步會重畫整頁：同一天就留住剛剛的位置 */
  const same=dayMap.day===i;if(!same){dayMap.sel=null;dayMap.view=null;}
  dayMap.day=i;
  if(dayMap.map&&same)dayMap.view=[dayMap.map.getCenter(),dayMap.map.getZoom()];
  dmDrop();body.innerHTML=dayMapBody(i);
  const host=document.getElementById('dayMap'),r=dmRoute(i);if(!host||!r)return;
  const m=dayMap.map=L.map(host,{scrollWheelZoom:false,zoomSnap:.25,zoomControl:false});
  m.attributionControl.setPrefix('');
  const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,crossOrigin:true,attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'});
  /* 內建簡單底圖墊在下面：沒網路時還看得到湖、海岸、主要公路和地名 */
  const B=window.DAY_BASE;if(B){
    const pane=m.createPane('base');pane.style.zIndex=150;const cv=L.canvas({pane:'base',padding:.5}),o={pane:'base',renderer:cv,interactive:false};
    B.w.forEach(p=>L.polygon(p.map(x=>dmDecode(x,1e4)),{...o,stroke:false,fillColor:'#BCD0E6',fillOpacity:1}).addTo(m));
    B.r.forEach(x=>L.polyline(dmDecode(x,1e4),{...o,color:'#D8C7A6',weight:3}).addTo(m));
    B.p.forEach(([n,a,b])=>L.marker([a,b],{pane:'base',interactive:false,keyboard:false,icon:L.divIcon({className:'dm-town',html:n,iconSize:null})}).addTo(m));
  }
  let ok=false;const off=h=>{const o=document.getElementById('dmOff');if(o)o.hidden=h;};
  tiles.on('tileload',()=>{ok=true;off(true);}).on('tileerror',()=>{if(!ok)off(false);}).addTo(m);
  dayMap.layer=L.layerGroup().addTo(m);
  if(dayMap.view)m.setView(dayMap.view[0],dayMap.view[1],{animate:false});else dmFit(false);
  dmDraw();m.on('zoomend',dmDraw);
}
function dmLine(r,n){
  const g=r.g[n],a=r.s[n],b=r.s[n+1];
  return g[2]?[[a[2],a[3]],...(g[3]?dmDecode(g[2]).reverse():dmDecode(g[2])),[b[2],b[3]]]:[[a[2],a[3]],[b[2],b[3]]];
}
/* 圖釘太近就推開一點，細線連回真正的位置 */
function dmSpread(pins){
  pins.forEach(p=>{const q=dayMap.map.latLngToLayerPoint([p.lat,p.lng]);p.x0=p.x=q.x;p.y0=p.y=q.y;p.w=p.n.length>1?30:18;});
  /* 原本就在畫面裡的圖釘，推開後也要留在畫面裡 */
  const lo=dayMap.map.containerPointToLayerPoint([0,0]),z=dayMap.map.getSize(),inn=pins.filter(p=>p.x>lo.x&&p.x<lo.x+z.x&&p.y>lo.y&&p.y<lo.y+z.y);
  for(let k=0;k<60;k++){let hit=false;
    inn.forEach(p=>{p.x=Math.min(Math.max(p.x,lo.x+p.w+4),lo.x+z.x-p.w-4);p.y=Math.min(Math.max(p.y,lo.y+20),lo.y+z.y-38);});
    pins.forEach((a,i)=>pins.slice(i+1).forEach(b=>{
      const dx=b.x-a.x,dy=b.y-a.y,ox=a.w+b.w-Math.abs(dx),oy=36-Math.abs(dy);
      if(ox<=0||oy<=0)return;hit=true;
      if(ox<oy){const m=(ox/2+.5)*(dx<0?-1:1);a.x-=m;b.x+=m;}else{const m=(oy/2+.5)*(dy<0?-1:1);a.y-=m;b.y+=m;}
    }));
    if(!hit)break;}
  return pins;
}
function dmDraw(){
  const i=dayMap.day,r=dmRoute(i);if(!dayMap.map||!r)return;
  dayMap.layer.clearLayers();
  /* 選到的那一段最後畫，來回同一條路才不會被蓋住 */
  r.g.map((g,n)=>n).sort((a,b)=>(a+1===dayMap.sel)-(b+1===dayMap.sel)).forEach(n=>{
    const g=r.g[n],pts=dmLine(r,n),on=dayMap.sel===n+1;
    L.polyline(pts,{color:'#fff',weight:on?11:8,opacity:.9,interactive:false}).addTo(dayMap.layer);
    L.polyline(pts,{color:on?'#B4531F':'#27478C',weight:on?6:4.5,opacity:1,interactive:false,dashArray:g[0]==='f'||!g[2]?'10 9':g[0]==='w'?'1 9':null}).addTo(dayMap.layer);
  });
  dmSpread(dmPins(r)).forEach(p=>{
    const on=p.n.includes(dayMap.sel),t=p.n.map(n=>n+1).join('・');
    if(Math.hypot(p.x-p.x0,p.y-p.y0)>14)L.polyline([[p.lat,p.lng],dayMap.map.layerPointToLatLng([p.x,p.y])],{color:'#33231A',weight:1.5,interactive:false}).addTo(dayMap.layer);
    L.marker(dayMap.map.layerPointToLatLng([p.x,p.y]),{icon:L.divIcon({className:'dm-pin'+(on?' on':'')+(p.n.length>1?' two':''),html:`<span>${t}</span>`,iconSize:[44,44],iconAnchor:[22,22]}),zIndexOffset:on?900:0,title:t+' '+r.s[p.n[0]][0],alt:r.s[p.n[0]][0]}).on('click',()=>dmSelect(p.n.includes(dayMap.sel)?dayMap.sel:p.n[0],true)).addTo(dayMap.layer);
  });
  const cap=document.getElementById('dmCap');if(cap){cap.hidden=dayMap.sel==null;cap.textContent=dayMap.sel==null?'':`${dayMap.sel+1}　${r.s[dayMap.sel][0]}`;}
  document.querySelectorAll('.dm-go').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.n)===dayMap.sel)));
}
function dmFit(animate=true){
  const r=dmRoute(dayMap.day);if(!dayMap.map||!r)return;
  dayMap.sel=null;
  if(r.s.length<2){dayMap.map.setView([r.s[0][2],r.s[0][3]],14,{animate});if(animate)dmDraw();return;}
  dayMap.map.fitBounds(r.g.flatMap((g,n)=>dmLine(r,n)),{padding:[36,36],maxZoom:15,animate});
  if(animate)dmDraw();
}
/* 點一站：地圖移到「上一站到這一站」那一段 */
function dmSelect(n,fromMap){
  const r=dmRoute(dayMap.day);if(!dayMap.map||!r)return;
  if(dayMap.sel===n){dmFit();return;}
  dayMap.sel=n;dmDraw();
  if(fromMap)return;
  if(n)dayMap.map.fitBounds(dmLine(r,n-1),{paddingTopLeft:[44,56],paddingBottomRight:[44,44],maxZoom:15});
  else dayMap.map.setView([r.s[0][2],r.s[0][3]],13);
  const box=document.querySelector('.dm-box'),t=box.getBoundingClientRect().top;
  if(t<100)window.scrollTo({top:window.scrollY+t-150,behavior:'smooth'});
}
