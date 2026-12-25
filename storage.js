/* 儲存空間管理（hk53）
   同一個 github.io 網址底下的所有旅遊網站共用約 5MB 的 localStorage。
   快照改存容量大很多的 IndexedDB；登入資料寫不進去時也先放這裡，不會擋住登入。 */
(function(){
  const LIMIT=5*1024*1024;            /* 各家瀏覽器約 5MB（以字元計） */
  const SNAP=/_snapshots(_v\d+)?$/;   /* 各網站的快照欄位 */
  const SITES=[['nzautumn_','紐西蘭 2027'],['hokkaido_','北海道（這個網站）'],['kyoto_','京都'],['shinshu_','長野'],['nagano_','長野'],['norway_','挪威'],['nz_','舊的紐西蘭 2026']];
  let dbp=null;
  function db(){
    if(!dbp)dbp=new Promise((ok,no)=>{const r=indexedDB.open('trip-archive',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);r.onblocked=()=>no(new Error('blocked'));}).catch(e=>{dbp=null;throw e;});
    return dbp;
  }
  async function run(mode,fn){const d=await db();return new Promise((ok,no)=>{const t=d.transaction('kv',mode),q=fn(t.objectStore('kv'));t.oncomplete=()=>ok(q.result);t.onerror=t.onabort=()=>no(t.error);});}
  const get=k=>run('readonly',s=>s.get(k)),set=(k,v)=>run('readwrite',s=>s.put(v,k)),del=k=>run('readwrite',s=>s.delete(k));
  const keys=()=>{const a=[];for(let i=0;i<localStorage.length;i++)a.push(localStorage.key(i));return a;};
  const size=k=>k.length+(localStorage.getItem(k)||'').length;
  const siteOf=k=>(SITES.find(([p])=>k.startsWith(p))||['','其他'])[1];
  function usage(){
    const m={};let total=0;
    keys().forEach(k=>{const n=size(k),s=siteOf(k);total+=n;(m[s]=m[s]||{name:s,size:0,snap:0,keys:[]}).size+=n;m[s].keys.push(k);if(SNAP.test(k))m[s].snap+=n;});
    return {total,limit:LIMIT,sites:Object.values(m).sort((a,b)=>b.size-a.size)};
  }
  /* 把其他網站較舊的快照搬進 IndexedDB，各留最新一份在原處；確定搬好才從 localStorage 移除 */
  async function tidy(){
    const before=usage().total;
    for(const k of keys()){
      if(!SNAP.test(k)||k.startsWith('hokkaido_'))continue;
      const raw=localStorage.getItem(k);let list;try{list=JSON.parse(raw);}catch(e){continue;}
      if(!Array.isArray(list)||list.length<2)continue;
      const id='archive:'+k,old=(await get(id))||[],seen=new Set(old.map(x=>JSON.stringify(x)));
      await set(id,[...list.slice(1).filter(x=>!seen.has(JSON.stringify(x))),...old]);
      if(!Array.isArray(await get(id)))continue;
      if(localStorage.getItem(k)===raw)localStorage.setItem(k,JSON.stringify(list.slice(0,1)));
    }
    return before-usage().total;
  }
  async function archived(){const ks=await run('readonly',s=>s.getAllKeys());return (ks||[]).filter(k=>String(k).startsWith('archive:'));}
  window.TripStore={get,set,del,usage,tidy,archived,LIMIT};
})();
