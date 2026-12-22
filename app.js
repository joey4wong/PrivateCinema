// Entry point: imports every module (each wires its own events), then starts the app.
import {S,$,demo,sample} from './core.mjs?v=38ab95b5';
import {toast,removeVideo} from './actions.mjs?v=38ab95b5';
import {recallKeys,forgetKeys,openLibrary} from './library.mjs?v=38ab95b5';
import {finishSignIn} from './msauth.mjs?v=38ab95b5';
import {inApp,render} from './wall.mjs?v=38ab95b5';
async function init(){let pending=null;
  try{const done=await finishSignIn();
    // Inside the sign-in pop-up: tokens are stored, the window closes itself; don't load the library here.
    if(done?.popup){if(!done.redirecting){document.body.replaceChildren();const n=document.createElement('p');n.className='popup-done';n.textContent='Signed in. You can close this window.';document.body.append(n);}return;}
    if(done?.redirecting)return;pending=done?.pending||null;}catch(e){toast(e?.message||'Sign-in failed.');}
  if(pending)S.afterOpen=()=>{const item=S.entries.find(x=>x.driveItem?.id===pending.id);if(item)removeVideo(item);else toast('That video is no longer in the library.');};
  if(demo){S.entries=[sample];inApp(true);render();return;}
  try{const response=await fetch('./private/connection.enc.json',{method:'HEAD',cache:'no-store'});
    if(response.ok){
      const keys=await recallKeys();
      if(keys?.connection){try{await openLibrary({keys});return;}catch(e){if(e?.name==='OperationError'||e?.message==='Key changed')await forgetKeys();}}
      $('unlock').hidden=false;inApp(false);return;}
  }catch{}
  inApp(true);render();
}

init();
