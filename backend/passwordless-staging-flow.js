'use strict';
const {randomBytes}=require('node:crypto');
const {normalizeUSPhone}=require('../passwordless-input');
const PURPOSE='passwordless-login';

// Isolated staging only. The caller owns a dedicated SQLite database and
// supplies synthetic account numbers. No production bootstrap imports this.
function createStagingPasswordlessFlow({db,verifyProvider,createAccountSession,allowedPhones,now=Date.now}){
  if(!db||!Array.isArray(allowedPhones)||!allowedPhones.length||
    allowedPhones.some(p=>typeof p!=='string'||normalizeUSPhone(p)!==p)||
    typeof verifyProvider?.start!=='function'||typeof verifyProvider?.check!=='function'||
    typeof createAccountSession!=='function')throw new Error('Incomplete staging configuration.');
  const allow=new Set(allowedPhones);
  db.exec(`CREATE TABLE IF NOT EXISTS staging_otp (
    id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, account_id TEXT, sid TEXT,
    issued INTEGER NOT NULL, expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'starting'
  )`);
  const insert=db.prepare(`INSERT INTO staging_otp(id,phone,account_id,issued,expires) VALUES(?,?,?,?,?)
    ON CONFLICT(phone) DO UPDATE SET id=excluded.id,account_id=excluded.account_id,sid=NULL,
    issued=excluded.issued,expires=excluded.expires,attempts=0,state='starting'
    WHERE staging_otp.expires<=excluded.issued`);
  const ready=db.prepare("UPDATE staging_otp SET sid=?,state='ready' WHERE id=? AND state='starting' AND expires>?");
  const claim=db.prepare("UPDATE staging_otp SET state='checking', attempts=attempts+1 WHERE id=? AND state='ready' AND expires>? AND attempts<5 RETURNING phone,account_id,sid");
  const release=db.prepare("UPDATE staging_otp SET state='ready' WHERE id=? AND state='checking'");
  const consume=db.prepare("UPDATE staging_otp SET state='closed',sid=NULL WHERE id=? AND state='checking' AND expires>?");
  const close=db.prepare("UPDATE staging_otp SET state='closed',sid=NULL WHERE id=?");
  const account=createAccountSession(async ({challenge,code})=>{
    const row=claim.get(challenge,now());
    if(!row)return null;
    let approved;
    try{approved=await verifyProvider.check({sid:row.sid,to:row.phone,code});}
    catch(error){close.run(challenge);throw error;}
    if(approved!==true){release.run(challenge);return null;}
    if(!consume.run(challenge,now()).changes){close.run(challenge);return null;}
    return {accountId:row.account_id,phone:row.phone,purpose:PURPOSE};
  });
  async function start({phone}){
    if(!allow.has(phone))throw new Error('Verification unavailable.');
    const id=randomBytes(32).toString('base64url');
    const timestamp=now(), candidate=account.eligibleAccountId(phone);
    if(!insert.run(id,phone,candidate,timestamp,timestamp+300000).changes){
      throw new Error('Verification unavailable.');
    }
    if(!candidate){close.run(id);return id;}
    try {
      const sid=await verifyProvider.start(phone);
      if(typeof sid!=='string'||!/^VE[\da-f]{32}$/i.test(sid)||!ready.run(sid,id,now()).changes) {
        throw new Error('Verification unavailable.');
      }
      return id;
    } catch (error) {close.run(id);throw error;}
  }
  return Object.freeze({start,verify:account.verify});
}
module.exports={createStagingPasswordlessFlow};
