if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(reg=>reg.update()).catch(()=>{});
const mf=document.createElement('link');mf.rel='manifest';mf.href='manifest.json';document.head.appendChild(mf);
document.body.insertAdjacentHTML('beforeend',`
<nav style="position:fixed;left:0;right:0;bottom:0;height:64px;background:#1f2c34;display:flex;z-index:99;border-top:1px solid #ffffff18">
<a href="chats.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">💬<br>Chats</a>
<a href="calls.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">📞<br>Calls</a>
<a href="community.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">👥<br>Community</a>
<a href="ai.html" style="flex:1;color:#00a884;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial;font-weight:700">🤖<br>AI</a>
<a href="profile.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">👤<br>Profile</a>
</nav>`);

// Ask notification permission when person tap screen first time
document.addEventListener('click',()=>{
 if('Notification' in window&&Notification.permission=='default')Notification.requestPermission();
},{once:true});

async function notify(title,body,url){
 if(!('Notification' in window)||Notification.permission!='granted')return;
 try{
  const reg=await navigator.serviceWorker.ready;
  reg.showNotification(title,{body,icon:'',badge:'',data:{url},vibrate:[200,100,200]});
 }catch(e){new Notification(title,{body})}
}

// Listen for new messages/calls for background
(async()=>{
 try{
  const{initializeApp}=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js');
  const{getAuth,onAuthStateChanged}=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js');
  const{getFirestore,collection,query,where,onSnapshot}=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js');
  const app=initializeApp({apiKey:'AIzaSyDrXDoTsRUPG6YDmAdUuVEWy2igDbcL29g',authDomain:'voxchat-813d2.firebaseapp.com',projectId:'voxchat-813d2',messagingSenderId:'651490842803',appId:'1:651490842803:web:5ff87d44d448ca8f1878c6'},'notify');
  const auth=getAuth(app),db=getFirestore(app);
  let firstChats=true,firstCalls=true;
  onAuthStateChanged(auth,u=>{
   if(!u)return;
   const me=u.email.split('@')[0];
   onSnapshot(query(collection(db,'chats'),where('participants','array-contains',me)),s=>{
    if(firstChats){firstChats=false;return}
    s.docChanges().forEach(ch=>{
     if(ch.type=='modified'&&document.hidden){
      const c=ch.doc.data(),other=(c.participants||[]).find(p=>p!=me)||'VoxChat';
      notify('💬 +'+other,c.lastText||'New message','chats.html');
     }});
   });
   onSnapshot(query(collection(db,'calls'),where('to','==',me)),s=>{
    if(firstCalls){firstCalls=false;return}
    s.docChanges().forEach(ch=>{
     if(ch.type=='added'){
      const c=ch.doc.data();
      notify('📞 Incoming VoxChat Call','+'+(c.from||'Unknown')+' dey call you','calls.html');
     }});
   },()=>{});
  });
 }catch(e){}
})();self.addEventListener('notificationclick',e=>{
 e.notification.close();
 e.waitUntil(clients.openWindow(e.notification.data?.url||'chats.html'));
});
