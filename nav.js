const bar=document.createElement('div');
const page=location.pathname.includes('status')?'updates':'chats';
bar.innerHTML=`
<style>
body{padding-bottom:82px}
#voxnav{position:fixed;left:0;right:0;bottom:0;z-index:9999;
background:#11142e;border-top:1px solid #30365f;
display:grid;grid-template-columns:repeat(4,1fr);
font:13px Arial;text-align:center}
#voxnav a{color:#cfd4f5;text-decoration:none;padding:9px 2px 11px}
#voxnav .ico{font-size:23px;display:block;line-height:28px}
#voxnav a.on{color:#fff}
#voxnav a.on .ico{background:#7047ff;border-radius:999px;
width:54px;margin:0 auto}
</style>
<a href="chats.html" class="${page=='chats'?'on':''}">
<span class="ico">💬</span>Chats</a>
<a href="status.html" class="${page=='updates'?'on':''}">
<span class="ico">⭕</span>Updates</a>
<a href="communities.html">
<span class="ico">👥</span>Communities</a>
<a href="./#calls">
<span class="ico">📞</span>Calls</a>`;
bar.id='voxnav';
document.body.appendChild(bar);
