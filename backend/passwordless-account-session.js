'use strict';
const {normalizeUSPhone}=require('../passwordless-input');

function findEligibleAccount(db, phone, accountId){
  if(typeof phone!=='string'||normalizeUSPhone(phone)!==phone)return null;
  const matches=(db.users||[]).filter(user=>normalizeUSPhone(user.phone)===phone);
  if(matches.length!==1)return null;
  const user=matches[0];
  if(typeof user.id!=='string'||!user.id||
    (accountId!==undefined&&user.id!==accountId)||
    user.phoneVerified!==true||(user.accountStatus||'active')!=='active'||
    user.deletedAt||!['customer','provider'].includes(user.role))return null;
  return user;
}

// Bind an eligible account ID when issuing a challenge. Only the injected
// OTP implementation may return the consumed proof; never build it from input.
function createPasswordlessAccountSession({readDb,writeDb,token,safeUser,audit,consumeVerifiedChallenge}){
  if([readDb,writeDb,token,safeUser,audit,consumeVerifiedChallenge].some(fn=>typeof fn!=='function')){
    throw new TypeError('Missing passwordless session dependencies');
  }
  function eligibleAccountId(phone){
    return findEligibleAccount(readDb(),phone)?.id??null;
  }
  async function verify({challenge,code}){
    const verified=await consumeVerifiedChallenge({challenge,code});
    if(verified?.purpose!=='passwordless-login'||typeof verified.accountId!=='string'||!verified.accountId)return null;
    const db=readDb();
    const user=findEligibleAccount(db,verified.phone,verified.accountId);
    if(!user)return null;
    const publicUser=safeUser(user);
    const accessToken=token(user,db);
    audit(db,{uid:user.id},'login.passwordless');
    await writeDb(db);
    return {token:accessToken,user:publicUser};
  }
  return Object.freeze({eligibleAccountId,verify});
}
module.exports={createPasswordlessAccountSession};
