/* =====================================================================
   hk90：逛吃地圖（地圖優先＋我的位置＋地下街動線）
   - 位置、出口：對照 OpenStreetMap；底圖 map-base.json 內建，離線也看得到
   - 這個檔案要在 app.js 之前載入（app.js 結尾會替編輯類的函式加鎖）
   ===================================================================== */
var mapUI={map:null,layer:null,ug:null,base:null,sel:null,pick:null,view:null,sheet:'min',kinds:{eat:1,shop:1,spot:1,stay:1},f:{},ugOn:true,tiles:false,dayOn:null,day:null,from:'home',region:'sapporo',ev:false,fitNext:true,panel:null};
const PM_KIND={eat:{name:'美食',color:'#E2701F'},shop:{name:'逛街',color:'#2468CF'},spot:{name:'景點',color:'#2C8F4E'},stay:{name:'住宿',color:'#D22F3D'}};
const PM_REGION={sapporo:['札幌',[43.0615,141.3526],15],otaru:['小樽',[43.1915,141.0045],14.5],toya:['洞爺湖',[42.5655,140.8230],14],shiko:['支笏湖',[42.7737,141.4030],16],zeni:['錢函',[43.14675,141.13563],14]};
const PM_SVG=(d,w=20)=>`<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PM_IC={
  snow:'<path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5"/>',
  find:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  eat:'<path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 1-3 4-3 7h3v11"/>',
  shop:'<path d="M5 8h14l1 13H4L5 8zM9 8V6a3 3 0 0 1 6 0v2"/>',
  spot:'<path d="M3 20l6-11 4 7 2-3 6 7H3z"/>',
  star:'<path d="M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7L2.5 9.5l6.6-.8z"/>',
  loc:'<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  layers:'<path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5"/>',
  people:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.500M18 14.500c2.300.8 3.5 2.700 3.5 5.5"/>',
  hotel:'<path d="M3 20V6M3 16h18v4M21 16v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="12" r="1.8"/>',
  back:'<path d="M15 5l-7 7 7 7"/>',check:'<path d="M5 12.500l4.5 4.500L19 7.5"/>',
  route:'<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7"/>'
};

/* ---------- 位置資料：第三個值 1＝約略 ---------- */
const PLACE_SEED={
  "奥芝商店 実家店":[43.05884,141.34991],
  "奥芝商店 おくしばぁちゃん":[43.05713,141.30654,1],
  "Hiri hiri 2號店":[43.06753,141.34610],
  "Hiri hiri OH! Do-Ri":[43.05902,141.35478],
  "Rojiura Curry SAMURAI. アピア店":[43.06709,141.34909],
  "Curry YA! CONG":[43.03870,141.35134,1],
  "Tiger Curry 赤れんがテラス店":[43.06393,141.35064],
  "Soup Curry SHO-RIN":[43.05489,141.35408],
  "シハチ鮮魚店 北24条本店":[43.09075,141.34624],
  "できたて屋 Stellar Place店":[43.06786,141.35117],
  "根室花まる Stellar Place店":[43.06795,141.35110],
  "札幌かに家 本店":[43.05616,141.35537],
  "スープカレーGARAKU 札幌本店":[43.05769,141.35939,1],
  "二條市場":[43.05805,141.35885,1],
  "二條市場 大磯":[43.05855,141.35906],
  "二條市場 丼兵衛":[43.05862,141.35929],
  "二條市場 DONBURI茶屋":[43.05830,141.35863],
  "二條市場 寿司処けいらん":[43.05778,141.35995],
  "二條市場 蟹工船":[43.05865,141.35817],
  "場外市場 根室杉山水產 うめぇ堂":[43.07052,141.32034],
  "場外市場 北の漁場 3號店":[43.07104,141.32037],
  "拉麵寳龍 アピア店":[43.06712,141.35060,1],
  "ラーメン札幌 一粒庵":[43.06685,141.35431],
  "札幌沾麵 風來堂":[43.05512,141.35265],
  "十勝豚丼いっぴん Stellar Place店":[43.06804,141.35130],
  "味覺園 南3条店":[43.05662,141.35383],
  "焼肉徳寿 しんら亭":[43.05668,141.35066],
  "炭や徳寿 南2条店":[43.05860,141.35682],
  "個室焼肉 むらさわ":[43.05437,141.35188],
  "焼肉bar 田村 赤れんがテラス店":[43.06391,141.34996],
  "成吉思汗だるま 本店":[43.05377,141.35247],
  "極厚ジンギスカン 羊庭":[43.05298,141.35268],
  "ジンギスカン羊八 札幌本店":[43.05320,141.35046],
  "KINOTOYA cafe 大通公園店":[43.06140,141.35232],
  "La Maison ensoleille table Stellar Place店":[43.06800,141.35074],
  "森彦 本店":[43.05326,141.31852],
  "小樽 三角市場":[43.19854,140.99386],
  "小樽 若鶏時代なると 本店":[43.19947,140.99453],
  "moyuk SAPPORO":[43.05756,141.35317],
  "TNOC THE STORE SAPPORO T4":[43.05745,141.35263,1],
  'スープカレーKING セントラル店':[43.05765,141.35400,1],
  'スープカレーGARAKU sitatte sapporo店':[43.06422,141.35166],
  '寿司と炉端焼 四季花まる 北口店':[43.06965,141.35346],
  'シハチ鮮魚店 狸COMICHI店':[43.05791,141.35527],
  '極上だしスープカレー おだし食堂 札幌大通狸小路 本店':[43.05821,141.35666,1],
  'Soul Store Sapporo Odori':[43.05649,141.34786],
  'ラマイ 札幌中央店':[43.05476,141.34354,1],
  'スープカレー奥芝商店 駅前創成寺':[43.06685,141.35431],
  '海膽專門店 世壱屋 札幌南二條店':[43.05874,141.35832,1],
  '海膽專門店 世壱屋 小樽店':[43.19485,141.00603],
  'とんかつ檍 札幌すすきの店':[43.05684,141.35487],
  'Trattoria KUJIRA sapporo':[43.05497,141.33950],
  '雨は、やさしく NO,2':[43.07145,141.35943],
  '春楡珈琲':[43.05476,141.34390],
  'GELATERIA La Giostra':[43.05641,141.34681],
  'Milk & Parfait White Cosy':[43.06770,141.35046],
  'パフェ、珈琲、酒、佐々木':[43.05823,141.35691],
  'MÓNT・JÉLI. CAKE SHOP':[43.04977,141.35462]
};
/* 景點、住宿與其他店：用名稱關鍵字對應（前面的優先） */
const PM_GEO=[
  /* hk129：家人自己加的店也有位置（對照 OpenStreetMap）。第四格 1＝約略 */
  [/(KINOTOYA|きのとや).*(BAKE|ポール|Pole)/i,43.05735,141.35280,1],
  [/baristart/i,43.05685,141.35125,1],[/檍.*大通|大通.*檍/,43.0584,141.3504,1],
  [/神宮頓宮/,43.05998,141.36142],[/(AEON|イオン|永旺).*(發寒|発寒)/i,43.09595,141.27727],
  [/日航札幌/,43.06823,141.35249],[/水[之の][謌歌]/,42.77429,141.40344],[/湖の栖/,42.56564,140.83326],[/山鄉|山郷/,43.14675,141.13563,1],[/OMO5/i,43.19835,141.00053],
  [/冰濤|氷濤/,42.77265,141.40275,1],[/支笏湖.*(散步|溫泉街|散策)|遊客中心/,42.77287,141.40395],
  [/紅磚廳舍|舊本廳舍|旧本庁舎/,43.06397,141.34805],[/薄野.*(冰雕|會場)|すすきの会場/,43.05515,141.35330],[/雪祭|雪まつり|大通公園/,43.06062,141.35330],[/カナモトホール/,43.06228,141.35554],
  [/花火/,42.56690,140.81810,1],[/燈光隧道/,42.56560,140.81740,1],[/足湯/,42.56548,140.81578],[/有珠山/,42.54121,140.85921,1],[/昭和新山|熊牧場/,42.54082,140.85897],[/サイロ|Silo/i,42.62602,140.79949],[/岡田屋/,42.56526,140.81845],[/洞爺湖溫泉街|溫泉街散步/,42.56475,140.81780],
  [/白い恋人|白色戀人/,43.08870,141.27160],[/三上商店/,43.07154,141.32284],[/場外市場/,43.07062,141.32080],[/大丸/,43.06759,141.34960],
  [/花窗玻璃|ステンド/,43.19800,141.00199],[/雪あかり|雪燈/,43.19794,141.00300],[/LeTAO.*運河|ルタオ.*運河/i,43.20023,141.00074],[/志ん古|雷除/,43.18475,141.00768],[/南樽市場/,43.18237,141.00997],[/住吉神社/,43.18295,141.00323],[/音樂盒堂|オルゴール堂/,43.19058,141.00779],[/北一硝子/,43.19226,141.00731],[/堺町/,43.19350,141.00670,1],[/小樽運河/,43.19900,141.00200,1],
  [/北海道神宮/,43.05430,141.30780],[/圓山公園|円山公園/,43.05488,141.31399],[/中島公園/,43.04520,141.35480],[/藻岩山|もいわ山/,43.03254,141.33323],[/モエレ|莫埃來/,43.12249,141.43049],
  [/新千歲機場|新千歳/,42.78765,141.68050],
  [/狸小路商店街/,43.05715,141.35120],[/唐吉訶德.*狸小路/,43.05697,141.35258],[/Stellar Place|ステラプレイス/,43.06810,141.35150],[/北菓楼.*小樽/,43.19171,141.00747],[/HLAHAL|ハラハル/i,42.56553,140.82321],[/味処 ?たけだ/,43.19854,140.99386],[/アンデリス/,43.18698,141.00445],[/いか太郎/,43.19230,141.00680],[/Dani ?LeTAO|デニルタオ/i,43.19125,141.00697],[/^AOAO/i,43.05756,141.35317],[/SIROYA/i,43.06124,141.35167],
  [/六花亭/,43.06602,141.34655],[/北菓樓|北菓楼/,43.06188,141.34893],
  [/東急(百貨|$)|東急ハンズ/,43.06640,141.35285],[/三越/,43.05940,141.35310],[/PARCO|パルコ/i,43.05870,141.35310],[/丸井今井/,43.05970,141.35470],[/ビッセ|BISSE/i,43.06120,141.35270],[/アピア|^APIA/i,43.06720,141.35040],
  [/サツドラ.*(狸小路|[5５五]丁目)|^サツドラ$/,43.05685,141.35074],[/(札幌)?電視塔|テレビ塔/,43.06115,141.35640],[/T38|JR ?(Tower|タワー|塔).*展望/i,43.06810,141.35250],
  [/オーロラタウン|Aurora ?Town/i,43.06068,141.35377,1],[/ポールタウン|Pole ?Town/i,43.05820,141.35253,1],[/チ・?カ・?ホ|地下歩行空間|地下步行空間/,43.06355,141.35115,1],
  [/料理茶屋|[風天][之の][謌歌]/,42.77429,141.40344],[/^22 ?[%％]/,43.06124,141.35167],[/(どんぐり|Donguri).*大通/i,43.06056,141.35566,1],[/^(札幌|さっぽろ)地下街$/,43.06044,141.35200,1],[/牛しゃぶ.*禅/,43.05818,141.35641],
  [/なごやか亭.*[発發]寒店/,43.08845,141.27976],[/BAAL/i,43.19929,140.99422],[/ローランサン|Marie ?Laurencin/i,43.19851,140.99466],[/円山教授.*北円山/,43.06363,141.31512],[/円山ぱんけーき|円山 ?Pancake/i,43.05286,141.32815],[/北大.*(Marche|マルシェ)/i,43.07160,141.34610,1],
  [/諏訪神社/,43.07590,141.35390,1],[/味[覺覚]園.*北口/,43.07180,141.34840,1],[/二[條条]市場/,43.05805,141.35885,1]
];
function geoOf(name){const n=String(name||'');const h=PM_GEO.find(g=>g[0].test(n));return h?{pos:{lat:h[1],lng:h[2]},approx:!!h[3]}:null;}

/* ---------- 地下網路（中心線，簡化） ---------- */
const UN={
  nk:'飯店地下・アピア',st:'札幌站地下',ck:'チ・カ・ホ',od:'大通站',pl:'ポールタウン',au:'オーロラタウン',bc:'往バスセンター前通道',so:'大通東側往南通道',th:'東豐線通道',k1:'北1條地下通道',we:'大通站西側通道'
};
const UG_NET=[
  ['nk',[43.06810,141.35240],[43.06750,141.35220],[43.06720,141.35130],[43.06708,141.35044],[43.06676,141.35036]],
  ['st',[43.06708,141.35044],[43.06773,141.35026],[43.06900,141.35010],[43.06913,141.35069],[43.06926,141.35121]],
  ['ck',[43.06676,141.35036],[43.06629,141.35048],[43.06560,141.35067],[43.06494,141.35083],[43.06414,141.35102],[43.06355,141.35115],[43.06321,141.35128],[43.06213,141.35155],[43.06134,141.35173],[43.06056,141.35195]],
  ['od',[43.06056,141.35195],[43.06025,141.35203],[43.05971,141.35218]],
  ['pl',[43.05971,141.35218],[43.05899,141.35235],[43.05820,141.35253],[43.05752,141.35270],[43.05703,141.35286],[43.05664,141.35293],[43.05610,141.35306],[43.05551,141.35323]],
  ['au',[43.06044,141.35200],[43.06055,141.35277],[43.06068,141.35377],[43.06080,141.35457],[43.06089,141.35535],[43.06099,141.35609]],
  ['od',[43.06056,141.35195],[43.06044,141.35200],[43.06025,141.35203]],
  ['bc',[43.06089,141.35535],[43.06064,141.35578],[43.06077,141.35651],[43.06087,141.35751],[43.06102,141.35867],[43.06116,141.35984],[43.06144,141.36090],[43.06157,141.36243],[43.06176,141.36342],[43.06192,141.36473]],
  ['so',[43.06089,141.35535],[43.05995,141.35557],[43.05962,141.35571],[43.05916,141.35573]],
  ['th',[43.06750,141.35220],[43.06707,141.35372],[43.06755,141.35356],[43.06901,141.35320],[43.06963,141.35328]],
  ['th',[43.06707,141.35372],[43.06653,141.35388],[43.06599,141.35384],[43.06594,141.35341],[43.06563,141.35108],[43.06560,141.35067]],
  ['th',[43.06653,141.35388],[43.06657,141.35411]],
  ['k1',[43.06213,141.35155],[43.06196,141.35037],[43.06179,141.34960],[43.06163,141.34879]],
  ['we',[43.06025,141.35203],[43.05997,141.35117],[43.05983,141.35010],[43.05976,141.34955]]
];
/* 出口：n 編號（圖面或網站查得到才寫）、w 位置說明、ev 電梯、es 手扶梯 */
const UG_EXITS=[
  ['チ・カ・ホ','1','miredo（北3西3）',43.06473,141.35126,'ev'],['チ・カ・ホ','2','NOASIS 3.4（北3西4）',43.06447,141.35076],['チ・カ・ホ','3','sitatte sapporo（北2西3）',43.06422,141.35131],
  ['チ・カ・ホ','4','三井JP・赤れんがテラス（北2西4）',43.06414,141.35095],['チ・カ・ホ','5','北2西3',43.06347,141.35150,'ev'],['チ・カ・ホ','6','北海道ビル（北2西4）',43.06331,141.35123],
  ['チ・カ・ホ','7','富士眼鏡（北1西3）',43.06302,141.35161],['チ・カ・ホ','8','札幌グランドホテル（北1西4）',43.06303,141.35130,'ev'],['チ・カ・ホ','9','往時計台（北1西3）',43.06229,141.35178,'ev'],
  ['チ・カ・ホ','10','札幌ノースプラザ（北1西4）',43.06225,141.35150],['チ・カ・ホ','11','井門札幌ビル（大通西3）',43.06181,141.35190],['チ・カ・ホ','12','りそなビル（北1西4）',43.06178,141.35163,'ev'],
  ['チ・カ・ホ','13','大通ビッセ（大通西3）',43.06134,141.35210],['チ・カ・ホ','14','大通西4ビル',43.06124,141.35167],
  ['大通站','1','昭和大樓（大通西5）',43.05966,141.34945],['大通站','2','大通公園 西5丁目',43.06005,141.35044],['大通站','5','大通公園 西4丁目',43.06072,141.35178],['大通站','6','大通公園 西3丁目（北）',43.06080,141.35231],['大通站','8','大通公園 西3丁目（南）',43.06031,141.35245],
  ['大通站','10','大通西4・4丁目',43.05933,141.35215],['大通站','12','札幌三越',43.05951,141.35261],['大通站','13','三越北館',43.05991,141.35250],['大通站','15','南大通 西3丁目',43.06019,141.35332],['大通站','17','西3丁目東側',43.06015,141.35369],['大通站','18','西2丁目',43.06030,141.35419],
  ['大通站','19','丸井今井旁',43.06034,141.35441],['大通站','20','丸井今井 大通館',43.06038,141.35473],['大通站','22','丸井今井 東側',43.06037,141.35519],['大通站','24','大通西1丁目',43.06056,141.35566],['大通站','26','電視塔對面',43.06067,141.35648],['大通站','27','電視塔',43.06095,141.35650],['大通站','31','市役所・カナモトホール側',43.06167,141.35526,'es'],
  ['大通站','32','南1西1（北側）',43.06001,141.35570],['大通站','33','丸井今井 一條館',43.05976,141.35538],['大通站','37','シャンテ',43.05963,141.35577],['大通站','34','ジュンク堂（南1西1）',43.05933,141.35597],['大通站','36','南1西2（往狸小路）',43.05905,141.35556],
  ['ポールタウン','','4丁目プラザ（4PLA）前',43.05866,141.35240],['ポールタウン','','PARCO 前',43.05870,141.35272],['ポールタウン','','南2西4',43.05766,141.35264],['ポールタウン','','南2西3側（モユク）',43.05767,141.35298,'ev'],['ポールタウン','','狸小路 4丁目',43.05727,141.35264],['ポールタウン','','唐吉訶德前（南3西4）',43.05694,141.35283],['ポールタウン','','南3西3側',43.05694,141.35316],['ポールタウン','','南3西4 南側',43.05646,141.35295],['ポールタウン','','南3西3 南側',43.05648,141.35327],['ポールタウン','','都通り（南4西4）',43.05595,141.35309],
  ['薄野站','1','十字路口東北角',43.05597,141.35340],['薄野站','2','十字路口西北側',43.05576,141.35285],['薄野站','3','十字路口東南側',43.05544,141.35372],['薄野站','4','COCONO SUSUKINO 前',43.05543,141.35297,'ev'],['薄野站','5','COCONO SUSUKINO 東側',43.05524,141.35327],
  ['札幌站','','南口 アピアドーム',43.06739,141.35052,'ev'],['札幌站','','北口 西側',43.06916,141.35026,'ev'],['札幌站','','北口 東側',43.06926,141.35132,'ev'],['札幌站','18','JRタワー 東側',43.06803,141.35333],['札幌站','','東急百貨店側',43.06700,141.35351],['札幌站','23','ホクレンビル（北4西1）',43.06657,141.35411],['札幌站','16','北口 NCO',43.06962,141.35335],
  ['札幌站','8','札幌國際大樓（北4西4）',43.06593,141.35046],['札幌站','3','北4条西口（北4西4）',43.06622,141.35038],['札幌站','10','往紅磚廳舍（北3西4）',43.06524,141.35074,'ev'],['札幌站','9','THE GATE HOTEL 前（北3西3）',43.06548,141.35119],
  ['バスセンター前站','1','大通東1',43.06073,141.35763]
].map(ugEx);
function ugEx([st,n,w,lat,lng,x]){return {st,n,w,pos:{lat,lng},ev:x==='ev',es:x==='es',id:st+(n||w)};}
/* hk112：不和地下街相連的車站出口，位置依 OpenStreetMap；只用來標在地圖上，不參加地下走法計算 */
const ST_EXITS=[
  ['西11丁目站','1','大通公園 西11丁目',43.05873,141.34078,'ev'],['西11丁目站','2','石山通西側',43.05824,141.34092],['西11丁目站','3','石山通東側、南大通',43.05856,141.34147],['西11丁目站','4','大通公園 西10丁目',43.05880,141.34141],
  ['中島公園站','1','公園入口旁',43.04871,141.35524,'ev'],['中島公園站','2','南9西4',43.04895,141.35469],
  ['圓山公園站','3','巴士轉運站旁（大通西27）',43.05556,141.31711],['二十四軒站','5','二十四軒1條4丁目',43.07004,141.31512],['北24条站','1','北24西4 路口西北角',43.09048,141.34439],
  ['圓山公園站','4','南1西25',43.05547,141.31883],['圓山公園站','5','大通西25',43.05587,141.31942],['圓山公園站','6','Maruyama Class',43.05541,141.31832],['西28丁目站','2','北5西28',43.06166,141.31404]
].map(ugEx);
const stExit=id=>ST_EXITS.find(e=>e.id===id);
/* 單獨的電梯（OpenStreetMap 標示） */
const UG_LIFTS=[[43.06289,141.35133,'チ・カ・ホ 8 號出口旁電梯'],[43.06079,141.35547,'大通站 西1丁目電梯']];
/* 一律「站名 X 號出口」；沒有官方編號的寫「站名 位置（無編號）」，大樓名放在下面小字 */
function exitShort(e){return e.w.replace(/（.+?）/g,'').replace(' アピアドーム','').trim();}
function exitName(e){return e.n?`${e.st} ${e.n} 號出口`:`${e.st} ${exitShort(e)}（無編號）`;}
const UG_G=(()=>{
  const nodes=[],adj=[],idx=new Map();
  const node=(la,lo)=>{const k=la.toFixed(5)+','+lo.toFixed(5);if(!idx.has(k)){idx.set(k,nodes.length);nodes.push({lat:la,lng:lo});adj.push([]);}return idx.get(k);};
  const d=(a,b)=>Math.hypot((a.lat-b.lat)*110540,(a.lng-b.lng)*81320);
  const link=(a,b,n)=>{const m=d(nodes[a],nodes[b]);adj[a].push([b,m,n]);adj[b].push([a,m,n]);};
  UG_NET.forEach(([n,...p])=>{for(let i=0;i<p.length-1;i++){
    const len=d({lat:p[i][0],lng:p[i][1]},{lat:p[i+1][0],lng:p[i+1][1]}),k=Math.max(1,Math.ceil(len/20));let prev=node(...p[i]);
    for(let j=1;j<=k;j++){const c=j===k?node(...p[i+1]):node(p[i][0]+(p[i+1][0]-p[i][0])*j/k,p[i][1]+(p[i+1][1]-p[i][1])*j/k);link(prev,c,n);prev=c;}}});
  UG_EXITS.forEach(e=>{let b=0,bm=1e9;nodes.forEach((n,i)=>{const m=d(n,e.pos);if(m<bm){bm=m;b=i;}});e.node=b;e.off=bm;});
  return {nodes,adj,home:node(43.06810,141.35240)};
})();

/* ---------- 店家與景點清單 ---------- */
var placePosStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_place_pos'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistPlacePos(){safeSetItem('hokkaido_place_pos',placePosStore);}
function parseLatLng(text){
  const t=decodeURIComponent(String(text||'')).trim();if(!t)return null;
  const ok=(a,b)=>{a=Number(a);b=Number(b);return isFinite(a)&&isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180?{lat:a,lng:b}:null;};
  let m=t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);if(m)return ok(m[1],m[2]);
  m=t.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/);if(m)return ok(m[1],m[2]);
  m=t.match(/[?&](?:q|ll|query|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);if(m)return ok(m[1],m[2]);
  m=t.match(/^\s*(-?\d{1,2}\.\d+)\s*[,，\s]\s*(-?\d{1,3}\.\d+)\s*$/);if(m)return ok(m[1],m[2]);
  return null;
}
function distM(a,b){
  const R=6371000,rad=x=>x*Math.PI/180,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
  const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));
}
function fmtDist(m){return m<1000?`${Math.round(m/10)*10} 公尺`:`${(m/1000).toFixed(1)} 公里`;}
function walkMin(m){return Math.max(1,Math.round(m*1.3/80));}   /* 直線距離 ×1.3 ≈ 實際步行路徑，80 公尺／分 */
function placePos(key,name){
  const u=placePosStore[key];
  if(u&&isFinite(u.lat)&&isFinite(u.lng))return {pos:{lat:+u.lat,lng:+u.lng},approx:false};
  const sd=PLACE_SEED[name];if(sd)return {pos:{lat:sd[0],lng:sd[1]},approx:!!sd[2]};
  /* 名稱寫法不同、但總表認得是同一家的，用同一個位置 */
  const g=geoOf(name);if(g)return g;const f=shopFact(name),k=f&&Object.keys(PLACE_SEED).find(n=>shopFact(n)===f);
  return k?{pos:{lat:PLACE_SEED[k][0],lng:PLACE_SEED[k][1]},approx:!!PLACE_SEED[k][2]}:{pos:null,approx:false};
}
function setPlacePos(key,lat,lng){placePosStore[key]={lat:Math.round(lat*1e6)/1e6,lng:Math.round(lng*1e6)/1e6};persistPlacePos();}
function clearPlacePos(key){delete placePosStore[key];persistPlacePos();}
function placeItems(kind){
  const seen=new Set(),out=[];
  const push=o=>{if(seen.has(o.key))return;seen.add(o.key);let p=placePos(o.key,o.name);if(!p.pos&&o.nav){let q=null;try{q=parseLatLng(o.nav);}catch(e){}if(q)p={pos:q,approx:false};}out.push({...o,kind,pos:p.pos,approx:p.approx});};
  if(kind==='eat'||kind==='shop'){
    collectEatShop(kind,true).forEach(o=>push({key:o.key,name:o.name,area:o.area,hours:o.hours,nav:o.nav}));
    eatShopStore.filter(c=>c.kind===kind).forEach(c=>push({...esCardData(c),area:customArea(c),hours:esCardData(c).hours,custom:true}));
  }
  const cats={eat:['food'],shop:['shopping'],spot:['attraction','activity'],stay:['hotel']}[kind]||[];
  const names=new Set(out.map(o=>o.name));
  days.forEach((d,i)=>['main','life'].forEach(lt=>getNaturalList(i,lt).forEach(({key,spot})=>{
    if(!spot||!cats.includes(spot.cat)||key.startsWith('es:'))return;
    const name=currentFieldValue(key,'name',spot.name)||spot.name;if(names.has(name)&&!seen.has(key))return;names.add(name);
    push({key,name,area:'',hours:currentFieldValue(key,'hours',spot.hours)||'',nav:currentFieldValue(key,'mapQuery',spot.mapQuery)||name});
  })));
  return out;
}
let _pmAll=null,_pmAllAt=0;
function placeAll(){if(_pmAll&&Date.now()-_pmAllAt<800)return _pmAll;_pmAllAt=Date.now();return _pmAll=['stay','eat','shop','spot'].flatMap(placeItems);}
function placeByKey(key){return placeAll().find(o=>o.key===key)||null;}
/* hk93：飯店跟著地點換。店家用離它最近的那間；地圖與清單用目前地區的那間 */
const PM_NIKKO={key:'home:nikko',kind:'stay',name:'JRタワーホテル 日航札幌',nav:'JRタワーホテル日航札幌',pos:{lat:43.06823,lng:141.35249}};
function pmHotelNear(pos){
  let b=null,bd=Infinity;[...placeAll().filter(o=>o.kind==='stay'&&o.pos),PM_NIKKO].forEach(o=>{const d=distM(o.pos,pos);if(d<bd-1){bd=d;b=o;}});return b;
}
function pmHotel(){const c=PM_REGION[mapUI.region][1];return pmHotelNear({lat:c[0],lng:c[1]});}
function pmIsNikko(pos){return distM(pos,PM_NIKKO.pos)<80;}
function hotelShort(h){const m=String(h.name).match(/日航札幌|水[之の][謌歌]|湖の栖|山鄉春|OMO5\s*小樽/i);return m?m[0]:h.name;}
function pmHomeOrg(h){return {me:false,pos:h.pos,label:hotelShort(h),key:h.key};}
function pmRegionAt(pos,max=16000){let b=null,bd=max;Object.entries(PM_REGION).forEach(([k,v])=>{const d=distM(pos,{lat:v[1][0],lng:v[1][1]});if(d<bd){bd=d;b=k;}});return b;}

/* ---------- 去過 ---------- */
var visitStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_visited'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function isVisited(key){return !!visitStore[key];}
function toggleVisited(key){
  if(visitStore[key])delete visitStore[key];else visitStore[key]={at:new Date().toISOString(),by:boardName()||''};
  safeSetItem('hokkaido_visited',visitStore);pmRefresh();showToast(isVisited(key)?'已標成去過，圖釘變灰':'已取消「去過」');
}

/* ---------- 營業中判斷（日本時間；只讀得懂「11:00–20:00」這類寫法，看不懂就寫不確定） ---------- */
function jstNow(){return new Date(Date.now()+9*3600e3);}
function openState(text,when){
  const s=String(text||'').replace(/：(?=\d\d)/g,':').replace(/週末/g,'週六、週日').replace(/週([日一二三四五六])(?=[日一二三四五六](?![般樣定律些]))/g,'週$1、週');if(!s.trim())return {s:'?'};
  const t=when||jstNow(),wd=t.getUTCDay(),now=t.getUTCHours()*60+t.getUTCMinutes();
  const hol=/假日/.test(s)&&t.getUTCMonth()===1&&[11,23].includes(t.getUTCDate());
  if(/全線停駛/.test(s))return {s:'closed',t:'停駛'};
  const wc=s.match(/冬季休業（(\d+)\/(\d+)–(\d+)\/(\d+)）/);if(wc){const md=(t.getUTCMonth()+1)*100+t.getUTCDate();if(md>=wc[1]*100+ +wc[2]||md<=wc[3]*100+ +wc[4])return {s:'closed',t:'冬季休業'};}
  if(/24 ?小時/.test(s))return {s:'open',t:'24 小時'};
  const W='日一二三四五六',me=W[wd],other=/喫茶|咖啡廳|食堂/;
  const segs=s.split(/[；;｜|]/).filter(g=>!/限定券/.test(g));
  for(const g of segs){
    const m=g.match(/((?:每?週[日一二三四五六](?:、|，|和|與|到)?)+)(?:、?國定假日)?(?:公)?休/);
    if(m&&!other.test(g.slice(0,g.indexOf(m[0])))&&!hol&&m[1].includes('週'+me))return {s:'closed',t:'今天公休'};
  }
  const scope=g=>{const h=g.replace(/（[^）]*）/g,'').split(/\d{1,2}:\d\d/)[0];
    const r=h.match(/週([日一二三四五六])到週([日一二三四五六])/);
    if(r){let a=W.indexOf(r[1]),b=W.indexOf(r[2]);const L=[];for(let i=a;;i=(i+1)%7){L.push(i);if(i===b)break;}return L.includes(wd);}
    const has=/平日|週[日一二三四五六]|假日/.test(h)&&!/休/.test(h);if(!has)return null;
    if(hol)return /假日/.test(h);
    return (/平日/.test(h)&&wd>0&&wd<6)||h.includes('週'+me)||(/假日/.test(h)&&wd===0);};
  const only=segs.some(g=>/只有/.test(g)&&scope(g)===false&&!/午/.test(segs[0]));
  const main=segs.filter(g=>!other.test(g.split(/\d/)[0]));
  const hit=main.filter(g=>scope(g)===true),plain=main.filter(g=>scope(g)===null);
  if(!hit.length&&!plain.some(g=>/\d:\d\d/.test(g)))return only||main.some(g=>scope(g)===false)?{s:'closed',t:'今天沒有開'}:{s:'?'};
  const use=hit.length?hit:plain,rs=[];
  use.forEach(g=>{const c=g.replace(/（[^）]*）/g,'');const re=/(\d{1,2}):(\d\d)\s*[–—\-~〜～至到]\s*(?:約\s*)?(\d{1,2}):(\d\d)/g;let m;while((m=re.exec(c))){let a=+m[1]*60+ +m[2],b=+m[3]*60+ +m[4];if(b<=a)b+=1440;rs.push([a,b]);}});
  if(!rs.length)return {s:'?'};
  const f=x=>`${String(Math.floor(x/60)%24).padStart(2,'0')}:${String(x%60).padStart(2,'0')}`;
  for(const [a,b] of rs)if((now>=a&&now<b)||(now+1440>=a&&now+1440<b))return {s:'open',t:`到 ${f(b)}`,soon:(b-(now<a?now+1440:now))<=45};
  const nx=rs.filter(r=>r[0]>now).sort((x,y)=>x[0]-y[0])[0];
  return {s:'closed',t:nx?`${f(nx[0])} 開`:'今天已打烊'};
}
function openChip(o){if(o.kind==='stay'||!o.hours)return '';const r=openState(o.hours);if(r.s==='?')return '';return `<i class="px-open ${r.s}${r.soon?' soon':''}">${r.s==='open'?(r.soon?'快打烊':'營業中'):(r.t==='停駛'?'這次搭不到':'現在沒開')}・${escHtml(r.t)}</i>`;}

/* ---------- 地下判斷 ---------- */
const UG_SEED={'寿司と炉端焼 四季花まる 北口店':{level:'direct',note:'店家公告：札幌站北口地下道 16 號出口直結（NCO札幌 B1）。'}};
/* hk104：家人 2026-12-30 查證過的出口，優先於依距離推算的結果。
   ex＝指定出口、s＝出地面後幾分（照查證的寫）；inside＝地下直接進館；ride＝不靠地下街、搭車到最近的站 */
const NIKKO_W11='地下鐵南北線 さっぽろ → 大通，轉東西線到西11丁目；或走地下到すすきの，搭市電到資生館小学校前。';
const UG_FIX=[
  [/おだし食堂|佐々木/,{ex:'大通站36',s:'3–4'}],
  [/(唐吉訶德|ドン.?キホーテ).*狸小路/i,{ex:'ポールタウン唐吉訶德前（南3西4）',s:'1'}],
  [/狸小路商店街/,{ex:'ポールタウン南2西3側（モユク）',s:'1–2'}],
  [/TNOC/,{ex:'ポールタウン狸小路 4丁目',s:'1'}],
  /* hk107：官方圖標「直結」的大樓，地下直接進去 */
  [/赤れんがテラス/,{ex:'チ・カ・ホ4',direct:true}],
  [/sitatte/i,{ex:'チ・カ・ホ3',direct:true}],
  [/KINOTOYA cafe 大通公園/i,{ex:'チ・カ・ホ13',direct:true}],
  [/一粒庵|奥芝商店 駅前/,{ex:'札幌站23',direct:true}],
  [/カレー ?KING/i,{ex:'ポールタウン南2西3側（モユク）',s:'1–2'}],
  [/(KINOTOYA|きのとや).*(BAKE|ポール|Pole)|ポールタウン$|Pole ?Town$/i,{ex:'ポールタウン狸小路 4丁目',direct:true}],
  [/三越$/,{ex:'大通站12',direct:true}],[/(PARCO|パルコ)$/i,{ex:'ポールタウンPARCO 前',direct:true}],[/丸井今井/,{ex:'大通站20',direct:true}],[/^(大通|ODORI)?\s*(ビッセ|BISSE)/i,{ex:'チ・カ・ホ13',direct:true}],
  [/電視塔|テレビ塔/,{ex:'大通站27',direct:true}],[/オーロラタウン$|Aurora ?Town$/i,{ex:'大通站17',direct:true}],[/東急(百貨|$)|^(札幌)?(アピア|APIA)$|T38/i,{inside:true}],
  [/^(札幌)?二[條条]市場$/,{ex:'大通站34',s:'3–5'}],
  [/檍(?!.*大通)/,{ex:'ポールタウン南3西3側',s:'2'}],
  [/六花亭 札幌本店/,{ex:'札幌站3',s:'5'}],
  [/紅磚廳舍|舊本廳舍|旧本庁舎/,{ex:'札幌站10',s:'4–5'}],
  [/大丸札幌|大丸 札幌|Stellar Place|ステラプレイス|アピア店/i,{inside:true}],
  [/Soul Store/i,{ex:'ポールタウン南3西3側',s:'6–7',alt:'或走地下到すすきの，搭市電到「資生館小学校前」，下車地面約 3 分。'}],
  [/La Giostra/i,{ex:'ポールタウン南3西3側',s:'7',alt:'或走地下到すすきの，搭市電到「資生館小学校前」，下車地面約 4 分。'}],
  [/春楡/,{rx:'西11丁目站2',s:'6–9',how:NIKKO_W11}],
  [/ラマイ.*中央/,{rx:'西11丁目站3',s:'7–9',how:NIKKO_W11}],
  [/KUJIRA|クジラ/i,{rx:'西11丁目站2',s:'7',how:'地下鐵南北線 さっぽろ → 大通，轉東西線到西11丁目。'}],
  [/中島公園/,{rx:'中島公園站1',s:'1–3',how:'地下鐵南北線 さっぽろ → 中島公園（3 站）。'}],
  [/M[ÓO]NT.?JÉ?E?LI/i,{rx:'中島公園站2',s:'1–3',how:'地下鐵南北線 さっぽろ → 中島公園（3 站）。'}],
  [/奥芝商店 実家/,{ex:'大通站1',s:'2'}],
  [/^22 ?[%％]/,{ex:'チ・カ・ホ14',direct:true}],[/(どんぐり|Donguri).*大通/i,{ex:'大通站24',direct:true}],[/^(札幌|さっぽろ)地下街$/,{ex:'大通站17',direct:true}],[/牛しゃぶ.*禅/,{ex:'大通站36',s:'2–3'}]
];
UG_FIX.forEach(([,f])=>{if(!f.rx)return;const e=stExit(f.rx);f.exit=e;f.ride=exitName(e);f.at={...e.pos,n:f.ride};});
/* 家人在編輯模式自己選過地下判斷的，照家人的 */
function ugFix(o){if(!o||(placeUgStore[o.key]||{}).level)return null;const h=UG_FIX.find(x=>x[0].test(o.name||''));return h?h[1]:null;}
const ugHi=s=>+String(s).split('–').pop(),SNOW_ADD='雪地需加 2–5 分';
var placeUgStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_place_ug'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
function persistPlaceUg(){safeSetItem('hokkaido_place_ug',placeUgStore);}
function nearExit(pos,ev){let b=null;UG_EXITS.forEach(e=>{if(ev&&!e.ev)return;const m=distM(pos,e.pos);if(!b||m<b.m)b={e,m};});return b;}
/* direct：出口就在店旁（約 45 公尺內）或同棟；min＝出地面後要走幾分鐘 */
function ugInfo(o){
  if(!o||!o.pos)return null;
  const n=nearExit(o.pos),ov=placeUgStore[o.key]||{},sd=UG_SEED[o.name]||{};
  if(n.m>4000)return null;
  const fx=ugFix(o),base={exit:n.e,m:n.m,note:ov.note||sd.note||'',roof:false,manual:false};
  if(fx&&fx.inside)return {...base,min:0,direct:true,inside:true};
  if(fx&&fx.ride)return {...base,min:ugHi(fx.s),s:fx.s,direct:false,ride:fx};
  if(fx&&fx.ex){const e=UG_EXITS.find(x=>x.id===fx.ex);if(e&&fx.direct)return {...base,exit:e,min:0,direct:true,force:true};if(e)return {...base,exit:e,min:ugHi(fx.s),s:fx.s,direct:false,alt:fx.alt};}
  const min=n.m<=45?0:walkMin(n.m),level=ov.level||sd.level||'';
  const direct=level?level==='direct':min===0;
  return {exit:n.e,m:n.m,min:direct?0:Math.max(1,min),direct,roof:level==='roof',note:ov.note||sd.note||'',manual:!!ov.level};
}
function ugOf(o){const u=ugInfo(o);if(!u)return {level:'unknown',short:'',long:''};
  const level=u.direct?'direct':u.min<=5?'mostly':'surface';
  return {level,short:u.direct?'地下街直達':`地面走 ${u.min} 分`,long:`最近的地下出口：${exitName(u.exit)}`};}
/* hk100：清單、小卡、篩選的「出口」和「地面幾分」都照實際建議路線，和小卡裡的走法是同一個出口、同一個數字 */
function ugView(o,org){
  const u=ugInfo(o);if(u)u.near=nearSt(o);if(!u||!org)return u;const r=_routeCalc(org,o,!!mapUI.ev);
  if(!r.exit)return u;if(r.useSurface)return {...u,walk:r.direct};
  return {...u,exit:r.exit,min:r.outS,s:r.outT||''};
}
function ugTag(u){return u.direct?(u.inside?'地下直達':'地下街直達'):u.ride?`${u.ride.ride}・地面 ${u.s} 分`:u.walk?`直接走地面 ${u.walk} 分`:u.min<=25?`${exitName(u.exit)}・地面 ${u.s||u.min} 分`:u.near||'離地下街較遠';}
/* hk110：離地下街遠的店，寫最近的車站（出口號有查到才寫） */
const NEAR_ST=[
  [/シハチ.*北24条/,'北24条站 1 號出口・地面 2 分'],[/うめぇ堂/,'二十四軒站 5 號出口・地面 8 分'],[/場外市場/,'二十四軒站 5 號出口・地面 7–8 分'],
  [/森彦 本店/,'圓山公園站 4 號出口・地面 4 分'],[/おくしばぁちゃん/,'西28丁目站 2 號出口・地面 11 分'],[/YA! ?CONG/i,'市電 靜修學園前（無編號）・地面 2 分'],[/AEON.*發寒/i,'JR 發寒站・地面 4 分'],
  [/白い恋人|白色戀人/,'宮の沢站 5 號出口・地面 7 分'],[/三上商店/,'二十四軒站 5 號出口・地面 約 10 分'],[/^圓山公園/,'圓山公園站 3 號出口・地面 5 分'],[/北海道神宮(?!頓宮)/,'圓山公園站 3 號出口・地面 15 分'],[/藻岩山/,'市電 ロープウェイ入口站（無編號），轉接駁車'],[/モエレ|莫埃來/,'附近沒有地下鐵，搭計程車去']];
function nearSt(o){const h=NEAR_ST.find(x=>x[0].test(o&&o.name||''));return h?h[1]:'';}
/* t＝「站名＋出口號・地面幾分」、sub＝地標和電梯等補充。沒位置又查不到的就不寫 */
function placeExitText(key,name){return placeExitInfo(key,name).t;}
const near2=t=>({t,sub:(/^市電/.test(t)?'路面電車站，沒有出口編號・':'')+(/・地面/.test(t)?SNOW_ADD:'')});
function placeExitInfo(key,name,pos){
  let o=key?placeByKey(key):null;const none={t:''};if(/Seicomart/i.test(name))return {t:'各分店不同，找最近的一家'};
  const near=near2;
  const fx=shopFact(name);if(fx&&fx.x)return {t:fx.x,sub:[fx.xs,/・地面/.test(fx.x)?SNOW_ADD:''].filter(Boolean).join('・')};
  if(!o||!o.pos){const n=nearSt({name});if(n)return near(n);const p=pos||(geoOf(name)||{}).pos;if(!p)return none;o={key:key||'',name,kind:'spot',pos:p};}
  if(/日航札幌/.test(name))return {t:'札幌站・地下直達',sub:'飯店就在車站正上方'};
  if(/機場/.test(name))return {t:'機場航廈室內，不用走地面'};
  const r=pmRegionAt(o.pos),ns=nearSt(o);
  if(r!=='sapporo')return ns?near(ns):{t:r==='otaru'?'小樽沒有地下街，走地面':'附近沒有地下街'};
  let u=ugView(o,pmHomeOrg(PM_NIKKO));if(!u)return ns?near(ns):{t:'附近沒有地下街'};
  if(u.walk)u=ugInfo(o);return exitInfoOf(u,ns);
}
function exitInfoOf(u,ns){
  if(u.inside)return {t:'札幌站・地下直達',sub:'和車站地下相連，直接進館'+(u.note?'。'+u.note:'')};
  const e=u.ride?u.ride.exit:u.exit,sub=[e.n||e.w!==exitShort(e)?`（${e.w.replace(/（(.+?)）/g,' $1 ').trim()}）`:'',e.ev?'有電梯':e.es?'有手扶梯':'',u.roof?'狸小路有屋頂':'',u.direct?'':SNOW_ADD,u.note].filter(Boolean).join('・').replace('）・','）');
  if(!u.ride&&!u.direct&&u.min>25)return ns?near2(ns):{t:'離地下街較遠'};
  return {t:`${exitName(e)}・${u.direct?'地下直達':`地面 ${u.s||u.min} 分`}`,sub};
}
function editPlaceUg(key){
  const o=placeByKey(key);if(!o)return;const cur=placeUgStore[key]||{};
  openFormModal({title:'能不能走地下：'+o.name,fields:[
    {id:'level',label:'判斷',type:'select',value:cur.level||'',options:[{value:'',label:'自動判斷（依位置）'},{value:'direct',label:'地下街直達'},{value:'mostly',label:'大部分走地下'},{value:'roof',label:'有屋頂可走'},{value:'surface',label:'要走地面'}]},
    {id:'note',label:'說明（選填，例：從 4 號出口出來右轉 1 分鐘）',type:'textarea',rows:2,value:cur.note||''}],saveText:'儲存',
    onSave:v=>{if(!v.level&&!v.note)delete placeUgStore[key];else placeUgStore[key]={level:v.level,note:v.note};persistPlaceUg();pmRefresh();}});
}

/* ---------- 路線：地下優先。地面 1 分鐘當成 2.2 分鐘來比，地面段越短越優先 ---------- */
const PM_SURF=2.2;
function surfMin(m){return m*1.3/80;}
function ugRoute(from,to,opt={}){
  /* from：{home:true} 或 {pos}；to：位置 */
  const G=UG_G,N=G.nodes.length,D=new Array(N).fill(Infinity),P=new Array(N).fill(null),src=new Array(N).fill(null),done=new Array(N).fill(false);
  const exits=UG_EXITS.filter(e=>!opt.ev||e.ev),outs=opt.only&&exits.includes(opt.only)?[opt.only]:exits;
  if(from.home){D[G.home]=2;src[G.home]={home:true};}
  else exits.forEach(e=>{const s=surfMin(distM(from.pos,e.pos)),c=s*PM_SURF+1+e.off/80;if(c<D[e.node]){D[e.node]=c;src[e.node]={e,s};}});
  for(;;){let u=-1;for(let i=0;i<N;i++)if(!done[i]&&D[i]<Infinity&&(u<0||D[i]<D[u]))u=i;if(u<0)break;done[u]=true;
    G.adj[u].forEach(([v,m,n])=>{const c=D[u]+m/80;if(c<D[v]-1e-9){D[v]=c;P[v]=[u,n,m];src[v]=null;}});}
  let best=null;
  outs.forEach(e=>{const m=distM(e.pos,to),s=m<=45?0:surfMin(m),c=D[e.node]+1+e.off/80+s*PM_SURF+(s?0:m*.03);if(c<Infinity&&(!best||c<best.c))best={c,e,s};});
  if(!best)return null;
  const path=[],segs=[];let v=best.e.node,ug=0;
  while(P[v]){path.push(G.nodes[v]);const [u,n,m]=P[v];ug+=m/80;const l=segs[segs.length-1];if(l&&l.n===n)l.min+=m/80;else segs.push({n,min:m/80});v=u;}
  path.push(G.nodes[v]);path.reverse();segs.reverse();
  const s0=src[v]||{},inS=s0.e?Math.round(s0.s):0,under=Math.max(1,Math.round(ug+(from.home?2:1)+1)),outS=best.s?Math.max(1,Math.round(best.s)):0;
  const straight=surfMin(distM(from.home?PM_NIKKO.pos:from.pos,to));
  const big=segs.filter(x=>x.min>=.8),via=[...new Set((big.length?big:segs).map(x=>UN[x.n]))];
  return {enter:s0.e||null,exit:best.e,path,via,inS,under,outS,total:inS+under+outS,surface:inS+outS,straight,cost:best.c,useSurface:straight*PM_SURF<=best.c||(!!s0.e&&s0.e===best.e)};
}
function chikahoOpen(t=jstNow()){const m=t.getUTCHours()*60+t.getUTCMinutes();return m>=345||m<30;}

/* ---------- 起點：我的位置或飯店 ---------- */
var myLoc=null,_locWatch=null;
const PM_FAR=60000;
function pmMeUsable(){return !!(myLoc&&placeAll().some(o=>o.pos&&distM(o.pos,myLoc)<PM_FAR));}
function pmOrigin(){return mapUI.from==='me'&&pmMeUsable()?{me:true,pos:myLoc,label:'目前位置'}:pmHomeOrg(pmHotel());}
/* 看某一家店時：從那一帶住的飯店出發 */
function pmOriginFor(o){const g=pmOrigin();return g.me||!o.pos?g:pmHomeOrg(pmHotelNear(o.pos));}
function minFrom(pos,o){return o&&o.pos&&pos?walkMin(distM(pos,o.pos)):null;}
/* 走路超過 30 分的地方改寫開車時間：直線 ×1.35 當路程，市區每小時 25 公里、郊外 45、長途 60，再加 3 分上下車 */
const PM_WALK_MAX=30;
function driveMin(a,b){
  const km=distM(a,b)*1.35/1000,city=km<15&&['sapporo','otaru'].includes(pmRegionAt(b)),t=km/(city?25:km>60?60:45)*60+3;
  return Math.max(5,Math.round(t/5)*5);
}
function driveText(n){return n>=60?`開車約 ${Math.floor(n/60)} 小時${n%60?` ${n%60} 分`:''}`:`開車約 ${n} 分`;}
function goText(org,o){const m=goMin(org,o);return m==null?'—':m>PM_WALK_MAX?driveText(driveMin(org.pos,o.pos)):`${m} 分`;}
/* 排序：走得到的照步行時間在前，走不到的照開車時間在後 */
function goRank(org,o){const m=goMin(org,o);return m>PM_WALK_MAX?1000+driveMin(org.pos,o.pos):m;}
const _goC=new Map();
/* 實際建議走法要幾分鐘（地下優先），清單、小卡、篩選都用同一個數字 */
function goMin(org,o){
  if(!o||!o.pos)return null;const d=distM(org.pos,o.pos);if(d>4000)return walkMin(d);
  const k=[org.me?1:0,org.pos.lat.toFixed(4),org.pos.lng.toFixed(4),o.pos.lat.toFixed(5),o.pos.lng.toFixed(5),placeUgStore[o.key]?.level||'',mapUI.ev?1:0].join();
  if(_goC.has(k))return _goC.get(k);if(_goC.size>600)_goC.clear();
  const r=_routeCalc(org,o,!!mapUI.ev);const v=!r?0:r.exit&&!r.useSurface?r.total:r.direct;_goC.set(k,v);return v;
}
function hotelMin(o){return o.pos?goMin(pmHomeOrg(pmHotelNear(o.pos)),o):null;}

/* ---------- 今日行程 ---------- */
function pmDay(){const t=tripTodayIndex();if(mapUI.day!=null)return mapUI.day;return t>=0?t:(typeof lastNumericDay==='number'?lastNumericDay:0);}
function pmDayOn(){return mapUI.dayOn==null?tripTodayIndex()>=0:mapUI.dayOn;}
function dayStopsOf(i){
  const items=placeAll().filter(o=>o.pos),core=n=>String(n).replace(/[（(].*$/,'').trim(),out=[];
  parseTimeline(timelineText(i)).forEach(r=>{
    const title=r.text.split('｜')[0];
    if(/^(計程車|搭|JR |往|離開|拿行李|回|地下鐵|道南巴士|退房|前往|桃園|到「)/.test(title)||/出發往|拿行李|起飛/.test(title))return;
    if(/(早餐|午餐|晚餐|泡湯)/.test(title)&&!/(食堂|市場|岡田屋|志ん古)/.test(title))return;
    let hit=items.filter(o=>core(o.name).length>=2&&title.includes(core(o.name))).sort((a,b)=>core(b.name).length-core(a.name).length)[0],pos=hit&&hit.pos;
    if(!hit){const g=geoOf(title);if(!g)return;pos=g.pos;hit=items.find(o=>distM(o.pos,pos)<15&&geoOf(o.name)&&distM(geoOf(o.name).pos,pos)<1)||null;}
    const last=out[out.length-1];if(last&&distM(last.pos,pos)<25)return;
    out.push({t:r.t,name:hit?hit.name:title,key:hit?hit.key:null,pos});
  });
  const keys=new Set(out.map(x=>x.key).filter(Boolean));
  items.forEach(o=>{if(keys.has(o.key)||o.kind==='stay')return;let p=null;try{p=planOf(o.key);}catch(e){}
    if(p===i&&eatPlanStore[o.key]===i){out.push({t:'',name:o.name,key:o.key,pos:o.pos,loose:true});keys.add(o.key);}});
  return out;
}

/* ---------- 篩選 ---------- */
const PM_FILTERS=[['open','現在營業中'],['near','步行 10 分鐘內'],['ug','地下街直達'],['ug5','地面 5 分鐘內'],['fav','已收藏'],['new','未去過']];
function pmPass(o){
  if(!mapUI.kinds[o.kind])return false;
  if(o.key===mapUI.sel)return true;
  const f=mapUI.f;
  if(o.kind==='stay')return true;
  if(mapUI.q&&!mapUI.q.keys.has(o.key))return false;
  if(f.open&&openState(o.hours).s!=='open')return false;
  if(f.near&&!(goMin(pmOriginFor(o),o)<=10))return false;
  if(f.ug||f.ug5){const u=ugView(o,pmOriginFor(o));if(!u||(f.ug&&!u.direct)||(f.ug5&&u.min>5))return false;}
  if(f.fav&&!marksFor(o.key).fav)return false;
  if(f.new&&isVisited(o.key))return false;
  return true;
}
function pmToggleF(k){mapUI.f[k]=!mapUI.f[k];if(k==='ug'&&mapUI.f.ug)mapUI.f.ug5=false;if(k==='ug5'&&mapUI.f.ug5)mapUI.f.ug=false;pmRefresh();}
function pmToggleKind(k){const K=mapUI.kinds,on=Object.keys(PM_KIND).filter(x=>K[x]);
  if(on.length===4)Object.keys(K).forEach(x=>K[x]=x===k?1:0);else{K[k]=K[k]?0:1;if(!Object.values(K).some(Boolean))Object.keys(K).forEach(x=>K[x]=1);}
  pmRefresh();}

/* ---------- 畫面 ---------- */
function loadLeaflet(){
  if(window.L&&window.L.map)return Promise.resolve(window.L);
  if(window._leafletP)return window._leafletP;
  window._leafletP=new Promise((res,rej)=>{
    if(!document.getElementById('leafletCss')){const l=document.createElement('link');l.id='leafletCss';l.rel='stylesheet';l.href='leaflet.css?v=hk29';document.head.appendChild(l);}
    const sc=document.createElement('script');sc.src='leaflet.js?v=hk29';sc.onload=()=>res(window.L);sc.onerror=()=>{window._leafletP=null;rej(new Error('leaflet'));};document.head.appendChild(sc);
  });
  return window._leafletP;
}
function loadMapBase(){return window._mapBaseP||(window._mapBaseP=fetch('map-base.json?v=hk94').then(r=>{if(!r.ok)throw 0;return r.json();}).catch(()=>{window._mapBaseP=null;return null;}));}
function pmVisible(){return activeDay==='map'&&!!document.getElementById('view-itinerary')?.classList.contains('active');}
/* 換頁、換日期都會呼叫：離開地圖頁就收起全螢幕 */
function pmSync(){
  const on=pmVisible(),el=document.getElementById('pmFull');
  document.body.classList.toggle('map-full',on);
  if(!on&&el){pmFindReset();destroyPlaceMap();el.remove();if(!shareOn())stopWatch();}
}
function renderPlaceMapView(){
  if(document.getElementById('pmFull')&&mapUI.map){pmRefresh();return;}
  /* 從某一天的行程過來：地圖直接開在那一天的地區 */
  if(mapUI.wantDay!=null){mapUI.day=mapUI.wantDay;mapUI.view=null;pmDayRegion();mapUI.wantDay=null;}
  else if(!mapUI.view&&mapUI.day==null&&tripTodayIndex()>=0)pmDayRegion();
  if(mapUI.focusSel&&mapUI.sel){const o=placeByKey(mapUI.sel);if(o&&o.pos)mapUI.region=pmRegionAt(o.pos)||mapUI.region;}
  dayContent.innerHTML='<div class="empty">地圖</div>';
  document.getElementById('pmFull')?.remove();
  const w=document.createElement('div');w.id='pmFull';w.className='px pm-card';
  w.innerHTML=`<div id="placeMap"></div>
  <div class="px-top"><button type="button" class="px-back" onclick="pmLeave()">${PM_SVG(PM_IC.back,18)}${mapUI.back&&typeof mapUI.back.v==='string'?'返回':'行程'}</button><div class="px-chips" id="pxChips"></div></div>
  <div class="px-side"><button type="button" id="pxLoc" onclick="pmLocate()" aria-label="我在這裡">${PM_SVG(PM_IC.loc)}<small>我在這裡</small></button><button type="button" onclick="pmGoHotel()" aria-label="回到飯店">${PM_SVG(PM_IC.hotel)}<small>飯店</small></button><button type="button" onclick="pmPanel('layers')" aria-label="圖層">${PM_SVG(PM_IC.layers)}<small>圖層</small></button><button type="button" id="pxFam" onclick="pmPanel('family')" aria-label="家人位置">${PM_SVG(PM_IC.people)}<small>家人</small></button></div>
  <div class="pm-pickbar" id="placePickBar" hidden></div><div class="pm-loading" id="placeMapLoading">地圖載入中…</div>
  <section class="px-sheet min" id="pxSheet"><button type="button" class="px-grab" id="pxGrab" aria-label="拉起或收起清單"><i></i></button><div class="px-body" id="pxBody"></div></section>`;
  document.body.appendChild(w);pmSync();
  pmSheet(mapUI.sel?'half':mapUI.sheet==='full'?'half':mapUI.sheet);pmBindGrab();renderPmSheet();renderPmChips();initPlaceMap();
}
/* hk137：從哪裡打開地圖，按返回就回到那裡（同一天、同一頁、同一個高度） */
function pmMarkBack(){if(activeDay!=='map')mapUI.back={v:activeDay,y:window.scrollY,a:window.scrollY>4?routeAnchor():null,d:lastNumericDay,sub:typeof activeDay==='number'?activeSubTabStore[activeDay]:''};}
function pmLeave(){
  mapUI.panel=null;mapUI.play=false;const b=mapUI.back;mapUI.back=null;
  if(!b||(typeof b.v==='number'&&lastNumericDay!==b.d)){navItinerary();return;}   /* 在地圖裡換過日期：回到新的那天 */
  routeTouch();activeDay=b.v;renderDayChips();renderDayContent();centerDayChip();
  if(typeof b.v==='number')switchSubTab(b.v,b.sub||'main');
  window.scrollTo({top:b.y,behavior:'instant'});setTimeout(()=>routeRestoreY(b.y,b.a),0);
}
function pmOpen(){routeTouch();pmMarkBack();if(typeof closeSpotDetail==='function')closeSpotDetail();activeDay='map';renderDayChips();renderDayContent();syncNavState();window.scrollTo({top:0,behavior:'instant'});}
function pmFresh(){pmFindReset();Object.keys(mapUI.kinds).forEach(k=>mapUI.kinds[k]=1);mapUI.f={};mapUI.panel=null;mapUI.play=false;mapUI.sel=null;mapUI.fitPts=null;mapUI.sheet='min';}
/* 每天上方的「地圖」：開在那一天的地區 */
function openDayMap(){pmFresh();mapUI.dayOn=null;mapUI.wantDay=typeof activeDay==='number'?activeDay:lastNumericDay;pmOpen();}
/* 吃／逛清單每一區的「看地圖」：只標那一種店，畫面剛好裝下這一區 */
function openAreaOnMap(area,kind){
  const k=kind==='shop'?'shop':'eat',L=[...collectEatShop(k),...eatShopStore.filter(c=>c.kind===kind&&customArea(c)===area).map(c=>({...esCardData(c),area}))].filter(o=>o.area===area).map(o=>placePos(o.key,o.name).pos).filter(Boolean);
  if(!L.length){showToast('這一區的店還沒有標位置');return;}
  pmFresh();Object.keys(mapUI.kinds).forEach(x=>mapUI.kinds[x]=x===k?1:0);
  mapUI.region=pmRegionAt(L[0])||mapUI.region;mapUI.from='home';mapUI.dayOn=false;mapUI.wantDay=null;mapUI.fitPts=L;pmOpen();
}
function openPlaceOnMap(key,pick){
  pmFresh();mapUI.sel=key;mapUI.focusSel=true;mapUI.wantDay=null;pmOpen();
  if(pick)setTimeout(()=>placePickFor(key),300);
}
function destroyPlaceMap(){
  if(mapUI.map){try{const c=mapUI.map.getCenter();mapUI.view={lat:c.lat,lng:c.lng,z:mapUI.map.getZoom()};mapUI.map.remove();}catch(e){}}
  mapUI.map=null;mapUI.layer=mapUI.ug=mapUI.ugL=mapUI.routeL=mapUI.meL=mapUI.tile=mapUI.baseL=mapUI.festL=null;
}
/* ---- 抽屜 ---- */
function pmSheet(s){mapUI.sheet=s;const el=document.getElementById('pxSheet');if(!el)return;el.classList.remove('min','half','full');el.classList.add(s);el.style.height='';clearTimeout(mapUI.lbT);mapUI.lbT=setTimeout(pmUgLabels,260);}
function pmBindGrab(){
  const g=document.getElementById('pxGrab'),el=document.getElementById('pxSheet');let y0=null,h0=0,mv=false;
  g.addEventListener('pointerdown',e=>{y0=e.clientY;h0=el.offsetHeight;mv=false;try{g.setPointerCapture(e.pointerId);}catch(x){}});
  g.addEventListener('pointermove',e=>{if(y0==null)return;const d=y0-e.clientY;if(Math.abs(d)>6)mv=true;if(mv){el.classList.add('drag');el.style.height=Math.max(120,Math.min(el.parentNode.offsetHeight-70,h0+d))+'px';}});
  const up=e=>{if(y0==null)return;const d=y0-e.clientY;y0=null;el.classList.remove('drag');const L=['min','half','full'],i=L.indexOf(mapUI.sheet);
    if(!mv){pmSheet(mapUI.sheet==='min'?'half':mapUI.sheet==='half'?'full':'min');}
    else pmSheet(Math.abs(d)<30?mapUI.sheet:d>0?(d>260?'full':L[Math.min(2,i+1)]):(d<-260?'min':L[Math.max(0,i-1)]));};
  g.addEventListener('pointerup',up);g.addEventListener('pointercancel',up);
  g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pmSheet(mapUI.sheet==='min'?'half':'min');}});
}
/* hk100：全部排在畫面內，不用橫滑。第一排日期＋篩選，第二排分類；點「篩選」展開第三排 */
function renderPmChips(){
  const el=document.getElementById('pxChips');if(!el)return;const all=Object.values(mapUI.kinds).every(Boolean);
  if(mapUI.play)el.innerHTML=`<div class="px-r1"><button type="button" class="day on" aria-pressed="true">寶可夢機台</button><button type="button" onclick="pmPlayOff()">看全部店家</button></div><div class="px-r2 three">${Object.entries(PM_PLAY_G).map(([k,t])=>`<button type="button" onclick="pmPlayGo('${k}')">${t.replace('小樽 Wing Bay','小樽')}</button>`).join('')}</div>`;
  else{
    const di=pmDay(),dOn=pmDayOn(),nf=PM_FILTERS.filter(([k])=>mapUI.f[k]).length;
    el.innerHTML=`<div class="px-r1${mapUI.q?' has-q':''}">${mapUI.q?`<button type="button" class="px-qon" onclick="pmFindClear()" aria-label="清除搜尋 ${escAttr(mapUI.q.text)}"><span>${escHtml(mapUI.q.text)}</span><b>✕</b></button>`:`<button type="button" class="day${dOn?' on':''}" aria-pressed="${dOn}" onclick="pmToggleDay()">${tripTodayIndex()===di?'今日行程':days[di].date+' 行程'}</button>`}<button type="button" class="px-sbtn" id="pxFindBtn" onclick="pmFindOpen()">${PM_SVG(PM_IC.find,17)}<span>搜尋</span></button><button type="button" class="px-fbtn${nf?' on':''}" aria-expanded="${!!mapUI.fOpen}" onclick="pmToggleFilters()">篩選${nf?` ${nf}`:''}<i>${mapUI.fOpen?'▲':'▼'}</i></button></div>
    <div class="px-r2">${Object.entries(PM_KIND).map(([k,v])=>`<button type="button" class="k ${!all&&mapUI.kinds[k]?'on':''}" aria-pressed="${!all&&!!mapUI.kinds[k]}" style="--c:${v.color}" onclick="pmToggleKind('${k}')"><i class="${k}"></i>${v.name}</button>`).join('')}</div>
    ${mapUI.fOpen?`<div class="px-r3">${PM_FILTERS.map(([k,l])=>`<button type="button" class="${mapUI.f[k]?'on':''}" aria-pressed="${!!mapUI.f[k]}" data-f="${k}" onclick="pmToggleF('${k}')">${l}</button>`).join('')}</div>`:''}`;
  }
  pmLayout();
}
function pmToggleFilters(){mapUI.fOpen=!mapUI.fOpen;renderPmChips();pmUgLabels();}
/* 地圖畫到底部導覽列上緣為止，抽屜就不會被蓋住；側邊按鈕跟著上方兩排的高度往下 */
function pmLayout(){
  const w=document.getElementById('pmFull');if(!w)return;const nav=document.querySelector('.bottom-nav'),r=nav&&nav.getBoundingClientRect();
  const b=r&&r.height&&r.bottom>innerHeight-40?Math.max(0,Math.round(innerHeight-r.top)):0,old=w.style.getPropertyValue('--pm-b');
  w.style.setProperty('--pm-b',b+'px');const t=w.querySelector('.px-top');w.style.setProperty('--px-h',(t?t.offsetHeight:0)+'px');
  if(old!==b+'px'&&mapUI.map)mapUI.map.invalidateSize({pan:false});
}
window.addEventListener('resize',()=>{if(document.getElementById('pmFull')){pmLayout();pmUgLabels();}});
function pmToggleDay(){mapUI.dayOn=!pmDayOn();if(mapUI.dayOn)pmDayRegion();pmRefresh();if(mapUI.dayOn)pmFitDay();}
function pmSetDay(i){mapUI.day=i;setLastDay(i);mapUI.dayOn=true;mapUI.panel=null;mapUI.sel=null;pmDayRegion();pmSheet('min');pmRefresh();pmFitDay();}
/* 這一天主要在哪一區：看時間表的點，一樣多就看當晚住哪裡 */
function pmDayRegion(i=pmDay()){
  const n={};dayStopsOf(i).forEach(x=>{const k=pmRegionAt(x.pos);if(k)n[k]=(n[k]||0)+1;});
  const h=(getNaturalList(i,'life')||[]).find(x=>x.spot&&x.spot.cat==='hotel'),hp=h&&placePos(h.key,currentFieldValue(h.key,'name',h.spot.name)||h.spot.name).pos,hk=hp&&pmRegionAt(hp);if(hk)n[hk]=(n[hk]||0)+.5;
  const b=Object.entries(n).sort((a,b)=>b[1]-a[1])[0];if(b)mapUI.region=b[0];
}
/* 手動把地圖移到別的地區，飯店也跟著換 */
function pmFollow(){
  const map=mapUI.map;if(!map||map.getZoom()<12||mapUI.pick)return;const c=map.getCenter(),k=pmRegionAt(c,9000);
  if(k&&k!==mapUI.region){mapUI.region=k;if(!mapUI.sel){renderPmSheet();}}
}
function pmFitDay(){const s=dayStopsOf(pmDay());if(mapUI.map&&s.length)pmFit(s.map(x=>x.pos));else if(!s.length)showToast('這天的時間表沒有可以放上地圖的地點');}
function pmTopH(){const t=document.querySelector('#pmFull .px-top');return t?t.offsetTop+t.offsetHeight:100;}
function pmFit(pts,max=16.5){
  const map=mapUI.map;if(!map)return;const sh=document.getElementById('pxSheet'),b=sh?sh.offsetHeight:0;
  const cover=Math.min(b,innerHeight*.6);
  if(pts.length===1)map.setView(pts[0],Math.min(max,16.5));
  else map.fitBounds(pts.map(p=>[p.lat,p.lng]),{paddingTopLeft:[30,pmTopH()+14],paddingBottomRight:[96,cover+26],maxZoom:max});
}
/* ---- 抽屜內容：清單／小卡／圖層／家人 ---- */
function renderPmSheet(){
  const b=document.getElementById('pxBody');if(!b)return;const y=b.scrollTop,key=(mapUI.play?'play':'')+(mapUI.panel||'')+(mapUI.sel||'');
  b.innerHTML=mapUI.play&&!mapUI.panel?pmPlayHTML():mapUI.panel==='layers'?pmLayersHTML():mapUI.panel==='family'?pmFamilyHTML():mapUI.sel&&placeByKey(mapUI.sel)?pmCardHTML(placeByKey(mapUI.sel)):pmListHTML();
  b.scrollTop=b.dataset.k===key?y:0;b.dataset.k=key;
}
function pmRow(o,org,day){
  const m=goMin(org,o),u=ugView(o,org),v=isVisited(o.key),q=jsQuote(o.key);
  const near=org.me&&m!=null&&m<=10&&!v&&!day.has(o.key)&&o.kind!=='stay',along=!near&&!v&&day.pts.length&&!day.has(o.key)&&o.kind!=='stay'&&day.pts.some(p=>distM(p,o.pos)<=400);
  return `<button type="button" class="px-row${v?' seen':''}" onclick="selectPlace('${q}')"><i class="px-dot ${o.kind}">${PM_SVG(o.kind==='stay'?PM_IC.star:PM_IC[o.kind],15)}</i><span><b>${escHtml(o.name)}</b><em>${near?'<i class="px-tag go">順便可去</i>':along?'<i class="px-tag go">順路</i>':''}${day.has(o.key)?'<i class="px-tag day">這天會去</i>':''}${v?'<i class="px-tag">去過</i>':''}${openChip(o)}${u?`<i class="px-tag ug">${escHtml(ugTag(u))}</i>`:''}</em></span><strong>${m==null?'':m>PM_WALK_MAX?`<small>開車約</small>${driveText(driveMin(org.pos,o.pos)).replace('開車約 ','')}`:`<small>走路</small>${m} 分`}</strong></button>`;
}
function pmDaySet(){const s=pmDayOn()?dayStopsOf(pmDay()):[],k=new Set(s.map(x=>x.key).filter(Boolean));k.pts=s.map(x=>x.pos);return k;}
function pmListHTML(){
  const org=pmOrigin(),day=pmDaySet(),reg=mapUI.region,c=PM_REGION[reg][1],inReg=o=>distM(o.pos,{lat:c[0],lng:c[1]})<(reg==='sapporo'?15000:9000);
  const all=placeAll().filter(o=>o.pos&&pmPass(o)&&o.kind!=='stay'&&(org.me||mapUI.q||inReg(o))),miss=placeAll().filter(o=>!o.pos&&o.kind!=='stay');
  const base=org.pos,O=org;
  {const mm=new Map(all.map(o=>[o,goRank(O,o)]));all.sort((a,b)=>mm.get(a)-mm.get(b)||distM(base,a.pos)-distM(base,b.pos));}
  const nf=Object.values(mapUI.f).filter(Boolean).length+(Object.values(mapUI.kinds).every(Boolean)?0:1);
  return `<div class="px-head"><b>${mapUI.q?`「${escHtml(mapUI.q.text)}」`:org.me?'附近可以順便去':'離 '+escHtml(O.label)+' 最近'}</b><small>${all.length} 個地點・從${escHtml(O.label)}走${myLoc&&!pmMeUsable()?'（你現在離行程很遠，先用飯店當起點）':''}</small></div>
  <div class="px-regs">${Object.entries(PM_REGION).map(([k,v])=>`<button type="button" class="${k===reg&&!org.me?'on':''}" onclick="pmRegion('${k}')">${v[0]}</button>`).join('')}</div>
  ${all.length?all.map(o=>pmRow(o,O,day)).join(''):`<p class="pm-hint">${nf?'沒有符合的地點。':'這附近還沒有加入地點。'}</p>`}
  ${nf?`<button type="button" class="px-wide" onclick="pmClearF()">清除篩選，看全部</button>`:''}
  <p class="pm-hint">走路 30 分以內照步行時間排；更遠的排在後面，寫開車時間。官方圖標示封閉的出口：札幌站 4、5 號，大通站 3、4、9 號，別走這幾個。走路分鐘是估算，${SNOW_ADD}。</p>
  <div class="edit-only"><button type="button" class="px-wide" onclick="placeMapAct('new')">＋ 在地圖上新增地點</button>${miss.length?`<div class="pm-unpinned"><h5>還沒標位置（${miss.length}）</h5><div class="pm-miss">${miss.map(o=>`<button type="button" onclick="placePickFor('${jsQuote(o.key)}')">${escHtml(o.name)}<small>標位置</small></button>`).join('')}</div></div>`:''}</div>${miss.length?`<p class="pm-hint travel-note">還有 ${miss.length} 個地點沒有位置，進入編輯模式可以標上去。</p>`:''}`;
}
function pmClearF(){mapUI.f={};Object.keys(mapUI.kinds).forEach(k=>mapUI.kinds[k]=1);pmRefresh();}
function pmRegion(k){mapUI.region=k;mapUI.from='home';mapUI.sel=null;if(mapUI.map)mapUI.map.setView(PM_REGION[k][1],PM_REGION[k][2]);pmRefresh();}
function pmRouteFor(o){
  if(!o.pos)return null;const org=pmOriginFor(o);if(!org.me&&o.key===org.key)return null;
  return {..._routeCalc(org,o,mapUI.ev),org};
}
function _routeCalc(org,o,ev){
  const u=ugInfo(o),d=surfMin(distM(org.pos,o.pos)),direct=Math.max(1,Math.round(d));
  const nk=!org.me&&pmIsNikko(org.pos),near=nk||nearExit(org.pos).m<=2500;
  if(u&&u.ride)return {ride:u.ride,far:d>30,direct};
  if(u&&u.inside&&near&&(nk||d<=8))return {inside:true,direct};
  if(!u||u.min>25||!near)return {far:d>30,direct};
  const r=ugRoute(nk?{home:true}:{pos:org.pos},o.pos,{ev,only:u.s||u.force?u.exit:u.inside?UG_EXITS.find(e=>e.id==='札幌站南口 アピアドーム'):null});if(!r)return {far:d>30,direct};
  /* 查證過的地面分鐘數（範圍取大的來加總） */
  if(u.s&&r.exit===u.exit){const x=ugHi(u.s)-r.outS;r.surface+=x;r.total+=x;r.outS+=x;r.outT=u.s;r.alt=u.alt;if(nk)r.useSurface=false;}
  if(u.direct&&(u.inside||r.exit===u.exit)){r.surface-=r.outS;r.total-=r.outS;r.outS=0;}
  return {...r,direct};
}
function pmRouteHTML(o){
  const r=pmRouteFor(o);if(!r)return '';const ev=mapUI.ev;
  const head=`<div class="px-rt-h"><b>${PM_SVG(PM_IC.route,17)}從${escHtml(r.org.label)}怎麼走</b>${myLoc&&pmMeUsable()?`<button type="button" onclick="pmFrom('${r.org.me?'home':'me'}')">改從${r.org.me?'飯店':'目前位置'}</button>`:''}</div>`;
  const snow=`<p class="px-snow">${SNOW_ADD}（地面那一段）。</p>`;
  if(r.ride)return `<div class="px-rt">${head}<p class="px-rt-t">搭車到 <b>${escHtml(r.ride.ride)}</b>，出來地面走 <b>${r.ride.s} 分</b></p>${r.org.me?'':`<p>${escHtml(r.ride.how)}</p>`}<p>${r.far?driveText(driveMin(r.org.pos,o.pos)):`全程用走的約 ${r.direct} 分`}。</p>${snow}</div>`;
  if(r.inside)return `<div class="px-rt">${head}<p class="px-rt-t">走地下或館內約 <b>${r.direct} 分</b></p><p>和札幌站地下相連，直接進館，不用到戶外。</p></div>`;
  if(r.far)return `<div class="px-rt">${head}<p>走路太遠，${driveText(driveMin(r.org.pos,o.pos))}。建議搭計程車、地下鐵或公車。</p></div>`;
  if(!r.exit||r.useSurface)return `<div class="px-rt">${head}<p class="px-rt-t">直接走地面約 <b>${r.direct} 分</b></p>${r.exit?`<p>走地下約 ${r.total} 分，繞路比較久。</p>`:''}${snow}</div>`;
  const step=(c,t,m)=>`<li class="${c}"><span>${t}</span><b>${m} 分</b></li>`;
  return `<div class="px-rt">${head}<p class="px-rt-t">共約 <b>${r.total} 分</b>・地下 ${r.under} 分・地面 <b>${r.surface} 分</b></p><ol>${r.inS?step('s',`地面走到 ${escHtml(exitName(r.enter))}`,r.inS):''}${step('u',`${r.inS||!r.org.me?'':'從 '+escHtml(exitName(r.enter))+' 下去，'}地下走 ${escHtml(r.via.join(' → '))}`,r.under)}<li class="x"><span>從 <b>${escHtml(exitName(r.exit))}</b> 出來${r.exit.n?`（${escHtml(r.exit.w)}）`:''}${r.exit.ev?'・有電梯':r.exit.es?'・有手扶梯':''}</span></li>${r.outS?step('s','地面走到店',r.outT||r.outS):'<li class="x"><span>出口旁就到</span></li>'}</ol>${r.alt?`<p>${escHtml(r.alt)}</p>`:''}${r.surface?snow:''}
  ${r.via.includes('チ・カ・ホ')&&!chikahoOpen()?'<p class="px-warn">チ・カ・ホ 現在關閉（通行 5:45–24:30），請走地面或搭車。</p>':''}
  <label class="px-ck"><input type="checkbox" ${ev?'checked':''} onchange="mapUI.ev=this.checked;pmRefresh()">只走查得到有電梯的出口</label></div>`;
}
function pmFrom(v){mapUI.from=v;pmRefresh();}
function pmCardHTML(o){
  const q=jsQuote(o.key),u=o.pos?ugView(o,pmOriginFor(o)):null,h=o.pos?pmHotelNear(o.pos):pmHotel(),me=pmMeUsable()&&o.pos?goText({me:true,pos:myLoc},o):null,hm=o.pos?goText(pmHomeOrg(h),o):'—',v=isVisited(o.key);
  let p=null;try{p=o.kind==='stay'||o.kind==='spot'?null:planOf(o.key);}catch(e){}
  const ds=o.kind==='stay'||o.kind==='spot'?days.map((d,i)=>getNaturalList(i,'life').concat(getNaturalList(i,'main')).some(x=>x.key===o.key||(x.spot&&(currentFieldValue(x.key,'name',x.spot.name)||x.spot.name)===o.name))?d.date:null).filter(Boolean):p!=null?[days[p].date]:[];
  const real=spotByKey(o.key);
  return `<div class="px-card"><div class="px-ct"><i class="px-dot ${o.kind}">${PM_SVG(o.kind==='stay'?PM_IC.star:PM_IC[o.kind],16)}</i><div><b>${escHtml(o.name)}</b><small>${PM_KIND[o.kind].name}${o.area?'・'+escHtml(o.area):''}${v?'・去過':''}${o.approx?'・位置是約略的':''}</small></div><button type="button" class="pm-close" onclick="placeMapDeselect()" aria-label="關閉">✕</button></div>
  ${o.kind==='stay'?'':exitFixHTML(o.key,o.name,o.pos&&pmOriginFor(o).me&&u&&pmRegionAt(o.pos)==='sapporo'?exitInfoOf(u.walk?ugInfo(o):u,nearSt(o)):null)}
  ${o.pos?`<div class="px-mins"><span><small>從目前位置</small><b>${me!=null?me:'<button type="button" onclick="pmLocate()">開啟定位</button>'}</b></span><span><small>從飯店（${escHtml(hotelShort(h))}）</small><b>${o.key===h.key?'就是這裡':hm}</b></span></div>`:'<p class="px-warn">還沒有位置，進入編輯模式可以標上去。</p>'}
  <div class="pk-btns"><a href="${escAttr(mapsLink(o.nav||o.name))}" target="_blank" rel="noopener">導航</a>${o.kind==='eat'?tabelogBtn(o.key,o.name):''}${o.kind==='stay'?'':`<button type="button" class="${v?'on':''}" aria-pressed="${v}" onclick="toggleVisited('${q}')">${PM_SVG(PM_IC.check,16)}${v?'去過了':'標記去過'}</button>`}<button type="button" class="px-fav ${marksFor(o.key).fav?'on':''}" aria-pressed="${!!marksFor(o.key).fav}" onclick="toggleFav(event,'${q}');pmRefresh()">${marksFor(o.key).fav?'已收藏':'收藏'}</button>${real?`<button type="button" onclick="openSpotDetail('${q}')">詳情</button>`:''}</div>
  <dl>${o.hours?`<dt>營業</dt><dd>${openChip(o)}${escHtml(o.hours)}${o.kind==='eat'||o.kind==='shop'?'<small class="px-hn">雪祭期間可能臨時改，出發前一週再確認</small>':''}</dd>`:o.kind==='stay'?'':'<dt>營業</dt><dd>沒有填時間</dd>'}
  <dt>行程</dt><dd>${ds.length?'排在 '+ds.join('、'):'還沒排進行程'}</dd>
</dl>
  ${pmRouteHTML(o)}
  <div class="pm-sel-btns edit-only"><button type="button" class="edit-only" onclick="placePickFor('${q}')">${o.pos&&!o.approx?'重新點選位置':'在地圖上標位置'}</button><button type="button" class="edit-only" onclick="placeEditPos('${q}')">輸入座標</button>${placePosStore[o.key]?`<button type="button" class="edit-only del" onclick="placeClearPos('${q}')">還原位置</button>`:''}<button type="button" class="edit-only" onclick="editPlaceUg('${q}')">修改地下判斷</button></div></div>`;
}
function pmPanel(p){mapUI.panel=mapUI.panel===p?null:p;mapUI.sel=null;pmSheet(mapUI.panel?'half':'min');pmRefresh();}
function pmLayersHTML(){
  const sw=(on,fn,t,s)=>`<label class="px-sw"><span><b>${t}</b><small>${s}</small></span><input type="checkbox" ${on?'checked':''} onchange="${fn}"></label>`;
  return `<div class="px-head"><b>圖層</b><button type="button" class="pm-close" onclick="pmPanel('layers')" aria-label="關閉">✕</button></div>
  ${sw(mapUI.ugOn,'mapUI.ugOn=this.checked;pmRefresh()','札幌地下街','紫線是地下通道，黃色方牌「出 36」是地下出口（綠框有電梯），圓圈裡的數字是那一帶有幾個地點。チ・カ・ホ 通行 5:45–24:30')}
  ${sw(mapUI.festOn!==false,'mapUI.festOn=this.checked;pmRefresh()','雪祭、雪燈路','綠色帶是會場範圍，點一下看時間。札幌雪祭 2/4–2/11、小樽雪燈路 2/6–2/13，結束後會自動消失')}
  ${sw(pmDayOn(),'mapUI.dayOn=this.checked;pmRefresh()','一天的行程','要去的點用編號連線，其他店變淡')}
  <div class="px-days">${days.map((d,i)=>`<button type="button" class="${i===pmDay()?'on':''}" onclick="pmSetDay(${i})">${d.date}</button>`).join('')}</div>
  ${sw(mapUI.tiles,'mapUI.tiles=this.checked;pmTiles()','線上詳細地圖','平常用內建地圖，沒網路也看得到；想看街名、店名時再打開（要網路）')}
  <p class="pm-hint">出口位置與電梯依公開地圖和網站整理，現場請以指標為準。オーロラタウン 商店約 8:00–21:00、ポールタウン 約 10:00–20:00。</p>
  <a class="pm-extlink" href="https://uu-nippon.jp/gnomemap/sapporo_chika/index_zh.html#15/43.0618/141.3541" target="_blank" rel="noopener">札幌地下街詳細地圖 ↗<small>要看連通哪些大樓時用</small></a>`;
}
/* ---- hk95：ポケモンフレンダ 機台地圖（名單與時間由家人提供，2026/12/30） ---- */
const PM_PLAY=[
  {id:'pc',g:'sap',name:'寶可夢中心札幌',ja:'ポケモンセンターサッポロ',at:'大丸札幌店 8 樓',hours:'10:00–20:00',pos:{lat:43.06761,lng:141.34951},tip:'首選，玩機台兼逛商品，可以走站內',nk:'5–10'},
  {id:'tq',g:'sap',name:'東急 アミューズパーク',ja:'さっぽろ東急百貨店',at:'東急百貨 9 樓',hours:'10:00–20:00',pos:{lat:43.06641,lng:141.35286},tip:'雪天方便，可以走地下通道',nk:'8–12'},
  {id:'yd',g:'sap',name:'Yodobashi 多媒體札幌',ja:'ヨドバシカメラ マルチメディア札幌',at:'北 6 條西 5 丁目',hours:'9:30–22:00',pos:{lat:43.06846,lng:141.34773},tip:'晚餐後方便，最後一段在戶外',nk:'8–12'},
  {id:'gg',g:'sap',name:'GiGO 札幌駅西口',ja:'GiGO 札幌駅西口',at:'WEST6、高架下',hours:'10:00–23:30',pos:{lat:43.06749,lng:141.34647},tip:'想晚點玩可以選這間，部分路段在戶外',nk:'12–18'},
  {id:'ps',g:'cts',name:'寶可夢商店 新千歲機場店',ja:'ポケモンストア 新千歳空港店',at:'國內線航廈 2 樓，安檢外',hours:'8:00–20:00',pos:{lat:42.78762,lng:141.68048},tip:'2/4 到機場就能順便逛，記得留時間搭 16:30 接駁'},
  {id:'ap',g:'cts',name:'APINA 新千歲機場店',ja:'アピナ 新千歳空港店',at:'國內線航廈 4 樓',hours:'平日 10:00–20:00；週六、週日／假日 9:00–20:00',pos:{lat:42.78731,lng:141.68038},tip:'遊戲場，可以一起玩其他機台'},
  {id:'nw',g:'ota',name:'namco Wing Bay 小樽店',ja:'namco ウイングベイ小樽店',at:'Wing Bay 5 番街 3 樓',hours:'10:00–20:00',pos:{lat:43.18392,lng:141.02293},tip:'小樽想玩優先這間。從 OMO5 要搭車，在 JR 小樽築港站旁，有通道進商場'},
  {id:'ae',g:'ota',name:'AEON 小樽店',ja:'イオン小樽店',at:'築港 11-6，Wing Bay 商場內',hours:'商場 9:00–21:00',pos:{lat:43.18439,lng:141.02172},tip:'同區備選。時間是整間商場的，機台區可能比較早關'}
].map(o=>({...o,key:'play:'+o.id,kind:'play',nav:o.ja}));
const PM_PLAY_G={sap:'札幌站',cts:'新千歲機場',ota:'小樽 Wing Bay'};
function openFrienda(){
  if(typeof closeSpotDetail==='function')closeSpotDetail();
  const i=typeof activeDay==='number'?activeDay:null;routeTouch();
  mapUI.play=true;mapUI.playSel=null;mapUI.sel=null;mapUI.panel=null;mapUI.sheet='half';mapUI.wantDay=i;
  mapUI.playG=i===0||i===10?'cts':null;
  activeDay='map';renderDayChips();renderDayContent();syncNavState();
  pmLocate();
}
function pmPlayOff(){mapUI.play=false;mapUI.playSel=null;pmSheet('min');pmRefresh();if(mapUI.map)mapUI.map.setView(PM_REGION[mapUI.region][1],PM_REGION[mapUI.region][2]);}
function pmPlayMin(o){return goMin(pmOriginFor(o),o);}
function pmPlaySorted(){
  const me=pmOrigin().me;
  return PM_PLAY.slice().sort((a,b)=>me?distM(myLoc,a.pos)-distM(myLoc,b.pos):0);
}
/* 一開始看哪一區：有定位看離我最近的；沒有就看那天在哪裡 */
function pmPlayGroup(){
  if(pmOrigin().me)return pmPlaySorted()[0].g;
  return mapUI.playG||(mapUI.region==='otaru'?'ota':'sap');
}
function pmPlayFit(g=pmPlayGroup()){
  const pts=PM_PLAY.filter(o=>o.g===g).map(o=>o.pos),m=pmOrigin().me&&distM(myLoc,pts[0])<4000?[myLoc]:g==='sap'?[PM_NIKKO.pos]:[];
  pmFit([...pts,...m],17);
}
function pmPlayGo(g){mapUI.playG=g;mapUI.playSel=null;pmRefresh();pmPlayFit(g);const el=document.getElementById('pxg-'+g);if(el)el.scrollIntoView({block:'start'});}
function pmPlayPick(id){
  mapUI.playSel=mapUI.playSel===id?null:id;const o=PM_PLAY.find(x=>x.key===mapUI.playSel);if(mapUI.sheet!=='half')pmSheet('half');pmRefresh();
  if(o&&mapUI.map){mapUI.map.setView(o.pos,Math.max(16.5,mapUI.map.getZoom()),{animate:false});pmCenter(o.pos);const el=document.getElementById('pxp-'+o.id);if(el)el.scrollIntoView({block:'nearest'});}
}
/* 不寫起點，Google 地圖會自己用手機現在的位置 */
function pmPlayNav(o,min){return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(o.ja+' 北海道')+'&travelmode='+(min!=null&&min<=30?'walking':'transit');}
function pmPlayHTML(){
  const me=pmOrigin().me,list=pmPlaySorted();let gs=[...new Set(list.map(o=>o.g))];if(!me){const f=pmPlayGroup();gs=[f,...gs.filter(x=>x!==f)];}
  const row=o=>{const org=pmOriginFor(o),m=pmPlayMin(o),on=mapUI.playSel===o.key,far=m>30;
    const air=o.g==='cts'&&(!org.me||m>90),t=air&&!org.me?'在機場裡':far?driveText(driveMin(org.pos,o.pos)):!org.me&&o.nk&&pmIsNikko(org.pos)?`約 ${o.nk} 分`:`${m} 分`;
    return `<div class="px-play${on?' on':''}" id="pxp-${o.id}"><button type="button" class="px-play-m" onclick="pmPlayPick('${o.key}')"><b>${escHtml(o.name)}</b><small>${escHtml(o.at)}</small><em>${o.hours?openChip(o)+`<span>${escHtml(o.hours)}</span>`:'<span>時間待確認</span>'}</em><small>${escHtml(o.tip)}</small></button>
    <div class="px-play-s"><strong>${t}</strong><small>${air&&!org.me?'':`從${escHtml(org.label)}${far?'':'走路'}`}</small><a href="${escAttr(pmPlayNav(o,m))}" target="_blank" rel="noopener" aria-label="用 Google 地圖導航到${escAttr(o.name)}">導航</a></div>${on&&!far?`<div class="px-play-r">${pmRouteHTML(o)}</div>`:''}</div>`;};
  return `<div class="px-head px-play-h"><img src="images/frienda-bird.webp" alt="" width="52" height="52"><span><b>寶可夢機台在哪裡</b><small>ポケモンフレンダ・${list.length} 家・${me?'從你現在的位置走':myLoc?'你離行程很遠，先從飯店算':'還沒定位，先從飯店算'}</small></span></div>
  ${me?'':`<button type="button" class="px-wide" onclick="pmLocate()">用我現在的位置算</button>`}
  ${gs.map(g=>`<h4 class="px-play-g" id="pxg-${g}">${PM_PLAY_G[g]}</h4>${list.filter(o=>o.g===g).map(row).join('')}`).join('')}
  <p class="pm-hint">走路 30 分以上的寫開車時間。分鐘數用距離估算，不含商場裡上下樓和排隊；從日航札幌出發的分鐘數已含館內移動。雪地請多留時間。機台和時間可能會換，出發前再確認一次。</p>`;
}
/* ---- 地圖 ---- */
async function initPlaceMap(){
  try{await loadLeaflet();}catch(e){const el=document.getElementById('placeMapLoading');if(el)el.textContent='地圖元件載入失敗，請重新整理再試。';return;}
  const host=document.getElementById('placeMap');if(!host||mapUI.map)return;
  const map=L.map(host,{zoomControl:false,attributionControl:true,scrollWheelZoom:true,boxZoom:false,zoomSnap:.5,minZoom:8,maxZoom:19});
  mapUI.map=map;map.attributionControl.setPrefix(false);
  map.createPane('pmBase').style.zIndex=150;map.createPane('pmUg').style.zIndex=420;map.createPane('pmFest').style.zIndex=410;map.createPane('pmFestName').style.zIndex=635;map.createPane('pmRoute').style.zIndex=430;map.createPane('pmUgName').style.zIndex=640;map.getPane('pmUgName').style.pointerEvents='none';
  mapUI.ug=L.layerGroup().addTo(map);mapUI.routeL=L.layerGroup().addTo(map);mapUI.meL=L.layerGroup().addTo(map);mapUI.ugL=L.layerGroup().addTo(map);mapUI.layer=L.layerGroup().addTo(map);
  const s=mapUI.sel&&placeByKey(mapUI.sel);
  if(mapUI.focusSel&&s&&s.pos)map.setView(s.pos,16.5);
  else if(mapUI.view)map.setView([mapUI.view.lat,mapUI.view.lng],mapUI.view.z);
  else map.setView(PM_REGION[mapUI.region][1],PM_REGION[mapUI.region][2]);
  const first=!mapUI.view&&!mapUI.focusSel;mapUI.focusSel=false;
  loadMapBase().then(d=>{if(mapUI.map!==map)return;mapUI.baseTried=true;if(d){mapUI.baseB=d.r.filter(r=>r.id!=='over').map(r=>r.b);pmDrawBase(d,map);}pmTiles();});
  map.on('moveend',()=>{pmTiles();pmFollow();pmUgLabels();});
  map.on('zoomend',()=>{drawPlaceMap();drawUnderground();pmUgLabels();});
  map.on('click',e=>{
    const p=mapUI.pick;
    if(!p){if(mapUI.play){if(mapUI.playSel){mapUI.playSel=null;pmRefresh();}else pmSheet('min');return;}if(mapUI.sel)placeMapDeselect();else if(mapUI.panel)pmPanel(mapUI.panel);else pmSheet('min');return;}
    mapUI.pick=null;
    if(p.type==='set'){setPlacePos(p.key,e.latlng.lat,e.latlng.lng);mapUI.sel=p.key;_pmAll=null;showToast('已標好位置');pmSheet('half');pmRefresh();}
    else addEatShopAt(p.kind||null,e.latlng.lat,e.latlng.lng);
    updatePickBar();
  });
  const ld=document.getElementById('placeMapLoading');if(ld)ld.hidden=true;
  setTimeout(()=>{try{map.invalidateSize();if(mapUI.play)pmPlayFit();else if(mapUI.fitPts){pmFit(mapUI.fitPts);mapUI.fitPts=null;}else if(first&&pmDayOn()){pmDayRegion();pmRefresh();pmFitDay();}else if(s&&s.pos)pmCenter(s.pos);}catch(e){}},120);
  updatePickBar();pmRefresh();
  if(navigator.permissions&&navigator.permissions.query)navigator.permissions.query({name:'geolocation'}).then(r=>{if(r.state==='granted'&&mapUI.map===map){startWatch();}}).catch(()=>{});
}
const PM_OSM='© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
/* 內建地圖沒畫到的地方（機場、山鄉等）自動接線上地圖 */
function pmCovered(){const b=mapUI.baseB,c=mapUI.map.getCenter();return !!b&&mapUI.map.getZoom()<=12.5&&c.lat>42.1&&c.lat<43.75&&c.lng>140.1&&c.lng<142.2||!!b&&b.some(x=>c.lat>x[0]&&c.lat<x[2]&&c.lng>x[1]&&c.lng<x[3]);}
function pmTiles(){
  const map=mapUI.map;if(!map)return;const need=mapUI.tiles||(!pmCovered()&&!!mapUI.baseTried);
  if(!need&&mapUI.tile){map.removeLayer(mapUI.tile);mapUI.tile=null;}
  if(need&&!mapUI.tile)mapUI.tile=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,crossOrigin:true,className:'px-tile',attribution:PM_OSM}).addTo(map);
  pmLandmarks();
}
window.addEventListener('online',()=>{if(mapUI.map&&mapUI.tile){mapUI.tile.redraw();pmLandmarks();}});
window.addEventListener('offline',()=>{if(mapUI.map)pmLandmarks();});
const PM_MARKS=[[43.0612,141.35645,'電視塔'],[43.0605,141.3493,'大通公園'],[43.06256,141.35359,'時計台'],[43.06397,141.34805,'紅磚廳舍'],[43.0676,141.3491,'大丸'],[43.0683,141.3515,'JR 札幌站'],[43.0594,141.3531,'三越'],[43.0586,141.3532,'PARCO'],[43.05508,141.35264,'COCONO'],[43.0556,141.3536,'薄野十字路口'],[43.0576,141.3535,'モユク'],[43.0580,141.3580,'二條市場'],[43.0453,141.3548,'中島公園'],[43.19812,140.9938,'JR 小樽站'],[43.1869,141.0078,'JR 南小樽站'],[42.56475,140.8178,'洞爺湖溫泉 巴士總站'],[42.56389,140.8146,'遊客中心・火山科學館'],[42.77722,141.40067,'散星湖寮',15.5],
  /* 後兩個數字：從哪個縮放大小開始、到哪裡為止；w＝水域字、m＝山 */
  [42.6180,140.8850,'洞爺湖',9.5,15,'w'],[42.5745,140.8250,'洞爺湖',14,19,'w'],[42.6010,140.8480,'中島',11.5,16],[42.5437,140.8390,'有珠山',11.5,17,'m'],[42.5425,140.8645,'昭和新山',13,18,'m'],[42.5120,140.7600,'噴火灣',10,15,'w'],[42.7550,141.3300,'支笏湖',9.5,14,'w'],[42.7705,141.3960,'支笏湖',14,19,'w'],[43.2050,141.0300,'小樽港',12,17,'w'],[43.2300,141.1500,'石狩灣',9,13.5,'w'],[43.1630,141.1700,'石狩灣',13,16,'w'],[43.0621,141.3544,'札幌',8,12,'c'],[43.1907,140.9947,'小樽',8,12.5,'c'],[42.5640,140.8170,'洞爺湖溫泉',9.5,13.5,'c'],[42.7740,141.4040,'支笏湖溫泉',9.5,13.5,'c'],[42.7877,141.6800,'新千歲機場',9,15,'c'],[42.8230,141.6510,'千歲',9,12.5,'c'],[43.1412,141.1555,'JR 錢函站',12,17]];
function pmLandmarks(){
  const map=mapUI.map;if(!map)return;if(mapUI.lmL){map.removeLayer(mapUI.lmL);mapUI.lmL=null;}
  if(mapUI.tile&&navigator.onLine)return;const z=map.getZoom(),vis=PM_MARKS.filter(([,,,lo=14.5,hi=19])=>z>=lo&&z<=hi);
  mapUI.lmL=L.layerGroup(vis.map(([a,b,t,,,c])=>L.marker([a,b],{interactive:false,keyboard:false,pane:'pmUg',icon:L.divIcon({className:'px-lm'+(c?' '+c:''),html:`<span>${t}</span>`,iconSize:[0,0]})}))).addTo(map);
}
/* ---- hk128：冬季祭典的範圍。會期結束就不畫；開著「一天的行程」時只畫那天有在辦的 ----
   範圍：札幌雪祭官網（大通西1–11、薄野南4–6條通）、小樽雪燈路主會場 4 處；座標對照 OpenStreetMap。
   p＝帶狀範圍（線）、at＝標籤位置、lo＝縮到比這更小就不寫名字 */
const PM_FEST=[
  {id:'odori',ev:'雪祭',n:'大通會場',d:[204,211],w:[10,46],p:[[43.0589,141.3398],[43.06112,141.3567]],at:[43.05962,141.3447],t:'點燈到 22:00',s:'大通公園西 1–11 丁目。大雪像在西 4、5、7、8、10 丁目，西 11 丁目是國際雪像比賽。',re:/雪まつり.*大通/},
  {id:'susukino',ev:'雪祭',n:'薄野冰雕',d:[204,211],w:[7,22],p:[[43.0557,141.3533],[43.05442,141.35363],[43.05326,141.35393]],at:[43.0542,141.35369],t:'點燈到 23:00，最後一天到 22:00',s:'站前通，南 4 條通到南 6 條通，中間是冰雕。',re:/薄野.*冰雕|すすきの.*(会場|アイス)/},
  {id:'tsudome',ev:'雪祭',n:'つどーむ會場',d:[204,211],at:[43.1157,141.3752],t:'白天開放，時間出發前看官網',s:'玩雪滑梯的會場，離市中心遠。地下鐵東豐線「栄町」站走路約 15 分，也有接駁巴士。'},
  {id:'canal',ev:'雪燈路',n:'運河會場',d:[206,213],w:[9,26],p:[[43.19775,141.0034],[43.19804,141.00305],[43.19862,141.00253],[43.19977,141.00172],[43.2,141.0015]],at:[43.1991,141.00219],t:'約 17:00–21:00，出發前看官網',s:'淺草橋到中央橋，水面上漂著玻璃浮球蠟燭。',re:/雪あかり|雪燈/},
  {id:'temiya',ev:'雪燈路',n:'手宮線會場',d:[206,213],w:[7,18],p:[[43.199,140.99877],[43.1977,140.99917],[43.19653,140.99954],[43.19457,141.00019]],at:[43.1965,140.99955],t:'約 17:00–21:00，出發前看官網',s:'舊鐵道散步道，中央通到壽司屋通，約 500 公尺。',re:/雪あかり|雪燈/},
  {id:'geijutsu',ev:'雪燈路',n:'藝術村會場',d:[206,213],at:[43.19805,141.0014],lo:15.5,t:'約 17:00–21:00，出發前看官網',s:'小樽藝術村一帶。',re:/雪あかり|雪燈/},
  {id:'port',ev:'雪燈路',n:'Port Square 會場',d:[206,213],at:[43.201,141.0034],lo:15.5,t:'約 17:00–21:00，出發前看官網',s:'2027 年新增的會場，在第 3 號碼頭旁（おたるポートスクエア，港町 4-2）。圖上是大約位置。',re:/雪あかり|雪燈/}
];
const pmFestDate=([a,b])=>`2/${a%100}–2/${b%100}`;
function pmFestNow(now=new Date()){
  const day=pmDayOn()?days[pmDay()].date.split('/').map(Number):null,t=day?day[0]*100+day[1]:now.getFullYear()<2027?0:now.getFullYear()>2027?9999:(now.getMonth()+1)*100+now.getDate();
  return PM_FEST.filter(f=>t<=f.d[1]&&(!day||t>=f.d[0]));
}
function pmFestKey(f){if(!f.re)return '';const o=placeAll().find(x=>x.kind==='spot'&&f.re.test(x.name));return o?o.key:'';}
function pmFestPop(f){
  const k=pmFestKey(f);mapUI.map.closePopup();
  L.popup({offset:[0,-8],maxWidth:250,className:'px-fpop',autoPanPaddingTopLeft:[12,pmTopH()+8],autoPanPaddingBottomRight:[70,(document.getElementById('pxSheet')?.offsetHeight||0)+12]}).setLatLng(f.at)
    .setContent(`<b>${f.ev==='雪祭'?'札幌雪祭':'小樽雪燈路'} ${f.n}</b><p>${pmFestDate(f.d)}・免費<br>${f.t}</p><p>${f.s}</p>${k?`<button type="button" onclick="mapUI.map.closePopup();selectPlace('${jsQuote(k)}')">看景點卡</button>`:''}`).openOn(mapUI.map);
}
function drawFest(){
  const map=mapUI.map;if(!map)return;if(mapUI.festL){map.removeLayer(mapUI.festL);mapUI.festL=null;}
  if(mapUI.festOn===false||mapUI.play)return;const z=map.getZoom();if(z<11)return;const g=L.layerGroup();
  pmFestNow().forEach(f=>{
    const tap=x=>x.on('click',e=>{L.DomEvent.stopPropagation(e);pmFestPop(f);});
    /* 帶子的寬度照實際公尺數，跟著縮放 */
    if(f.p&&z>=13){const w=Math.max(f.w[0],f.w[1]*2/(156543*Math.cos(f.at[0]*Math.PI/180)/Math.pow(2,z)));
      const o={pane:'pmFest',lineCap:'round',lineJoin:'round'};
      tap(L.polyline(f.p,{...o,color:'#0B7F73',weight:w+4,opacity:.8})).addTo(g);tap(L.polyline(f.p,{...o,color:'#9DEBDD',weight:w,opacity:.85})).addTo(g);}
    /* 沒有帶狀範圍的會場畫一個點 */
    if(!f.p&&z>=(f.lo||12.5))tap(L.circleMarker(f.at,{pane:'pmFest',radius:9,color:'#fff',weight:2,fillColor:'#0B7F73',fillOpacity:1})).addTo(g);
  });
  mapUI.festL=g.addTo(map);
}
/* 名稱放在會場旁邊看得到、不壓到圖釘和出口的位置；縮小時每個祭典只留一個 */
function pmFestLabels(g,E){
  const map=mapUI.map,z=map.getZoom(),f0=document.body.classList.contains('large-text')?15:13;if(mapUI.festOn===false||mapUI.play||z<11)return;
  const len=t=>[...t].reduce((s,c)=>s+(c.charCodeAt(0)<256?.58:1),0),labs=[...document.querySelectorAll('#placeMap .px-lab')].map(x=>{const r=x.getBoundingClientRect();return [r.left-E.box.left,r.top-E.box.top,r.right-E.box.left,r.bottom-E.box.top];});
  const cut=(a,q)=>a[0]<q[2]&&a[2]>q[0]&&a[1]<q[3]&&a[3]>q[1];
  pmFestNow().forEach(f=>{
    const far=z<14;if(far?!['odori','canal','tsudome'].includes(f.id)||(f.id==='tsudome'&&z<12.5):z<(f.lo||0))return;
    const t=far&&f.id!=='tsudome'?'':f.n.replace(/ ?會場$/,''),w=Math.max(len(f.ev+t)*f0+(t?6:0)+18,0)+18,h=far?26:42,line=[];
    if(f.p)for(let i=0;i<f.p.length-1;i++)for(let k=0;k<=12;k++)line.push([f.p[i][0]+(f.p[i+1][0]-f.p[i][0])*k/12,f.p[i][1]+(f.p[i+1][1]-f.p[i][1])*k/12]);else line.push(f.at);
    const O=[[w/2+14,0],[-w/2-14,0],[0,-h/2-13],[0,h/2+13]];if(f.p)O.unshift([0,0]);else O.push([w/2,-h/2-12],[-w/2,-h/2-12],[w/2,h/2+12],[-w/2,h/2+12]);
    let best=null;
    line.forEach((ll,i)=>{const p=map.latLngToContainerPoint(ll);if(p.x<0||p.x>E.sz.x||p.y<E.top-20||p.y>E.bot)return;
      O.forEach(([dx,dy],d)=>{const cx=p.x+dx,cy=p.y+dy,b=[cx-w/2,cy-h/2,cx+w/2,cy+h/2];
        if(b[0]<4||b[2]>E.sz.x-4||b[1]<E.top-20||b[3]>E.bot||E.taken.some(q=>cut(b,q)))return;
        const c=E.pts.filter(q=>q.x>b[0]-20&&q.x<b[2]+20&&q.y>b[1]-17&&q.y<b[3]+17).length*50+labs.filter(q=>cut(b,q)).length*40+Math.abs(i/line.length-.5)*20+d*3;
        if(!best||c<best.c)best={c,cx,cy,b};});});
    if(!best||best.c>=(['odori','canal','temiya'].includes(f.id)?250:50))return;E.taken.push(best.b);
    L.marker(map.containerPointToLatLng([best.cx,best.cy]),{pane:'pmFestName',title:f.ev+' '+f.n,alt:f.ev+' '+f.n,icon:L.divIcon({className:'px-fest-w',iconSize:[0,0],html:`<div class="px-fest"><b>${PM_SVG(PM_IC.snow,f0)}${f.ev}${t?' '+t:''}</b>${far?'':`<small>${pmFestDate(f.d)}</small>`}</div>`})}).on('click',()=>pmFestPop(f)).addTo(g);
  });
}
function pmDrawBase(d,map){
  const rd=L.canvas({pane:'pmBase',padding:.3}),g=L.layerGroup(),W=[];
  const dec=a=>{const o=[];let y=0,x=0;for(let i=0;i<a.length;i+=2){y+=a[i];x+=a[i+1];o.push([y/1e5,x/1e5]);}return o;};
  /* w＝放到 16 時的粗細；lo＝縮到比這更小就不畫 */
  const line=(arr,color,w,lo=0)=>{if(arr&&arr.length){const l=L.polyline(arr.map(dec),{renderer:rd,pane:'pmBase',interactive:false,lineCap:'round',lineJoin:'round',smoothFactor:1,color,weight:w});W.push([l,w,lo]);}};
  const poly=(arr,o)=>{(arr||[]).forEach(a=>L.polygon(Array.isArray(a[0])?a.map(dec):dec(a),{renderer:rd,pane:'pmBase',interactive:false,stroke:false,fillOpacity:1,...o}).addTo(g));};
  const R=d.r;
  R.forEach(r=>poly(r.pk,{fillColor:'#DCEBD2'}));
  R.forEach(r=>{poly(r.wa,{fillColor:'#A9CFEC'});line(r.wl,'#A9CFEC',3,11);});
  R.forEach(r=>{line(r.sv,'#fff',1.6,14.5);line(r.mi,'#fff',3.4,12.5);line(r.se,'#E0D9CB',7,12.5);line(r.se,'#fff',5,11);line(r.ma,'#E2BE82',8,12.5);line(r.ma,'#F6D9A6',6);line(r.ra,'#8A8F99',2);line(r.tr,'#A8ADB6',1.5,13);});
  R.forEach(r=>poly(r.bd,{fillColor:'#DAD5CD'}));
  /* 線的粗細跟著縮放走，縮小看全景才不會糊成一團 */
  const fit=()=>{const z=map.getZoom(),k=Math.min(1.5,Math.max(.22,Math.pow(1.42,z-16)));W.forEach(([l,w,lo])=>{if(z<lo){if(g.hasLayer(l))g.removeLayer(l);}else{l.setStyle({weight:Math.max(.8,w*k)});if(!g.hasLayer(l))g.addLayer(l);}});
    W.forEach(([l])=>{if(g.hasLayer(l))l.bringToFront();});};
  fit();g.addTo(map);map.on('zoomend',fit);
  mapUI.baseL=g;map.attributionControl.addAttribution(PM_OSM).addAttribution('Overture Maps');
}
function pmPin(o,sel,dim,num){
  const v=isVisited(o.key),z=mapUI.map.getZoom(),lab=sel||z>=17||(o.kind==='stay'&&z>=14)||num;
  const nm=String(o.name).replace(/[（(].*$/,'').trim();
  return L.divIcon({className:'pm-pin-wrap',iconSize:[34,34],iconAnchor:[17,17],html:`<div class="px-pin ${o.kind}${sel?' sel':''}${v?' seen':''}${dim?' dim':''}${o.approx?' approx':''}">${num?`<b>${num}</b>`:PM_SVG(v?PM_IC.check:o.kind==='stay'?PM_IC.star:PM_IC[o.kind],18)}</div>${lab&&!dim?`<span class="px-lab">${escHtml(nm.length>14?nm.slice(0,13)+'…':nm)}</span>`:''}`});
}
/* 近的圖釘合成一個圈（放到最大就全部散開） */
function pmCluster(list){
  const map=mapUI.map,z=map.getZoom(),R=z>=17.5?0:z>=16?26:38,out=[];
  if(!R)return list.map(o=>[o]);
  list.map(o=>({o,p:map.project(o.pos,z)})).forEach(x=>{const g=out.find(c=>Math.hypot(c.p.x-x.p.x,c.p.y-x.p.y)<R);if(g){g.l.push(x.o);}else out.push({p:x.p,l:[x.o]});});
  return out.map(g=>g.l);
}
function drawPlaceMap(){
  const map=mapUI.map;if(!map||!window.L||!mapUI.layer)return;
  mapUI.layer.clearLayers();pmLandmarks();drawFest();
  if(mapUI.play){
    placeAll().filter(o=>o.kind==='stay'&&o.pos).forEach(o=>L.marker(o.pos,{icon:pmPin(o,false,false,0),zIndexOffset:300,title:o.name,alt:o.name}).addTo(mapUI.layer));
    const z=map.getZoom(),seen=[];
    PM_PLAY.slice().sort((a,b)=>(b.key===mapUI.playSel)-(a.key===mapUI.playSel)).forEach(o=>{const p=map.project(o.pos,z),hit=seen.some(q=>Math.abs(q.x-p.x)<110&&Math.abs(q.y-p.y)<50);seen.push(p);const on=o.key===mapUI.playSel;
      L.marker(o.pos,{zIndexOffset:on?2000:1500,title:o.name,alt:o.name,icon:L.divIcon({className:'pm-pin-wrap',iconSize:[44,44],iconAnchor:[22,22],html:`<div class="px-pp${on?' sel':''}"><img src="images/frienda-bird.webp" alt=""></div>${(z>=14&&!hit)||on?`<span class="px-lab">${escHtml(o.name)}</span>`:''}`})}).on('click',()=>{if(mapUI.playSel!==o.key)pmPlayPick(o.key);}).addTo(mapUI.layer);});
    return;}
  const edit=currentUiMode()==='edit',dOn=pmDayOn(),stops=dOn?dayStopsOf(pmDay()):[],num=new Map();let n=0;
  stops.forEach(s=>{s.n=s.loose?0:++n;if(s.key&&!num.has(s.key))num.set(s.key,s.n);});
  const items=placeAll().filter(o=>o.pos&&pmPass(o)),solo=[],rest=[];
  items.forEach(o=>(o.key===mapUI.sel||o.kind==='stay'||num.has(o.key)?solo:rest).push(o));
  const add=(o,dim)=>{const sel=mapUI.sel===o.key,mk=L.marker(o.pos,{icon:pmPin(o,sel,dim,num.get(o.key)||0),draggable:edit,zIndexOffset:sel?2000:num.has(o.key)?1200:o.kind==='stay'?800:200,title:o.name,alt:o.name}).addTo(mapUI.layer);
    mk.on('click',()=>selectPlace(o.key,true));mk.on('dragend',()=>{const l=mk.getLatLng();setPlacePos(o.key,l.lat,l.lng);_pmAll=null;pmRefresh();});};
  pmCluster(rest).forEach(g=>{
    if(g.length===1){add(g[0],dOn);return;}
    const c={eat:0,shop:0,spot:0};g.forEach(o=>c[o.kind]++);let a=0;const cs=Object.entries(c).filter(x=>x[1]).map(([k,x])=>{const s=a;a+=x/g.length*360;return `${PM_KIND[k].color} ${s}deg ${a}deg`;}).join(',');
    const la=g.reduce((s,o)=>s+o.pos.lat,0)/g.length,ln=g.reduce((s,o)=>s+o.pos.lng,0)/g.length;
    L.marker([la,ln],{zIndexOffset:300,title:g.length+' 個地點',alt:g.length+' 個地點',icon:L.divIcon({className:'pm-pin-wrap',iconSize:[42,42],iconAnchor:[21,21],html:`<div class="px-clu${dOn?' dim':''}" style="background:conic-gradient(${cs})"><b>${g.length}</b></div>`})})
      .on('click',()=>{const b=L.latLngBounds(g.map(o=>o.pos)),z=Math.min(18,Math.max(map.getZoom()+1,map.getBoundsZoom(b.pad(.6))));map.setView(b.getCenter(),z);}).addTo(mapUI.layer);
  });
  solo.forEach(o=>add(o,dOn&&!num.has(o.key)&&o.key!==mapUI.sel&&o.kind!=='stay'));
  if(dOn){
    stops.filter(s=>!s.key||!items.some(o=>o.key===s.key)).forEach(s=>L.marker(s.pos,{zIndexOffset:1200,title:s.name,icon:L.divIcon({className:'pm-pin-wrap',iconSize:[34,34],iconAnchor:[17,17],html:`<div class="px-pin spot"><b>${s.n||''}</b></div><span class="px-lab">${escHtml(s.name.slice(0,13))}</span>`})}).addTo(mapUI.layer));
    const ln=stops.filter(s=>!s.loose).map(s=>s.pos);if(ln.length>1)L.polyline(ln,{pane:'pmRoute',color:'#C2255C',weight:4,opacity:.8,dashArray:'2 9',lineCap:'round',interactive:false}).addTo(mapUI.layer);
  }
}
/* hk117：行程和餐廳名單會用到、但離市中心遠或容易被擠掉的出口，一律先畫 */
const PM_ALWAYS=new Set(['圓山公園站3','中島公園站1','二十四軒站5','北24条站1','札幌站10']);
let _needEx=null,_needAt=0;
function pmNeedExits(){
  if(_needEx&&Date.now()-_needAt<3000)return _needEx;_needAt=Date.now();const s=new Set(['圓山公園站4','西28丁目站2',...PM_ALWAYS]);
  placeAll().forEach(o=>{if(!o.pos||o.kind==='stay'||pmRegionAt(o.pos)!=='sapporo')return;const u=ugView(o,pmHomeOrg(PM_NIKKO));if(!u||u.inside)return;if(u.ride)s.add(u.ride.exit.id);else if(u.min<=25)s.add(u.exit.id);});
  return _needEx=s;
}
function drawUnderground(){
  const g=mapUI.ug,map=mapUI.map;if(!g||!map)return;g.clearLayers();if(!mapUI.ugOn)return;
  const z=map.getZoom();if(z<13)return;
  const main=['ck','od','pl','au'],w=z>=16?9:z>=15?7:5;
  UG_NET.forEach(([n,...p])=>L.polyline(p,{pane:'pmUg',color:'#fff',weight:(main.includes(n)?w:w-3)+4,opacity:.9,interactive:false}).addTo(g));
  UG_NET.forEach(([n,...p])=>L.polyline(p,{pane:'pmUg',color:n==='au'?'#8E6AD9':'#5B3FB0',weight:main.includes(n)?w:w-3,opacity:.9,interactive:false,dashArray:main.includes(n)||n==='nk'||n==='st'?null:'1 7'}).addTo(g));
  /* 出口編號：預設縮放就看得到；太擠時先留路線要用的、有電梯的，放大會全部出現 */
  const ro=mapUI.sel&&!mapUI.play&&placeByKey(mapUI.sel),rt=ro&&ro.pos?pmRouteFor(ro):null,use=new Set(rt&&rt.exit&&!rt.useSurface?[rt.exit.id,rt.enter&&rt.enter.id]:[]);
  /* hk112：行程會用到的出口一定要看得到；被地點圖示壓住就挪到旁邊，用細線連回真正的位置 */
  if(ro&&ro.pos){const f=ugFix(ro);if(f&&f.exit)use.add(f.exit.id);}
  if(mapUI.exSel)use.add(mapUI.exSel);
  const need=pmNeedExits(),rank=e=>use.has(e.id)?0:PM_ALWAYS.has(e.id)?.5:need.has(e.id)?(e.n?1:1.5):e.n&&e.ev?2:e.n?3:e.ev?4:5,seen=[],gx=z>=17.5?34:z>=16?42:48,gy=z>=17.5?20:26;
  const pins=[];if(mapUI.layer)mapUI.layer.eachLayer(m=>{if(m.getLatLng&&!m.getRadius)pins.push(map.project(m.getLatLng(),z));});
  const OFF=[[0,0],[0,-34],[0,34],[38,0],[-38,0],[34,-28],[-34,-28],[34,28],[-34,28],[0,-52],[0,52],[54,0],[-54,0]],FAR=[[-60,-26],[-60,26],[60,-26],[60,26],[-78,0],[78,0],[0,-72],[0,72]];
  const free=(x,y)=>!pins.some(q=>Math.abs(q.x-x)<34&&Math.abs(q.y-y)<28)&&!seen.some(q=>Math.abs(q.x-x)<gx&&Math.abs(q.y-y)<gy);
  [...UG_EXITS,...ST_EXITS].filter(e=>z<15?PM_ALWAYS.has(e.id)||use.has(e.id):z>=16||e.n||use.has(e.id)||need.has(e.id)).sort((a,b)=>rank(a)-rank(b)).forEach(e=>{
    const p=map.project(e.pos,z),on=use.has(e.id),al=PM_ALWAYS.has(e.id),must=on||need.has(e.id);
    let d=(al||(must&&e.n)?[...OFF,...FAR]:must?OFF:OFF.slice(0,1)).find(([x,y])=>free(p.x+x,p.y+y));if(!d){if(!on&&!al)return;d=[0,0];}
    const q=L.point(p.x+d[0],p.y+d[1]),ll=map.unproject(q,z);seen.push(q);
    if(d[0]||d[1]){L.polyline([e.pos,ll],{pane:'pmUg',color:'#2A1D5C',weight:2,interactive:false}).addTo(g);L.circleMarker(e.pos,{pane:'pmUg',radius:4,color:'#2A1D5C',weight:2,fillColor:'#FFD43B',fillOpacity:1,interactive:false}).addTo(g);}
    L.marker(ll,{zIndexOffset:on?900:al?700:must?100:-500,title:exitName(e),alt:exitName(e),icon:L.divIcon({className:'pm-pin-wrap',iconSize:[e.n?40:24,22],iconAnchor:[e.n?20:12,11],html:`<div class="px-ex${e.ev?' ev':''}${e.n?'':' no'}${on?' use':''}" data-ex="${escAttr(e.id)}"><small>出</small>${e.n}</div>`})}).bindPopup(`<b>${escHtml(exitName(e))}</b><br>${e.n||e.w!==exitShort(e)?escHtml(e.w)+'<br>':''}${e.ev?'有電梯':e.es?'有手扶梯':'沒查到電梯'}`).addTo(g);});
  if(z<16)return;
  UG_LIFTS.filter(([a,b])=>{const p=map.project([a,b],z);return free(p.x,p.y);}).forEach(([a,b,t])=>L.marker([a,b],{zIndexOffset:-400,title:t,alt:t,icon:L.divIcon({className:'pm-pin-wrap',iconSize:[34,20],iconAnchor:[17,10],html:'<div class="px-ex ev lift">電梯</div>'})}).bindPopup(escHtml(t)).addTo(g));
}
/* hk100：地下街名稱沿著那條線找「畫面裡看得到、不被按鈕和抽屜擋住」的位置放，移動地圖會跟著換，不會被裁掉 */
const UG_LABELS=[['ck','チ・カ・ホ','5:45–24:30'],['pl','ポールタウン',''],['au','オーロラタウン',''],['bc','往バスセンター前站','']];
function pmUgLabels(){
  const g=mapUI.ugL,map=mapUI.map;if(!g||!map)return;g.clearLayers();const z=map.getZoom();
  const sz=map.getSize(),sh=document.getElementById('pxSheet'),side=document.querySelector('#pmFull .px-side'),box=map.getContainer().getBoundingClientRect();
  const sr=sh&&sh.getBoundingClientRect(),wide=sr&&sr.width<sz.x*.8,top=pmTopH()+22,bot=(sh&&!wide?sz.y-sh.offsetHeight:sz.y)-8,sd=side&&side.getBoundingClientRect();
  const big=document.body.classList.contains('large-text'),taken=[],pts=[];
  if(sd)taken.push([sd.left-box.left-4,sd.top-box.top-4,sd.right-box.left+20,sd.bottom-box.top+4]);
  if(wide)taken.push([sr.left-box.left,sr.top-box.top,sr.right-box.left,sr.bottom-box.top]);
  [mapUI.layer,mapUI.ug].forEach(l=>l&&l.eachLayer(m=>{if(m.getLatLng&&!m.getRadius)pts.push(map.latLngToContainerPoint(m.getLatLng()));}));
  if(mapUI.ugOn&&z>=14.5)UG_LABELS.forEach(([n,t,s])=>{
    if(n==='bc'&&z<16)return;
    const w=[...t].length*(big?15:13)+18,h=s?38:24,line=[];
    UG_NET.filter(x=>x[0]===n).forEach(([,...p])=>{for(let i=0;i<p.length-1;i++)for(let k=0;k<4;k++)line.push([p[i][0]+(p[i+1][0]-p[i][0])*k/4,p[i][1]+(p[i+1][1]-p[i][1])*k/4]);line.push(p[p.length-1]);});
    let best=null;
    line.forEach((ll,i)=>{const p=map.latLngToContainerPoint(ll);if(p.x<0||p.x>sz.x||p.y<top||p.y>bot)return;
      [[-w/2-18,0],[w/2+18,0],[0,-h/2-15],[0,h/2+15]].forEach(([dx,dy],d)=>{
        const cx=p.x+dx,cy=p.y+dy,b=[cx-w/2,cy-h/2,cx+w/2,cy+h/2];
        if(b[0]<6||b[2]>sz.x-6||b[1]<top||b[3]>bot||taken.some(q=>b[0]<q[2]&&b[2]>q[0]&&b[1]<q[3]&&b[3]>q[1]))return;
        const hit=pts.filter(q=>q.x>b[0]-16&&q.x<b[2]+16&&q.y>b[1]-16&&q.y<b[3]+16).length,vert=n==='ck'||n==='pl';
        const c=hit*50+Math.abs(i/line.length-.5)*20+((vert?d<2:d>1)?0:25)+(d===1||d===3?2:0);
        if(!best||c<best.c)best={c,cx,cy,b};});});
    if(!best||(n==='bc'&&best.c>=50))return;taken.push(best.b);
    L.marker(map.containerPointToLatLng([best.cx,best.cy]),{pane:'pmUgName',interactive:false,keyboard:false,icon:L.divIcon({className:'px-ugt',html:`<span>${t}${s?`<small>${s}</small>`:''}</span>`,iconSize:[0,0]})}).addTo(g);
  });
  pmFestLabels(g,{sz,box,top,bot,taken,pts});
}
function drawRoute(){
  const g=mapUI.routeL;if(!g)return;g.clearLayers();const o=mapUI.play?PM_PLAY.find(x=>x.key===mapUI.playSel):mapUI.sel&&placeByKey(mapUI.sel);if(!o||!o.pos)return;
  const r=pmRouteFor(o);if(!r||(r.far&&!r.ride))return;
  const surf=pts=>L.polyline(pts,{pane:'pmRoute',color:'#D9480F',weight:5,dashArray:'2 9',lineCap:'round',interactive:false}).addTo(g);
  if(r.ride){const a=r.ride.at;surf([a,o.pos]);L.marker(a,{pane:'pmUgName',interactive:false,keyboard:false,icon:L.divIcon({className:'px-ugt',html:`<span>${escHtml(a.n)}</span>`,iconSize:[0,0]})}).addTo(g);return;}
  if(!r.exit||r.useSurface){surf([r.org.pos,o.pos]);return;}
  L.polyline([...(r.enter?[r.enter.pos]:[]),...r.path,r.exit.pos],{pane:'pmRoute',color:'#FFC93C',weight:5,interactive:false}).addTo(g);
  if(r.enter&&r.inS)surf([r.org.pos,r.enter.pos]);if(r.outS)surf([r.exit.pos,o.pos]);
}
function pmCenter(pos){
  const map=mapUI.map,sh=document.getElementById('pxSheet');if(!map)return;const cover=sh?Math.min(sh.offsetHeight,innerHeight*.75):0;
  const z=map.getZoom(),pt=map.project(pos,z).add([0,(cover-90)/2]);map.panTo(map.unproject(pt,z),{animate:true});
}
function selectPlace(key){
  mapUI.sel=key;mapUI.exSel=null;mapUI.panel=null;if(mapUI.sheet!=='half')pmSheet('half');const o=placeByKey(key);
  pmRefresh();if(o&&o.pos&&mapUI.map){if(mapUI.map.getZoom()<15)mapUI.map.setZoom(15.5,{animate:false});pmCenter(o.pos);}
}
function placeMapDeselect(){mapUI.sel=null;mapUI.exSel=null;pmSheet('min');pmRefresh();}
function pmGoHotel(){mapUI.play=false;const h=pmHotel();mapUI.from='home';mapUI.sel=null;mapUI.panel=null;pmSheet('min');if(mapUI.map){mapUI.map.setView(h.pos,16);pmCenter(h.pos);}pmRefresh();}
function pmRefresh(){if(!document.getElementById('pmFull'))return;renderPmChips();renderPmSheet();if(mapUI.map){drawPlaceMap();drawUnderground();drawRoute();drawMe();pmUgLabels();}}
function placeMapRefresh(){_pmAll=null;pmRefresh();}
/* ---- hk127：地圖搜尋。找店名（含別稱）、種類、地址、出口；點一筆就移過去，或把符合的全部標在地圖上 ---- */
const PM_FIND_TIPS=['湯咖哩','拉麵','甜點','海鮮','藥妝','狸小路'];
let _pmFind=null;
function pmFindIndex(){
  const bare=t=>t.replace(/[条條]|丁目/g,''),al=t=>ST_ALIAS.filter(g=>g.some(w=>t.includes(w))).flat().join(' ');
  const P=placeAll().map(o=>{
    const f=shopFact(o.name),sp=spotByKey(o.key)||{},ex=o.kind==='stay'?'':sxExitText(o),ad=f?sn(f.n+' '+f.a):'';
    let cat='';if(o.kind==='eat'||o.kind==='shop')try{cat=gallCat(o);}catch(e){}
    const t=sn([PM_KIND[o.kind].name,cat,o.area,o.desc||currentFieldValue(o.key,'desc',sp.desc),currentFieldValue(o.key,'note',sp.note)].filter(Boolean).join(' '))+' '+ad+' '+bare(ad)+' '+ex;
    return {o,nm:snText(o.name),cat,key:sn(cat+' '+(o.area||'')),all:snText(o.name)+' '+t+' '+al(t)};});
  const X=[...UG_EXITS,...ST_EXITS].map(e=>{const a=sn(exitName(e)+' '+e.w).replace(SX_NUM,'$1号出口');return {e,all:a+' '+a.replace(/\s+/g,'')+' '+al(a)+(e.n?' '+al(a).split(' ').map(w=>w+e.n+'号出口').join(' '):'')+(e.ev?' 電梯':'')};});
  return {P,X};
}
function pmFindRun(raw){
  const q=sxQuery(sn(raw)).trim(),T=q.split(/\s+/).filter(Boolean);if(!T.length)return null;
  if(!_pmFind)_pmFind=pmFindIndex();
  const org=pmOrigin(),hit=x=>T.every(t=>sxHas(x.all,t)),lv=x=>T.every(t=>(x.nm+' '+sn(x.cat)).includes(t))?0:T.every(t=>(x.nm+' '+x.key).includes(t))?1:2;
  let P=_pmFind.P.filter(hit).map(x=>({...x,lv:lv(x),r:x.o.pos?goRank(org,x.o):1e6}));
  /* 店名或種類就對得上時，不列「只在說明裡提到」的，免得混進不相干的店 */
  if(P.some(x=>x.lv<2))P=P.filter(x=>x.lv<2);
  P.sort((a,b)=>a.lv-b.lv||a.r-b.r);
  return {P:P.map(x=>x.o),X:_pmFind.X.filter(hit).map(x=>x.e),org,exFirst:/出口/.test(q)};
}
function pmFindOpen(){
  const w=document.getElementById('pmFull');if(!w)return;document.getElementById('pxFind')?.remove();_pmFind=null;
  const d=document.createElement('div');d.id='pxFind';d.className='px-find';d.setAttribute('role','search');
  d.innerHTML=`<div class="pf-bar">${PM_SVG(PM_IC.find,19)}<input id="pxFindIn" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="店名、種類、地址、出口" aria-label="搜尋地圖"><button type="button" onclick="pmFindClose()">關閉</button></div><div class="pf-list" id="pxFindList" aria-live="polite"></div>`;
  w.appendChild(d);const i=d.querySelector('input');i.value=mapUI.q?mapUI.q.text:'';
  i.addEventListener('input',()=>pmFindRender());
  i.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();pmFindClose();}else if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();pmFindEnter();}});
  pmFindVV();pmFindRender();i.focus();i.select();
}
/* 手機鍵盤打開時，結果清單縮到鍵盤上方 */
function pmFindVV(){const d=document.getElementById('pxFind'),v=window.visualViewport;if(d)d.style.setProperty('--vvh',Math.round(v?v.height:innerHeight)+'px');}
if(window.visualViewport)window.visualViewport.addEventListener('resize',pmFindVV);
function pmFindClose(){const d=document.getElementById('pxFind');if(!d)return;d.remove();_pmFind=null;document.getElementById('pxFindBtn')?.focus({preventScroll:true});}
function pmFindTip(t){const i=document.getElementById('pxFindIn');if(i){i.value=t;pmFindRender();}}
function pmFindRender(){
  const el=document.getElementById('pxFindList'),i=document.getElementById('pxFindIn');if(!el||!i)return;const r=pmFindRun(i.value);el.scrollTop=0;
  if(!r){el.innerHTML=`<div class="pf-tips">${PM_FIND_TIPS.map(t=>`<button type="button" onclick="pmFindTip('${t}')">${t}</button>`).join('')}</div>`;return;}
  const n=r.P.filter(o=>o.kind!=='stay'&&o.pos).length,
    row=o=>{const ex=o.kind==='stay'?'':placeExitText(o.key,o.name);return `<button type="button" class="pf-row" onclick="pmFindPick('${jsQuote(o.key)}')"><i class="px-dot ${o.kind}">${PM_SVG(o.kind==='stay'?PM_IC.star:PM_IC[o.kind],15)}</i><span><b>${escHtml(o.name)}</b><small>${wrapWords(o.pos?ex||o.area||PM_KIND[o.kind].name:'還沒有標位置')}</small></span><em>${o.pos?goText(r.org,o):''}</em></button>`;},
    xr=e=>`<button type="button" class="pf-row" onclick="pmFindExit('${jsQuote(e.id)}')"><i class="pf-ex">出</i><span><b>${escHtml(exitName(e))}</b><small>${escHtml([e.n?e.w:'',e.ev?'有電梯':e.es?'有手扶梯':''].filter(Boolean).join('・'))}</small></span><em></em></button>`;
  const X=r.X.slice(0,r.exFirst?40:5).map(xr).join(''),P=r.P.slice(0,40).map(row).join('');
  el.innerHTML=(n>1?`<button type="button" class="pf-all" onclick="pmFindAll()">在地圖上標出這 ${n} 個</button>`:'')+(r.exFirst?X+P:P+X)+(P||X?r.P.length>40?`<p>還有 ${r.P.length-40} 個，再多打幾個字</p>`:'':`<p>找不到「${escHtml(i.value.trim())}」</p>`);
}
function pmFindEnter(){
  const i=document.getElementById('pxFindIn'),r=i&&pmFindRun(i.value);if(!r)return;
  if(r.exFirst&&r.X.length)pmFindExit(r.X[0].id);else if(r.P.filter(o=>o.kind!=='stay'&&o.pos).length>1)pmFindAll();else if(r.P.length)pmFindPick(r.P[0].key);else if(r.X.length)pmFindExit(r.X[0].id);
}
function pmFindPick(key){
  const o=placeByKey(key);pmFindClose();if(!o)return;if(mapUI.q&&!mapUI.q.keys.has(key))pmFindReset();
  const k=o.pos&&pmRegionAt(o.pos);if(k)mapUI.region=k;selectPlace(key);
}
function pmFindExit(id){
  const e=[...UG_EXITS,...ST_EXITS].find(x=>x.id===id);pmFindClose();if(!e)return;
  mapUI.sel=null;mapUI.panel=null;mapUI.exSel=id;mapUI.ugOn=true;mapUI.region='sapporo';pmSheet('min');if(!mapUI.map)return;
  mapUI.map.setView(e.pos,17.5,{animate:false});pmRefresh();
  L.popup({offset:[0,-8],autoPan:false}).setLatLng(e.pos).setContent(`<b>${escHtml(exitName(e))}</b><br>${e.n||e.w!==exitShort(e)?escHtml(e.w)+'<br>':''}${e.ev?'有電梯':e.es?'有手扶梯':'沒查到電梯'}`).openOn(mapUI.map);
}
function pmFindAll(){
  const i=document.getElementById('pxFindIn'),r=i&&pmFindRun(i.value);if(!r)return;const L0=r.P.filter(o=>o.kind!=='stay'&&o.pos),was=mapUI.q?mapUI.q.was:mapUI.dayOn;
  mapUI.q={text:i.value.trim(),keys:new Set(L0.map(o=>o.key)),was};mapUI.dayOn=false;mapUI.f={};Object.keys(mapUI.kinds).forEach(k=>mapUI.kinds[k]=1);mapUI.sel=null;mapUI.exSel=null;mapUI.panel=null;
  pmFindClose();
  /* 先看目前這一區；這區沒有就移到最近的那一區 */
  const here=L0.filter(o=>pmRegionAt(o.pos)===mapUI.region),k=here.length?mapUI.region:pmRegionAt(L0[0].pos);if(k)mapUI.region=k;
  pmSheet('half');pmRefresh();
  /* 少數很遠的店不拉大畫面，在清單裡點得到 */
  const L=here.length?here:L0.filter(o=>pmRegionAt(o.pos)===k),c=PM_REGION[mapUI.region][1],nr=L.filter(o=>distM(o.pos,{lat:c[0],lng:c[1]})<2000);const q=mapUI.q;setTimeout(()=>{if(mapUI.q===q&&!mapUI.sel)pmFit((nr.length*2>=L.length?nr:L).map(o=>o.pos));},300);/* 等抽屜拉到定位再算可用範圍 */
}
function pmFindReset(){document.getElementById('pxFind')?.remove();_pmFind=null;mapUI.exSel=null;if(mapUI.q){mapUI.dayOn=mapUI.q.was;mapUI.q=null;}}
function pmFindClear(){pmFindReset();pmRefresh();}
/* ---- 編輯：標位置、新增地點 ---- */
function updatePickBar(){
  const bar=document.getElementById('placePickBar'),w=document.getElementById('pmFull');if(!bar)return;
  w.classList.toggle('picking',!!mapUI.pick);bar.hidden=!mapUI.pick;
  if(mapUI.pick)bar.innerHTML=`<span>${escHtml(mapUI.pick.type==='new'?'點一下地圖，選擇新地點的位置':`點一下地圖，標出「${mapUI.pick.name||''}」的位置`)}</span><button type="button" onclick="placePickCancel()">取消</button>`;
}
function placePickFor(key){const o=placeByKey(key);mapUI.pick={type:'set',key,name:o?o.name:''};pmSheet('min');updatePickBar();}
function placePickCancel(){mapUI.pick=null;updatePickBar();}
function placeClearPos(key){clearPlacePos(key);_pmAll=null;pmRefresh();}
function placeMapAct(act){if(act==='new'){mapUI.pick={type:'new',kind:null};pmSheet('min');updatePickBar();}}
function placeEditPos(key){
  const o=placeByKey(key);if(!o)return;const cur=placePosStore[key];
  openFormModal({title:'輸入位置：'+o.name,fields:[{id:'ll',label:'貼上經緯度（例 43.0607,141.3546）或 Google 地圖「完整網址」（網址裡要有座標；短網址 maps.app.goo.gl 看不出座標，請改用地圖上點選）',type:'textarea',rows:3,value:cur?`${cur.lat},${cur.lng}`:''}],saveText:'儲存',
    onSave:v=>{const p=parseLatLng(v.ll);if(!p){alert('看不出座標。請貼「緯度,經度」，或含座標的 Google 地圖完整網址。');return false;}setPlacePos(key,p.lat,p.lng);_pmAll=null;mapUI.sel=key;pmRefresh();pmCenter(p);}});
}
function addEatShopAt(kind,lat,lng){
  const c={id:newItemId('es'),kind:kind||'eat',name:'',area:'',note:'',mapQuery:''};
  const fields=eatShopFields(c,stayGroups());
  if(!kind)fields.unshift({id:'kind',label:'類型',type:'select',value:'eat',options:[{value:'eat',label:'美食（吃·北海道）'},{value:'shop',label:'逛街（逛·北海道）'}]});
  openFormModal({title:'＋ 新增地點',fields,saveText:'新增',
    onSave:v=>{if(!v.name){alert('請輸入名稱');return false;}Object.assign(c,{kind:v.kind||c.kind,name:v.name,area:v.area,note:v.note,mapQuery:v.mapQuery});delete c.pos;eatShopStore.push(c);persistEatShop();setPlacePos('es:'+c.id,lat,lng);_pmAll=null;mapUI.sel='es:'+c.id;pmSheet('half');renderDayContent();}});
}

/* ---------- 我在這裡 ---------- */
function startWatch(center){
  if(!navigator.geolocation){showToast('這支手機的瀏覽器不能定位');return;}
  if(center)mapUI.centerMe=true;
  if(_locWatch!=null){if(center&&myLoc)onLoc();return;}
  _locWatch=navigator.geolocation.watchPosition(p=>{
    const first=!myLoc,n={lat:p.coords.latitude,lng:p.coords.longitude,acc:Math.round(p.coords.accuracy||0),at:Date.now()},moved=!myLoc||distM(myLoc,n)>12;
    myLoc=n;pushLoc();if(first||moved||mapUI.centerMe)onLoc(first);
  },e=>{if(mapUI.centerMe||e.code===1){showToast(e.code===1?'沒有開啟定位權限。請到手機設定允許這個網站使用位置':'目前抓不到位置，地下訊號弱，請到出口附近再試');}mapUI.centerMe=false;if(e.code===1)stopWatch();document.getElementById('pxLoc')?.classList.remove('busy');},{enableHighAccuracy:true,timeout:20000,maximumAge:15000});
}
function stopWatch(){if(_locWatch!=null){try{navigator.geolocation.clearWatch(_locWatch);}catch(e){}_locWatch=null;}}
function onLoc(first){
  document.getElementById('pxLoc')?.classList.remove('busy');
  const near=pmMeUsable(),c=mapUI.centerMe;mapUI.centerMe=false;
  if(c||first)mapUI.from=near?'me':'home';
  if(c&&!near)showToast('你現在離行程地點很遠，先用飯店當起點');
  if(!document.getElementById('pmFull'))return;
  if(first||c)pmRefresh();else{drawMe();drawRoute();renderPmSheet();}
  if(mapUI.play){if(c&&mapUI.map){mapUI.playSel=null;pmRefresh();pmPlayFit();}return;}
  if(c&&mapUI.map&&near){mapUI.sel=null;mapUI.panel=null;pmSheet('min');pmRefresh();const b=L.latLng(myLoc).toBounds(1150);pmFit([b.getSouthWest(),b.getNorthEast()],16);}
}
function pmLocate(){document.getElementById('pxLoc')?.classList.add('busy');startWatch(true);}
function drawMe(){
  const g=mapUI.meL;if(!g)return;g.clearLayers();document.getElementById('pxLoc')?.classList.toggle('on',!!myLoc);
  if(myLoc){
    [[500,'500 公尺'],[1000,'1 公里']].forEach(([r,t])=>{L.circle(myLoc,{radius:r,color:'#1A73E8',weight:1.5,opacity:.7,fillColor:'#1A73E8',fillOpacity:.04,dashArray:'5 6',interactive:false}).addTo(g);
      L.marker([myLoc.lat+r/110540,myLoc.lng],{interactive:false,keyboard:false,icon:L.divIcon({className:'px-ring',html:`<span>${t}</span>`,iconSize:[0,0]})}).addTo(g);});
    if(myLoc.acc>40&&myLoc.acc<800)L.circle(myLoc,{radius:myLoc.acc,stroke:false,fillColor:'#1A73E8',fillOpacity:.12,interactive:false}).addTo(g);
    L.marker(myLoc,{zIndexOffset:3000,interactive:false,keyboard:false,icon:L.divIcon({className:'px-me',iconSize:[22,22],iconAnchor:[11,11],html:'<i></i>'})}).addTo(g);
  }
  famActive().filter(x=>x.id!==devId()).forEach(x=>{const old=Date.now()-x.at>10*60e3;
    L.marker(x,{zIndexOffset:2500,title:x.name,alt:x.name,icon:L.divIcon({className:'pm-pin-wrap',iconSize:[38,38],iconAnchor:[19,19],html:`<div class="px-fam${old?' old':''}">${escHtml(String(x.name||'家').slice(0,1))}</div><span class="px-lab">${escHtml(x.name||'家人')}・${agoText(x.at)}</span>`})}).on('click',()=>{if(mapUI.panel!=='family')pmPanel('family');}).addTo(g);});
}

/* ---------- 家人共享位置：預設關閉，開了 3 小時自動停；只有網頁開著時會更新 ---------- */
var locStore=(()=>{try{const v=JSON.parse(localStorage.getItem('hokkaido_locs'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}})();
const SHARE_MS=3*3600e3;let _locPushed=null;
function devId(){try{let v=localStorage.getItem('hokkaido_dev_id');if(!v){v='p'+Math.random().toString(36).slice(2,10);localStorage.setItem('hokkaido_dev_id',v);}return v;}catch(e){return 'p0';}}
function shareUntil(){try{return Number(localStorage.getItem('hokkaido_loc_share'))||0;}catch(e){return 0;}}
function shareOn(){return shareUntil()>Date.now();}
function agoText(t){const m=Math.round((Date.now()-t)/60e3);return m<1?'剛剛':m<60?`${m} 分前`:`${Math.floor(m/60)} 小時前`;}
function famActive(){const n=Date.now();return Object.entries(locStore).filter(([,x])=>x&&x.until>n&&isFinite(x.lat)&&isFinite(x.lng)).map(([id,x])=>({...x,id}));}
function pushLoc(force){
  if(!shareOn()||!myLoc)return;const n=Date.now();
  if(!force&&_locPushed&&n-_locPushed.at<(distM(_locPushed,myLoc)>25?20000:120000))return;
  _locPushed={lat:myLoc.lat,lng:myLoc.lng,at:n};
  Object.keys(locStore).forEach(k=>{if(!locStore[k]||locStore[k].until<n)delete locStore[k];});
  locStore[devId()]={name:boardName()||'家人',lat:+myLoc.lat.toFixed(5),lng:+myLoc.lng.toFixed(5),acc:myLoc.acc,at:n,until:shareUntil()};
  safeSetItem('hokkaido_locs',locStore);
}
function shareToggle(on){
  if(on){
    if(!confirm('要讓家人看到你現在的位置嗎？\n\n有登入這個網站的家人都看得到，3 小時後會自動停止，也可以隨時關掉。\n網頁關掉或手機鎖住時不會更新。')){pmRefresh();return;}
    try{localStorage.setItem('hokkaido_loc_share',String(Date.now()+SHARE_MS));}catch(e){}
    _locPushed=null;startWatch(false);if(myLoc)pushLoc(true);showToast('已開始分享位置');
  }else shareStop('已停止分享，家人看不到你的位置了');
  pmRefresh();
}
function shareStop(msg){try{localStorage.removeItem('hokkaido_loc_share');}catch(e){}if(locStore[devId()]){delete locStore[devId()];safeSetItem('hokkaido_locs',locStore);}if(msg)showToast(msg);if(!pmVisible())stopWatch();}
function onLocRemote(v){
  locStore=v&&typeof v==='object'&&!Array.isArray(v)?v:{};
  if(document.getElementById('pmFull')&&mapUI.map){drawMe();if(mapUI.panel==='family')renderPmSheet();}
}
function pmFamilyHTML(){
  const list=famActive(),me=devId(),on=shareOn();
  return `<div class="px-head"><b>家人位置</b><button type="button" class="pm-close" onclick="pmPanel('family')" aria-label="關閉">✕</button></div>
  <label class="px-sw"><span><b>分享我的位置</b><small>${on?`分享中，${new Date(shareUntil()).toTimeString().slice(0,5)} 自動停止`:'現在沒有分享，家人看不到你'}</small></span><input type="checkbox" ${on?'checked':''} onchange="shareToggle(this.checked)"></label>
  ${list.filter(x=>x.id!==me).map(x=>`<div class="px-frow"><i class="px-fam${Date.now()-x.at>10*60e3?' old':''}">${escHtml(String(x.name||'家').slice(0,1))}</i><span><b>${escHtml(x.name||'家人')}</b><small>${agoText(x.at)}更新${x.acc?`・誤差約 ${x.acc} 公尺`:''}${pmMeUsable()?`・離你${walkMin(distM(myLoc,x))>PM_WALK_MAX?driveText(driveMin(myLoc,x)):`走路約 ${walkMin(distM(myLoc,x))} 分`}`:''}</small></span><button type="button" onclick="pmSeeFam('${jsQuote(x.id)}')">看地圖</button><a href="https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}" target="_blank" rel="noopener">導航</a></div>`).join('')||'<p class="pm-hint">目前沒有家人在分享位置。請每個人各自在自己的手機打開上面的開關。</p>'}
  <p class="pm-hint">網頁要開著才會更新；在地下街定位常常不準，走散時還是約在出口或集合點最快。</p>`;
}
function pmSeeFam(id){const x=locStore[id];if(!x||!mapUI.map)return;mapUI.map.setView([x.lat,x.lng],17);pmCenter(x);}
setInterval(()=>{
  const u=shareUntil();if(u&&u<=Date.now())shareStop('位置分享已滿 3 小時，自動停止');
  else if(u&&myLoc)pushLoc();
  if(document.getElementById('pmFull')&&mapUI.map&&Object.keys(locStore).length)drawMe();
},30000);
document.addEventListener('DOMContentLoaded',()=>setTimeout(()=>{if(shareOn())startWatch(false);},4000));
