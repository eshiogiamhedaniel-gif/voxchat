if('serviceWorker' in navigator){
 navigator.serviceWorker.register('sw.js').catch(()=>{});
}
const mf=document.createElement('link');
mf.rel='manifest';mf.href='manifest.json';
document.head.appendChild(mf);

document.body.insertAdjacentHTML('beforeend',`
<nav style="position:fixed;left:0;right:0;bottom:0;height:64px;background:#1f2c34;display:flex;z-index:99;border-top:1px solid #ffffff18">
<a href="chats.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">💬<br>Chats</a>
<a href="calls.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">📞<br>Calls</a>
<a href="community.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">👥<br>Community</a>
<a href="ai.html" style="flex:1;color:#00a884;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial;font-weight:700">🤖<br>AI</a>
<a href="index.html" style="flex:1;color:#e9edef;text-decoration:none;text-align:center;padding-top:8px;font:12px Arial">👤<br>Profile</a>
</nav>`);
