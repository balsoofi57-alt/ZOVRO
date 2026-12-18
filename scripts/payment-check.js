'use strict';
const crypto=require('crypto');
process.env.ZOVRO_PLATFORM_FEE_BPS='1500';
process.env.STRIPE_WEBHOOK_SECRET='whsec_test_zovro';
delete process.env.STRIPE_SECRET_KEY;
const payments=require('../backend/payments');
const split=payments.moneySplit(10000);
if(split.amountCents!==10000||split.platformFeeCents!==1500||split.providerAmountCents!==8500)throw new Error('Fee split calculation failed');
if(payments.configured())throw new Error('Stripe should remain disabled without a secret key');
const event={id:'evt_test',type:'payment_intent.succeeded',data:{object:{id:'pi_test',metadata:{zovro_request_id:'req_test'}}}};
const raw=JSON.stringify(event),t=Math.floor(Date.now()/1000),sig=crypto.createHmac('sha256',process.env.STRIPE_WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex');
const parsed=payments.verifyWebhook(raw,`t=${t},v1=${sig}`);
if(parsed.id!=='evt_test')throw new Error('Webhook verification failed');
let rejected=false;try{payments.verifyWebhook(raw,`t=${t},v1=${'0'.repeat(64)}`)}catch{rejected=true}if(!rejected)throw new Error('Invalid webhook signature was accepted');
console.log('ZOVRO Stripe payment safety check passed.');

// Regression guard: both quote routes must reject price changes during pending payment.
const assert=require('node:assert/strict');

// Signed but malformed timestamps must not bypass the replay tolerance.
for(const badTimestamp of ['not-a-number','NaN',String(t)+'.5','0x'+t.toString(16),'1e9','-1','0',String(Number.MAX_SAFE_INTEGER+1),String(t-301),String(t+301)]){
  const signed=crypto.createHmac('sha256',process.env.STRIPE_WEBHOOK_SECRET).update(`${badTimestamp}.${raw}`).digest('hex');
  assert.throws(()=>payments.verifyWebhook(raw,`t=${badTimestamp},v1=${signed}`),/timestamp/);
}
assert.throws(()=>payments.verifyWebhook(raw,`t=${t},v1=${sig}zz`),/signature/i);
assert.equal(payments.verifyWebhook(raw,`t=${t},v1=${'0'.repeat(64)},v1=${sig}`).id,'evt_test');
console.log('ZOVRO webhook timestamp and signature formatting checks passed.');

const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../backend/server-payments.js'),'utf8');
const changeOrder=source.slice(source.indexOf('const changeOrder='),source.indexOf('const approveOrder='));
assert.match(changeOrder,/if\(\['payment_pending','paid_held','released','refund_pending','partially_refunded','refunded','transfer_reversed'\]\.includes\(r\.paymentState\)\)return json\(res,409/,'Change orders must reject pending payments');
console.log('ZOVRO pending-payment change-order source guard passed.');

const quoteRoute=source.slice(source.indexOf('const quote='),source.indexOf('const changeOrder='));
assert.match(quoteRoute,/if\(\['payment_pending','paid_held','released','refund_pending','partially_refunded','refunded','transfer_reversed'\]\.includes\(r\.paymentState\)\)return json\(res,409/,'Quotes must reject pending payments');

async function retryKeysCheck(){
  process.env.STRIPE_SECRET_KEY='sk_test_mock_only';
  delete require.cache[require.resolve('../backend/payments')];
  const p=require('../backend/payments');
  const originalFetch=global.fetch;
  const calls=[];
  global.fetch=async (url,options)=>{calls.push({url,key:options.headers['idempotency-key'],body:options.body});return {ok:true,json:async()=>({id:'pi_mock'})}};
  try{
    const args={requestId:'req_mock',customerId:'customer_mock',providerId:'provider_mock',amountCents:1000,stripeCustomerId:'cus_mock'};
    for(const fn of [()=>p.createPaymentIntent(args),()=>p.createTipPaymentIntent(args),()=>p.createTransfer({requestId:args.requestId,providerAccountId:'acct_mock',amountCents:850,chargeId:'ch_mock'}),()=>p.createRefund({requestId:args.requestId,paymentIntentId:'pi_mock',amountCents:100})]){
      await fn();await fn();
      const [a,b]=calls.slice(-2);
      assert.ok(a.key);assert.equal(a.key,b.key);assert.equal(a.body,b.body);
    }
    assert.equal(new Set(calls.map(c=>c.key)).size,4);
    const before=calls.length;
    for(const amountCents of [0,-1,1.5,null,'100',NaN,Infinity,Number.MAX_SAFE_INTEGER+1]){
      await assert.rejects(()=>p.createRefund({requestId:'req_mock',paymentIntentId:'pi_mock',amountCents}),/Refund amount/);
    }
    assert.equal(calls.length,before,'Invalid refund amount must never reach Stripe');
    await p.createRefund({requestId:'req_mock',paymentIntentId:'pi_mock'});
    assert.equal(new URLSearchParams(calls.at(-1).body).has('amount'),false);
    await p.createRefund({requestId:'req_mock',paymentIntentId:'pi_mock',amountCents:100});
    assert.equal(new URLSearchParams(calls.at(-1).body).get('amount'),'100');
    console.log('Mock Stripe retry keys and refund amount validation passed.');
  }finally{global.fetch=originalFetch;delete process.env.STRIPE_SECRET_KEY;}
}
retryKeysCheck().catch(e=>{console.error(e);process.exitCode=1});
