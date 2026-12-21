import {encryptCatalog} from './crypto.mjs?v=1d20ff13';
const form=document.getElementById('form');
form.addEventListener('submit',async e=>{e.preventDefault();const link=document.getElementById('link').value.trim();const pass=document.getElementById('pass');
  const error=document.getElementById('error');error.textContent='';
  if(!/^https:\/\/1drv\.ms\//i.test(link)){error.textContent='Use a 1drv.ms folder share link.';return;}
  try{const result=await encryptCatalog([{url:link}],pass.value);
    document.getElementById('output').value=JSON.stringify(result.envelope);
    pass.value='';
  }catch{error.textContent='Encryption failed.';}
});
