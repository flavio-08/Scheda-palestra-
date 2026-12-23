const KEY="scheda-base-v1";
let S=null;
const LS={
  get:(k,d)=>{try{const v=localStorage.getItem(k);return v===null?d:JSON.parse(v)}catch(e){return d}},
  set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}},
  del:(k)=>{try{localStorage.removeItem(k)}catch(e){}}
};
/* UI.vslide tiene traccia della variante attiva (indice slide) per ogni card principale */
const UI={ro:false,filter:"todo",sel:{},hist:{},cm:{},note:{},mode:null,photoFor:null,vslide:{}};
const DEV={lastFile:+LS.get("scheda-lastfile",0)||0};
function setLastFile(v){DEV.lastFile=v;idb("readwrite",(st)=>st.put(v,"scheda-lastfile")).then(()=>{LS.del("scheda-lastfile")}).catch(()=>{})}
function uid(){return Math.random().toString(36).slice(2,9)}
function ex(n,s,r,w,rest){return {id:uid(),name:n,sets:s,reps:r,w:w,rest:rest,note:"",img:"",h:[],vars:[]}}

/* Normalizza esercizio e le sue eventuali varianti */
function normEx(e){
  if(e.rest===undefined||e.rest===null)e.rest=90;
  if(e.img===undefined)e.img="";
  if(!e.h)e.h=[];if(e.icon==="braccia")delete e.icon;
  if(!Array.isArray(e.vars))e.vars=[];
  e.vars.forEach((v)=>{
    if(!v.id)v.id=uid();
    if(v.rest===undefined||v.rest===null)v.rest=90;
    if(v.img===undefined)v.img="";
    if(!v.h)v.h=[];
  });
}
function normalize(){
  S.days.forEach((d)=>{d.ex.forEach(normEx)});
  if(S.theme&&(S.theme.photo||S.theme.mode==="photo")){delete S.theme.photo;if(S.theme.mode==="photo")S.theme.mode="auto"}
  if(!S.days[S.cur])S.cur=0;
}

/* Helper per accedere all'esercizio principale e a tutte le sue varianti */
function allVariants(root){return [root].concat(root.vars||[])}
function findSlot(id){
  const d=day();
  for(let i=0;i<d.ex.length;i++){
    const root=d.ex[i];
    if(root.id===id)return {root:root,item:root,vIdx:-1};
    const vs=root.vars||[];
    for(let j=0;j<vs.length;j++){
      if(vs[j].id===id)return {root:root,item:vs[j],vIdx:j};
    }
  }
  return null;
}
function findEx(id){const s=findSlot(id);return s?s.item:null}
function findRoot(id){const s=findSlot(id);return s?s.root:null}

/* Restituisce l'esercizio/variante svolta oggi su questa card (se presente) */
function doneItemToday(root){
  const t=today(),all=allVariants(root);
  for(let i=0;i<all.length;i++){
    const it=all[i];
    if(it.h.length>0&&it.h[it.h.length-1].d===t)return it;
  }
  return null;
}
function isDone(root){return !!doneItemToday(root)}

/* IndexedDB */
function idb(mode,fn,store){store=store||"kv";return new Promise((ok,ko)=>{const o=indexedDB.open("la-mia-scheda",2);o.onupgradeneeded=()=>{const db=o.result;["kv","photos"].forEach((n)=>{if(!db.objectStoreNames.contains(n))db.createObjectStore(n)})};o.onerror=()=>{ko(o.error)};o.onsuccess=()=>{const db=o.result,t=db.transaction(store,mode),q=fn(t.objectStore(store));t.oncomplete=()=>{db.close();ok(q.result)};t.onabort=t.onerror=()=>{db.close();ko(t.error)}}})}

/* FOTO */
let PH={},PH_OK=false;
function isData(v){return typeof v==="string"&&v.slice(0,5)==="data:"}
function photoUrl(ref){return !ref?"":isData(ref)?ref:(PH[ref]||"")}
function dataToBlob(u){const m=/^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(u),bin=atob(m[3]),a=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);return new Blob([a],{type:m[1]||"image/jpeg"})}
function blobToData(b){return new Promise((ok)=>{const r=new FileReader();r.onload=()=>{ok(r.result)};r.onerror=()=>{ok("")};r.readAsDataURL(b)})}
function storePhoto(blob){
  const id=`ph${Date.now().toString(36)}${uid()}`;
  return idb("readwrite",(st)=>st.put(blob,id),"photos").then(()=>{PH[id]=URL.createObjectURL(blob);return id}).catch(()=>null);
}
function canvasPhoto(c,q){
  return new Promise((ok)=>{
    const old=()=>{ok(c.toDataURL("image/jpeg",q))};
    if(!c.toBlob)return old();
    c.toBlob((b)=>{if(!b)return old();storePhoto(b).then((id)=>{if(id)ok(id);else old()})},"image/jpeg",q);
  });
}
function loadPhotos(){
  return idb("readonly",(st)=>st.getAllKeys(),"photos").then((keys)=>idb("readonly",(st)=>st.getAll(),"photos").then((blobs)=>{
      keys.forEach((k,i)=>{if(blobs[i])PH[k]=URL.createObjectURL(blobs[i])});PH_OK=true;
    })).catch(()=>{});
}
function photoUsed(ref){
  return S.days.some((d)=>d.ex.some((e)=>allVariants(e).some((v)=>v.img===ref)));
}
function dropStored(ref){
  idb("readwrite",(st)=>st.delete(ref),"photos").catch(()=>{});
  if(PH[ref]){URL.revokeObjectURL(PH[ref]);delete PH[ref]}
}
function dropPhoto(ref){if(ref&&!isData(ref)&&!photoUsed(ref))dropStored(ref)}
function clearImg(e){const o=e.img;e.img="";dropPhoto(o)}
function gcPhotos(){
  if(!PH_OK)return;
  idb("readonly",(st)=>st.getAllKeys(),"photos").then((keys)=>{keys.forEach((k)=>{if(!photoUsed(k))dropStored(k)})}).catch(()=>{});
}
function packPhotos(o){
  let jobs=[],changed=false;
  function pack(h,k){
    if(!isData(h[k]))return;
    let b;try{b=dataToBlob(h[k])}catch(e){return}
    jobs.push(storePhoto(b).then((id)=>{if(id){h[k]=id;changed=true}}));
  }
  (o.days||[]).forEach((d)=>{(d.ex||[]).forEach((e)=>{allVariants(e).forEach((v)=>{pack(v,"img")})})});
  return Promise.all(jobs).then(()=>changed);
}
function migratePhotos(){packPhotos(S).then((ch)=>{if(ch)persist();gcPhotos()}).catch(()=>{})}
function photoData(ref){return idb("readonly",(st)=>st.get(ref),"photos").then((b)=>b?blobToData(b):"").catch(()=>"")}
function backupJson(){
  const copy=JSON.parse(JSON.stringify(S)),jobs=[];
  function unpack(h,k){if(h[k]&&!isData(h[k]))jobs.push(photoData(h[k]).then((u)=>{h[k]=u}))}
  copy.days.forEach((d)=>{(d.ex||[]).forEach((e)=>{allVariants(e).forEach((v)=>{
    unpack(v,"img");
  })})});
  return Promise.all(jobs).then(()=>JSON.stringify(copy));
}
function validBackup(n){
  const obj=(x)=>!!x&&typeof x==="object";
  const okEx=(e)=>obj(e)&&typeof e.name==="string"&&(!e.h||Array.isArray(e.h)&&e.h.every((x)=>obj(x)&&typeof x.d==="string"));
  return obj(n)&&Array.isArray(n.days)&&n.days.length>0&&n.days.every((d)=>obj(d)&&Array.isArray(d.ex)&&d.ex.every((e)=>okEx(e)&&(!e.vars||Array.isArray(e.vars)&&e.vars.every(okEx))));
}
function load(saved){
  const s=saved||LS.get(KEY,null);
  S=s&&Array.isArray(s.days)&&s.days.length?s:schedaIniziale();
  normalize();
  let legacy=null;try{legacy=localStorage.getItem("scheda-music")}catch(e){}
  if(legacy!==null){if(!S.music&&legacy)S.music=legacy;LS.del("scheda-music");persist()}
  else if(s&&!saved)persist();
  else saveStatus("idle",s?"Dati caricati dal dispositivo":"Nuova scheda pronta");
}

let dirty=false,saveT=null;
let saveState="idle";
function saveStatus(state,message){
  saveState=state;
  const box=document.getElementById("saveStatus"),label=document.getElementById("saveStatusText"),retry=document.getElementById("retrySave");
  if(!box||!label)return;
  box.dataset.state=state;label.textContent=message;
  if(retry)retry.hidden=state!=="error";
}
function persist(){
  clearTimeout(saveT);saveT=null;
  if(!S)return false;
  saveStatus("pending","Salvataggio in corso…");
  dirty=false;
  idb("readwrite",(st)=>st.put(S,KEY)).then(()=>{
    LS.del(KEY);saveStatus("ok",`Salvato · ${new Date().toLocaleTimeString("it-IT")}`);
  }).catch(()=>{dirty=true;saveStatus("error","Salvataggio non riuscito. Le modifiche restano da salvare.")});
  return true;
}
function flush(){if(dirty)return persist();return saveState==="ok"}
function save(){S.ts=Date.now();dirty=true;saveStatus("pending","Modifica in attesa di salvataggio…");banner();clearTimeout(saveT);saveT=setTimeout(flush,300)}
document.getElementById("retrySave").addEventListener("click",()=>{if(dirty)persist()});
window.addEventListener("pagehide",flush);

function fmt(n){return String(n).replace(".",",")}
function fmtT(s){s=Math.max(0,Math.round(s));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0")}
function today(){return dkey(new Date())}
function showDate(iso){const p=iso.split("-");return p[2]+"/"+p[1]+"/"+p[0].slice(2)}
function esc(s){return String(s).replace(/[&<>"]/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}
function day(){return S.days[S.cur]||S.days[0]}
function weekStart(iso){const p=iso.split("-");return dkey(mondayOf(new Date(+p[0],+p[1]-1,+p[2])))}
function suggestedDay(){
  let last="",idx=0,doneThisWeek={},t=today(),ws=weekStart(t);
  S.days.forEach((d,i)=>{d.ex.forEach((e)=>{allVariants(e).forEach((v)=>{v.h.forEach((x)=>{if(x.d>last||(x.d===last&&i>idx)){last=x.d;idx=i}if(weekStart(x.d)===ws)doneThisWeek[i]=true})})})});
  if(!last)return 0;
  if(last===t)return idx;
  if(weekStart(last)!==ws)return 0;
  for(let offset=1;offset<=S.days.length;offset++){
    const cand=(idx+offset)%S.days.length;
    if(!doneThisWeek[cand])return cand;
  }
  return idx+1<S.days.length?idx+1:0;
}

/* Icone */
const P='fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"';
const ICONS={
 petto:'<path d="M6 14v8M42 14v8M10 10v16M38 10v16M10 18h28M12 36h24M24 18v18"/>',
 schiena:'<path d="M8 8h32M16 8l5 12M32 8l-5 12M24 22v12M24 34l-5 9M24 34l5 9"/><circle cx="24" cy="14" r="3"/>',
 spalle:'<path d="M5 9h6M37 9h6M8 9l4 13M40 9l-4 13M12 22h24M24 18v17M24 35l-5 8M24 35l5 8"/><circle cx="24" cy="12" r="4"/>',
 gambe:'<path d="M10 14v8M38 14v8M10 18h28M24 17v11M24 28l-8 4v11M24 28l8 4v11"/><circle cx="24" cy="10" r="3.5"/>',
 bicipiti:'<path d="M10 40L18 26Q22 18 30 16L38 10"/><path d="M18 26Q15 20 20 15Q23 18 22 22"/>',tricipiti:'<path d="M12 10L24 22L36 10"/><path d="M24 22V40"/><path d="M18 14L24 22L30 14"/>',
 addome:'<rect x="14" y="7" width="20" height="34" rx="9" fill="none" stroke="currentColor" stroke-width="3"/><path d="M24 7v34M14 17h20M14 25h20M14 33h20"/>',
 cardio:'<path d="M24 41C9 30 5 21 10 14c3-4 10-4 14 2 4-6 11-6 14-2 5 7 1 16-14 27z"/><path d="M12 25h7l3-6 4 11 3-5h5"/>',
 altro:'<path d="M12 17v14M36 17v14M7 21v6M41 21v6M12 24h24"/>'
};
const COL={petto:"#ef4444",schiena:"#3b82f6",spalle:"#f59e0b",gambe:"#10b981",addome:"#ec4899",cardio:"#f43f5e",altro:"#ff5a1f",bicipiti:"#8b5cf6",tricipiti:"#d946ef"};
const KIND_LEX={"petto":{"w":4,"exact":["panca manubri","panca bilanciere","panca multipower","croci manubri","croci panca piana","croci panca inclinata","pec deck","peck deck","incline chest press","pushup","flessioni","piegamenti","dips","dip petto","distensioni su panca","distensioni panca piana","distensioni panca inclinata","pullover"],"terms":["petto","pettorali","panca piana","panca inclinata","panca declinata","panca","croci","chest press","chest","pectoral","pec deck","push up","pushup","flessioni","piegamenti","dip","dips","distensioni","pullover"]},"schiena":{"w":4,"exact":["lat pulldown","trazioni","pull up","pullup","chin up","chinup","rematore bilanciere","rematore manubrio","rematore","pulley basso","seated row","t bar","t bar row","tbar","hyperextension","dorsali","lombari","stacchi","stacco"],"terms":["schiena","lat machine","lat","trazioni","pull up","pullup","chin up","chinup","rematore","pulley","low row","seated row","pulldown","row","dorsali","lombari","iperestensioni","hyperextension","t bar","tbar","stacco da terra"]},"spalle":{"w":5,"exact":["lento con manubri","lento manubri","lento bilanciere","alzate posteriori","alzate a 90","scrollate","deltoidi","deltoidi posteriori"],"terms":["spalle","deltoidi","military press","military","lento avanti","lento","alzate laterali","alzate frontali","alzate posteriori","alzate","shoulder press","shoulder","arnold press","arnold","tirate al mento","shrug","scrollate","trapezi","face pull","posteriori"]},"gambe":{"w":5,"exact":["squatt","back squat","hack squat","bulgarian split squat","split squat","squat bulgaro","pressa 45","affondi camminati","glute bridge","calf raise","polpacci","abductor","adductor","stacchi rumeni","mezzi stacchi"],"terms":["gambe","squat","squatt","front squat","hack squat","leg press","pressa","leg extension","leg curl","affondi","hip thrust","glute bridge","calf","polpacci","abductor","adductor","glute","glutei","femorali","quadricipiti","stacco rumeno","stacchi rumeni","stacchi","stacco"]},"bicipiti":{"w":6,"exact":["curl bilanciere","curl manubri","curl martello","hammer curl","curl cavo","curl panca scott","scott curl","spider curl","concentrato","curl concentrato","avambracci"],"terms":["bicipiti","curl","martello","hammer","scott","panca scott","avambracci"]},"tricipiti":{"w":6,"exact":["tricipiti cavo","pushdown","push down corda","pushdown corda","kick back","kickback","dip tricipiti","panca presa stretta","estensioni tricipiti"],"terms":["tricipiti","french press","french","push down","pushdown","kick back","kickback","dip tricipiti","dip per tricipiti","presa stretta"]},"addome":{"w":5,"exact":["crunch inverso","side plank","situp","alzate gambe","addominali","obliqui","hollow body","mountain climber"],"terms":["addome","addominali","crunch","plank","abs","core","sit up","situp","russian twist","russian","leg raise","ab wheel","obliqui"]},"cardio":{"w":5,"exact":["tapirulan","treadmill","bike","spin bike","crosstrainer","cross trainer","rowing","salto con la corda","corda","camminata","corsa","scale","cardio"],"terms":["cardio","corsa","tapis roulant","tapis","run","running","bike","cyclette","ellittica","vogatore","rowing","salto con la corda","corda","camminata","stairmaster","scale","hiit"]}};
const KIND_EXACT={},KIND_TERMS={};
function cleanKindStr(s){
 return String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ph/g,"f").replace(/k/g,"c").replace(/y/g,"i").replace(/w/g,"v").replace(/[^a-z0-9]+/g," ").trim();
}
(()=>{
 Object.keys(KIND_LEX).forEach((g)=>{
  const cfg=KIND_LEX[g];
  cfg.exact.forEach((exName)=>{
   const c=cleanKindStr(exName);
   if(c&&!KIND_EXACT[c])KIND_EXACT[c]=g;
  });
  KIND_TERMS[g]=cfg.terms.map((t)=>{
   const c=cleanKindStr(t);
   return {t:c,p:` ${c} `,len:c?c.split(" ").length:1};
  }).filter((x)=>!!x.t);
 });
})();
const KC={};function kind(name){const r=KC[name];return r||(KC[name]=kind0(name))}
function kind0(name){
 const raw=String(name||"").trim();
 if(!raw)return "altro";
 let cleaned=cleanKindStr(raw);
 if(!cleaned)return "altro";
 if(KIND_EXACT[cleaned])return KIND_EXACT[cleaned];
 if(typeof fix==="function"){
  const fx=fix(raw,true,true);
  if(fx&&fx.name){
   const fxClean=cleanKindStr(fx.name);
   if(KIND_EXACT[fxClean])return KIND_EXACT[fxClean];
   if(fxClean)cleaned=fxClean;
  }
 }
 let padded=` ${cleaned} `,bestGroup="altro",bestScore=0;
 Object.keys(KIND_LEX).forEach((g)=>{
  let baseW=KIND_LEX[g].w,score=0;
  KIND_TERMS[g].forEach((item)=>{
   if(padded.indexOf(item.p)!==-1){
    score+=baseW*item.len;
   }
  });
  if(score>bestScore){bestScore=score;bestGroup=g;}
 });
 return bestGroup;
}
function kindOf(e,n){return e.icon&&ICONS[e.icon]?e.icon:kind(n==null?e.name:n)}
function svgOf(k){return `<svg viewBox="0 0 48 48" ${P}>${ICONS[k]}</svg>`}
/* Icona del gruppo scelta nelle impostazioni (S.gi): un'icona di serie oppure un'emoji */
function iconSvg(k){const c=S&&S.gi&&S.gi[k];return c&&!ICONS[c]?`<span class="emo">${esc(c)}</span>`:svgOf(c||k)}

function wAt(e,i){const l=e.wl;return l?l[Math.min(i,l.length-1)]:e.w}
function nEx(e){return Math.min(12,Math.max(e.sets||1,repList(e).length,e.wl?e.wl.length:0))}
function hasSer(e){return !isC(e)&&(nEx(e)>1||repList(e).length>1||!!e.wl)}

function selOf(e){const s=UI.sel[e.id];return hasSer(e)&&s>=0&&s<nEx(e)?s:-1}
function seriesOf(e){const o=[],n=nEx(e);for(let i=0;i<n;i++)o.push({w:wAt(e,i),r:repAt(e,i)});return o}
function topW(e){return hasSer(e)?Math.max.apply(null,seriesOf(e).map((s)=>s.w)):e.w}

/* Funzione condivisa per modificare un campo (peso o ripetizioni) su una serie o su tutte */
function adjField(e,sel,getVal,setField,delta,minVal){
  let a=[],n=nEx(e),up=(x)=>Math.max(minVal,Math.round((x+delta)*100)/100);
  for(let i=0;i<n;i++)a.push(getVal(i));
  if(sel<0)a=a.map(up);else a[sel]=up(a[sel]);
  setField(a);
}

function adjW(e,sel,v,delta){
  const d=delta!=null?delta:v-wAt(e,Math.max(sel,0));
  adjField(e,sel,(i)=>wAt(e,i),(a)=>{
    e.w=a[0];if(a.some((x)=>x!==a[0]))e.wl=a;else delete e.wl;
  },d,0);
}

function adjReps(e,sel,delta,abs){
  const rawList=repList(e);
  const n=nEx(e),hit=(i)=>abs&&(sel<0||sel===i);
  adjField(e,sel,(i)=>{
    const raw=rawList[Math.min(i,rawList.length-1)];
    if(hit(i)||raw==="Max")return 0;
    const p=parseInt(raw,10);
    return isNaN(p)?(parseInt(e.reps,10)||1):p;
  },(a)=>{
    const out=[];
    for(let i=0;i<n;i++){
      const orig=rawList[Math.min(i,rawList.length-1)];
      if(orig==="Max"&&delta!==0&&!hit(i))out.push("Max");
      else out.push(Math.max(1,Math.round(a[i])));
    }
    e.reps=out[0];
    delete e.reps2;
    if(out.some((x)=>String(x)!==String(out[0])))e.rl=out;
    else delete e.rl;
  },delta,1);
}

function setW(e,v){adjW(e,-1,v,null)}
function setReps(e,sel,v){adjReps(e,sel,v,true)}
/* Orari: t = quando hai segnato l'esercizio, a = primo tocco sul timer di recupero */
const TT_MAX=18e5,SET_MS=45e3;
function stamp(e,ent,old){
  if(old&&old.d===ent.d){if(old.t){ent.t=old.t;if(old.a)ent.a=old.a}}
  else if(ent.d===today()){ent.t=Date.now();if(e.tt&&ent.t-e.tt<TT_MAX)ent.a=e.tt}
  return ent;
}
/* Inizio stimato: tempo dell'esercizio (serie + pause, o minuti di cardio) prima della registrazione */
function startOf(e,x){
  const n=x.s?x.s.length:nEx(e),i=x.t-(isC(e)?(x.m||cardioDoneMin(e))*6e4:n*SET_MS+(n-1)*(e.rest||0)*1000);
  return x.a?Math.min(i,x.a-SET_MS):i;
}
function syncToday(e){
  const l=e.h[e.h.length-1];if(!l||l.d!==today())return;
  if(hasSer(e)){
    const s=seriesOf(e);
    if(l.s&&l.s.length===s.length)l.s.forEach((x,i)=>{x.w=s[i].w;if(s[i].r!==undefined)x.r=s[i].r});
    else l.s=s;
    l.w=topW(e);
  }
  else if(!l.s){l.w=e.w;if(isC(e))l.m=cardioDoneMin(e);}
}
function cardioMinRange(e){
  const base=Math.max(1,parseInt(e.sets,10)||10);
  if(e.cm&&parseInt(e.cm.lo,10)>0){
    const lo=Math.max(1,parseInt(e.cm.lo,10));
    const hi=parseInt(e.cm.hi,10)>0?Math.max(lo,parseInt(e.cm.hi,10)):lo;
    return {lo:lo,hi:hi};
  }
  return {lo:base,hi:base};
}
function cardioMinTxt(e){
  const r=cardioMinRange(e);
  return r.lo===r.hi?(r.lo+" min"):(r.lo+"/"+r.hi+" min");
}
function cardioDoneMin(e){
  if(e.doneMin!==undefined&&e.doneMin!==null&&parseInt(e.doneMin,10)>0)return Math.max(1,parseInt(e.doneMin,10));
  const last=e.h&&e.h.length?e.h[e.h.length-1]:null;
  if(last&&last.m&&parseInt(last.m,10)>0)return Math.max(1,parseInt(last.m,10));
  return cardioMinRange(e).lo;
}
function repList(e){return e.rl&&e.rl.length>1?e.rl:e.reps2?[e.reps,e.reps2]:[e.reps]}
function repsTxt(e){return repList(e).join("/")}
function minMax(e){const v=repList(e).map((x)=>parseFloat(x)).filter((x)=>!isNaN(x));if(!v.length)return repsTxt(e);const lo=Math.min.apply(0,v),hi=Math.max.apply(0,v);return lo===hi?String(lo):lo+"/"+hi}
function rpOk(x){return x==="Max"||x>0}
function parseRp(v){v=String(v==null?"":v).trim();if(/^m/i.test(v))return "Max";const n=parseInt(v);return n>0?n:NaN}
function tgtVals(e){if(e.tg&&rpOk(e.tg.lo))return {lo:e.tg.lo,hi:rpOk(e.tg.hi)?e.tg.hi:e.tg.lo};let v=repList(e).map((x)=>parseFloat(x)).filter((x)=>!isNaN(x));if(!v.length)v=[e.reps||10];return {lo:Math.min.apply(0,v),hi:Math.max.apply(0,v)}}
function tgtTxt(e){if(e.tg&&rpOk(e.tg.lo)){let lo=e.tg.lo,hi=rpOk(e.tg.hi)?e.tg.hi:lo;if(typeof lo=="number"&&typeof hi=="number"&&hi<lo){const t=lo;lo=hi;hi=t}return e.sets+"x"+(lo===hi?lo:lo+"/"+hi)}return e.sets+"x"+minMax(e)}
function repAt(e,i){const l=repList(e);return l[Math.min(i,l.length-1)]}
function stepOf(e){return e.step||(isC(e)?0.5:2.5)}
/* Serie saltate oggi: dalla registrazione di oggi, oppure segnate prima di registrare */
function skippedOf(e){const l=e.h[e.h.length-1];return l&&l.d===today()&&l.s?l.s.map((s,i)=>s.n?i:-1).filter((i)=>i>=0):(e.sk&&e.sk.d===today()?e.sk.i:[])}
function maxW(s){const dn=s.filter((x)=>!x.n);return Math.max.apply(null,(dn.length?dn:s).map((x)=>x.w))}
function setsTxt(x){return x.s.map((s)=>(s.n?"✗ ":"")+fmt(s.w)+(s.r?`×${s.r}`:"")).join(" · ")}
function isC(e){return e.mode?e.mode==="cardio":kind(e.name)==="cardio"}
function renderTabs(){
  document.getElementById("tabs").innerHTML=S.days.map((d,i)=>`<button class="tab${i===S.cur?' on':''}" data-day="${i}">${esc(d.name)}</button>`).join("")+'<button class="tab" data-newday="1">+</button>';
}
function renderBar(){
  const d=day();
  document.getElementById("dayinfo").textContent=d.body||"";
  let done=0,all=0;
  d.ex.forEach((e)=>{all++;if(isDone(e))done++});
  document.getElementById("sub").textContent=(all?(`Oggi in ${d.name}: ${done} di ${all} fatti`):"Aggiungi i tuoi esercizi")+(S.start?` · Inizio ${showDate(S.start)}`:"");
  document.getElementById("barfill").style.width=(all?done/all*100:0)+"%";
}
function renderList(){
  const d=day();
  document.getElementById("list").innerHTML=d.ex.length?d.ex.map(cardHtml).join(""):'<div class="empty">Nessun esercizio in questo giorno.<br>Premi “+ Esercizio” per iniziare.</div>';
  syncAllCarousels();
  applyFilter();
}
function render(){banner();renderTabs();renderBar();renderList()}
function applyFilter(){
  let list=document.getElementById("list"),cards=list.querySelectorAll(".card[data-id]"),shown=0,f=UI.filter;
  [].forEach.call(cards,(card)=>{
    const root=findRoot(card.dataset.id),show=!!root&&(f==="all"||(f==="done")===isDone(root));
    card.hidden=!show;if(show)shown++;
  });
  let msg=list.querySelector(".filter-empty");
  if(!shown&&cards.length){
    if(!msg){msg=document.createElement("div");msg.className="filter-empty";list.appendChild(msg)}
    msg.textContent=f==="todo"?"Tutto fatto per oggi in questo giorno 💪":"Ancora nessun esercizio completato.";
    msg.hidden=false;
  }else if(msg)msg.hidden=true;
}
function setFilter(f){
  UI.filter=f;
  [].forEach.call(document.querySelectorAll("#filters [data-filter]"),(b)=>{b.setAttribute("aria-pressed",String(b.dataset.filter===f))});
}
document.getElementById("filters").addEventListener("click",(ev)=>{
  const b=ev.target.closest("[data-filter]");if(b){setFilter(b.dataset.filter);applyFilter()}
});

/* Costruisce il contenuto interno di una singola slide (esercizio principale o variante) */
function slideHtml(e,root,vIdx){
    const c=isC(e),u=c?"km/h":"kg",k=kindOf(e),hs=hasSer(e),sl=selOf(e);
    const last=e.h.length?e.h[e.h.length-1]:null,prev=e.h.length>1?e.h[e.h.length-2]:null;
    let info=c?"Nessuna velocità registrata ancora":"Nessun peso registrato ancora";
    if(last){
      info=`Ultimo: ${fmt(last.w)} ${u} · ${showDate(last.d)}`;
      if(prev){const df=Math.round((last.w-prev.w)*100)/100;if(df>0)info+=` <span class="up">▲ +${fmt(df)}</span>`;else if(df<0)info+=` <span class="down">▼ ${fmt(df)}</span>`;else info+=" ="}
    }
    const hist=UI.hist[e.id]?`<div class="hist">${chartBlock(e.h.slice(-12),c,UI.cm[e.id]||"w")}${e.h.length?e.h.map((x,i)=>({x:x,i:i})).reverse().slice(0,15).map((o)=>{const x=o.x;const ed=x.d===today();return `<div${ed?` data-act="hi" data-i="${o.i}"`:""}><span>${showDate(x.d)}${x.s?`<i class="meta" style="display:block;font-style:normal">${setsTxt(x)}</i>`:(x.m?`<i class="meta" style="display:block;font-style:normal">${x.m} min</i>`:'')}</span><b>${fmt(x.w)} ${u}${ed?" ✎":""}</b></div>`}).join("")+(e.h.some((x)=>x.d===today())?'<div class="meta">Tocca la riga di oggi per modificarla o eliminarla.</div>':''):'<div>Ancora nessun dato</div>'}</div>`:"";
    const fatto=last&&last.d===today();
    /* Serie saltate: X sul quadrato oggi, avviso nella nota la volta dopo */
    const sk=skippedOf(e),lk=!fatto&&last&&last.s?last.s.map((s,i)=>s.n?i:-1).filter((i)=>i>=0):[];
    const hn=e.note||UI.note[e.id];
    const warn=lk.length?`<div class="meta warn">⚠️ serie ${lk.map((i)=>i+1).join(", ")} ${lk.length>1?"saltate":"saltata"} l’ultima volta</div>`:"";
    const doneOther=!fatto?doneItemToday(root):null;
    const curW=hs&&sl>=0?wAt(e,sl):e.w;
    const curR=hs&&sl>=0?repAt(e,sl):e.reps;
    const curMin=cardioDoneMin(e),cTarget=cardioMinTxt(e);
    const repCtrl=c
      ?`<div class="ctrl-group"><button type="button" class="step" data-act="tminus" aria-label="Diminuisci minuti fatti">−</button><input class="rval" type="text" inputmode="numeric" value="${esc(curMin)}" data-act="t" aria-label="Minuti fatti"><span class="kg">min</span><button type="button" class="step" data-act="tplus" aria-label="Aumenta minuti fatti">+</button></div>`
      :`<div class="ctrl-group"><button type="button" class="step" data-act="rminus" aria-label="Diminuisci ripetizioni">−</button><input class="rval" type="text" inputmode="numeric" value="${esc(curR)}" data-act="r" aria-label="Ripetizioni"><span class="kg">rip</span><button type="button" class="step" data-act="rplus" aria-label="Aumenta ripetizioni">+</button></div>`;
    return `<div class="vslide" data-eid="${e.id}"><div class="head"><button class="ic" data-act="iconpick" style="--c:${COL[k]}" aria-label="Cambia foto">${photoUrl(e.img)?`<img src="${photoUrl(e.img)}" alt="">`:iconSvg(k)}<b><svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/></svg></b></button><div class="hb"><div class="name">${esc(e.name)}</div><div class="chips">${c&&!hs?`<span class="chip"><svg class="li" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/></svg> ${esc(cTarget)}</span>`:''}${c?'':`<span class="chip">${tgtTxt(e)}</span>`}${e.rest?`<button class="chip rest" data-act="rest"><svg class="li" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/></svg> Pausa ${fmtT(e.rest)}</button>`:''}</div></div><button class="more" data-act="edit" aria-label="Modifica">✎</button>${UI.ro&&vIdx===-1?'<div class="mvbox"><button class="more mv" data-act="mv" data-d="-1" aria-label="Sposta su">▲</button><button class="more mv" data-act="mv" data-d="1" aria-label="Sposta giù">▼</button></div>':''}</div>${doneOther?`<div class="meta" style="margin-top:8px;color:var(--ok);font-weight:700">✓ Oggi hai svolto la variante: ${esc(doneOther.name)}</div>`:''}${hs?`<div class="sps">${seriesOf(e).map((s,i)=>`<button class="sp${sl===i?' on':''}${sk.includes(i)?' skip':''}" data-act="selser" data-si="${i}"><small>Serie ${i+1}</small><span class="sv"><span><b>${s.r}</b><small>Rip</small></span><i>×</i><span><b>${fmt(s.w)}</b><small>${u}</small></span></span></button>`).join("")}</div>`:''}${hs||c?'':`<div class="last">${info}</div>`}${sugHtml(e)}${hs?`<div class="selrow"><button class="chip selall${sl<0?' on':''}" data-act="selser" data-si="-1">⇅ Tutte</button><span class="meta">Modifichi: <b>${sl<0?'tutte':`Serie ${sl+1}`}</b></span>${sl<0?'':`<button class="skipbtn${sk.includes(sl)?' on':''}" data-act="skipser" data-si="${sl}">✕ Non fatta</button>`}</div>`:''}<div class="ctrl-box"><div class="ctrl-stack"><div class="ctrl-group"><button type="button" class="step" data-act="minus" aria-label="Diminuisci ${u}">−</button><input class="w" type="number" inputmode="decimal" step="0.5" value="${curW}" data-act="w" aria-label="Peso in ${u}"><span class="kg">${u}</span><button type="button" class="step" data-act="plus" aria-label="Aumenta ${u}">+</button></div>${repCtrl}</div><button type="button" class="btn${fatto?' ok':''}" data-act="log">${fatto?(last.s?'✓ Serie':'✓ Fatto ✕'):'Registra'}</button></div><div class="nota">${warn}${hn?`<textarea data-act="note" rows="3" placeholder="Scrivi una nota (es. sedile al 4, presa stretta)">${esc(e.note||"")}</textarea>`:''}</div><div class="links">${hn?'':'<button class="link" data-act="addnote"><svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l4-1L19 8l-3-3L5 16z"/></svg> Aggiungi nota</button>'}<button class="link" data-act="hist">${UI.hist[e.id]?'Nascondi storico':(c?'Storico velocità':'Storico pesi')}</button></div>${hist}</div>`;
}

/* Card principale con carosello orizzontale per varianti + slide finale "Crea variante" */
function cardHtml(root){
    const items=allVariants(root),doneIt=doneItemToday(root);
    if(UI.vslide[root.id]===undefined&&doneIt){
      const dIdx=items.indexOf(doneIt);
      if(dIdx>0)UI.vslide[root.id]=dIdx;
    }
    let cur=UI.vslide[root.id]||0;
    if(cur>items.length)cur=0;
    const lbl=cur===0?(items.length>1?'Principale · scorri → per varianti':'Scorri → per creare una variante'):(cur<items.length?`Variante ${cur} di ${items.length-1}`:'Nuova variante');
    const dots=items.map((it,i)=>`<button type="button" class="vdot${cur===i?' on':''}" data-act="vgo" data-vi="${i}" aria-label="${esc(it.name)}"></button>`).join("")
      +'<button type="button" class="vdot add'+(cur===items.length?' on':'')+'" data-act="vgo" data-vi="'+items.length+'" aria-label="Aggiungi variante">+</button>';
    const addSlide=`<div class="vslide vadd"><div class="vadd-ic">⇄</div><div class="name">Attrezzo occupato?</div><div class="meta" style="max-width:280px">Crea una variante per <b>${esc(root.name)}</b>. Se la svolgi oggi, la card risulterà completata.</div><button type="button" class="btn" data-act="addvar">+ Crea variante</button><button type="button" class="btn sec mini" data-act="recvar">Recupera variante</button></div>`;
    return `<div class="card" data-id="${root.id}"><div class="vbar"><span class="vbar-lbl">${cur>0&&cur<items.length?'<span class="vbadge">Variante</span> ':''}${doneIt?'<span class="vbadge ok">✓ Fatto</span> ':''}<span class="vbar-txt">${lbl}</span></span><div class="vdots">${dots}</div></div><div class="vtrack">${items.map((it,i)=>slideHtml(it,root,i-1)).join("")}${addSlide}</div></div>`;
}

/* Aggiorna barra indicatrice del carosello durante lo scorrimento */
function updateVbar(card,idx){
  const root=findRoot(card.dataset.id);if(!root)return;
  const items=allVariants(root);
  UI.vslide[root.id]=idx;
  const lbl=idx===0?(items.length>1?'Principale · scorri → per varianti':'Scorri → per creare una variante'):(idx<items.length?`Variante ${idx} di ${items.length-1}`:'Nuova variante');
  const txt=card.querySelector(".vbar-txt");if(txt)txt.textContent=lbl;
  const lblBox=card.querySelector(".vbar-lbl"),doneIt=doneItemToday(root);
  if(lblBox){
    lblBox.innerHTML=(idx>0&&idx<items.length?'<span class="vbadge">Variante</span> ':'')+(doneIt?'<span class="vbadge ok">✓ Fatto</span> ':'')+'<span class="vbar-txt">'+lbl+'</span>';
  }
  [].forEach.call(card.querySelectorAll(".vdot"),(d,i)=>{d.classList.toggle("on",i===idx)});
}
function syncCarouselPos(card){
  const root=findRoot(card.dataset.id);if(!root)return;
  const tr=card.querySelector(".vtrack"),idx=UI.vslide[root.id]||0;
  if(tr&&tr.clientWidth>0)tr.scrollLeft=idx*tr.clientWidth;
}
function syncAllCarousels(){
  [].forEach.call(document.querySelectorAll("#list .card[data-id]"),syncCarouselPos);
}
window.addEventListener("resize",syncAllCarousels);

document.getElementById("list").addEventListener("scroll",(ev)=>{
  const tr=ev.target;if(!tr.classList||!tr.classList.contains("vtrack"))return;
  const card=tr.closest(".card");if(!card||!tr.clientWidth)return;
  const idx=Math.round(tr.scrollLeft/tr.clientWidth);
  updateVbar(card,idx);
},true);

function morph(a,b){
  if(a.nodeType!==b.nodeType||a.nodeName!==b.nodeName){a.replaceWith(b);return}
  if(a.nodeType!==1){if(a.nodeValue!==b.nodeValue)a.nodeValue=b.nodeValue;return}
  let i,x;
  for(i=a.attributes.length-1;i>=0;i--){x=a.attributes[i].name;if(!b.hasAttribute(x))a.removeAttribute(x)}
  for(i=0;i<b.attributes.length;i++){x=b.attributes[i];if(a.getAttribute(x.name)!==x.value)a.setAttribute(x.name,x.value)}
  if(a.nodeName==="INPUT"){if(a!==document.activeElement){const v=b.getAttribute("value");if(a.value!==v)a.value=v}return}
  if(a.nodeName==="TEXTAREA"){if(a!==document.activeElement&&a.value!==b.value)a.value=b.value;return}
  const ac=[].slice.call(a.childNodes),bc=[].slice.call(b.childNodes);
  bc.forEach((n,k)=>{if(k<ac.length)morph(ac[k],n);else a.appendChild(n)});
  for(i=bc.length;i<ac.length;i++)a.removeChild(ac[i]);
}
function patchCard(anyEx){
  const root=findRoot(anyEx.id)||anyEx;
  const old=document.querySelector(`#list .card[data-id="${root.id}"]`);
  if(!old){renderList();return}
  const t=document.createElement("template");t.innerHTML=cardHtml(root);
  morph(old,t.content.firstElementChild);
  syncCarouselPos(old);
}
function refresh(e){patchCard(e);renderBar();applyFilter()}

function toast(msg){
  let t=document.getElementById("toast");
  if(!t){t=document.createElement("div");t.id="toast";t.setAttribute("role","status");document.body.appendChild(t)}
  t.textContent=msg;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>{t.hidden=true},4000);
}
function checkRecord(e,en){
  const old=e.h.filter((x)=>x!==en&&x.d<en.d);
  if(old.length&&old.every((x)=>en.w>x.w))toast(recordMsg(e,en.w));
}
function suggerimento(e){
  const l=e.h[e.h.length-1];
  if(!l||isC(e)||l.d>=today()||e.sug===l.d||!(l.w>0)||topW(e)>l.w)return null;
  const s=l.s||[{w:l.w,r:e.reps}],hi=e.tg&&rpOk(e.tg.lo)?tgtVals(e).hi:null;
  if(hi==="Max"||s.length<(e.sets||1))return null;
  if(!s.every((x,i)=>!x.n&&x.r>=(hi||repAt(e,i))))return null;
  return {d:l.d,w:Math.round((topW(e)+stepOf(e))*100)/100};
}
function sugHtml(e){
  const g=opt("sug")&&suggerimento(e);if(!g)return "";
  return `<div class="sug"><svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8M15 7h6v6"/></svg><span>Prova <b>${fmt(g.w)} kg</b></span><button class="chip si" data-act="sugsi">Aumenta</button><button class="chip" data-act="sugno" aria-label="Non ora">✕</button></div>`;
}
function recordMsg(e,w){return `🏆 Nuovo record di ${isC(e)?"velocità":"peso"} in ${e.name}: ${fmt(w)}${isC(e)?" km/h":" kg"}`}
function liveUp(e,old){
  const w=topW(e);if(!(w>old))return;
  const prima=e.h.filter((x)=>x.d<today());if(!prima.length)return;
  if(w>Math.max.apply(null,prima.map((x)=>x.w)))toast(recordMsg(e,w));
  else if(isC(e)){const d=Math.round((w-prima[prima.length-1].w)*100)/100;if(d>0)toast(`▲ +${fmt(d)} km/h`)}
}

function slideTarget(b,card){
  const sl=b.closest(".vslide[data-eid]");
  if(sl)return findEx(sl.dataset.eid);
  return findRoot(card.dataset.id);
}

function bump(e,dir){const o=topW(e);adjW(e,selOf(e),null,dir*stepOf(e));syncToday(e);save();refresh(e);liveUp(e,o)}
function bumpReps(e,dir){adjReps(e,selOf(e),dir);syncToday(e);save();refresh(e)}
function bumpTime(e,dir){e.doneMin=Math.max(1,cardioDoneMin(e)+dir);syncToday(e);save();refresh(e)}
const ACT={
  vgo:(root,b,c)=>{
    const idx=+b.dataset.vi,tr=c.querySelector(".vtrack");
    UI.vslide[root.id]=idx;
    if(tr)tr.scrollTo({left:idx*tr.clientWidth,behavior:"smooth"});
    updateVbar(c,idx);
  },
  recvar:(root)=>recModal(root),
  addvar:(root)=>{
    exModal(null,root);
  },
  sugsi:(e)=>{const g=suggerimento(e);if(!g)return;e.sug=g.d;const o=topW(e);adjW(e,-1,null,stepOf(e));save();refresh(e);liveUp(e,o)},
  sugno:(e)=>{const g=suggerimento(e);if(!g)return;e.sug=g.d;save();refresh(e)},
  selser:(e,b)=>{UI.sel[e.id]=+b.dataset.si;refresh(e)},
  minus:(e)=>{bump(e,-1)},
  plus:(e)=>{bump(e,1)},
  rminus:(e)=>{bumpReps(e,-1)},
  rplus:(e)=>{bumpReps(e,1)},
  tminus:(e)=>{bumpTime(e,-1)},
  tplus:(e)=>{bumpTime(e,1)},
  log:(e,b,c)=>{
    const sl=b.closest(".vslide")||c;
    let v=parseFloat(String(sl.querySelector(".w").value).replace(",","."));if(isNaN(v))v=e.w;
    const t=today(),le=e.h.length?e.h[e.h.length-1]:null,was=!!(le&&le.d===t);
    if(was&&le.s){entryModal(e,e.h.length-1);return}
    if(hasSer(e)){const en={d:t,s:seriesOf(e)};skippedOf(e).forEach((i)=>{if(en.s[i])en.s[i].n=1});en.w=maxW(en.s);delete e.sk;stamp(e,en,was&&le);if(was)e.h[e.h.length-1]=en;else e.h.push(en);save();refresh(e)}
    else if(was&&le.w===v){e.h.pop();save();refresh(e);if(T&&T.name===e.name)stopTimer()}
    else{setW(e,v);const ent={d:t,w:v};if(isC(e))ent.m=cardioDoneMin(e);stamp(e,ent,was&&le);if(was)e.h[e.h.length-1]=ent;else e.h.push(ent);save();refresh(e)}
  },
  skipser:(e,b)=>{
    const i=+b.dataset.si,l=e.h[e.h.length-1];
    if(l&&l.d===today()&&l.s){if(l.s[i].n)delete l.s[i].n;else l.s[i].n=1;l.w=maxW(l.s)}
    else{const k=skippedOf(e);e.sk={d:today(),i:k.includes(i)?k.filter((x)=>x!==i):k.concat(i)}}
    save();refresh(e);
  },
  rest:(e)=>{if(!e.tt||Date.now()-e.tt>TT_MAX){e.tt=Date.now();save()}startTimer(e)},
  hist:(e)=>{UI.hist[e.id]=!UI.hist[e.id];refresh(e);scrollCharts()},
  chartmode:(e,b)=>{UI.cm[e.id]=b.dataset.cm;refresh(e);scrollCharts()},
  edit:(e)=>{
    const slot=findSlot(e.id);
    exModal(e,slot&&slot.vIdx>=0?slot.root:null);
  },
  addnote:(e,b,c)=>{
    const sl=b.closest(".vslide")||c;
    UI.note[e.id]=true;refresh(e);const ta=sl.querySelector("textarea");if(ta)ta.focus();
  },
  iconpick:(e)=>{iconModal(e)},
  hi:(e,b)=>{const x=e.h[+b.dataset.i];if(x&&x.d===today())entryModal(e,+b.dataset.i)},
  mv:(e,b,c)=>{
    const d=day(),dir=+b.dataset.d,i=d.ex.indexOf(e),j=i+dir;
    if(i<0||j<0||j>=d.ex.length)return;
    d.ex[i]=d.ex[j];d.ex[j]=e;save();
    const l=c.parentNode;
    if(dir<0)l.insertBefore(c,c.previousElementSibling);else l.insertBefore(c.nextElementSibling,c);
  }
};
document.getElementById("list").addEventListener("click",(ev)=>{
  const b=ev.target.closest("[data-act]");if(!b)return;
  const fn=ACT[b.dataset.act],c=b.closest(".card");if(!fn||!c)return;
  const target=(b.dataset.act==="vgo"||b.dataset.act==="addvar"||b.dataset.act==="recvar")?findRoot(c.dataset.id):slideTarget(b,c);
  if(target)fn(target,b,c);
});
/* Peso, ripetizioni e minuti scritti con la tastiera: live=true mentre scrivi, false quando chiudi il campo */
const wOld={};
function fieldApply(ev,live){
  const t=ev.target,a=t.dataset.act;if(a!=="w"&&a!=="r"&&a!=="t")return;
  const sl=t.closest(".vslide[data-eid]"),e=sl?findEx(sl.dataset.eid):findRoot(t.closest(".card").dataset.id);
  const v=parseFloat(String(t.value).replace(",","."));
  if(!e)return;
  if(a==="w"){
    if(isNaN(v))return;
    if(wOld[e.id]===undefined)wOld[e.id]=topW(e);
    adjW(e,selOf(e),v,null);syncToday(e);save();refresh(e);
    if(!live){const o=wOld[e.id];delete wOld[e.id];liveUp(e,o)}
    return;
  }
  if(v>=1){if(a==="r")setReps(e,selOf(e),Math.round(v));else e.doneMin=Math.round(v);syncToday(e);save()}
  if(!live||v>=1)refresh(e);
}
document.getElementById("list").addEventListener("input",(ev)=>{fieldApply(ev,true)});
document.getElementById("list").addEventListener("change",(ev)=>{fieldApply(ev,false)});
document.getElementById("tabs").addEventListener("click",(ev)=>{
  const b=ev.target.closest("button");if(!b)return;
  if(b.dataset.day!==undefined){S.cur=+b.dataset.day;dirty=true;clearTimeout(saveT);saveT=setTimeout(flush,300);render()}
  else if(b.dataset.newday){S.days.push({id:uid(),name:`Giorno ${S.days.length+1}`,ex:[]});S.cur=S.days.length-1;save();render();dayModal()}
});

/* Foto personale */
document.getElementById("file").addEventListener("change",(ev)=>{
  const f=ev.target.files&&ev.target.files[0];ev.target.value="";if(!f||!UI.photoFor)return;
  const id=UI.photoFor,r=new FileReader();
  r.onload=()=>{const im=new Image();im.onload=()=>{
    const c=document.createElement("canvas");c.width=c.height=140;const x=c.getContext("2d");
    const s=Math.min(im.width,im.height),sx=(im.width-s)/2,sy=(im.height-s)/2;
    x.drawImage(im,sx,sy,s,s,0,0,140,140);
    canvasPhoto(c,.8).then((ref)=>{const e=findEx(id);if(!e){dropPhoto(ref);return}const old=e.img;e.img=ref;save();refresh(e);dropPhoto(old)});
  };im.src=r.result};
  r.readAsDataURL(f);
});

/* Timer di recupero */
let T=null;
let AC=null,AU=null,permHint=false;
/* Suono di riserva: 3 bip generati in un file WAV, usato se Web Audio è bloccato da iOS */
function makeWav(){
  const sr=22050,n=Math.round(sr*.9),buf=new ArrayBuffer(44+n*2),v=new DataView(buf);
  const w=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i))};
  w(0,"RIFF");v.setUint32(4,36+n*2,true);w(8,"WAVEfmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,"data");v.setUint32(40,n*2,true);
  for(let i=0;i<n;i++){const t=i/sr,k=t%.3,a=k<.22?Math.exp(-k*14):0;v.setInt16(44+i*2,Math.sin(2*Math.PI*880*t)*a*.6*32767,true)}
  return URL.createObjectURL(new Blob([buf],{type:"audio/wav"}));
}
/* Va chiamata da un tocco dell'utente: "sblocca" l'audio e lo tiene pronto per il bip */
function unlockAudio(){
  try{if(navigator.audioSession)navigator.audioSession.type="transient"}catch(e){}
  try{
    const C=window.AudioContext||window.webkitAudioContext;
    if(C){
      if(!AC||AC.state==="closed")AC=new C();
      if(AC.state!=="running"){const r=AC.resume();if(r&&r.catch)r.catch(()=>{})}
      const o=AC.createOscillator(),g=AC.createGain();g.gain.value=0;o.connect(g);g.connect(AC.destination);o.start();o.stop(AC.currentTime+.01);
    }
  }catch(e){}
  try{
    if(!AU){AU=new Audio(makeWav());AU.preload="auto"}
    if(AU.paused){AU.muted=true;const p=AU.play();if(p&&p.then)p.then(()=>{AU.pause();AU.currentTime=0;AU.muted=false}).catch(()=>{AU.muted=false})}
  }catch(e){}
}
/* Durante una pausa, ogni tocco nell'app rimette in pronto l'audio (iOS lo sospende se arriva musica o si cambia app) */
["pointerdown","touchend","click"].forEach((n)=>{document.addEventListener(n,()=>{if(T&&!T.done)unlockAudio();else if(AC&&AC.state!=="running"){const r=AC.resume();if(r&&r.catch)r.catch(()=>{})}},{passive:true})});
async function beep(){
  try{if(navigator.vibrate)navigator.vibrate([200,100,200])}catch(e){}
  if(!opt("suono"))return;
  try{
    if(AC&&AC.state!=="running")await Promise.race([AC.resume(),new Promise((r)=>setTimeout(r,400))]);
    if(AC&&AC.state==="running"){
      [0,.3,.6].forEach((t)=>{
        const o=AC.createOscillator(),g=AC.createGain(),s=AC.currentTime+t;
        o.frequency.value=880;g.gain.setValueAtTime(.5,s);g.gain.exponentialRampToValueAtTime(.001,s+.22);
        o.connect(g);g.connect(AC.destination);o.start(s);o.stop(s+.23);
      });
      return;
    }
  }catch(e){}
  try{if(AU){AU.muted=false;AU.currentTime=0;await AU.play()}}catch(e){}
}
function notifica(name){
  try{
    if(!(window.Notification&&Notification.permission==="granted"&&navigator.serviceWorker))return;
    navigator.serviceWorker.ready.then(async(r)=>{
      /* tag diverso ogni volta: con lo stesso tag il sistema sostituisce la vecchia notifica in silenzio */
      try{(await r.getNotifications()).forEach((n)=>n.close())}catch(e){}
      await r.showNotification("Pausa finita",{body:`Via con la prossima serie: ${name}`,icon:"./icon-512.png",tag:"pausa-"+Date.now()});
    }).catch(()=>{});
  }catch(e){}
}
let WL=null;
function lockOn(){try{if(WL&&!WL.released)return;if(navigator.wakeLock)navigator.wakeLock.request("screen").then((l)=>{WL=l}).catch(()=>{})}catch(e){}}
function begin(end,total,name,fromUser){
  stopTimer();
  T={end:end,total:total,name:name,iv:null};
  LS.set("scheda-timer",{end:end,total:total,name:name});
  document.body.classList.add("timing");
  document.getElementById("tnm").textContent=`Pausa · ${name}`;
  if(fromUser){
    unlockAudio();
    try{
      if(window.Notification){
        if(Notification.permission==="default")Notification.requestPermission();
        else if(Notification.permission==="denied"&&!permHint){permHint=true;toast("Notifiche disattivate: riattivale da Impostazioni › Notifiche › La mia scheda")}
      }
    }catch(e){}
    lockOn();
  }
  tick();T.iv=setInterval(tick,250);
}
function startTimer(e){if(!e.rest)return;begin(Date.now()+e.rest*1000,e.rest,e.name,true)}
function restoreTimer(){
  const o=LS.get("scheda-timer",null);if(o&&o.end>Date.now())begin(o.end,o.total,o.name,false);else LS.del("scheda-timer");
}
function tick(){
  if(!T||T.done)return;
  const left=(T.end-Date.now())/1000,sec=Math.ceil(left);
  document.getElementById("tt").textContent=fmtT(sec);
  document.getElementById("tbar").style.width=Math.max(0,left/T.total*100)+"%";
  if(left<=0){
    document.getElementById("tt").textContent="Via!";clearInterval(T.iv);T.iv=null;T.done=true;
    LS.del("scheda-timer");
    beep();
    notifica(T.name);
    setTimeout(()=>{if(T&&!T.iv)stopTimer()},4000);
  }
}
function stopTimer(){
  if(T&&T.iv)clearInterval(T.iv);T=null;document.body.classList.remove("timing");
  LS.del("scheda-timer");
  try{if(WL){WL.release();WL=null}}catch(e){}
}
document.getElementById("tstop").onclick=stopTimer;

const modal=document.getElementById("modal"),sheet=document.getElementById("sheet");
function closeM(){modal.classList.remove("show","page");UI.mode=null}
/* Con una finestra aperta la pagina sotto resta ferma: si blocca in automatico ogni volta che "show" cambia */
let lockY=0;
new MutationObserver(()=>{
  const open=modal.classList.contains("show"),locked=document.body.classList.contains("modal-open");
  if(open&&!locked){lockY=window.scrollY;document.body.style.top=-lockY+"px";document.body.classList.add("modal-open")}
  else if(!open&&locked){document.body.classList.remove("modal-open");document.body.style.top="";window.scrollTo({top:lockY,behavior:"instant"})}
}).observe(modal,{attributes:true,attributeFilter:["class"]});
modal.addEventListener("click",(ev)=>{if(ev.target===modal)closeM()});
document.addEventListener("keydown",(ev)=>{if(ev.key==="Escape"&&modal.classList.contains("show"))closeM()});

/* Registrazione di un giorno */
function entryModal(e,idx){
  const c=isC(e),u=c?"km/h":"kg",old=idx>=0?e.h[idx]:null;
  const pre=!c&&old&&!old.s,rows=old&&old.s?old.s:c?[{w:old?old.w:e.w,r:""}]:Array.apply(null,Array(e.sets||3)).map((_,i)=>({w:old?old.w:wAt(e,i),r:repAt(e,i)}));
  function rowHtml(r,i){return `<div class="setrow"><span class="meta">${c?'Valore':`Serie ${i+1}`}</span><input data-sw type="number" inputmode="decimal" step="0.5" value="${r.w}" aria-label="${u}">${c?'':`<input data-sr type="number" inputmode="numeric" value="${r.r||""}" placeholder="rip" aria-label="Ripetizioni"><button type="button" class="chip${r.n?' si':''}" data-nf aria-label="Serie non fatta">✗</button>`}</div>`}
  sheet.innerHTML=`<b class="mt">Modifica registrazione · ${esc(e.name)}</b><label>Data<input type="date" id="en_d" value="${old?old.d:today()}" disabled></label><div class="meta">${c?'Velocità (km/h).':`Peso (kg) e ripetizioni di ogni serie. Nel grafico conta il peso più alto. ✗ = serie non fatta.${pre?` Qui vedi le serie e le ripetizioni della scheda (${e.sets||3} × ${repsTxt(e)}): correggi quelle che erano diverse.`:''}`}</div><div id="en_rows" style="display:grid;gap:8px">${rows.map(rowHtml).join("")}</div>${c?'':'<button class="chip" id="en_add" style="justify-self:start">+ Serie</button>'}<div class="meta" id="en_msg"></div><div class="row"><button class="btn sec fx" id="en_c">Annulla</button><button class="btn fx" id="en_ok">Salva</button></div>${old?'<button class="btn del" id="en_del">Elimina registrazione</button>':''}`;
  modal.classList.add("show");
  const ad=document.getElementById("en_add");
  if(ad)ad.onclick=()=>{
    const ws=sheet.querySelectorAll("[data-sw]"),rs=sheet.querySelectorAll("[data-sr]"),n=ws.length,lw=n?ws[n-1].value:e.w,lr=n&&rs[n-1]?rs[n-1].value:e.reps;
    document.getElementById("en_rows").insertAdjacentHTML("beforeend",rowHtml({w:lw,r:lr},n));
  };
  document.getElementById("en_rows").onclick=(ev)=>{const b=ev.target.closest("[data-nf]");if(b)b.classList.toggle("si")};
  document.getElementById("en_c").onclick=closeM;
  document.getElementById("en_ok").onclick=()=>{
    const ws=sheet.querySelectorAll("[data-sw]"),rs=sheet.querySelectorAll("[data-sr]"),nfs=sheet.querySelectorAll("[data-nf]"),out=[],msg=document.getElementById("en_msg");
    ws.forEach((wi,i)=>{const w=parseFloat(String(wi.value).replace(",",".")),r=rs[i]?parseInt(rs[i].value):NaN;if(isNaN(w))return;const o=isNaN(r)||r<1?{w:w}:{w:w,r:r};if(nfs[i]&&nfs[i].classList.contains("si"))o.n=1;out.push(o)});
    if(!out.length){msg.textContent="Scrivi almeno un valore.";return}
    const d=document.getElementById("en_d").value||today();
    if(e.h.some((x,i)=>x.d===d&&i!==idx)){msg.textContent="C’è già una registrazione in quella data: aprila dallo storico e modificala.";return}
    const ent={d:d,w:maxW(out)};
    if(!c&&(out.length>1||out[0].r||out[0].n))ent.s=out;
    if(c)ent.m=old&&old.m>0?old.m:cardioDoneMin(e);
    stamp(e,ent,old);
    if(old)e.h[idx]=ent;else e.h.push(ent);
    e.h.sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:0);
    if(e.h[e.h.length-1]===ent&&!hasSer(e))setW(e,ent.w);
    save();closeM();refresh(e);checkRecord(e,ent);
  };
  const dl=document.getElementById("en_del");
  if(dl)dl.onclick=()=>{
    if(dl.dataset.s!=="1"){dl.dataset.s="1";dl.textContent="Tocca ancora per eliminare";return}
    e.h.splice(idx,1);save();closeM();refresh(e);
  };
}

/* Recupera una variante già creata: la sposta (con storico, nota e foto) sull'esercizio attuale */
function moveVar(from,to,v){
  from.vars=from.vars.filter((x)=>x!==v);
  to.vars=(to.vars||[]).concat(v);
  UI.vslide[from.id]=0;
  UI.vslide[to.id]=to.vars.length;
}
function recModal(root){
  const g=kindOf(root),found=[];
  S.days.forEach((d)=>d.ex.forEach((r)=>{if(r!==root&&kindOf(r)===g)(r.vars||[]).forEach((v)=>found.push({d:d,r:r,v:v}))}));
  const rows=found.map((f,i)=>recRow(i,f.v.name,`${f.d.name} · ora in ${f.r.name}`)).join("");
  sheet.innerHTML=`<b class="mt">Recupera variante</b><div class="meta">Verrà spostata in <b>${esc(root.name)}</b> con il suo storico.</div>${rows||'<div class="meta">Nessuna variante in questo gruppo.</div>'}<button class="btn sec" id="rec_back">Chiudi</button>`;
  modal.classList.add("show");
  sheet.querySelectorAll("[data-i]").forEach((b)=>{b.onclick=()=>{const f=found[b.dataset.i];moveVar(f.r,root,f.v);save();closeM();render()}});
  document.getElementById("rec_back").onclick=closeM;
}
/* Modale creazione/modifica esercizio o variante */
function exModal(e,parentRoot){
  const isNew=!e,isVar=!!parentRoot;
  if(isNew){
    e=isVar?{
      name:"",
      sets:parentRoot.sets||3,
      reps:parentRoot.reps||10,
      rl:parentRoot.rl?parentRoot.rl.slice():undefined,
      tg:parentRoot.tg?Object.assign({},parentRoot.tg):undefined,
      w:0,
      rest:parentRoot.rest!=null?parentRoot.rest:90,
      note:"",
      img:"",
      mode:parentRoot.mode||null
    }:{name:"",sets:3,reps:10,w:0,rest:90,note:"",img:""};
  }
  UI.mode=e.mode||null;
  const title=isVar?(isNew?`Nuova variante di ${parentRoot.name}`:"Modifica variante"):(isNew?"Nuovo esercizio":"Modifica esercizio");
  const qs=[45,60,90,120,180].map((s)=>`<button class="chip" data-q="${s}">${fmtT(s)}</button>`).join("");
  sheet.innerHTML=`<b class="mt">${esc(title)}</b>${isVar?`<div class="meta">Collegata a <b>${esc(parentRoot.name)}</b>. Ha pesi e storico indipendenti.</div>`:''}<div class="pv"><div class="ic" id="pv" style="--c:${COL[kindOf(e)]}">${photoUrl(e.img)?`<img src="${photoUrl(e.img)}" alt="">`:iconSvg(kindOf(e))}</div><div class="meta">L’icona si sceglie da sola in base al nome. Toccala nella scheda per usare una tua foto.</div></div><div class="qs" id="f_type"><span class="meta" style="width:100%">Tipo di esercizio</span><button class="chip" data-tm="rep">Ripetizioni</button><button class="chip" data-tm="cardio">Velocità / tempo</button></div><label>Nome<input id="f_name" value="${esc(e.name)}" placeholder="${isVar?'Es. Panca piana con manubri':'Es. Lat machine'}" autocapitalize="sentences"></label><div class="meta" id="f_hint" style="margin-top:-6px"></div><div class="g2" id="g_top" style="grid-template-columns:1fr 1fr 1fr 1fr"><label id="l_sets_box"><span id="l_sets">Serie</span><input id="f_sets" type="number" inputmode="numeric" value="${isC(e)?e.sets:nEx(e)}"></label><label id="l_tg1"><span id="l_tg1_t">Rip. da</span><input id="f_tglo" type="text" inputmode="text" autocapitalize="words" placeholder="12 o Max" value="${isC(e)?cardioMinRange(e).lo:tgtVals(e).lo}"></label><label id="l_tg2"><span id="l_tg2_t">Rip. a</span><input id="f_tghi" type="text" inputmode="text" autocapitalize="words" placeholder="15 o Max" value="${isC(e)?cardioMinRange(e).hi:tgtVals(e).hi}"></label><label><span id="l_w">Peso (kg)</span><input id="f_w" type="number" inputmode="decimal" step="0.5" value="${e.w}"></label></div><label id="l_reps"><div class="rr" id="rr">${Array.apply(null,Array(isC(e)?1:nEx(e))).map((_,i)=>{const r=repAt(e,i);return `<div class="rp"><div class="un" data-u="rip"><input class="rb"${i?'':' id="f_reps"'} type="number" inputmode="numeric" value="${r}" aria-label="Ripetizioni"></div><div class="un" data-u="kg"><input class="wb" type="number" inputmode="decimal" step="0.5" value="${wAt(e,i)}" aria-label="Peso in kg"></div><button type="button" class="rm">Elimina</button></div>`}).join("")}<button type="button" class="chip" id="rr_add" aria-label="Aggiungi serie">+</button></div></label><label>Pausa tra le serie (secondi)<input id="f_rest" type="number" inputmode="numeric" value="${e.rest}"></label><div class="qs">${qs}</div><label><span>Passo dei pulsanti +/− (<span id="l_st">kg</span>)</span><input id="f_step" type="number" inputmode="decimal" step="0.25" value="${stepOf(e)}"></label><label>Nota<textarea id="f_note" rows="3" placeholder="Es. sedile al 4, presa stretta">${esc(e.note||"")}</textarea></label><div class="row"><button class="btn sec fx" id="m_cancel">Annulla</button><button class="btn fx" id="m_ok">Salva</button></div>${!isNew&&e.img?'<button class="btn sec" id="m_noimg">Rimuovi la mia foto</button>':""}${isNew?"":`<button class="btn del" id="m_del">${isVar?'Elimina variante':'Elimina esercizio'}</button>`}`;
  modal.classList.add("show");
  const nm=document.getElementById("f_name"),pv=document.getElementById("pv");
  let tb=document.getElementById("f_type"),stTouched=!!e.step;
  document.getElementById("f_step").oninput=()=>{stTouched=true};
  function upd(){
    const on=isCardio(nm.value),cur=UI.mode||(on?"cardio":"rep");
    document.getElementById("l_sets_box").style.display=on?"none":"";
    document.getElementById("l_tg1_t").textContent=on?"Minuti da":"Rip. da";
    document.getElementById("l_tg2_t").textContent=on?"Minuti a":"Rip. a";
    const loIn=document.getElementById("f_tglo"),hiIn=document.getElementById("f_tghi");
    if(on){
      loIn.setAttribute("type","number");loIn.setAttribute("inputmode","numeric");loIn.setAttribute("min","1");loIn.setAttribute("placeholder","20");
      hiIn.setAttribute("type","number");hiIn.setAttribute("inputmode","numeric");hiIn.setAttribute("min","1");hiIn.setAttribute("placeholder","30");
    }else{
      loIn.setAttribute("type","text");loIn.setAttribute("inputmode","text");loIn.removeAttribute("min");loIn.setAttribute("placeholder","12 o Max");
      hiIn.setAttribute("type","text");hiIn.setAttribute("inputmode","text");hiIn.removeAttribute("min");hiIn.setAttribute("placeholder","15 o Max");
    }
    document.getElementById("l_w").textContent=on?"Velocità (km/h)":"Peso (kg)";
    document.getElementById("l_reps").style.display=on?"none":"";document.getElementById("g_top").style.gridTemplateColumns=on?"1fr 1fr 1fr":"1fr 1fr 1fr 1fr";
    document.getElementById("l_st").textContent=on?"km/h":"kg";
    if(!stTouched)document.getElementById("f_step").value=on?0.5:2.5;
    tb.querySelectorAll("[data-tm]").forEach((b)=>{const s=cur===b.dataset.tm;b.style.background=s?"var(--ac)":"";b.style.color=s?"var(--acx)":""});
  }
  nm.oninput=()=>{if(!photoUrl(e.img)){const pk=kindOf(e,nm.value);pv.style.setProperty("--c",COL[pk]);pv.innerHTML=iconSvg(pk)}upd()};
  tb.querySelectorAll("[data-tm]").forEach((b)=>{b.onclick=()=>{UI.mode=b.dataset.tm;ico()}});
  let keep=false,fxT,ico=nm.oninput;
  function auto(done,complete){
    clearTimeout(fxT);if(keep||!nm.isConnected)return;
    const o=nm.value,r=fix(o,done,complete);if(!r.changed)return;
    nm.value=r.name+(/\s$/.test(o)?" ":"");ico();
    const h=document.getElementById("f_hint");h.innerHTML=`Corretto: ${esc(r.name)} <button type="button" class="link">Annulla</button>`;
    h.querySelector("button").onclick=()=>{keep=true;nm.value=o;h.textContent="";ico()};
  }
  nm.oninput=()=>{ico();clearTimeout(fxT);if(nm.selectionStart<nm.value.length)return;if(/\s$/.test(nm.value))auto(true);else fxT=setTimeout(auto,1200)};
  nm.onchange=()=>{auto(false,true)};
  sheet.querySelectorAll("[data-q]").forEach((b)=>{b.onclick=()=>{document.getElementById("f_rest").value=b.dataset.q}});
  upd();
  const rr=document.getElementById("rr"),fw=document.getElementById("f_w"),fs=document.getElementById("f_sets");
  function addPair(){
    const ps=rr.querySelectorAll(".rp");if(ps.length>=12)return null;
    const l=ps[ps.length-1],d=document.createElement("div");d.className="rp";
    d.innerHTML='<div class="un" data-u="rip"><input class="rb" type="number" inputmode="numeric" aria-label="Ripetizioni"></div><div class="un" data-u="kg"><input class="wb" type="number" inputmode="decimal" step="0.5" aria-label="Peso in kg"></div><button type="button" class="rm">Elimina</button>';
    d.querySelector(".rb").value=l.querySelector(".rb").value;d.querySelector(".wb").value=l.querySelector(".wb").value;
    rr.insertBefore(d,document.getElementById("rr_add"));return d;
  }
  function follow(first,els,old,nv){els.forEach((x)=>{if(x!==first&&String(x.value)===String(old))x.value=nv})}
  rr.addEventListener("focusin",(ev)=>{ev.target.dataset.pv=ev.target.value});
  fw.addEventListener("focusin",()=>{fw.dataset.pv=fw.value});
  rr.addEventListener("input",(ev)=>{
    const x=ev.target;
    if(x===rr.querySelector(".rb"))follow(x,rr.querySelectorAll(".rb"),x.dataset.pv,x.value);
    else if(x===rr.querySelector(".wb")){follow(x,rr.querySelectorAll(".wb"),x.dataset.pv,x.value);fw.value=x.value}
    x.dataset.pv=x.value;
  });
  fw.addEventListener("input",()=>{const f=rr.querySelector(".wb");follow(f,rr.querySelectorAll(".wb"),f.value,fw.value);f.value=fw.value;fw.dataset.pv=fw.value});
  rr.addEventListener("click",(ev)=>{
    const b=ev.target.closest(".rm");if(!b)return;
    const ps=rr.querySelectorAll(".rp");if(ps.length<=1)return;
    b.closest(".rp").remove();
    const f=rr.querySelector(".rb");rr.querySelectorAll(".rb").forEach((x)=>{x.removeAttribute("id")});f.id="f_reps";
    fw.value=rr.querySelector(".wb").value;
    if(!isCardio(nm.value))fs.value=rr.querySelectorAll(".rp").length;
  });
  fs.addEventListener("input",()=>{
    if(isCardio(nm.value))return;const n=parseInt(fs.value);if(!(n>=1&&n<=12))return;
    while(rr.querySelectorAll(".rp").length<n)addPair();
    let ps;while((ps=rr.querySelectorAll(".rp")).length>n)ps[ps.length-1].remove();
  });
  document.getElementById("rr_add").onclick=()=>{
    const d=addPair();if(!d)return;
    if(!isCardio(nm.value))fs.value=rr.querySelectorAll(".rp").length;
    const n=d.querySelector(".rb");n.focus();n.select();
  };
  document.getElementById("m_cancel").onclick=closeM;
  document.getElementById("m_ok").onclick=()=>{
    clearTimeout(fxT);const n=keep?nm.value.trim():fix(nm.value).name;if(!n){nm.focus();return}
    const o=isNew?(isVar?{id:uid(),h:[],img:""}:{id:uid(),h:[],img:"",vars:[]}):e;
    o.name=n;let pr=[].map.call(rr.querySelectorAll(".rp"),(q)=>({r:parseInt(q.querySelector(".rb").value),w:parseFloat(String(q.querySelector(".wb").value).replace(",","."))})).filter((x)=>x.r>0);
    if(!pr.length)pr=[{r:1,w:NaN}];o.reps=pr[0].r;delete o.reps2;
    const cd=isCardio(n);
    if(cd){
      const cLo=Math.max(1,parseInt(document.getElementById("f_tglo").value,10)||parseInt(document.getElementById("f_sets").value,10)||10);
      const cHiRaw=parseInt(document.getElementById("f_tghi").value,10);
      const cHi=cHiRaw>0?Math.max(cLo,cHiRaw):cLo;
      o.cm={lo:cLo,hi:cHi};
      o.reps=1;
      o.sets=cLo;
      if(!o.doneMin)o.doneMin=cLo;
      delete o.rl;delete o.tg;
    }else{
      delete o.cm;delete o.doneMin;
      o.sets=pr.length;
      if(pr.some((x)=>x.r!==pr[0].r))o.rl=pr.map((x)=>x.r);else delete o.rl;
      const tgl=parseRp(document.getElementById("f_tglo").value),tgh=parseRp(document.getElementById("f_tghi").value);if(rpOk(tgl))o.tg={lo:tgl,hi:rpOk(tgh)?tgh:tgl};else delete o.tg;
    }
    o.w=parseFloat(String(document.getElementById("f_w").value).replace(",","."))||0;
    o.rest=isNaN(parseInt(document.getElementById("f_rest").value))?90:Math.max(0,parseInt(document.getElementById("f_rest").value));o.note=document.getElementById("f_note").value.trim();
    let pw=o.w,wl=pr.map((x,i)=>{if(i&&!isNaN(x.w))pw=x.w;return pw});
    if(!cd&&pr.length>1&&wl.some((x)=>x!==wl[0]))o.wl=wl;else delete o.wl;
    delete o.moveAll;
    const st=parseFloat(String(document.getElementById("f_step").value).replace(",",".")),df=isCardio(n)?0.5:2.5;
    if(st>0&&st!==df)o.step=st;else delete o.step;
    if(UI.mode)o.mode=UI.mode;UI.mode=null;
    if(isNew){
      if(isVar){
        parentRoot.vars=parentRoot.vars||[];
        parentRoot.vars.push(o);
        UI.vslide[parentRoot.id]=parentRoot.vars.length;
      }else{
        day().ex.push(o);
      }
    }
    save();closeM();
    if(isNew&&!isVar){renderList();renderBar()}else refresh(isVar?parentRoot:o);
  };
  const ni=document.getElementById("m_noimg");
  if(ni)ni.onclick=()=>{clearImg(e);save();closeM();refresh(e)};
  const dl=document.getElementById("m_del");
  if(dl)dl.onclick=()=>{
    if(dl.dataset.s!=="1"){dl.dataset.s="1";dl.textContent="Tocca ancora per confermare";return}
    if(isVar){
      parentRoot.vars=(parentRoot.vars||[]).filter((x)=>x.id!==e.id);
      UI.vslide[parentRoot.id]=0;
      save();closeM();refresh(parentRoot);gcPhotos();
    }else{
      const d=day();d.ex=d.ex.filter((x)=>x.id!==e.id);save();closeM();renderList();renderBar();gcPhotos();
    }
  };
}
function dayModal(){
  const d=day();
  sheet.innerHTML=`<b class="mt">Modifica giorno</b><label>Nome<input id="d_name" value="${esc(d.name)}"></label><label>Parti del corpo allenate<input id="d_body" placeholder="Es. petto, tricipiti" value="${esc(d.body||"")}"></label><div class="row"><button class="btn sec fx" id="d_cancel">Annulla</button><button class="btn fx" id="d_ok">Salva</button></div>${S.days.length>1?'<button class="btn del" id="d_del">Elimina giorno</button>':""}`;
  modal.classList.add("show");
  document.getElementById("d_cancel").onclick=closeM;
  document.getElementById("d_ok").onclick=()=>{const n=document.getElementById("d_name").value.trim();if(n)d.name=n;d.body=document.getElementById("d_body").value.trim();save();closeM();renderTabs();renderBar()};
  const dl=document.getElementById("d_del");
  if(dl)dl.onclick=()=>{
    if(dl.dataset.s!=="1"){dl.dataset.s="1";dl.textContent="Tocca ancora per confermare";return}
    S.days.splice(S.cur,1);S.cur=0;save();closeM();render();gcPhotos();
  };
}
/* "+ Esercizio": mostra o nasconde i due tasti sopra */
const addMenu=document.getElementById("addmenu");
document.getElementById("add").onclick=()=>{addMenu.hidden=!addMenu.hidden};
document.getElementById("ad_new").onclick=()=>{addMenu.hidden=true;exModal(null,null)};
document.getElementById("ad_rec").onclick=()=>{addMenu.hidden=true;pickModal()};
document.addEventListener("pointerdown",(ev)=>{if(!ev.target.closest("#add,#addmenu"))addMenu.hidden=true});
document.getElementById("editDay").onclick=dayModal;

/* Correzione automatica dei nomi */
function nz(s){return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/ph/g,"f").replace(/k/g,"c").replace(/y/g,"i").replace(/w/g,"v").replace(/h/g,"").replace(/[^a-z0-9]/g,"")}
const DICT="petto:Panca piana|panka;petto:Panca inclinata;petto:Panca declinata;petto:Panca con manubri;petto:Croci ai cavi;petto:Croci con manubri;petto:Pectoral machine|pec deck|peck deck;petto:Chest press;petto:Push up|flessioni;petto:Dip alle parallele|dips;petto:Distensioni con manubri;schiena:Lat machine|lat;schiena:Trazioni alla sbarra|trazioni|pull up;schiena:Rematore con bilanciere;schiena:Rematore con manubrio;schiena:Pulley;schiena:Low row;schiena:Pulldown;schiena:Stacco da terra|stacchi;gambe:Stacco rumeno;schiena:Iperestensioni;spalle:Military press;spalle:Lento avanti;spalle:Alzate laterali;spalle:Alzate frontali;spalle:Shoulder press;spalle:Arnold press;spalle:Tirate al mento;spalle:Shrug;spalle:Face pull;gambe:Squat|squatt;gambe:Front squat;gambe:Leg press;gambe:Pressa;gambe:Leg extension;gambe:Leg curl;gambe:Affondi;gambe:Hip thrust;gambe:Calf in piedi;gambe:Calf seduto;gambe:Abductor machine;gambe:Adductor machine;gambe:Glute machine;bicipiti:Curl con bilanciere;bicipiti:Curl con manubri;bicipiti:Curl a martello;bicipiti:Curl ai cavi;bicipiti:Panca Scott;tricipiti:French press;tricipiti:Tricipiti ai cavi;tricipiti:Push down;tricipiti:Dip per tricipiti;addome:Crunch;addome:Plank;addome:Sit up;addome:Russian twist;addome:Leg raise;addome:Crunch ai cavi;addome:Ab wheel;cardio:Tapis roulant|tapirulan|treadmill;cardio:Cyclette|bike;cardio:Ellittica|crosstrainer;cardio:Vogatore|rowing;cardio:Corda per saltare|corda;cardio:Camminata inclinata;cardio:Stairmaster|scale;cardio:Hiit".split(";").map((s)=>{const q=s.split(":"),p=q[1].split("|");return {g:q[0],n:p[0],k:p.map(nz)}});DICT.forEach((d)=>{const c=cleanKindStr(d.n);if(!KIND_EXACT[c])KIND_EXACT[c]=d.g});
function lev(a,b){let p=[],i,j;for(j=0;j<=b.length;j++)p[j]=j;for(i=1;i<=a.length;i++){const c=[i];for(j=1;j<=b.length;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c}return p[b.length]}
const EXTRA="manubri bilanciere cavi cavo corda sbarra parallele inclinata declinata piana seduto sdraiato presa stretta larga inversa alternato multipower macchina crunch plank addominali obliqui tapis roulant cyclette ellittica vogatore camminata corsa tricipiti bicipiti con ai alla al da in su";
let VOC=null;function buildVoc(){const V={};DICT.map((d)=>d.n).concat(EXTRA).join(" ").split(" ").forEach((w)=>{V[nz(w)]=w.toLowerCase()});return V}
function fix(name,done,complete){
  const t=name.trim().replace(/\s+/g," ");if(!t)return {name:"",changed:false};
  let n=nz(t),out=null,V=VOC||(VOC=buildVoc());
  DICT.forEach((d)=>{if(d.k.indexOf(n)>=0)out=out||d.n});
  if(!out&&complete&&n.length>=5){const m=DICT.filter((d)=>d.k.some((k)=>k.indexOf(n)===0));if(m.length===1)out=m[0].n}
  if(!out){
    const w=t.split(" ");
    out=w.map((x,i)=>{
      const k=nz(x),last=i===w.length-1;
      if(V[k])return V[k];
      if(k.length<4||/\d/.test(x))return x;
      const pre=Object.keys(V).filter((v)=>v.indexOf(k)===0);
      if(last&&!done&&pre.length)return complete&&pre.length===1?V[pre[0]]:x;
      let best=[],min=k.length>=7?3:k.length>=5?2:1;
      for(let v in V){const l=lev(k,v);if(l<min){min=l;best=[v]}else if(l===min)best.push(v)}
      return best.length===1?V[best[0]]:x;
    }).join(" ");
  }
  out=out.charAt(0).toUpperCase()+out.slice(1);
  return {name:out,changed:out.toLowerCase()!==t.toLowerCase()};
}

/* Note, promemoria file, aspetto */
document.getElementById("list").addEventListener("input",(ev)=>{
  if(ev.target.dataset.act!=="note")return;
  const sl=ev.target.closest(".vslide[data-eid]"),e=sl?findEx(sl.dataset.eid):findRoot(ev.target.closest(".card").dataset.id);
  if(!e)return;
  e.note=ev.target.value;save();
});

function banner(){const b=document.getElementById("unsaved");if(b)b.hidden=!(S&&S.ts>DEV.lastFile)}
function opt(k){return !(S.opt&&S.opt[k]===false)}
function settingsModal(){
  function row(id,icon,col,t,extra,cls){return `<button class="sr${cls||''}" ${id}><span class="si-ic" style="background:${col}">${icon}</span><span class="sr-t">${t}</span>${extra||'<span class="chev">›</span>'}</button>`}
  function sw(k,icon,col,t){return row(`data-o="${k}" role="switch" aria-checked="${opt(k)}"`,icon,col,t,`<span class="tg${opt(k)?' on':''}"></span>`)}
  function grp(t,rows){return `<div class="st">${t}</div><div class="sg">${rows}</div>`}
  const top=sheet.scrollTop;
  sheet.innerHTML=`<div class="sh"><button class="link" id="s_ok">‹ Indietro</button><b>Impostazioni</b><span></span></div>${grp("Aspetto",row('id="s_th"','<svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 100 18c2 0 2-2 1-3s0-2 1-2h3c2 0 4-1 4-4 0-5-4-9-9-9z"/><path d="M7 11h.01M10 7h.01M15 7h.01"/></svg>',"#8b5cf6","Colori, tema e sfondo")+row('id="s_gi"','<svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/></svg>',"#0ea5e9","Icone delle parti del corpo"))}${grp("Allenamento",sw("suono",'<svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V10a6 6 0 0112 0v6l2 2H4zM10 21h4"/></svg>',"#f43f5e","Suono a fine pausa")+sw("sug",'<svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8M15 7h6v6"/></svg>',"#10b981","Suggerisci aumento peso"))}${grp("Musica",row('id="s_mu"','<svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18v-5a8 8 0 0116 0v5"/><path d="M4 14h3v6H4zM17 14h3v6h-3z"/></svg>',"#ec4899","Link della playlist"))}${grp("Dati",row('id="s_save"','<svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>',"#3b82f6","Salva su file")+row('id="s_load"','<svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>',"#f59e0b","Ripristina da file")+sw("tabella",'<svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM4 10h16M4 15h16M10 5v14"/></svg>',"#14b8a6","Tabella esercizi nel backup"))}${grp("",row('id="s_clear"','<svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14M9 6V4h6v2M7 6l1 14h8l1-14"/></svg>',"#e11d48",'Svuota scheda',' ',' danger'))}`;
  modal.classList.add("show","page");sheet.scrollTop=top;
  document.getElementById("s_th").onclick=themeModal;
  document.getElementById("s_gi").onclick=()=>{giModal()};
  document.getElementById("s_mu").onclick=musicModal;
  document.getElementById("s_ok").onclick=closeM;
  document.getElementById("s_save").onclick=exportBackup;
  document.getElementById("s_load").onclick=()=>{closeM();document.getElementById("bkpick").click()};
  sheet.querySelectorAll("[data-o]").forEach((b)=>{b.onclick=()=>{const k=b.dataset.o,v=!opt(k);S.opt=S.opt||{};S.opt[k]=v;save();renderList();settingsModal()}});
  const c=document.getElementById("s_clear");
  c.onclick=()=>{
    if(c.dataset.s!=="1"){c.dataset.s="1";c.querySelector(".sr-t").textContent="Tocca ancora: cancella TUTTI gli esercizi";return}
    S.days.forEach((d)=>{d.ex=[]});S.cur=0;UI.sel={};UI.vslide={};save();closeM();render();gcPhotos();
  };
}
/* Impostazioni: icona mostrata sulle card per ogni parte del corpo (icona di serie o emoji) */
function giModal(g){
  S.gi=S.gi||{};modal.classList.add("show","page");
  const head=(t,id)=>`<div class="sh"><button class="link" id="${id}">‹ Indietro</button><b>${t}</b><span></span></div>`;
  function set(v){
    if(v&&v!==g)S.gi[g]=v;else delete S.gi[g];
    S.days.forEach((d)=>{d.ex.forEach((root)=>{allVariants(root).forEach((e)=>{if(kindOf(e)===g)delete e.icon})})});
    save();renderList();
  }
  if(!g){
    sheet.innerHTML=`${head("Icone","g_b")}<div class="meta" style="padding:8px 4px">Scegli l’icona che compare sulle card di ogni parte del corpo.</div><div class="sg">${GRP.map((x)=>`<button class="sr" data-g="${x[0]}"><span class="si-ic gi" style="background:${COL[x[0]]}">${iconSvg(x[0])}</span><span class="sr-t">${x[1]}</span><span class="chev">›</span></button>`).join("")}</div>`;
    document.getElementById("g_b").onclick=settingsModal;
    sheet.querySelectorAll("[data-g]").forEach((b)=>{b.onclick=()=>{giModal(b.dataset.g)}});
    return;
  }
  const cur=S.gi[g]||g,emo=ICONS[cur]?"":cur;
  sheet.innerHTML=`${head(grpLabel(g),"g_b")}<div class="qs">${Object.keys(ICONS).map((k)=>`<button class="chip gp${k===cur?" si":""}" data-k="${k}" style="--c:${COL[g]}" aria-label="${k}">${svgOf(k)}</button>`).join("")}</div><label>Oppure scrivi un’emoji<input id="g_emo" maxlength="8" placeholder="Es. 💪" value="${esc(emo)}"></label><div class="row"><button class="btn sec fx" id="g_reset">Ripristina</button><button class="btn fx" id="g_ok">Salva</button></div>`;
  document.getElementById("g_b").onclick=()=>{giModal()};
  sheet.querySelectorAll("[data-k]").forEach((b)=>{b.onclick=()=>{set(b.dataset.k);giModal()}});
  document.getElementById("g_reset").onclick=()=>{set("");giModal()};
  document.getElementById("g_ok").onclick=()=>{set(document.getElementById("g_emo").value.trim());giModal()};
}
document.getElementById("settings").onclick=settingsModal;
document.getElementById("unsaved").onclick=exportBackup;

const TH_DEF={c1:"#ff5a1f",c2:"#ff2d72",mode:"auto",bg:"#f3f4f8"};
function theme(){S.theme=S.theme||{};for(let k in TH_DEF)if(S.theme[k]===undefined)S.theme[k]=TH_DEF[k];return S.theme}
function lum(hex){let h=hex.replace("#","");if(h.length===3)h=h.split("").map((c)=>c+c).join("");return (0.299*parseInt(h.substr(0,2),16)+0.587*parseInt(h.substr(2,2),16)+0.114*parseInt(h.substr(4,2),16))/255}
function applyTheme(){
  const t=theme(),r=document.documentElement;
  r.style.setProperty("--ac",t.c1);r.style.setProperty("--ac2",t.c2);
  const dk=(lum(t.c1)+lum(t.c2))/2>.6;r.style.setProperty("--acx",dk?"#14161c":"#fff");r.style.setProperty("--acp",dk?"#5c4300":"#fff3c4");
  r.style.removeProperty("--bg");
  if(t.mode==="light"||t.mode==="dark")r.setAttribute("data-theme",t.mode);
  else if(t.mode==="color"){r.style.setProperty("--bg",t.bg);r.setAttribute("data-theme",lum(t.bg)<0.5?"dark":"light")}
  else r.removeAttribute("data-theme");
}
function setT(p){S.theme=Object.assign(theme(),p);applyTheme();save()}
function themeModal(){
  modal.classList.remove("page");
  const t=theme(),pre=[["Fuoco","#ff5a1f","#ff2d72"],["Oceano","#0ea5e9","#6366f1"],["Foresta","#10b981","#0d9488"],["Viola","#a855f7","#ec4899"],["Rosso","#ef4444","#f97316"],["Grafite","#64748b","#1e293b"]];
  sheet.innerHTML=`<b class="mt">Aspetto</b><div class="meta">Colori dell’app</div><div class="sw">${pre.map((p,i)=>`<button class="swb" data-p="${i}" style="background:linear-gradient(135deg,${p[1]},${p[2]})" aria-label="${p[0]}"></button>`).join("")}</div><div class="g2 c2"><label>Colore 1<input type="color" id="t_c1" value="${t.c1}"></label><label>Colore 2<input type="color" id="t_c2" value="${t.c2}"></label></div><div class="meta">Sfondo</div><div class="qs"><button class="chip" data-m="auto">Automatico</button><button class="chip" data-m="light">Chiaro</button><button class="chip" data-m="dark">Scuro</button></div><label>Colore sfondo a scelta<input type="color" id="t_bg" value="${t.bg}"></label><div class="row"><button class="btn sec fx" id="t_reset">Ripristina</button><button class="btn fx" id="t_ok">Fine</button></div>`;
  modal.classList.add("show");
  sheet.querySelectorAll("[data-p]").forEach((b)=>{b.onclick=()=>{const p=pre[+b.dataset.p];setT({c1:p[1],c2:p[2]});document.getElementById("t_c1").value=p[1];document.getElementById("t_c2").value=p[2]}});
  function mk(){sheet.querySelectorAll("[data-m]").forEach((b)=>{b.classList.toggle("si",b.dataset.m===theme().mode)})}
  sheet.querySelectorAll("[data-m]").forEach((b)=>{b.onclick=()=>{setT({mode:b.dataset.m});mk()}});mk();
  ["t_c1","t_c2"].forEach((id)=>{const el=document.getElementById(id);el.oninput=()=>{S.theme=Object.assign(theme(),id==="t_c1"?{c1:el.value}:{c2:el.value});applyTheme()};el.onchange=save});
  const bg=document.getElementById("t_bg");bg.oninput=()=>{S.theme=Object.assign(theme(),{bg:bg.value,mode:"color"});applyTheme();mk()};bg.onchange=save;
  document.getElementById("t_reset").onclick=()=>{S.theme=null;applyTheme();save();themeModal()};
  document.getElementById("t_ok").onclick=settingsModal;
}

function openLink(u){try{const a=document.createElement("a");a.href=u;a.target="_blank";a.rel="noopener";document.body.appendChild(a);a.click();a.remove()}catch(e){}}
function musicModal(){
  modal.classList.remove("page");
  sheet.innerHTML=`<b class="mt">Playlist palestra</b><div class="meta">Incolla il link della tua playlist (Spotify, Apple Music, YouTube Music). Su Spotify: tocca i tre puntini, poi Condividi, poi Copia link. Il pulsante Musica aprirà quella playlist.</div><label>Link playlist<input id="mu_url" type="url" inputmode="url" value="${esc(S.music||"")}" placeholder="https://open.spotify.com/playlist/…"></label><div class="meta" id="mu_msg"></div><div class="row"><button class="btn sec fx" id="mu_c">Annulla</button><button class="btn fx" id="mu_ok">Salva</button></div>${S.music?'<button class="btn sec" id="mu_rm">Rimuovi playlist</button>':''}`;
  modal.classList.add("show");
  document.getElementById("mu_c").onclick=closeM;
  document.getElementById("mu_ok").onclick=()=>{
    const u=document.getElementById("mu_url").value.trim();
    if(!/^https?:\/\//i.test(u)){document.getElementById("mu_msg").textContent="Il link deve iniziare con https://";return}
    S.music=u;save();closeM();
  };
  const rm=document.getElementById("mu_rm");
  if(rm)rm.onclick=()=>{S.music="";save();closeM()};
}
document.getElementById("music").onclick=()=>{if(S.music)openLink(S.music);else musicModal()};

function bmsg(t){toast(t)}
/* Ripristino: il file porta struttura e storico, ma quello che è già registrato qui non si perde */
function mergeLocal(n){
  const t=today(),loc={},ids={};
  S.days.forEach((d)=>d.ex.forEach((r)=>allVariants(r).forEach((v)=>{loc[v.id]=v})));
  n.days.forEach((d)=>d.ex.forEach((r)=>allVariants(r).forEach((v)=>{
    const l=v.id&&loc[v.id];if(!l)return;
    ids[v.id]=1;
    const h=new Map((v.h||[]).map((x)=>[x.d,x])),vars=v.vars;
    (l.h||[]).forEach((x)=>h.set(x.d,x));
    if((l.h||[]).some((x)=>x.d===t))Object.assign(v,l,{vars:vars});
    v.h=Array.from(h.values()).sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:0);
  })));
  S.days.forEach((ld)=>{
    const nd=n.days.find((d)=>ld.id!=null&&d.id===ld.id)||n.days.find((d)=>d.name===ld.name);
    if(nd)ld.ex.forEach((r)=>{if(!ids[r.id]&&allVariants(r).some((v)=>(v.h||[]).some((x)=>x.d===t)))nd.ex.push(r)});
  });
}
document.getElementById("bkpick").onchange=(ev)=>{
  const f=ev.target.files&&ev.target.files[0];ev.target.value="";if(!f)return;
  const r=new FileReader();
  r.onload=()=>{
    let bad=()=>{bmsg("File non valido: scegli il file di backup (allenamento-gg-mm-aaaa.json).")},n;
    try{n=JSON.parse(r.result);if(!validBackup(n))throw 0}catch(e){bad();return}
    packPhotos(n).then(()=>{
      mergeLocal(n);const prev=S,mu=S.music;S=n;S.cur=0;if(!S.music&&mu)S.music=mu;try{normalize()}catch(e){S=prev;throw e}UI.sel={};UI.hist={};UI.note={};UI.vslide={};save();flush();setLastFile(S.ts);applyTheme();render();bmsg("Dati ripristinati dal file.");gcPhotos();
    }).catch(bad);
  };
  r.readAsText(f);
};

function dlFile(f){const u=URL.createObjectURL(f),a=document.createElement("a");a.href=u;a.download=f.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>{URL.revokeObjectURL(u)},4000)}
function grpLabel(k){const g=GRP.filter((x)=>x[0]===k)[0];return g?g[1]:"Altro"}
/* Tabella di tutti gli esercizi (file HTML da aprire al volo, con tema chiaro/scuro automatico) */
function tableHtml(){
  function line(e,sub){
    const c=isC(e),w=!c&&hasSer(e)?seriesOf(e).map((s)=>fmt(s.w)).join(" / "):fmt(e.w);
    return `<tr${sub?' class="v"':''}><td>${sub?"↳ ":""}${esc(e.name)}</td><td>${esc(grpLabel(kindOf(e)))}</td><td>${c?esc(cardioMinTxt(e)):`${nEx(e)}×${esc(repsTxt(e))}`}</td><td>${w} ${c?"km/h":"kg"}</td><td>${e.rest?fmtT(e.rest):"–"}</td><td>${esc(e.note||"")}</td></tr>`;
  }
  const body=S.days.filter((d)=>d.ex.length).map((d)=>`<tr class="d"><th colspan="6">${esc(d.name)}${d.body?` · ${esc(d.body)}`:""}</th></tr>`+d.ex.map((r)=>allVariants(r).map((e,i)=>line(e,i>0)).join("")).join("")).join("");
  return `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>La mia scheda · Esercizi</title><style>:root{color-scheme:light dark}body{font:15px -apple-system,system-ui,sans-serif;margin:12px}h1{font-size:20px;margin:0}p{opacity:.65;margin:4px 0 12px}.w{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:560px}th,td{padding:7px 8px;border-bottom:1px solid #8884;text-align:left;vertical-align:top}thead th{font-size:12px;opacity:.65}.d th{background:#ff5a1f;color:#fff}.v td{opacity:.75}</style></head><body><h1>La mia scheda</h1><p>Esercizi aggiornati al ${showDate(today())}</p><div class="w"><table><thead><tr><th>Esercizio</th><th>Gruppo</th><th>Serie×Rip</th><th>Peso</th><th>Pausa</th><th>Nota</th></tr></thead><tbody>${body}</tbody></table></div></body></html>`;
}
function exportBackup(){
  const d=new Date(),p2=(n)=>(n<10?"0":"")+n,st=`${p2(d.getDate())}-${p2(d.getMonth()+1)}-${d.getFullYear()}`;
  function done(m){setLastFile(S.ts||0);banner();bmsg(m)}
  backupJson().then((json)=>{
    const fs=[new File([json],`allenamento-${st}.json`,{type:"application/json"})];
    if(opt("tabella"))fs.push(new File([tableHtml()],`esercizi-${st}.html`,{type:"text/html"}));
    function dl(){try{fs.forEach((f,i)=>{if(i)setTimeout(()=>{dlFile(f)},i*600);else dlFile(f)});done("File scaricati: li trovi nei Download.")}catch(e){bmsg("Non sono riuscito a salvare il file.")}}
    if(navigator.share&&(!navigator.canShare||navigator.canShare({files:fs}))){navigator.share({files:fs}).then(()=>{done("Backup pronto.")},(er)=>{if(er&&er.name==="AbortError")bmsg("Salvataggio annullato.");else dl()})}
    else dl();
  }).catch(()=>{bmsg("Non sono riuscito a salvare il file.")});
}

function isCardio(n){return UI.mode?UI.mode==="cardio":kind(n)==="cardio"}
function schedaIniziale(){
  return {cur:0,days:[
    {id:uid(),name:"Giorno 1",ex:[]},
    {id:uid(),name:"Giorno 2",ex:[]},
    {id:uid(),name:"Giorno 3",ex:[]}
  ]};
}

document.getElementById("reorder").onclick=function(){UI.ro=!UI.ro;this.textContent=UI.ro?"Fine":"Riordina";setFilter(UI.ro?"all":"todo");renderList()};

const GRP=[["petto","Petto"],["schiena","Schiena"],["spalle","Spalle"],["gambe","Gambe"],["bicipiti","Bicipiti"],["tricipiti","Tricipiti"],["addome","Addome"],["cardio","Cardio"],["altro","Altro"]];
function recRow(i,name,sub){return `<button class="btn sec rec" data-i="${i}">${esc(name)}<span class="meta">${esc(sub)}</span></button>`}

const grpBtns=()=>GRP.map((x)=>`<button class="chip" data-k="${x[0]}">${x[1]}</button>`).join("");
/* Chip dei gruppi muscolari sotto la ricerca: g0=null nessuno scelto, ""=tutti. Restituisce {el,get} */
function groupChips(hq,on,g0){
  let g=g0;
  hq.insertAdjacentHTML("afterend",`<div class="gchips" style="display:grid;gap:8px"><button class="chip" data-k="">Tutti gli esercizi</button><div class="qs">${grpBtns()}</div></div>`);
  const el=sheet.querySelector(".gchips"),chips=el.querySelectorAll("[data-k]");
  const mark=()=>{chips.forEach((x)=>{x.classList.toggle("si",g!==null&&x.dataset.k===g)})};
  chips.forEach((c)=>{c.onclick=()=>{g=c.dataset.k;mark();on()}});
  mark();
  return {el:el,get:()=>g};
}
/* Pulsante "Filtra" con pannello: ordine A-Z / Z-A e gruppi muscolari (anche più di uno) */
function filterPanel(hq,on){
  let dir=1;const sel=[];
  hq.insertAdjacentHTML("afterend",`<div class="gfilter" style="display:grid;gap:8px"><button class="chip fbtn" id="fbtn">Filtra</button><div class="fpanel" id="fpanel" hidden><b class="meta">Ordina per</b><div class="qs"><button class="chip" data-s="1">A → Z</button><button class="chip" data-s="-1">Z → A</button></div><b class="meta">Gruppo muscolare</b><div class="qs">${grpBtns()}</div><button class="link" id="fclr">Azzera filtri</button></div></div>`);
  const el=sheet.querySelector(".gfilter"),btn=el.querySelector("#fbtn"),pan=el.querySelector("#fpanel");
  const sorts=el.querySelectorAll("[data-s]"),grps=el.querySelectorAll("[data-k]");
  const paint=()=>{
    sorts.forEach((x)=>{x.classList.toggle("si",+x.dataset.s===dir)});
    grps.forEach((x)=>{x.classList.toggle("si",sel.indexOf(x.dataset.k)>=0)});
    btn.textContent="Filtra"+(sel.length?` · ${sel.length}`:"");
  };
  btn.onclick=()=>{pan.hidden=!pan.hidden};
  sorts.forEach((x)=>{x.onclick=()=>{dir=+x.dataset.s;paint();on()}});
  grps.forEach((x)=>{x.onclick=()=>{const i=sel.indexOf(x.dataset.k);if(i<0)sel.push(x.dataset.k);else sel.splice(i,1);paint();on()}});
  el.querySelector("#fclr").onclick=()=>{sel.length=0;dir=1;paint();on()};
  paint();
  return {el:el,groups:()=>sel,dir:()=>dir};
}
function pickModal(){
  const found=[];
  S.days.forEach((d)=>{if(d!==day())d.ex.forEach((r)=>allVariants(r).forEach((v)=>found.push({d:d,r:r,v:v,g:kindOf(v)})))});
  const [hq,hr]=searchPage("Recupera esercizio");
  const gc=groupChips(hq,()=>{list()},null);
  function list(){
    const g=gc.get(),q=nz(hq.value);
    if(g===null&&!q){hr.innerHTML='<div class="meta">Scegli la parte del corpo o cerca per nome.</div>';return}
    const rows=found.map((f,i)=>(!g||f.g===g)&&nz(f.v.name).includes(q)?recRow(i,f.v.name,f.r===f.v?f.d.name:`${f.d.name} · variante di ${f.r.name}`):"").join("");
    hr.innerHTML=rows?`<div style="display:grid;gap:8px">${rows}</div>`:'<div class="meta">Nessun esercizio trovato negli altri giorni.</div>';
    hr.querySelectorAll("[data-i]").forEach((b)=>{b.onclick=()=>{takeModal(found[b.dataset.i])}});
  }
  hq.oninput=list;list();
}
function takeModal(f){
  modal.classList.remove("page");
  sheet.innerHTML=`<b class="mt">${esc(f.v.name)}</b><div class="meta">Si trova in <b>${esc(f.d.name)}</b>. Vuoi rimuoverlo da lì o crearne una copia?</div><button class="btn" id="tk_mv">Rimuovi da ${esc(f.d.name)} e sposta qui</button><button class="btn sec" id="tk_cp">Crea una copia</button><button class="btn sec" id="tk_back">Indietro</button>`;
  document.getElementById("tk_mv").onclick=()=>{takeEx(f,false)};
  document.getElementById("tk_cp").onclick=()=>{takeEx(f,true)};
  document.getElementById("tk_back").onclick=pickModal;
}
/* Spostando si porta dietro lo storico; la copia parte con gli stessi valori ma senza storico */
function takeEx(f,copy){
  let e=f.v;
  if(copy){
    e=JSON.parse(JSON.stringify(e));
    allVariants(e).forEach((v)=>{v.id=uid();v.h=[];delete v.sug;delete v.tt});
  }else if(f.r===e)f.d.ex=f.d.ex.filter((x)=>x!==e);
  else{f.r.vars=f.r.vars.filter((x)=>x!==e);UI.vslide[f.r.id]=0}
  normEx(e);day().ex.push(e);save();closeM();render();toast(`${e.name} aggiunto a ${day().name}`);
}
function iconModal(e){
  sheet.innerHTML=`<b class="mt">Icona di ${esc(e.name)}</b><div class="meta">Scegli il gruppo: icona e colore cambiano subito.</div><div class="qs" id="ipk"></div><button class="btn sec" id="ip_photo">Usa una mia foto</button>${(e.img||e.icon)?'<button class="btn sec" id="ip_clear">Torna all’automatica</button>':''}<button class="btn sec" id="ip_c">Chiudi</button>`;
  const box=document.getElementById("ipk");
  GRP.forEach((g)=>{const x=document.createElement("button");x.className="chip";x.textContent=g[1];
    x.onclick=()=>{e.icon=g[0];clearImg(e);save();closeM();refresh(e)};box.appendChild(x)});
  modal.classList.add("show");
  document.getElementById("ip_photo").onclick=()=>{UI.photoFor=e.id;closeM();document.getElementById("file").click()};
  document.getElementById("ip_c").onclick=closeM;
  const cl=document.getElementById("ip_clear");
  if(cl)cl.onclick=()=>{delete e.icon;clearImg(e);save();closeM();refresh(e)};
}

function startModal(){
  sheet.innerHTML='<b class="mt">Data di inizio scheda</b><label>Data<input type="date" id="st_d"></label><div class="row"><button class="btn sec fx" id="st_c">Annulla</button><button class="btn fx" id="st_ok">Salva</button></div>';
  document.getElementById("st_d").value=S.start||"";
  modal.classList.add("show");
  document.getElementById("st_c").onclick=closeM;
  document.getElementById("st_ok").onclick=()=>{S.start=document.getElementById("st_d").value;save();closeM();renderBar()};
}
var h1=document.querySelector("header h1");h1.style.cursor="pointer";h1.onclick=startModal;
var sb0=document.getElementById("sub");sb0.style.cursor="pointer";sb0.onclick=startModal;

/* Storico completo: include sia gli esercizi principali sia le varianti effettivamente svolte */
function allHistory(q,grp){
  const k=(s)=>String(s).toLowerCase().trim(),qq=k(q||""),groups={};
  S.days.forEach((d)=>{d.ex.forEach((root)=>{
    allVariants(root).forEach((e)=>{
      if(!e.h.length)return;
      if(qq&&k(e.name).indexOf(qq)<0)return;
      if(grp&&grp.length&&grp.indexOf(kindOf(e))<0)return;
      const key=k(e.name);
      const g=groups[key]||(groups[key]={name:e.name,rows:[],cardio:(e.mode?e.mode==="cardio":kind(e.name)==="cardio")});
      e.h.forEach((x)=>{g.rows.push({d:x.d,w:x.w,s:x.s,r:x.r,m:x.m,day:d.name})});
    });
  })});
  return Object.keys(groups).map((key)=>{const g=groups[key];g.rows.sort((a,b)=>a.d<b.d?1:a.d>b.d?-1:0);return g});
}

function andamentoModal(){
  sheet.innerHTML=`<b class="mt">Andamento</b><button class="btn sec" id="an_s" style="text-align:left"><svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg> Storico pesi</button><button class="btn sec" id="an_c" style="text-align:left"><svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4"/></svg> Calendario presenze</button><button class="btn sec" id="an_p" style="text-align:left"><svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM8 10a5 5 0 018 0M12 12l2-3"/></svg> Peso corporeo</button>`;
  modal.classList.add("show");
  document.getElementById("an_s").onclick=histModal;
  document.getElementById("an_c").onclick=calModal;
  document.getElementById("an_p").onclick=bodyModal;
}
document.getElementById("andamento").onclick=andamentoModal;

/* Grafico per giorno: peso/velocità (w), ripetizioni (r, somma delle serie fatte) o tempo (m, cardio) */
function repsOf(x){
  if(!x.s)return x.r;
  const r=x.s.filter((s)=>!s.n&&s.r).map((s)=>s.r);
  return r.length?r.reduce((a,b)=>a+b,0):null;
}
function chartRows(rows,mode){
  return rows.map((x)=>({d:x.d,w:mode==="r"?repsOf(x):mode==="m"?x.m:x.w})).filter((p)=>p.w!=null&&!isNaN(p.w));
}
function cmToggle(c,mode,act){
  return `<span class="qs">${[["w",c?"Velocità":"Peso"],[c?"m":"r",c?"Tempo":"Ripetizioni"]].map((x)=>`<button class="chip cm${mode===x[0]?" si":""}" ${act?'data-act="chartmode" ':""}data-cm="${x[0]}">${x[1]}</button>`).join("")}</span>`;
}
function chartBlock(rows,c,mode){
  if(rows.length<2)return "";
  const svg=lineChart(chartRows(rows,mode));
  return cmToggle(c,mode,true)+(svg||'<div class="meta" style="margin-top:8px">Dati insufficienti per questo grafico.</div>');
}
function lineChart(rows){
  const seen={},P=[];
  rows.forEach((r)=>{const k=r.d+"|"+r.w;if(!seen[k]){seen[k]=1;P.push(r)}});
  P.sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:0);
  if(P.length<2)return "";
  const cols=[],ci={};
  P.forEach((p)=>{if(ci[p.d]===undefined){ci[p.d]=cols.length;cols.push(p.d)}});
  const vals=P.map((p)=>p.w),mn=Math.min(...vals),mx=Math.max(...vals),rg=mx-mn;
  const W=Math.max(320,cols.length*46+60),H=210,L=44,R=18,T=26,B=30,pw=W-L-R,ph=H-T-B;
  const X=(d)=>cols.length>1?L+ci[d]*pw/(cols.length-1):L+pw/2;
  const Y=(w)=>rg?T+(1-(w-mn)/rg)*ph:T+ph/2;
  const tx='font-size:9px;fill:var(--tx);paint-order:stroke;stroke:var(--card);stroke-width:3px';
  let s=`<svg viewBox="0 0 ${W} ${H}" style="display:block;width:${W>320?W+'px':'100%'}">`;
  (rg?[mx,mn]:[mn]).forEach((v)=>{const y=Y(v).toFixed(1);s+=`<line x1="${L}" x2="${W-R}" y1="${y}" y2="${y}" stroke="var(--bd)" stroke-dasharray="3 3"/><text x="${L-6}" y="${+y+3}" text-anchor="end" style="font-size:9px;fill:var(--mut)">${fmt(v)}</text>`});
  s+=`<polyline points="${P.map((p)=>X(p.d).toFixed(1)+","+Y(p.w).toFixed(1)).join(" ")}" fill="none" stroke="var(--ac)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const cnt={};
  P.slice().sort((a,b)=>b.w-a.w).forEach((p)=>{
    const n=cnt[p.d]=(cnt[p.d]||0)+1,x=X(p.d).toFixed(1),y=Y(p.w);
    s+=`<circle cx="${x}" cy="${y.toFixed(1)}" r="3.5" fill="var(--ac)" stroke="var(--card)" stroke-width="1.5"/><text x="${x}" y="${(n===1?y-7:y+14).toFixed(1)}" text-anchor="middle" style="${tx}">${fmt(p.w)}</text>`;
  });
  cols.forEach((d)=>{s+=`<text x="${X(d).toFixed(1)}" y="${H-10}" text-anchor="middle" style="font-size:9px;fill:var(--mut)">${d.slice(8)}/${d.slice(5,7)}</text>`});
  return `<div class="cw" style="overflow-x:auto;margin-top:8px;min-width:0;max-width:100%">${s}</svg></div>`;
}
function scrollCharts(){Array.prototype.forEach.call(document.querySelectorAll(".cw"),(c)=>{c.scrollLeft=c.scrollWidth})}
/* Pagina intera con titolo, chiusura e ricerca: restituisce [campo, risultati] */
function searchPage(title){
  sheet.innerHTML='<div style="position:sticky;top:0;z-index:2;background:var(--bg);display:grid;gap:8px"><div class="hdr"><b>'+title+'</b><button class="xclose" id="hx" aria-label="Chiudi"><svg class="li" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div><input id="hq" type="search" placeholder="Cerca esercizio"></div><div id="hres"></div>';
  modal.classList.add("show","page");document.getElementById("hx").onclick=closeM;
  return [document.getElementById("hq"),document.getElementById("hres")];
}
function histModal(){
  const [hq,hr]=searchPage("Storico pesi");
  const fl=filterPanel(hq,()=>{list()});
  function list(){
    const gs=allHistory(hq.value,fl.groups()).sort((a,b)=>fl.dir()*a.name.localeCompare(b.name,"it"));
    if(!gs.length){hr.innerHTML='<div class="meta" style="padding:10px 0">Nessun esercizio con registrazioni.</div>';return}
    hr.innerHTML=gs.map((g,i)=>`<button class="card" data-g="${i}" style="display:flex;justify-content:space-between;align-items:center;width:100%;margin-top:8px;padding:12px;text-align:left;font:inherit;color:var(--tx)"><b>${esc(g.name)}</b><span class="meta">${g.rows.length} registrazioni</span></button>`).join("");
    hr.querySelectorAll("[data-g]").forEach((b)=>{b.onclick=()=>{detail(gs[+b.dataset.g])}});
  }
  function detail(g){
    hq.style.display=fl.el.style.display="none";
    const u=g.cardio?" km/h":" kg",asc=g.rows.slice().reverse();
    let mode="w";
    hr.innerHTML=`<button class="link" id="hback">‹ Tutti gli esercizi</button><div class="name" style="font-size:18px;margin-top:6px">${esc(g.name)}</div><div id="hchart"></div><div class="hist" style="border-top:0">${g.rows.map((r)=>`<div><span>${showDate(r.d)} · ${esc(r.day)}</span><b>${fmt(r.w)}${u}</b></div>`).join("")}</div>`;
    const box=document.getElementById("hchart");
    function paint(){
      const pts=chartRows(asc,mode),svg=lineChart(pts),un=mode==="r"?" rip":mode==="m"?" min":u,vals=pts.map((p)=>p.w);
      box.innerHTML=cmToggle(g.cardio,mode)+(svg?svg+'<div class="meta">Min '+fmt(Math.min(...vals))+un+' · Max '+fmt(Math.max(...vals))+un+'</div>':'<div class="meta" style="margin-top:8px">Serve almeno una seconda registrazione per il grafico.</div>');
      box.querySelectorAll("[data-cm]").forEach((b)=>{b.onclick=()=>{mode=b.dataset.cm;paint()}});
      scrollCharts();
    }
    paint();
    document.getElementById("hback").onclick=()=>{hq.style.display=fl.el.style.display="";list()};
  }
  hq.oninput=list;list();
}

/* Calendario delle presenze (conta anche le varianti) */
const CAL={y:0,m:0};
function pad2(n){return String(n).padStart(2,"0")}
function dkey(dt){return dt.getFullYear()+"-"+pad2(dt.getMonth()+1)+"-"+pad2(dt.getDate())}
/* Per ogni data: true, oppure [inizio,fine] se ci sono gli orari */
function workoutSet(){const s={};S.days.forEach((d)=>{d.ex.forEach((e)=>{allVariants(e).forEach((v)=>{v.h.forEach((x)=>{
  if(!x.t){if(!s[x.d])s[x.d]=true;return}
  const r=s[x.d],i=startOf(v,x);
  s[x.d]=Array.isArray(r)?[Math.min(r[0],i),Math.max(r[1],x.t)]:[i,x.t];
})})})});return s}
function hhmm(ms){const d=new Date(ms);return pad2(d.getHours())+":"+pad2(d.getMinutes())}
function weekCount(set,mon){let n=0;for(let i=0;i<7;i++){const x=new Date(mon.getFullYear(),mon.getMonth(),mon.getDate()+i);if(set[dkey(x)])n++}return n}
function mondayOf(dt){const x=new Date(dt.getFullYear(),dt.getMonth(),dt.getDate());x.setDate(x.getDate()-((x.getDay()+6)%7));return x}
function calModal(){
  const now=new Date();
  if(!CAL.y){CAL.y=now.getFullYear();CAL.m=now.getMonth()}
  sheet.innerHTML=`<b class="mt">Calendario presenze</b><div class="row jb"><button class="chip" id="cp">‹</button><b id="cm"></b><button class="chip" id="cn">›</button></div><div class="cgrid cwk"><span>Lun</span><span>Mar</span><span>Mer</span><span>Gio</span><span>Ven</span><span>Sab</span><span>Dom</span></div><div id="cg" class="cgrid"></div><div id="cs" class="meta"></div>`;
  modal.classList.add("show");
  const mesi=["gennaio","febbraio","marzo","aprile","maggio","giugno","luglio","agosto","settembre","ottobre","novembre","dicembre"];
  function go(delta){const d=new Date(CAL.y,CAL.m+delta,1);CAL.y=d.getFullYear();CAL.m=d.getMonth();paint()}
  function paint(){
    const set=workoutSet(),first=new Date(CAL.y,CAL.m,1),off=(first.getDay()+6)%7,n=new Date(CAL.y,CAL.m+1,0).getDate();
    document.getElementById("cm").textContent=mesi[CAL.m]+" "+CAL.y;
    let g=document.getElementById("cg"),h="";
    for(let i=0;i<off;i++)h+="<span></span>";
    for(let day=1;day<=n;day++){
      const k=CAL.y+"-"+pad2(CAL.m+1)+"-"+pad2(day),on=set[k],isToday=k===dkey(now),ore=Array.isArray(on)?`<small>${hhmm(on[0])}<br>${hhmm(on[1])}</small>`:"";
      h+=`<div class="cd${on?' on':''}${isToday?' today':''}">${day}${ore}</div>`;
    }
    g.innerHTML=h;
    let mon=mondayOf(now),wk=weekCount(set,mon),mc=0;
    for(let j=1;j<=n;j++){if(set[CAL.y+"-"+pad2(CAL.m+1)+"-"+pad2(j)])mc++}
    let st=0,w=mon;if(!weekCount(set,w)>0)w=new Date(w.getFullYear(),w.getMonth(),w.getDate()-7);
    while(weekCount(set,w)>0){st++;w=new Date(w.getFullYear(),w.getMonth(),w.getDate()-7)}
    document.getElementById("cs").innerHTML=`Questa settimana: <b>${wk}</b> allenamenti<br>${mesi[CAL.m]}: <b>${mc}</b> allenamenti<br>Settimane consecutive attive: <b>${st}</b>`;
  }
  document.getElementById("cp").onclick=()=>{go(-1)};
  document.getElementById("cn").onclick=()=>{go(1)};
  paint();
}

/* Peso corporeo */
/* Esiste già un peso in quel giorno: aggiornarlo oppure aggiungerne uno nuovo */
function bodyConfirm(old,r){
  sheet.innerHTML=`<b class="mt">Peso già inserito</b><div class="meta">Per il ${showDate(old.d)} hai già segnato <b>${fmt(old.w)} kg</b>${old.t?` alle ${old.t}`:""}. Vuoi aggiornarlo a ${fmt(r.w)} kg oppure inserire un nuovo peso?</div><button class="btn" id="bc_up">Aggiorna il peso già inserito</button><button class="btn sec" id="bc_new">Aggiungi un nuovo peso</button><button class="btn sec" id="bc_c">Annulla</button>`;
  document.getElementById("bc_up").onclick=()=>{old.w=r.w;if(r.t)old.t=r.t;else delete old.t;save();bodyModal()};
  document.getElementById("bc_new").onclick=()=>{S.body.push(r);save();bodyModal()};
  document.getElementById("bc_c").onclick=()=>{bodyModal(r)};
}
function bodyModal(draft){
  const dr=draft&&draft.w!==undefined?draft:null;
  S.body=S.body||[];
  const key=(r)=>r.d+(r.t||"");
  sheet.innerHTML=`<b class="mt">Peso corporeo</b><div class="g2 c2"><label>Data<input type="date" id="b_d" value="${dr?dr.d:dkey(new Date())}"></label><label>Ora<input type="time" id="b_t" value="${dr&&dr.t?dr.t:hhmm(Date.now())}"></label></div><label>Peso (kg)<input id="b_w" type="number" inputmode="decimal" step="0.1" value="${dr?dr.w:""}"></label><button class="btn" id="b_add">Salva peso</button><div class="meta" id="b_msg"></div><div id="bchart"></div><div id="blist"></div>`;
  modal.classList.add("show");
  function paint(){
    const rows=S.body.slice().sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
    const wr=rows.filter((r)=>r.w);
    let ch;
    if(wr.length>1){
      const vals=wr.map((r)=>r.w),mn=Math.min(...vals),mx=Math.max(...vals);
      ch=`<div class="name" style="margin-top:12px">Andamento</div>${lineChart(wr,"kg")}<div class="meta">Min ${fmt(mn)} kg · Max ${fmt(mx)} kg · ultimo ${fmt(wr[wr.length-1].w)} kg</div>`;
    } else ch='<div class="meta" style="margin-top:10px">Salva almeno due pesi per vedere il grafico.</div>';
    document.getElementById("bchart").innerHTML=ch;scrollCharts();
    const list=document.getElementById("blist");
    list.innerHTML=rows.slice().reverse().map((r)=>`<div class="hist" style="display:flex;justify-content:space-between;align-items:center"><span>${showDate(r.d)}${r.t?` · ${r.t}`:""}</span><span><b>${fmt(r.w)} kg</b> <button class="chip" data-del="${rows.indexOf(r)}">✕</button></span></div>`).join("");
    list.querySelectorAll("[data-del]").forEach((b)=>{b.onclick=()=>{
      if(b.dataset.s!=="1"){b.dataset.s="1";b.textContent="Conferma";return}
      const r=rows[+b.dataset.del];S.body=S.body.filter((x)=>x!==r);save();paint();
    }});
  }
  document.getElementById("b_add").onclick=()=>{
    const w=parseFloat(String(document.getElementById("b_w").value).replace(",","."));
    if(isNaN(w)){document.getElementById("b_msg").textContent="Scrivi il peso in kg.";return}
    const d=document.getElementById("b_d").value||dkey(new Date());
    const t=document.getElementById("b_t").value,r={d:d,w:w};if(t)r.t=t;
    const old=S.body.filter((x)=>x.d===d).sort((a,b)=>key(a)<key(b)?-1:1).pop();
    if(old){bodyConfirm(old,r);return}
    S.body.push(r);save();
    document.getElementById("b_w").value="";
    document.getElementById("b_msg").textContent="Peso salvato.";paint();
  };
  paint();
}

idb("readonly",(st)=>st.get(KEY)).then((v)=>idb("readonly",(st)=>st.get("scheda-lastfile")).then((l)=>loadPhotos().then(()=>{load(v);S.cur=suggestedDay();if(l)DEV.lastFile=l;else if(DEV.lastFile)setLastFile(DEV.lastFile);applyTheme();render();restoreTimer();watchClock();migratePhotos()}))).catch(()=>{document.getElementById("list").textContent="Non riesco a leggere i dati: chiudi e riapri l’app."});
function watchClock(){let k=()=>today()+new Date().getTimezoneOffset(),last=k(),chk=()=>{if(k()!==last){last=k();S.cur=suggestedDay();render()}};setInterval(chk,15000);["focus","pageshow"].forEach((n)=>{window.addEventListener(n,chk)});document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden"){flush();return}chk();if(T){tick();lockOn()}})}
try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist()}catch(e){}
if("serviceWorker" in navigator){let hadSW=!!navigator.serviceWorker.controller,upShown=false,upReady=()=>{if(upShown)return;upShown=true;toast("Aggiornamento pronto: chiudi e riapri l’app")};navigator.serviceWorker.addEventListener("controllerchange",()=>{if(hadSW)upReady()});navigator.serviceWorker.addEventListener("message",(m)=>{if(m.data==="update")upReady()})}
if("serviceWorker" in navigator)window.addEventListener("load",()=>{navigator.serviceWorker.register("./sw.js").catch(()=>{})});
