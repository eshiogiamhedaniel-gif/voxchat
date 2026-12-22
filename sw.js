const CACHE='voxchat-v60';
const FILES=['./','index.html','chats.html','calls.html','call.html','community.html','communities.html','status.html','updates.html','ai.html','profile.html','admin.html','verify.html','manifest.json','settings.html','promote.html','business.html','public-profile.html','page.html','page-feed.html','nav.js'];
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await Promise.all(FILES.map(async file=>{
   try{await cache.add(new Request(file,{cache:'reload'}));}catch(error){}
  }));
  await self.skipWaiting();
 })());
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith('voxchat-')&&key!==CACHE).map(key=>caches.delete(key)));
  await self.clients.claim();
 })());
});
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  // Open cached app pages immediately; refresh their cache in the background.
  if(request.mode==='navigate'){
   const cached=await caches.match(request);
   if(cached){
    fetch(request,{cache:'no-store'}).then(response=>{if(response&&response.ok)cache.put(request,response.clone()).catch(()=>{});}).catch(()=>{});
    return cached;
   }
  }
  try{
   const response=await fetch(request,{cache:'no-store'});
   if(response&&response.ok)cache.put(request,response.clone()).catch(()=>{});
   return response;
  }catch(error){
   const cached=await caches.match(request);
   if(cached)return cached;
   if(request.mode==='navigate'){
    const fallback=await caches.match('./');
    if(fallback)return fallback;
   }
   return new Response('VoxChat is offline. Check your internet connection and reload.',{status:503,headers:{'Content-Type':'text/plain;charset=UTF-8'}});
  }
 })());
});

self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=new URL(event.notification.data?.url||'chats.html',self.registration.scope);
 if(target.origin!==self.location.origin)return;
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of windows){
   if(new URL(client.url).origin===target.origin){
    await client.navigate(target.href);
    return client.focus();
   }
  }
  return self.clients.openWindow(target.href);
 })());
});
