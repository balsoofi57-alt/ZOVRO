'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createStagingPasswordlessFlow}=require('../backend/passwordless-staging-flow');
const {createPasswordlessAccountSession}=require('../backend/passwordless-account-session');
const {createTwilioVerifyAdapter}=require('../backend/passwordless-twilio-verify');
const phone='+13135550100', sid='VE'+'2'.repeat(32), serviceSid='VA'+'0'.repeat(32);
function fixture(t){
  const store=new DatabaseSync(':memory:');t.after(()=>store.close());
  let now=1000, accountDb={users:[{id:'fixture',phone,role:'provider',phoneVerified:true}],sessions:[],audit:[]};
  let calls=0, starts=0;
  const fetchImpl=async (url,opts)=>{
    const start=url.endsWith('/Verifications');
    if(start)starts++;else calls++;
    const pass=!start&&opts.body.get('Code')==='012345';
    return Response.json({service_sid:serviceSid,sid,to:phone,channel:'sms',
      status:pass?'approved':'pending',valid:pass});
  };
  const adapter=createTwilioVerifyAdapter({serviceSid,apiKeySid:'SK'+'1'.repeat(32),
    apiKeySecret:'fixture-no-real-credentials',fetchImpl});
  const flow=createStagingPasswordlessFlow({db:store,verifyProvider:adapter,allowedPhones:[phone],now:()=>now,
    createAccountSession: consumeVerifiedChallenge=>createPasswordlessAccountSession({
      readDb:()=>structuredClone(accountDb),writeDb:value=>{accountDb=value;},
      token:(user,db)=>{db.sessions.push(user.id);return 'fixture-session';},
      safeUser:user=>({id:user.id,role:user.role}),audit:db=>db.audit.push('login.passwordless'),
      consumeVerifiedChallenge})});
  return {flow,tick:ms=>{now+=ms;},sessions:()=>accountDb.sessions,count:()=>[starts,calls]};
}
test('provider, challenge store and account session compose; concurrent checks issue one session',async t=>{
  const f=fixture(t), challenge=await f.flow.start({phone});
  assert.notEqual(challenge,sid);
  assert.equal(await f.flow.verify({challenge,code:'000000'}),null);
  const results=await Promise.all([f.flow.verify({challenge,code:'012345'}),f.flow.verify({challenge,code:'012345'})]);
  assert.equal(results.filter(Boolean).length,1);
  assert.deepEqual(results.find(Boolean),{token:'fixture-session',user:{id:'fixture',role:'provider'}});
  assert.equal(await f.flow.verify({challenge,code:'012345'}),null);
  assert.deepEqual(f.sessions(),['fixture']);assert.deepEqual(f.count(),[1,2]);
});
test('allowlist, challenge expiry and per-number cooldown stop provider calls',async t=>{
  const f=fixture(t);
  await assert.rejects(f.flow.start({phone:'+13135550101'}),/unavailable/);
  const challenge=await f.flow.start({phone});
  await assert.rejects(f.flow.start({phone}),/unavailable/);
  f.tick(300001);
  assert.equal(await f.flow.verify({challenge,code:'012345'}),null);
  assert.notEqual(await f.flow.start({phone}),challenge);
  assert.deepEqual(f.count(),[2,0]);assert.deepEqual(f.sessions(),[]);
});
test('stops checking after five wrong attempts',async t=>{
  const f=fixture(t), challenge=await f.flow.start({phone});
  for(let i=0;i<5;i++)assert.equal(await f.flow.verify({challenge,code:'000000'}),null);
  assert.equal(await f.flow.verify({challenge,code:'012345'}),null);
  assert.deepEqual(f.count(),[1,5]);assert.deepEqual(f.sessions(),[]);
});
test('app client reaches paired staging routes and receives one existing session over HTTP',async t=>{
  const http=require('node:http');
  const {once}=require('node:events');
  const {createPasswordlessOtpRoute}=require('../backend/passwordless-otp-http');
  const createClient=require('../passwordless-api-client');
  const f=fixture(t);
  const route=createPasswordlessOtpRoute({enabled:true,service:f.flow});
  const server=http.createServer((req,res)=>{
    route(req,res,(_req,r)=>{r.writeHead(404);r.end();}).catch(()=>{res.writeHead(500);res.end();});
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const client=createClient(async(path,opts)=>{
    const res=await fetch('http://127.0.0.1:'+server.address().port+'/api'+path,{
      ...opts,headers:{'Content-Type':'application/json'}
    });
    assert.equal(res.headers.get('cache-control'),'no-store');
    if(!res.ok)throw new Error(String(res.status));
    return res.json();
  },require('../passwordless-input'));
  const {challenge}=await client.start('(313) 555-0100');
  const {user}=await client.verify(challenge,'012345');
  assert.deepEqual(user,{id:'fixture',role:'provider'});
  await assert.rejects(client.verify(challenge,'012345'),/401/);
  assert.deepEqual(f.sessions(),['fixture']);assert.deepEqual(f.count(),[1,1]);
});
