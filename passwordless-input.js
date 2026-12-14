'use strict';
(function(root){
  function normalizeUSPhone(value){
    const raw=String(value??'').trim();
    if(!/^[+\d\s().-]+$/.test(raw)) return null;
    const digits=raw.replace(/\D/g,'');
    if(raw.startsWith('+') && !/^1\d{10}$/.test(digits)) return null;
    const local=digits.length===11 && digits[0]==='1'?digits.slice(1):digits;
    return /^[2-9]\d{2}[2-9]\d{6}$/.test(local)?'+1'+local:null;
  }
  function validCode(value){return /^[0-9]{6}$/.test(String(value??'').trim());}
  const helpers=Object.freeze({normalizeUSPhone,validCode});
  if(typeof module==='object' && module.exports) module.exports=helpers;
  else root.ZOVRO_PASSWORDLESS_INPUT=helpers;
})(typeof globalThis==='object'?globalThis:this);
