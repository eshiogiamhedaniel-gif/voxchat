(function(){
let rec=null,on=false,finalText='';
const box=document.createElement('div');
box.id='transcript';
box.style.cssText='position:fixed;left:12px;right:12px;bottom:150px;z-index:9998;background:#000c;color:#fff;padding:12px;border-radius:12px;font:16px Arial;display:none;max-height:30vh;overflow:auto';
box.textContent='Transcription ready';
document.body.appendChild(box);

const btn=document.createElement('button');
btn.textContent='CC';
btn.style.cssText='position:fixed;right:18px;bottom:215px;z-index:9999;width:52px;height:52px;border-radius:50%;border:0;background:#1f2c34;color:#fff;font-weight:700';
document.body.appendChild(btn);

function start(){
 const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!SR){box.style.display='block';box.textContent='❌ This browser no support live transcription. Open VoxChat for Chrome.';return}
 rec=new SR();
 rec.lang='en-US';
 rec.continuous=true;
 rec.interimResults=true;
 rec.onresult=e=>{
  let interim='';
  for(let i=e.resultIndex;i<e.results.length;i++){
   const t=e.results[i][0].transcript;
   if(e.results[i].isFinal)finalText+=t+' ';
   else interim+=t;
  }
  box.textContent=(finalText+interim)||'Listening... talk now';
 };
 rec.onerror=e=>{
  box.textContent='❌ Transcription error: '+e.error+
   (e.error=='not-allowed'?' — allow microphone for Chrome settings.':'');
  if(e.error=='not-allowed'||e.error=='service-not-allowed'){on=false;btn.style.background='#1f2c34'}
 };
 rec.onend=()=>{if(on){try{rec.start()}catch(e){}}};
 try{rec.start();box.textContent='🎙️ Listening... talk now'}catch(e){box.textContent='❌ '+e.message}
}

btn.onclick=()=>{
 on=!on;
 box.style.display=on?'block':'none';
 btn.style.background=on?'#00a884':'#1f2c34';
 if(on)start();
 else if(rec){try{rec.stop()}catch(e){}}
};
})();
