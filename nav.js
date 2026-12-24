// Device app lock: require the locally configured PIN once per browser tab session.
(async()=>{
 try{
  const path=location.pathname;
  if(path.endsWith('settings.html')||path.endsWith('index.html'))return;
  const saved=localStorage.getItem('vox_device_pin_hash');
  if(!saved||sessionStorage.getItem('vox_app_unlocked')==='1')return;
  let ok=false;
  for(let attempt=0;attempt<3&&!ok;attempt++){
   const pin=prompt('🔒 VoxChat is locked. Enter your 6-digit device PIN:');
   if(pin===null)break;
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(pin));
   const hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
   ok=hash===saved;
   if(!ok)alert('Incorrect PIN.');
  }
  if(ok)sessionStorage.setItem('vox_app_unlocked','1');
  else location.replace('index.html');
 }catch(e){location.replace('index.html')}
})();
// Emergency service-worker kill switch (2026-12-23).
// Do not clear localStorage/sessionStorage: Firebase Auth persistence and VoxChat account data live there.
(async()=>{
 try{
  if('serviceWorker' in navigator){
   const registrations=await navigator.serviceWorker.getRegistrations();
   await Promise.all(registrations.filter(registration=>{
    const worker=registration.active||registration.waiting||registration.installing;
    return !!worker&&new URL(worker.scriptURL).pathname.endsWith('/sw.js');
   }).map(registration=>registration.unregister().catch(()=>false)));
  }
  if('caches' in window){
   const keys=await caches.keys();
   await Promise.all(keys.filter(key=>key.startsWith('voxchat-')).map(key=>caches.delete(key).catch(()=>false)));
  }
 }catch(error){
  console.warn('VoxChat service-worker cleanup could not finish:',error);
 }
})();
const mf=document.createElement('link');mf.rel='manifest';mf.href='manifest.json';document.head.appendChild(mf);
// Keep the global menu from covering the AI key control, including older Android WebViews without :has().
const aiKeyButton=document.getElementById('keyBtn');
const aiKeyHeader=aiKeyButton?aiKeyButton.closest('header'):null;
if(aiKeyHeader){aiKeyHeader.style.zIndex='10004';if(aiKeyButton){aiKeyButton.style.position='relative';aiKeyButton.style.zIndex='10005';aiKeyButton.style.pointerEvents='auto';}}

document.body.insertAdjacentHTML('beforeend',`<style>#voxMenuButton{position:fixed;right:13px;top:12px;z-index:10001;width:42px;height:42px;border:1px solid #ffffff22;border-radius:13px;background:#1f2c34;color:#e9edef;font-size:23px;box-shadow:0 4px 16px #0005}#voxMenuShade{display:none;position:fixed;inset:0;background:#0009;z-index:10002}#voxMenuPanel{position:absolute;right:10px;top:10px;width:min(340px,calc(100vw - 20px));max-height:calc(100dvh - 20px);overflow:auto;background:#14212a;color:#e9edef;border:1px solid #ffffff22;border-radius:18px;padding:16px;box-shadow:0 18px 55px #0009}body:has(#keyBtn) #voxMenuButton{top:70px}.voxMenuLink{display:flex;align-items:center;gap:12px;padding:12px 10px;border-radius:11px;color:#e9edef;text-decoration:none;font:14px Arial}.voxMenuLink:hover{background:#ffffff12}.voxMenuLink span{font-size:20px;width:26px;text-align:center}.voxMenuHint{color:#9fb0bb;font:12px/1.5 Arial;padding:10px}</style><button id="voxMenuButton" aria-label="Open VoxChat menu">☰</button><div id="voxMenuShade"><section id="voxMenuPanel" role="dialog" aria-modal="true"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font:700 18px Arial">VoxChat menu</b><button id="voxMenuClose" aria-label="Close menu" style="background:none;border:0;color:#fff;font-size:25px">×</button></div><a class="voxMenuLink" href="menu.html"><span>☷</span>Full Menu</a><a class="voxMenuLink" href="orders.html"><span>🧾</span>Orders and payments</a><a class="voxMenuLink" href="community.html"><span>👥</span>Communities</a><a class="voxMenuLink" href="page.html"><span>📘</span>Page · Everything</a><a class="voxMenuLink" href="ad-inbox.html"><span>📩</span>Ad Messages inbox</a><a class="voxMenuLink" href="settings.html"><span>⚙️</span>Account settings and privacy</a><div class="voxMenuHint">Paid worldwide promotion and ad notifications need a verified payment and advertising service connection.</div></section></div>`);(()=>{const b=document.getElementById('voxMenuButton'),s=document.getElementById('voxMenuShade'),c=document.getElementById('voxMenuClose');if(!b||!s||!c)return;b.onclick=()=>s.style.display='block';c.onclick=()=>s.style.display='none';s.onclick=e=>{if(e.target===s)s.style.display='none'};document.addEventListener('keydown',e=>{if(e.key==='Escape')s.style.display='none'})})();
document.body.insertAdjacentHTML('beforeend',`<style>#voxIncoming{display:none;position:fixed;inset:0;background:#08131b;color:#fff;z-index:999999;text-align:center;padding:18vh 22px 20px;font:16px Arial}.voxVbtn{border:0;border-radius:28px;padding:15px 24px;margin:22px 7px;font-weight:bold;font-size:16px;color:#fff}</style><div id="voxIncoming"><div style="font-size:58px">📞</div><h2 id="voxCaller">Incoming VoxChat call</h2><p>Someone is calling you</p><button class="voxVbtn" id="voxReject" style="background:#e53935">Reject</button><button class="voxVbtn" id="voxAccept" style="background:#00a884">Accept</button></div>
<nav style="position:fixed;left:0;right:0;bottom:0;height:64px;background:#1f2c34;display:flex;z-index:99;border-top:1px solid #ffffff18">
<a href="chats.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">💬<br>Chats</a>
<a href="calls.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">📞<br>Calls</a>
<a href="status.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">◉<br>Status</a>
<a href="community.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">👥<br>Community</a>
<a href="ai.html" style="flex:1;color:#00a884;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial;font-weight:700">🤖<br>AI</a>
<a href="profile.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">👤<br>Profile</a>
<a id="voxAdminLink" href="admin.html" style="display:none;flex:1;color:#f5c542;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial;font-weight:700">🛡️<br>Admin</a>
</nav>`);

// Web Push requires the public VAPID key from Firebase Console > Project settings >
// Cloud Messaging > Web Push certificates. Keep blank until the real public key is supplied.
const VOX_FCM_VAPID_KEY='BNXmds9BaB0HF0vGOnrXGfLQPVeN7qaH61WJmVTA9Mptl-MjgPS_Uw2m8jlYeof2YQAjquvv09S1YQV0sQDhx8k';
let voxRegisterPush=async()=>{};
document.addEventListener('click',async()=>{
 if('Notification' in window&&Notification.permission==='default'){
  try{await Notification.requestPermission()}catch(e){}
 }
 if('Notification' in window&&Notification.permission==='granted')voxRegisterPush().catch(e=>console.warn('VoxChat push registration:',e.message));
},{once:true});

let voxToneContext=null;
function voxTone(kind){
 if(localStorage.getItem('vox_'+kind+'_sound')==='off')return;
 try{
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
  voxToneContext=voxToneContext||new AC();if(voxToneContext.state==='suspended')voxToneContext.resume();
  const notes=kind==='call'?[660,784,0,660,784,0]:[880,0,660];
  let i=0;const play=()=>{if(i>=notes.length)return;const hz=notes[i++];if(hz){const o=voxToneContext.createOscillator(),g=voxToneContext.createGain();o.type='sine';o.frequency.value=hz;g.gain.setValueAtTime(.0001,voxToneContext.currentTime);g.gain.exponentialRampToValueAtTime(.045,voxToneContext.currentTime+.025);g.gain.exponentialRampToValueAtTime(.0001,voxToneContext.currentTime+.19);o.connect(g).connect(voxToneContext.destination);o.start();o.stop(voxToneContext.currentTime+.2)}setTimeout(play,kind==='call'?360:240)};play();
 }catch(e){}
}
async function notify(title,body,url,kind='message'){
 if(localStorage.getItem(kind==='call'?'vox_call_notifications':'vox_message_notifications')==='off')return;
 if(kind==='call')voxTone('call');else voxTone('message');
 if(!('Notification' in window)||Notification.permission!=='granted')return;
 const options={body,tag:kind==='call'?'vox-call-'+Date.now():undefined,data:{url},vibrate:[200,100,200],renotify:true};
 try{
  // Do not wait on navigator.serviceWorker.ready: it can remain pending when the app worker is unregistered.
  const reg='serviceWorker' in navigator?await navigator.serviceWorker.getRegistration():null;
  if(reg?.active){await reg.showNotification(title,options);return;}
 }catch(e){}
 try{new Notification(title,{body})}catch(e){}
}

// Start background notifications after the page has rendered, so they do not delay opening VoxChat.
const startVoxBackgroundListeners=()=>{(async()=>{
 try{
  const{initializeApp}=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js');
  const{getAuth,onAuthStateChanged}=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js');
  const{getFirestore,collection,query,where,onSnapshot,getDoc,getDocs,doc,updateDoc,setDoc,serverTimestamp}=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js');
  const{getFunctions,httpsCallable}=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js');
  const{getMessaging,getToken}=await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js');
  const app=initializeApp({apiKey:'AIzaSyDrXDoTsRUPG6YDmAdUuVEWy2igDbcL29g',authDomain:'voxchat-813d2.firebaseapp.com',projectId:'voxchat-813d2',messagingSenderId:'651490842803',appId:'1:651490842803:web:5ff87d44d448ca8f1878c6'},'notify');
  const auth=getAuth(app),db=getFirestore(app),messaging=getMessaging(app);
  voxRegisterPush=async()=>{
   if(!auth.currentUser||!('serviceWorker' in navigator)||!('Notification' in window)||
      Notification.permission!=='granted'||!VOX_FCM_VAPID_KEY)return false;
   const swUrl=new URL('firebase-messaging-sw.js',location.href);
   const scope=new URL('./',location.href).pathname;
   const registration=await navigator.serviceWorker.register(swUrl.href,{scope});
   const token=await getToken(messaging,{vapidKey:VOX_FCM_VAPID_KEY,serviceWorkerRegistration:registration});
   if(!token)return false;
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
   const tokenId=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
   const tokenRef=doc(db,'users',auth.currentUser.uid,'fcmTokens',tokenId);
   const existingToken=await getDoc(tokenRef);
   const tokenData={token,platform:'web',updatedAt:serverTimestamp()};
   if(!existingToken.exists())tokenData.createdAt=serverTimestamp();
   await setDoc(tokenRef,tokenData,{merge:true});
   return true;
  };
  let firstChats=true,firstCalls=true,sessionCleanup=()=>{},sessionVersion=0;
  onAuthStateChanged(auth,async u=>{
   sessionCleanup();const sessionId=++sessionVersion;const adminLinkAtStart=document.getElementById('voxAdminLink');if(adminLinkAtStart)adminLinkAtStart.style.display='none';
   const sessionUnsubs=[];let presenceTimer=null;const presenceHandler=()=>updatePresence();
   sessionCleanup=()=>{sessionUnsubs.splice(0).forEach(stop=>{try{stop()}catch(e){}});if(presenceTimer)clearInterval(presenceTimer);document.removeEventListener('visibilitychange',presenceHandler);window.removeEventListener('pagehide',markOffline);const box=document.getElementById('voxIncoming');if(box)box.style.display='none';};
   if(!u)return;
   if(VOX_FCM_VAPID_KEY&&'Notification' in window&&Notification.permission==='granted'){
    voxRegisterPush().catch(e=>console.warn('VoxChat push registration:',e.message));
   }
   try{
    // The configured owner claims the initial Super Admin role through a server-verified callable.
    if(u.uid==='YM1u3kd2duUpvyRFUAsZR4uk1Mi2'){
     try{await httpsCallable(getFunctions(app,'europe-west1'),'claimInitialSuperAdmin')({});}catch(e){console.warn('Initial admin setup:',e.message)}
     if(sessionId!==sessionVersion)return;
     const adminLink=document.getElementById('voxAdminLink');if(adminLink)adminLink.style.display='block';
    }
    const profileSnap=await getDoc(doc(db,'users',u.uid));
    if(sessionId!==sessionVersion)return;
    let profile=profileSnap.exists()?profileSnap.data():{};
    const clean=p=>{let d=String(p||'').replace(/[^0-9]/g,'');return d[0]=='0'?'234'+d.slice(1):d};
    let phone=clean(profile.number||profile.phone||profile.phoneNumber||u.phoneNumber||
      (localStorage.getItem('voxuid')===u.uid?localStorage.getItem('voxnumber'):''));
    if(!phone){
     const matches=await getDocs(query(collection(db,'users'),where('uid','==',u.uid)));
     if(sessionId!==sessionVersion)return;
     if(!matches.empty)phone=clean(matches.docs[0].data().number||matches.docs[0].data().phone||'');
    }
    if(!phone)return;

    let firstUserNotifications=true;
    sessionUnsubs.push(onSnapshot(query(collection(db,'userNotifications'),where('ownerUid','==',u.uid)),snap=>{
     if(sessionId!==sessionVersion)return;if(firstUserNotifications){firstUserNotifications=false;return}
     snap.docChanges().forEach(change=>{
      if(change.type!=='added')return;
      const item=change.doc.data();
      if(!item.read)notify(item.title||'VoxChat activity',item.body||'Someone interacted with your status.','promote.html#notifications','message');
     });
    },()=>{}));

    const updatePresence=()=>{if(sessionId!==sessionVersion||document.hidden)return;setDoc(doc(db,'users',phone),{online:true,lastSeen:serverTimestamp()},{merge:true}).catch(()=>{})};
    const markOffline=()=>{if(sessionId!==sessionVersion)return;setDoc(doc(db,'users',phone),{online:false,lastSeen:serverTimestamp()},{merge:true}).catch(()=>{})};
    presenceTimer=setInterval(updatePresence,20000);
    document.addEventListener('visibilitychange',updatePresence);
    window.addEventListener('pagehide',markOffline);

    // Show the Admin tab only when this signed-in account has the admin flag.
    const phoneProfile=await getDoc(doc(db,'users',phone));
    if(sessionId!==sessionVersion)return;
    let isAdmin=profile.isAdmin===true||(phoneProfile.exists()&&phoneProfile.data().isAdmin===true);
    if(!isAdmin){
     const adminMatches=await getDocs(query(collection(db,'users'),where('uid','==',u.uid)));
     if(sessionId!==sessionVersion)return;
     isAdmin=adminMatches.docs.some(d=>d.data().isAdmin===true);
    }
    const adminLink=document.getElementById('voxAdminLink');
    if(adminLink&&isAdmin)adminLink.style.display='block';

    let firstChats=true,firstCalls=true;
    sessionUnsubs.push(onSnapshot(query(collection(db,'chats'),where('participants','array-contains',phone)),s=>{
     if(sessionId!==sessionVersion)return;if(firstChats){firstChats=false;return}
     s.docChanges().forEach(ch=>{
      if(ch.type==='modified'){
       const c=ch.doc.data(),other=(c.participants||[]).find(p=>p!=phone)||'VoxChat';
       if(c.lastFrom!==phone)notify('💬 +'+other,c.lastText||'New message','chats.html','message');
      }});
    }));
    let activeIncoming=null,lastIncomingNotified='';
    const incomingBox=document.getElementById('voxIncoming');
    const onCallPage=location.pathname.endsWith('call.html');
    sessionUnsubs.push(onSnapshot(query(collection(db,'calls'),where('callee','==',phone)),s=>{
     s.docChanges().forEach(async ch=>{if(sessionId!==sessionVersion)return;
      const c=ch.doc.data(),id=ch.doc.id;
      if(ch.type==='removed'||['ended','missed'].includes(c.status)){
       if(activeIncoming===id){activeIncoming=null;if(incomingBox)incomingBox.style.display='none'}
       return;
      }
      if(!['ringing','calling'].includes(c.status)||clean(c.callee)!==phone)return;
      const created=c.createdAt?.toDate?c.createdAt.toDate().getTime():0;
      if(created&&Date.now()-created>120000)return;
      // Silence callers without an existing one-to-one chat when the user enables this privacy option.
      const ownProfile=await getDoc(doc(db,'users',phone));
      if(sessionId!==sessionVersion)return;
      const silenceUnknown=!!(ownProfile.exists()&&ownProfile.data().privacy?.silenceUnknownCallers);
      if(silenceUnknown){const caller=clean(c.caller);const known=await getDocs(query(collection(db,'chats'),where('participants','array-contains',phone)));if(sessionId!==sessionVersion)return;const hasChat=known.docs.some(d=>{const p=d.data().participants||[];return p.includes(caller)&&!d.data().isGroup});if(!hasChat){if(activeIncoming===id){activeIncoming=null;if(incomingBox)incomingBox.style.display='none'}return}}
      if(!onCallPage&&incomingBox){
       activeIncoming=id;
       document.getElementById('voxCaller').textContent='Incoming call from +'+clean(c.caller);
       incomingBox.style.display='block';
       document.getElementById('voxAccept').onclick=()=>{location.href='call.html?from='+clean(c.caller)+'&type='+(c.type||'voice')};
       document.getElementById('voxReject').onclick=async()=>{
        try{await updateDoc(doc(db,'calls',id),{status:'ended'})}catch(e){}
        incomingBox.style.display='none';activeIncoming=null;
       };
      }
      if(lastIncomingNotified!==id){lastIncomingNotified=id;notify('📞 Incoming VoxChat Call','+'+clean(c.caller)+' is calling you','calls.html','call');}
     });
    },()=>{}));
    sessionUnsubs.push(onSnapshot(query(collection(db,'calls'),where('caller','==',phone)),s=>{
     s.docChanges().forEach(ch=>{
      if(sessionId!==sessionVersion||ch.type!=='modified')return;const call=ch.doc.data();
      if(call.status==='missed')notify('📵 Missed VoxChat call','You missed a call from +'+clean(call.callee),'calls.html','call');
     });
    },()=>{}));
   }catch(e){}
  });
 }catch(e){}
})();};
if(document.readyState==='complete')setTimeout(startVoxBackgroundListeners,1800);
else window.addEventListener('load',()=>setTimeout(startVoxBackgroundListeners,1800),{once:true});;
