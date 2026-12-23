const CACHE='voxchat-v75';
const SHELL=['./','index.html','chats.html','nav.js','manifest.json'];

self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await Promise.all(SHELL.map(async file=>{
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
  const cached=await cache.match(request);
  const refresh=fetch(request,{cache:'no-cache'}).then(response=>{
   if(response&&response.ok)cache.put(request,response.clone()).catch(()=>{});
   return response;
  });
  if(cached){
   event.waitUntil(refresh.then(()=>{}).catch(()=>{}));
   return cached;
  }
  try{return await refresh;}
  catch(error){
   if(request.mode==='navigate'){
    const fallback=await cache.match('chats.html')||await cache.match('./');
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
