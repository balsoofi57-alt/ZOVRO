'use strict';
const {createServer}=require('node:http');
const {once}=require('node:events');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createStagingPasswordlessFlow}=require('../backend/passwordless-staging-flow');
const {createPasswordlessOtpRoute}=require('../backend/passwordless-otp-http');
const {createPasswordlessAccountSession}=require('../backend/passwordless-account-session');
const createClient=require('../passwordless-api-client');
const helpers=require('../passwordless-input');

const phone='+13135550100', fixtureCode='012345', mockSid='VE'+'2'.repeat(32);
async function startPreview(){
  const database=new DatabaseSync(':memory:');
  let accounts={users:[{id:'preview-provider',name:'Demo Provider',role:'provider',phone,phoneVerified:true}],sessions:[],audit:[]};
  let sends=0;
  const verifyProvider={
    async start(to){assert.equal(to,phone);sends++;return mockSid;},
    async check({to,sid,code}){return to===phone&&sid===mockSid&&code===fixtureCode;}
  };
  const flow=createStagingPasswordlessFlow({db:database,verifyProvider,allowedPhones:[phone],
    createAccountSession:consumeVerifiedChallenge=>createPasswordlessAccountSession({
      readDb:()=>structuredClone(accounts),
      writeDb:next=>{accounts=structuredClone(next);},
      token:(user,db)=>{const token=randomUUID();db.sessions.push({token,userId:user.id});return token;},
      safeUser:({id,role})=>({id,role}),audit:(db,_actor,action)=>db.audit.push(action),consumeVerifiedChallenge
    })});
  const route=createPasswordlessOtpRoute({enabled:true,service:flow});
  const files=new Map([
    ['/',['preview/passwordless.html','text/html']],
    ['/passwordless-input.js',['passwordless-input.js','application/javascript']],
    ['/passwordless-api-client.js',['passwordless-api-client.js','application/javascript']],
    ['/preview/passwordless-ui.js',['preview/passwordless-ui.js','application/javascript']]
  ]);
  function previewUi(req,res){
    if(req.method==='GET'&&files.has(req.url)){
      const [path,type]=files.get(req.url);
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'",
        'X-Content-Type-Options':'nosniff'});
      res.end(readFileSync(join(__dirname,'..',path)));return;
    }
    if(req.url==='/api/preview/session'&&['POST','GET'].includes(req.method)){
      const bearer=/^Bearer ([a-f0-9-]{36})$/.exec(req.headers.authorization||'')?.[1];
      const cookie=/(?:^|;\s*)zovro_fixture=([a-f0-9-]{36})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
      const token=req.method==='POST'?bearer:cookie;
      const user=token&&accounts.users.find(u=>accounts.sessions.some(s=>s.token===token&&s.userId===u.id));
      const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
      if(user&&req.method==='POST')headers['Set-Cookie']='zovro_fixture='+token+'; HttpOnly; SameSite=Strict; Path=/api/preview/session';
      res.writeHead(user?200:401,headers);
      res.end(JSON.stringify(user?{user:{id:user.id,role:user.role}}:{error:'Sign in required'}));return;
    }
    res.writeHead(404,{'Cache-Control':'no-store'});res.end();
  }
  const server=createServer((req,res)=>route(req,res,previewUi).catch(()=>{
    if(!res.headersSent)res.writeHead(500);res.end();
  }));
  server.listen(0,'127.0.0.1');
  try{await once(server,'listening');}
  catch(error){database.close();throw error;}
  return {url:'http://127.0.0.1:'+server.address().port,
    evidence:()=>({sessions:accounts.sessions.length,simulatedMessages:sends}),
    async close(){await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});database.close();}
  };
}
async function run(){
  const preview=await startPreview();
  if(process.argv.includes('--serve')){
    console.log('Local-only ZOVRO fixture preview:',preview.url);
    console.log('Synthetic phone:',phone,'Simulated code:',fixtureCode,'No SMS will be sent.');
    let closing=false;
    const close=async()=>{if(!closing){closing=true;await preview.close();}};
    process.once('SIGINT',close);process.once('SIGTERM',close);
    return;
  }
  try {
    const client=createClient(async(path,options)=>{
      const response=await fetch(preview.url+'/api'+path,{
        ...options,headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(5000)
      });
      if(!response.ok)throw new Error('HTTP '+response.status);
      return response.json();
    },helpers);
    const {challenge}=await client.start('(313) 555-0100');
    await assert.rejects(client.verify(challenge,'000000'),/HTTP 401/);
    const result=await client.verify(challenge,fixtureCode);
    assert.deepEqual(result.user,{id:'preview-provider',role:'provider'});
    assert.ok(result.token);
    await assert.rejects(client.verify(challenge,fixtureCode),/HTTP 401/);
    assert.deepEqual(preview.evidence(),{sessions:1,simulatedMessages:1});
    console.log('PASS: one simulated message, one provider session; wrong code and replay denied.');
  } finally {await preview.close();}
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});
