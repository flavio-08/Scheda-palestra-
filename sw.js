const CACHE='la-mia-scheda-pwa-v40',INDEX='./index.html',SHELL=[INDEX,'./style.css','./app.js','./manifest.webmanifest','./icon-512.png'];
const isCode=r=>r.mode==='navigate'||/\.(js|css)$/.test(new URL(r.url).pathname);
// addAll è tutto o niente: se un file non arriva, la cache non viene modificata
const refresh=c=>c.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})));
const notify=()=>self.clients.matchAll({type:'window'}).then(l=>l.forEach(w=>w.postMessage('update')));
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(refresh));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))));self.clients.claim()});
// Apre subito dalla cache e controlla online in background. Se il codice è cambiato,
// aggiorna tutti i file insieme e avvisa l'app.
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
  const key=r.mode==='navigate'?INDEX:r,code=isCode(r);
  e.respondWith(caches.open(CACHE).then(async c=>{
    const hit=await c.match(key),prev=code&&hit?hit.clone():null;
    const net=fetch(r.url,{cache:'no-cache'}).then(async res=>{
      if(res.ok)try{
        const changed=prev&&(await prev.text())!==(await res.clone().text());
        if(changed){await refresh(c);await notify()}
        else await c.put(key,res.clone());
      }catch(err){}
      return res}).catch(()=>null);
    if(hit){e.waitUntil(net);return hit}
    return (await net)||Response.error();
  }));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window'}).then(l=>l.length?l[0].focus():self.clients.openWindow('./')))});
