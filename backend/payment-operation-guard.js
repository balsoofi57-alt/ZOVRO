'use strict';
// Process-local guard only; durable cross-instance reservations are required before release.
function createPaymentOperationGuard(){
 const active=new Set();
 return async function run(requestId,action){
  if(typeof requestId!=='string'||!requestId.trim()||typeof action!=='function')throw new TypeError('Invalid payment operation');
  if(active.has(requestId)){const e=new Error('Payment operation already in progress');e.code='PAYMENT_BUSY';throw e;}
  active.add(requestId);
  try{return await action();}finally{active.delete(requestId);}
 };
}
module.exports={createPaymentOperationGuard};
