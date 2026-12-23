// VoxChat service worker v77: network-first navigations; cache failures must never reject a navigation.
const CACHE='voxchat-v77';
const SHELL=['./','index.html','chats.html','nav.js','manifest.json'];

self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  try{
   const cache=await caches.open(CACHE);
   await Promise.all(SHELL.map(async file=>{
    try{
     const response=await fetch(new Request(new URL(file,self.registration.scope),{cache:'reload'}));
     if(response&&response.ok&&response.type!=='opaque')await cache.put(new Request(new URL(file,self.registration.scope)),response);
    }catch(error){}
   }));
  }catch(error){}
  await self.skipWaiting();
 })());
});

self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  try{
   const keys=await caches.keys();
   await Promise.all(keys.filter(key=>key.startsWith('voxchat-')&&key!==CACHE).map(key=>caches.delete(key)));
  }catch(error){}
  await self.clients.claim();
 })());
});

self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET')return;
 let url;
 try{url=new URL(request.url)}catch(error){return}
 if(url.origin!==self.location.origin)return;

 // HTML navigations must never be served from a potentially stale/broken shell cache.
 // A failed cache operation is ignored; the browser always receives a Response.
 if(request.mode==='navigate'){
  event.respondWith((async()=>{
   try{
    const response=await fetch(request,{cache:'no-store'});
    if(response&&response.ok){
     try{
      const cache=await caches.open(CACHE);
      await cache.put(request,response.clone());
     }catch(error){}
    }
    return response;
   }catch(error){
    try{
     const cache=await caches.open(CACHE);
     const cached=await cache.match(request);
     if(cached)return cached;
     const path=url.pathname.endsWith('/')?'index.html':url.pathname.split('/').pop();
     if(path==='index.html'||path==='chats.html'){
      const fallback=await cache.match(new URL(path,self.registration.scope).href);
      if(fallback)return fallback;
     }
    }catch(cacheError){}
    return new Response('VoxChat could not load this page. Check your connection and reload.',{
     status:503,headers:{'Content-Type':'text/plain;charset=UTF-8','Cache-Control':'no-store'}
    });
   }
  })());
  return;
 }

 // Other same-origin GET assets use cache-first, with network fallback and guarded cache writes.
 event.respondWith((async()=>{
  try{
   const cache=await caches.open(CACHE);
   const cached=await cache.match(request);
   if(cached){
    // Refresh in the background without extending the fetch event after it has settled.
    event.waitUntil(fetch(request).then(response=>{
     if(response&&response.ok&&response.type!=='opaque')return cache.put(request,response.clone());
    }).catch(()=>{}));
    return cached;
   }
  }catch(error){}
  try{
   const response=await fetch(request);
   if(response&&response.ok&&response.type!=='opaque'){
    try{const cache=await caches.open(CACHE);await cache.put(request,response.clone())}catch(error){}
   }
   return response;
  }catch(error){
   return new Response('VoxChat is offline. Check your internet connection and reload.',{
    status:503,headers:{'Content-Type':'text/plain;charset=UTF-8','Cache-Control':'no-store'}
   });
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
    try{await client.navigate(target.href);return client.focus()}catch(error){}
   }
  }
  return self.clients.openWindow(target.href);
 })());
});
