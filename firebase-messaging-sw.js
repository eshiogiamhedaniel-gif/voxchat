importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey:'AIzaSyDrXDoTsRUPG6YDmAdUuVEWy2igDbcL29g',
  authDomain:'voxchat-813d2.firebaseapp.com',
  projectId:'voxchat-813d2',
  messagingSenderId:'651490842803',
  appId:'1:651490842803:web:5ff87d44d448ca8f1878c6'
});

const messaging=firebase.messaging();

messaging.onBackgroundMessage(payload=>{
  const data=payload.data||{};
  const isCall=data.kind==='incoming_call';
  const title=payload.notification?.title||data.title||(isCall?'Incoming VoxChat call':'VoxChat');
  const body=payload.notification?.body||data.body||(isCall?'Someone is calling you':'New message');
  const target=data.url||(isCall?'calls.html':'chats.html');
  const url=new URL(target,self.registration.scope).href;
  self.registration.showNotification(title,{
    body,
    icon:new URL('icon.png',self.registration.scope).href,
    badge:new URL('icon.png',self.registration.scope).href,
    tag:isCall?'vox-call-'+(data.callId||Date.now()):'voxchat-message',
    renotify:true,
    requireInteraction:isCall,
    vibrate:isCall?[400,180,400,180,700]:[200,100,200],
    data:{url,kind:data.kind||'message',callId:data.callId||''}
  });
});

self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const target=e.notification.data?.url||new URL('chats.html',self.registration.scope).href;
  const url=new URL(target,self.registration.scope).href;
  e.waitUntil((async()=>{
    const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of windows){
      if('focus' in client){await client.focus();if('navigate' in client)await client.navigate(url);return;}
    }
    await clients.openWindow(url);
  })());
});