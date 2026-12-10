const CACHE='la-mia-scheda-pwa-v17',INDEX='./index.html',SHELL=[INDEX,'./manifest.webmanifest','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})))));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))));self.clients.claim()});
// Cache subito, aggiorna in background: l'app si apre al volo anche con rete debole.
self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
  const key=r.mode==='navigate'?INDEX:r;
  e.respondWith(caches.open(CACHE).then(async c=>{
    const hit=await c.match(key),prev=hit&&r.mode==='navigate'?hit.clone():null;
    const net=fetch(r.url,{cache:'no-cache'}).then(async res=>{
      if(res.ok){
        const changed=prev&&(await prev.text())!==(await res.clone().text());
        await c.put(key,res.clone());
        if(changed)self.clients.matchAll({type:'window'}).then(l=>l.forEach(w=>w.postMessage('update')));
      }
      return res}).catch(()=>null);
    if(hit){e.waitUntil(net);return hit}
    return (await net)||Response.error();
  }));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window'}).then(l=>l.length?l[0].focus():self.clients.openWindow('./')))});
