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
  const title=payload.notification?.title||payload.data?.title||'VoxChat';
  const body=payload.notification?.body||payload.data?.body||'New message';
  const url=payload.data?.url||'/voxchat/chats.html';
  self.registration.showNotification(title,{
    body,
    icon:'/voxchat/icon.png',
    badge:'/voxchat/icon.png',
    tag:'voxchat',
    renotify:true,
    data:{url}
  });
});

self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=e.notification.data?.url||'/voxchat/chats.html';
  e.waitUntil(clients.openWindow(url));
});
