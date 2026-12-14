'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createTwilioVerifyAdapter}=require('../backend/passwordless-twilio-verify');
const serviceSid='VA'+'0'.repeat(32), apiKeySid='SK'+'1'.repeat(32), sid='VE'+'2'.repeat(32);
const to='+13135550100', apiKeySecret='fixture-not-a-real-secret';
const base={service_sid:serviceSid,sid,to,channel:'sms'};
function fixture(responses){
  const calls=[];
  const fetchImpl=async (url,options)=>{
    calls.push({url,method:options.method,form:Object.fromEntries(options.body),redirect:options.redirect});
    const next=responses.shift();
    if(next instanceof Error)throw next;
    return new Response(next?.body===undefined?null:JSON.stringify(next.body),{status:next?.status??200});
  };
  return {calls,adapter:createTwilioVerifyAdapter({serviceSid,apiKeySid,apiKeySecret,fetchImpl})};
}
test('starts SMS verification and checks the same verification SID with a leading zero',async ()=>{
  const {calls,adapter}=fixture([{body:{...base,status:'pending'}},{body:{...base,status:'approved',valid:true}}]);
  assert.equal(await adapter.start(to),sid);
  assert.equal(await adapter.check({sid,to,code:'012345'}),true);
  assert.deepEqual(calls.map(c=>[c.method,c.url.split('/').at(-1),c.form,c.redirect]),[
    ['POST','Verifications',{To:to,Channel:'sms'},'error'],
    ['POST','VerificationCheck',{VerificationSid:sid,Code:'012345'},'error']
  ]);
});
test('never accepts pending, expired, mismatched, or non-SMS response',async ()=>{
  const scenarios=[
    {body:{...base,status:'pending',valid:false}}, {status:404},
    {body:{...base,to:'+13135550101',status:'approved',valid:true}},
    {body:{...base,channel:'email',status:'approved',valid:true}},
    {body:{...base,sid:'VE'+'4'.repeat(32),status:'approved',valid:true}},
    {body:{...base,service_sid:'VA'+'9'.repeat(32),status:'approved',valid:true}}
  ];
  const {adapter}=fixture(scenarios);
  for(let i=0;i<6;i++)assert.equal(await adapter.check({sid,to,code:'012345'}),false);
});
test('rejects missing config, mismatched start, invalid input and sanitizes transport errors',async ()=>{
  assert.throws(()=>createTwilioVerifyAdapter(),/not configured/);
  const {calls,adapter}=fixture([{body:{...base,channel:'call',status:'pending'}},new Error('provider details')]);
  await assert.rejects(adapter.start('3135550100'),/Invalid verification phone/);
  assert.equal(await adapter.check({sid,to,code:'12345'}),false);
  assert.equal(calls.length,0);
  for(let i=0;i<2;i++)await assert.rejects(adapter.start(to),{message:'Twilio Verify unavailable.'});
});
