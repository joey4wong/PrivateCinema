// Entry point: imports every module (each wires its own events), then starts the app.
import {S,$,demo,sample} from './core.mjs?v=e3f106f0';
import {toast,removeVideo} from './actions.mjs?v=e3f106f0';
import {openLibrary,showSignIn} from './library.mjs?v=e3f106f0';
import {finishSignIn,signIn} from './msauth.mjs?v=e3f106f0';
import {inApp,render} from './wall.mjs?v=e3f106f0';
async function init(){let pending=null;
  try{const done=await finishSignIn();
    // Inside the sign-in pop-up: tokens are stored, the window closes itself; don't load the library here.
    if(done?.popup){if(!done.redirecting){document.body.replaceChildren();const n=document.createElement('p');n.className='popup-done';n.textContent='Signed in. You can close this window.';document.body.append(n);}return;}
    if(done?.redirecting)return;pending=done?.pending||null;}catch(e){toast(e?.message||'Sign-in failed.');}
  if(pending)S.afterOpen=()=>{const item=S.entries.find(x=>x.driveItem?.id===pending.id);if(item)removeVideo(item);else toast('That video is no longer in the library.');};
  if(demo){S.entries=[sample];inApp(true);render();return;}
  // Signed in (or a refresh token still works): open the library. Otherwise show the sign-in screen; when Microsoft
  // only needs a silent re-sign-in (the 24-hour browser refresh token ran out), go straight there once per tab.
  try{await openLibrary();sessionStorage.removeItem('pc:auto-signin');return;}
  catch(e){
    if(!e?.signIn){showSignIn('Could not open the library. Try again.');return;}
    if(localStorage.getItem('pc:ms:hint')&&!sessionStorage.getItem('pc:auto-signin')){sessionStorage.setItem('pc:auto-signin','1');await signIn(null);return;}
    showSignIn();
  }
}

init();
