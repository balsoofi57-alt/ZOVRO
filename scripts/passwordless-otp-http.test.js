'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const {createPasswordlessOtpRoute}=require('../backend/passwordless-otp-http');
const createClient=require('../passwordless-api-client');
const helpers=require('../passwordless-input');
async function harness(t,options){
  const route=createPasswordlessOtpRoute(options);
  const server=http.createServer((req,res)=>route(req,res,(_req,r)=>{
    r.writeHead(200,{'Content-Type':'application/json'});
    r.end(JSON.stringify({legacy:true}));
  }).catch(()=>{res.statusCode=500;res.end();}));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const origin='http://127.0.0.1:'+server.address().port;
  const request=(path,opts)=>fetch(origin+'/api'+path,opts);
  const client=createClient(async(path,opts)=>{
    const res=await request(path,{...opts,headers:{'Content-Type':'application/json'}});
    assert.equal(res.headers.get('cache-control'),'no-store');
    if(!res.ok)throw new Error(String(res.status));
    return res.json();
  },helpers);
  return {client,request};
}
test('existing client completes OTP over HTTP with a fake SMS outbox and an existing fixture account',async t=>{
  let used=false;
  const outbox=[], id='fixture-challenge-01';
  const account={id:'existing-fixture-provider',role:'provider'};
  const {client,request}=await harness(t,{enabled:true,service:{
    async start({phone}){outbox.push({phone,code:'012345'});return id;},
    async verify({challenge,code}){if(used||challenge!==id||code!=='012345')return null;used=true;return {account};}
  }});
  const {challenge}=await client.start('(313) 555-0100');
  assert.deepEqual(outbox,[{phone:'+13135550100',code:'012345'}]);
  await assert.rejects(client.verify(challenge,'000000'),/401/);
  assert.deepEqual(await client.verify(challenge,outbox[0].code),{account});
  await assert.rejects(client.verify(challenge,outbox[0].code),/401/);
  assert.deepEqual(await (await request('/auth/login',{method:'POST'})).json(),{legacy:true});
});
test('disabled route does not invoke the OTP service and leaves other endpoints to the existing router',async t=>{
  let called=false;
  const {client,request}=await harness(t,{service:{start(){called=true;},verify(){called=true;}}});
  await assert.rejects(client.start('3135550100'),/503/);
  assert.equal(called,false);
  assert.deepEqual(await (await request('/auth/login',{method:'POST'})).json(),{legacy:true});
});
test('malformed and oversized payloads are rejected before reaching the service',async t=>{
  let called=false;
  const {request}=await harness(t,{enabled:true,service:{start(){called=true;},verify(){called=true;}}});
  const path='/auth/passwordless/start', headers={'Content-Type':'application/json'};
  assert.equal((await request(path,{method:'POST',headers,body:'[]'})).status,400);
  assert.equal((await request(path,{method:'POST',headers,body:'A'.repeat(4200)})).status,413);
  assert.equal((await request(path,{method:'POST',headers:{'Content-Type':'text/plain'},body:'{}'})).status,415);
  assert.equal((await request(path)).status,405);
  assert.equal(called,false);
});
