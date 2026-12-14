'use strict';
(function(root){
  function createPasswordlessClient(api,helpers){
    if(typeof api!=='function'||!helpers) throw new TypeError('Missing authentication dependencies');
    async function start(rawPhone){
      const phone=helpers.normalizeUSPhone(rawPhone);
      if(!phone) throw new Error('Enter a valid US phone number.');
      const result=await api('/auth/passwordless/start',{method:'POST',body:JSON.stringify({phone})});
      if(!result||typeof result.challenge!=='string'||!result.challenge) throw new Error('Verification is unavailable.');
      return {challenge:result.challenge};
    }
    async function verify(challenge,code){
      if(typeof challenge!=='string'||!challenge||!helpers.validCode(code)) throw new Error('Enter your six-digit code.');
      return api('/auth/passwordless/verify',{method:'POST',body:JSON.stringify({challenge,code:String(code).trim()})});
    }
    return Object.freeze({start,verify});
  }
  if(typeof module==='object'&&module.exports)module.exports=createPasswordlessClient;
  else root.ZOVRO_CREATE_PASSWORDLESS_CLIENT=createPasswordlessClient;
})(typeof globalThis==='object'?globalThis:this);
