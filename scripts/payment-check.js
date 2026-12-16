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
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../backend/server-payments.js'),'utf8');
const changeOrder=source.slice(source.indexOf('const changeOrder='),source.indexOf('const approveOrder='));
assert.match(changeOrder,/if\(\['payment_pending','paid_held','released','refund_pending'\]\.includes\(r\.paymentState\)\)return json\(res,409/,'Change orders must reject pending payments');
console.log('ZOVRO pending-payment change-order source guard passed.');

const quoteRoute=source.slice(source.indexOf('const quote='),source.indexOf('const changeOrder='));
assert.match(quoteRoute,/if\(\['payment_pending','paid_held','released','refund_pending'\]\.includes\(r\.paymentState\)\)return json\(res,409/,'Quotes must reject pending payments');
