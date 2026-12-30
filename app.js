// Entry point: imports every module (each wires its own events), then starts the app.
import {S,$,demo,sample} from './core.mjs?v=e99364fa';
import {toast,removeVideo} from './actions.mjs?v=e99364fa';
import {openLibrary,showSignIn} from './library.mjs?v=e99364fa';
import {finishSignIn,signIn} from './msauth.mjs?v=e99364fa';
import {inApp,render} from './wall.mjs?v=e99364fa';
import './glass.mjs?v=e99364fa';
import './charge.mjs?v=e99364fa';
import './ruler.mjs?v=e99364fa';
async function init(){let pending=null;
  try{const done=await finishSignIn();
    // Inside the sign-in pop-up: tokens are stored, the window closes itself; don't load the library here.
    if(done?.popup){if(!done.redirecting){document.body.replaceChildren();const n=document.createElement('p');n.className='popup-done';n.textContent='Signed in. You can close this window.';document.body.append(n);}return;}
    if(done?.redirecting)return;
    if(done)await window.hallway?.finish();
    pending=done?.pending||null;}catch(e){window.hallway?.clear('sign-in error: '+(e?.message||''));toast(e?.message||'Sign-in failed.');}
  if(pending)S.afterOpen=()=>{const item=S.entries.find(x=>x.driveItem?.id===pending.id);if(item)removeVideo(item);else toast('That video is no longer in the library.');};
  if(demo){S.entries=[sample];inApp(true);render();return;}
  // Signed in within the last 2 hours: open the library. Otherwise show the sign-in screen (no silent re-sign-in).
  try{await openLibrary();return;}
  catch(e){
    if(!e?.signIn){showSignIn('Could not open the library. Try again.');return;}
    showSignIn();
  }
}

init();
