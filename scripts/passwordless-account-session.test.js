'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const src=fs.readFileSync(path.join(__dirname,'../backend/server-core.js'),'utf8');
const statement=prefix=>{
  const line=src.split('\n').find(value=>value.startsWith(prefix));
  assert.ok(line,prefix);
  return line;
};
const phone='+13135550100';
function account(overrides={}) {
  return {id:'fixture-existing',name:'Fixture',phone:'313-555-0100',role:'provider',
    accountStatus:'active',phoneVerified:true,passwordHash:'not-public',...overrides};
}
function fixture(users=[account()],options={}){
  let db={users,deviceSessions:[],audit:[]};
  const readDb=()=>structuredClone(db);
  const writeDb=next=>{if(options.failWrite)throw new Error('Write failed');db=structuredClone(next);};
  const hook=src.match(/^function createOtpAccountSession\(consumeVerifiedChallenge\)\{[\s\S]*?^\}/m)?.[0];
  assert.ok(hook);
  const actual=vm.runInNewContext([
    statement('const b64='),statement('function token('),statement('function auth('),
    statement('const safeUser='),statement('function audit('),hook,'({auth,createOtpAccountSession});'
  ].join('\n'),{Buffer,crypto,readDb,writeDb,SECRET:'fixture-only-session-secret',servicesFor:()=>[],
    require:name=>{
      assert.equal(name,'./passwordless-account-session');
      return require('../backend/passwordless-account-session');
    }});
  let used=false;
  const service=actual.createOtpAccountSession(async ({challenge,code})=>{
    if(used||challenge!=='fixture-challenge'||code!=='012345')return null;
    used=true;
    return {accountId:options.boundId??'fixture-existing',phone,purpose:options.purpose??'passwordless-login'};
  });
  const verify=(code='012345')=>service.verify({challenge:'fixture-challenge',code});
  const authenticate=token=>actual.auth({headers:{authorization:'Bearer '+token}});
  return {readDb,writeDb,service,verify,authenticate};
}
test('verified OTP issues the existing ZOVRO token and preserves the provider role',async ()=>{
  const f=fixture();
  assert.equal(f.service.eligibleAccountId(phone),'fixture-existing');
  const result=await f.verify();
  assert.equal(result.user.id,'fixture-existing');
  assert.equal(result.user.role,'provider');
  assert.equal(result.user.passwordHash,undefined);
  assert.equal(f.authenticate(result.token).uid,'fixture-existing');
  assert.equal(f.authenticate(result.token).role,'provider');
  assert.equal(f.readDb().deviceSessions.length,1);
  assert.equal(f.readDb().audit[0].action,'login.passwordless');
  assert.equal(await f.verify(),null);
});
test('unverified, inactive, duplicate, deleted and privileged accounts get no session',async ()=>{
  const inputs=[[account({phoneVerified:false})],[account({accountStatus:'suspended'})],
    [account(),account({id:'duplicate'})],[account({deletedAt:'2026-01-01'})],[account({role:'admin'})]];
  for(const users of inputs){
    const f=fixture(users);
    assert.equal(f.service.eligibleAccountId(phone),null);
    assert.equal(await f.verify(),null);
    assert.equal(f.readDb().deviceSessions.length,0);
  }
});
test('wrong code, recovery proof, and phone reassignment cannot issue a session',async ()=>{
  for(const [options,code] of [[{},'000000'],[{purpose:'recovery'},'012345'],[{boundId:'previous-owner'},'012345']]){
    const f=fixture(undefined,options);
    assert.equal(await f.verify(code),null);
    assert.equal(f.readDb().deviceSessions.length,0);
  }
});
test('storage failure never returns a token; deletion of a stored session revokes access',async ()=>{
  const broken=fixture(undefined,{failWrite:true});
  await assert.rejects(broken.verify(),/Write failed/);
  assert.equal(broken.readDb().deviceSessions.length,0);
  const f=fixture();
  const {token}=await f.verify();
  const db=f.readDb();
  db.deviceSessions=[];
  f.writeDb(db);
  assert.equal(f.authenticate(token),null);
});
