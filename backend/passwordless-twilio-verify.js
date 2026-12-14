'use strict';
const {normalizeUSPhone,validCode}=require('../passwordless-input');
const verificationId=/^VE[\da-f]{32}$/i;
const serviceIdPattern=/^VA[\da-f]{32}$/i;
const apiKeyPattern=/^SK[\da-f]{32}$/i;

// Deliberately has no process.env defaults. Only an explicitly configured
// staging deployment should instantiate this adapter with scoped credentials.
function createTwilioVerifyAdapter({serviceSid,apiKeySid,apiKeySecret,fetchImpl=globalThis.fetch}={}){
  if(!serviceIdPattern.test(serviceSid||'')||!apiKeyPattern.test(apiKeySid||'')||
    typeof apiKeySecret!=='string'||apiKeySecret.length<20||typeof fetchImpl!=='function'){
    throw new Error('Twilio Verify is not configured.');
  }
  const auth='Basic '+Buffer.from(apiKeySid+':'+apiKeySecret).toString('base64');
  async function post(action,fields){
    try {
      return await fetchImpl('https://verify.twilio.com/v2/Services/'+serviceSid+'/'+action,{
        method:'POST',redirect:'error',
        headers:{Authorization:auth,'Content-Type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams(fields),signal:AbortSignal.timeout(5000)
      });
    } catch { throw new Error('Twilio Verify unavailable.'); }
  }
  async function payload(response){
    try{return await response.json();}
    catch{throw new Error('Twilio Verify unavailable.');}
  }
  const matches=(data,sid,to)=>data?.service_sid===serviceSid&&data?.sid===sid&&
    data?.channel==='sms'&&data?.to===to;
  function requirePhone(to){
    if(typeof to!=='string'||normalizeUSPhone(to)!==to)throw new Error('Invalid verification phone.');
  }
  async function start(to){
    requirePhone(to);
    const response=await post('Verifications',{To:to,Channel:'sms'});
    if(!response.ok)throw new Error('Twilio Verify unavailable.');
    const data=await payload(response);
    if(!verificationId.test(data?.sid||'')||!matches(data,data.sid,to)||data.status!=='pending'){
      throw new Error('Twilio Verify unavailable.');
    }
    return data.sid;
  }
  async function check({sid,to,code}){
    requirePhone(to);
    if(!verificationId.test(sid||'')||typeof code!=='string'||!validCode(code))return false;
    const response=await post('VerificationCheck',{VerificationSid:sid,Code:code.trim()});
    if(response.status===404)return false;
    if(!response.ok)throw new Error('Twilio Verify unavailable.');
    const data=await payload(response);
    return matches(data,sid,to)&&data.status==='approved'&&data.valid===true;
  }
  return Object.freeze({start,check});
}
module.exports={createTwilioVerifyAdapter};
