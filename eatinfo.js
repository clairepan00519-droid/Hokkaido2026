/* hk141：吃清單卡片的評分、雪天步行時間。
   評分資料由家人提供（2027-01-02 查）：[店名, 食べログ分, 票數, Google 分, 則數]，0＝缺值。合成分一律用公式算，不寫死 */
const EAT_RATE_DATE='2027/1/2';
/* hk142 補：北大 Marche、おだし食堂、GARAKU 本店、だるま、羊八、LeTAO、ローランサン 的 Google 分，かに家、なごやか亭 兩邊，
   來自轉載 Google 評分的網站（wanderlog、mindtrip、wanderboat、168.hokkaido.jp）和搜尋到的食べログ頁，不是直接看 Google 地圖 */
const EAT_RATE=[
  /* hk145：食べログ搜尋頁＋wanderlog 轉載的 Google 分 */
  [/HLAHAL|ハラハル/i,3.28,98,4.0,355],[/味処 ?たけだ/,3.5,1266,4.1,2337],[/アンデリス/,3.5,144,4.4,341],
  [/^(?!.*(空港|機場|千歳|千歲)).*(Nouvelle ?Vague|ヌーベルバーグ)/i,3.14,176,0,0],[/北菓楼.*小樽/,3.35,457,4.3,1800],[/いか太郎/,3.1,77,0,0],[/Dani ?LeTAO|デニルタオ/i,3.21,287,4.2,460],
  [/なごやか亭.*[発發]寒店/,3.58,537,4.3,944],
  [/GARAKU sitatte/i,3.6,380,4.3,490],
  [/奥芝商店 駅前/i,3.60,1312,4.6,7104],
  [/雨は、?やさしく/i,3.62,691,4.2,897],
  [/四季花まる.*北口/i,3.5,537,4.3,1272],
  [/White Cosy/i,3.55,515,4.2,1344],
  [/Hiri ?hiri ?2/i,3.6,1188,4.1,1032],
  [/SAMURAI.*アピア/i,3.3,333,4.1,615],
  [/Tiger Curry.*赤れんが/i,3.40,253,4.2,438],
  [/シハチ.*北24/i,3.5,417,4.3,1317],
  [/できたて屋/i,3.48,387,4.1,374],
  [/根室花まる/i,3.68,2781,4.2,4154],
  [/寳龍.*アピア/i,3.49,409,3.4,665],
  [/一粒庵/i,3.6,1606,4.1,2140],
  [/いっぴん/i,3.49,547,4.3,1659],
  [/焼肉bar ?田村/i,3.5,237,4.1,317],
  [/KINOTOYA cafe 大通/i,3.40,666,4.2,1398],
  [/La Maison/i,3.1,187,2.9,184],
  [/牛しゃぶ.*禅/i,3.40,84,4.3,719],
  [/北大.*(Marche|マルシェ)/i,3.5,217,4.2,563],
  [/(どんぐり|Donguri).*大通/i,3.4,443,4.4,2295],
  [/^22 ?[%％]/i,3.19,20,4.0,68],
  [/おだし食堂/i,3.4,174,4.2,800],
  [/シハチ.*COMICHI/i,3.5,661,4.3,1894],
  [/世壱屋.*南二/i,3.34,72,4.8,2225],
  [/とんかつ ?檍/i,3.5,493,4.1,840],
  [/佐々木/i,3.6,548,0,0],
  [/Hiri ?hiri ?OH/i,3.58,439,4.2,543],
  [/GARAKU 札幌本店/i,3.4,197,4.3,5501],
  [/徳寿 しんら亭/i,3.45,189,4.1,568],
  [/炭や ?徳寿/i,3.21,96,4.0,421],
  [/カレー ?KING/i,3.7,980,4.5,2390],
  [/(KINOTOYA|きのとや).*(BAKE|ポール|Pole)/i,3.45,350,4.6,1309],
  [/baristart/i,3.06,5,4.2,1589],
  [/Soul Store/i,3.66,766,4.4,1109],
  [/ラマイ.*中央/i,3.5,1078,4.4,2710],
  [/KUJIRA/i,3.48,160,4.3,230],
  [/春楡/i,3.4,91,4.6,149],
  [/La Giostra/i,3.5,248,4.3,308],
  [/奥芝商店 実家/i,3.52,176,4.8,7709],
  [/M[ÓO]NT.?J[ÉE]LI/i,3.47,138,4.4,275],
  [/YA! ?CONG/i,3.69,513,4.0,200],
  [/SHO-?RIN/i,3.49,408,4.1,877],
  [/札幌かに家/i,3.15,123,4.0,1205],
  [/味[覺覚]園/i,3.1,41,4.1,446],
  [/むらさわ/i,3.15,44,4.1,48],
  [/だるま 本店/i,3.66,2079,4.0,3193],
  [/羊庭/i,3.41,61,4.6,189],
  [/羊八/i,3.6,153,4.8,954],
  [/おくしばぁちゃん/i,3.5,289,4.7,3537],
  [/うめぇ堂/i,3.5,200,4.3,486],
  [/北の漁場/i,3.12,37,0,0],
  [/森彦 本店/i,3.7,1109,4.4,1790],
  [/円山教授.*北円山/i,3.6,270,4.6,388],
  [/円山ぱんけーき|円山 ?Pancake/i,3.44,302,4.2,1218],
  [/世壱屋.*小樽/i,3.40,199,4.8,5606],
  [/三角市場/i,0,0,3.9,7757],
  [/なると 本店/i,3.52,2192,4.1,7057],
  [/志ん古/i,3.1,33,4.5,109],
  [/LeTAO 運河/i,3.55,457,4.4,340],
  [/BAAL/i,3.19,64,4.5,309],
  [/ローランサン|Marie ?Laurencin/i,3.48,150,4.6,164],
  [/岡田屋/i,3.22,79,4.2,407]
];
const _erC=new Map(),ER_CONF={高:'評論多',中:'評論普通',低:'評論少'};   /* 兩邊較少的那邊：1000 以上／300–999／不到 300 */
function eatRate(name){
  if(_erC.has(name))return _erC.get(name);
  const r=EAT_RATE.find(x=>x[0].test(name||''));let v={t:0,nt:0,g:0,ng:0,s:null,c:''};
  if(r){const [,t,nt,g,ng]=r;v={t,nt,g,ng,s:null,c:''};
    if(nt&&ng){
      const T=Math.min(5,Math.max(0,2*t-3)),s=.6*(nt*T+380)/(nt+100)+.4*(ng*g+420)/(ng+100),m=Math.min(nt,ng);
      v.s=Math.round((s+1e-9)*100)/100;v.c=m>=1000?'高':m>=300?'中':'低';}}
  _erC.set(name,v);return v;
}

/* 雪天步行：室內、地下 ×1.0–1.1；鏟過雪的路 ×1.3–1.5；預報大雪那天當成結冰路 ×1.6–2.0，每段再加 2–5 分 */
function snowRange(under,surf,segs,ice){
  const lo=under+surf*(ice?1.6:1.3)+(ice&&surf?segs*2:0),hi=under*1.1+surf*(ice?2:1.5)+(ice&&surf?segs*5:0);
  return [Math.max(1,Math.round(lo)),Math.max(1,Math.ceil(hi-1e-9))];
}
function snowIce(){try{const i=tvDay();return i>=0&&daySnowy(i);}catch(e){return false;}}
/* 回傳 {t0,lo,hi,from,ride}；ride＝從飯店要先搭車，時間是下車後的步行 */
const stName=t=>String(t).replace(/（.*?）/g,'').replace(/ \d+ 號出口.*$/,'').trim();
function snowWalk(org,o){
  const ice=snowIce(),mk=(u,s,n,x)=>{const [lo,hi]=snowRange(u,s,n,ice);return {t0:u+s,lo,hi,...x};};
  const station=()=>{const m=/^(.+?)・地面 (?:約 )?(?:\d+–)?(\d+) 分/.exec(placeExitText(o.key,o.name)||'');return m?mk(0,+m[2],1,{from:stName(m[1]),ride:true}):null;};
  if(!o||!o.pos)return station();
  const r=_routeCalc(org,o,false);if(!r)return null;
  if(r.ride)return mk(0,ugHi(r.ride.s),1,{from:stName(r.ride.ride),ride:true});
  if(r.inside)return mk(r.direct,0,0,{from:org.label});
  if(r.exit&&!r.useSurface)return mk(r.under,r.inS+r.outS,(r.inS?1:0)+(r.outS?1:0),{from:org.label});
  if(r.far||r.direct>PM_WALK_MAX)return station()||{taxi:true,min:driveMin(org.pos,o.pos),from:org.label};
  return mk(0,r.direct,1,{from:org.label});
}
function eatWalk(o){const p=placeByKey(o.key)||{key:o.key,name:o.name,pos:null};return snowWalk(p.pos?pmHomeOrg(pmHotelNear(p.pos)):null,p);}
function snowText(w){return w.lo===w.hi?`${w.hi} 分`:`${w.lo}–${w.hi} 分`;}
/* 收起時：評分一行、雪天步行一行 */
function eatRateRow(o){
  const r=eatRate(o.name),w=eatWalk(o);
  const a=r.s!=null?`<b>${r.s.toFixed(2)}</b><i>／5</i><em class="c${{高:3,中:2,低:1}[r.c]}">${ER_CONF[r.c]}</em>`:`<i>${r.nt?`只有食べログ ${r.t} 分`:r.ng?`只有 Google ${r.g} 分`:'查不到評分'}</i>`;
  const b=!w?'步行時間待查':w.taxi?`走路太遠，計程車約 ${w.min} 分`:`${w.ride?'<span>下車後</span>':''}<span>雪天約 ${snowText(w)}</span><span>（晴天 ${w.t0} 分）</span>`;
  return `<div class="er-l">${a}</div><div class="er-w">${b}</div>`;
}
/* 點開後：兩邊的原始分數、步行起點 */
function eatRateMore(o){
  const r=eatRate(o.name),w=eatWalk(o),n=x=>x.toLocaleString('en-US');
  const src=(k,v,c,u)=>`<div><dt>${k}</dt><dd>${c?`<b>${v}</b><span>（${n(c)} ${u}）</span>`:'缺值'}</dd></div>`;
  return `<dl class="er-box">${src('食べログ',r.t,r.nt,'票')}${src('Google',r.g,r.ng,'則')}${w&&!w.taxi?`<div><dt>步行</dt><dd>從${escHtml(w.from)}走${w.ride?'（要先搭車過去）':''}</dd></div>`:''}</dl><p class="er-note">評分 ${EAT_RATE_DATE} 查。合成分把兩邊換成同一種 5 分制，食べログ占 6 成、Google 占 4 成。評論越多，分數越可靠。</p>`;
}
const ER_SORT=[['','照地區'],['rate','評分高的先'],['walk','雪天走路少的先']];
function eatSorted(list,by){
  const rk={高:0,中:1,低:2},k=o=>{if(by==='rate'){const r=eatRate(o.name);return r.s==null?[1,0,0]:[0,-r.s,rk[r.c]];}
    const w=eatWalk(o);return !w?[3,0,0]:w.taxi?[2,w.min,0]:[w.ride?1:0,w.hi,w.lo];};
  return list.map((o,i)=>[o,k(o),i]).sort((a,b)=>a[1][0]-b[1][0]||a[1][1]-b[1][1]||a[1][2]-b[1][2]||a[2]-b[2]).map(x=>x[0]);
}
