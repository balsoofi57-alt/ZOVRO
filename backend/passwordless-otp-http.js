'use strict';
const {normalizeUSPhone,validCode}=require('../passwordless-input');
const PREFIX='/api/auth/passwordless/';
const validChallenge=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{16,256}$/.test(value);
const reply=(res,status,body,headers={})=>{
  res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',...headers});
  res.end(JSON.stringify(body));
};
function body(req) {
  return new Promise((resolve,reject)=>{
    let size=0, chunks=[];
    req.on('data',chunk=>{
      size+=chunk.length;
      if(size>4096){chunks=[];reject(413);return;}
      chunks.push(chunk);
    });
    req.once('end',()=>{
      if(size>4096)return;
      try {
        const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(!value||Array.isArray(value)||typeof value!=='object')throw new Error();
        resolve(value);
      }catch{reject(400);}
    });
    req.once('error',()=>reject(400));
  });
}
// Not loaded by server.js. The service is responsible for throttling, delivery,
// verification, account selection, and the existing session mechanism.
function createPasswordlessOtpRoute({enabled=false,service}={}) {
  return async function route(req,res,next){
    const path=new URL(req.url,'http://localhost').pathname;
    const operation=path===PREFIX+'start'?'start':path===PREFIX+'verify'?'verify':null;
    if(!operation)return next(req,res);
    if(enabled!==true||typeof service?.start!=='function'||typeof service?.verify!=='function'){
      req.resume();return reply(res,503,{error:'Verification unavailable.'});
    }
    if(req.method!=='POST'){req.resume();return reply(res,405,{error:'Method not allowed.'},{Allow:'POST'});}
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')){
      req.resume();return reply(res,415,{error:'JSON required.'});
    }
    let input;
    try { input=await body(req); } catch(status) {
      return reply(res,status,{error:'Invalid request.'});
    }
    try {
      if(operation==='start'){
        const phone=typeof input.phone==='string'?normalizeUSPhone(input.phone):null;
        if(!phone)return reply(res,400,{error:'Enter a valid US phone number.'});
        const challenge=await service.start({phone,req});
        if(!validChallenge(challenge))return reply(res,503,{error:'Verification unavailable.'});
        return reply(res,200,{challenge});
      }
      if(!validChallenge(input.challenge)||typeof input.code!=='string'||!validCode(input.code)){
        return reply(res,400,{error:'Enter your six-digit code.'});
      }
      const result=await service.verify({challenge:input.challenge,code:input.code.trim(),req,res});
      if(!result)return reply(res,401,{error:'Verification rejected.'});
      return reply(res,200,result);
    } catch {
      return reply(res,503,{error:'Verification unavailable.'});
    }
  };
}
module.exports={createPasswordlessOtpRoute};
