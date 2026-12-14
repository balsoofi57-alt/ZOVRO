'use strict';
const {readFileSync}=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const test=require('node:test');
const assert=require('node:assert/strict');
const client=readFileSync(path.join(__dirname,'../payment-client.js'),'utf8');

function load({platform='ios',cfg={},settings={},paymentResult='paymentSheetCompleted'}={}){
  const calls=[];
  const plugin={
    initialize:async ()=>calls.push('initialize'),
    createPaymentSheet:async options=>calls.push(options),
    presentPaymentSheet:async ()=>({paymentResult}),
  };
  const window={ZOVRO_CONFIG:cfg,Capacitor:{getPlatform:()=>platform,Plugins:{Stripe:plugin}}};
  vm.runInNewContext(client,{window,fetch:async (url,req)=>{
    calls.push([new URL(url).pathname,req.method]);
    return {ok:true,json:async()=>url.endsWith('/config')?{
      publishableKey:'pk_test_fixture',stripeTestMode:true,applePayEnabled:true,
      applePayMerchantId:'merchant.example.fixture',googlePayEnabled:true,...settings
    }:{clientSecret:'fixture'}};
  }});
  return {payments:window.ZOVRO_PAYMENTS,calls};
}
function sheet(calls){return calls.find(c=>typeof c==='object'&&!Array.isArray(c));}

test('test-only iOS checkout adds Apple Pay to the existing Stripe sheet after the request',async()=>{
  const {payments,calls}=load({cfg:{paymentSandboxOnly:true}});
  assert.equal((await payments.payRequest('fixture')).paymentResult,'paymentSheetCompleted');
  assert.deepEqual(calls[2],['/api/requests/fixture/payment-intent','POST']);
  assert.equal(sheet(calls).enableApplePay,true);
  assert.equal(sheet(calls).applePayMerchantId,'merchant.example.fixture');
  assert.equal(sheet(calls).enableGooglePay,undefined);
});
test('test-only client rejects an unverified server or a live publishable key before creating an intent',async()=>{
  for(const settings of [{stripeTestMode:false},{publishableKey:'pk_live_fixture'},{stripeTestMode:undefined}]){
    const {payments,calls}=load({cfg:{paymentSandboxOnly:true},settings});
    await assert.rejects(payments.payRequest('fixture'),/test mode must be verified/);
    assert.deepEqual(calls,[['/api/payments/config','GET']]);
  }
});
test('Apple Pay stays off on Android, with invalid configuration, or with the feature disabled',async()=>{
  for(const fixture of [{platform:'android'},{settings:{applePayMerchantId:'invalid'}},{settings:{applePayEnabled:false}}]){
    const {payments,calls}=load(fixture);
    assert.equal((await payments.capabilities()).applePay,false);
    await payments.payRequest('fixture');
    assert.equal(sheet(calls).enableApplePay,undefined);
  }
});
test('cancelled, failed or unknown native responses are not accepted for payment or tip',async()=>{
  for(const paymentResult of ['paymentSheetCanceled','paymentSheetFailed','unknown',undefined]){
    const fixture={paymentResult:paymentResult??null};
    await assert.rejects(load(fixture).payments.payRequest('fixture'),/cancelled|could not be confirmed/);
    await assert.rejects(load(fixture).payments.tipRequest('fixture',100),/cancelled|could not be confirmed/);
  }
});

test('server reports test mode only when both Stripe keys are test keys',()=>{
  const source=readFileSync(path.join(__dirname,'../backend/server-mobile-payments.js'),'utf8');
  function config(secret,publishable){
    const http={createServer:handler=>handler};
    vm.runInNewContext(source,{
      require:name=>name==='http'?http:name==='./payments'?{
        configured:()=>/^sk_(test|live)_/.test(secret),webhookConfigured:()=>true,currency:'usd',feeBps:()=>0
      }:undefined,
      process:{env:{STRIPE_SECRET_KEY:secret,STRIPE_PUBLISHABLE_KEY:publishable}},URL
    });
    let body;
    const route=http.createServer(()=>assert.fail('config route missing'));
    route({url:'/api/payments/config',method:'GET'},{writeHead(){},end(output){body=JSON.parse(output)}});
    return body;
  }
  const success=config('sk_test_fixture','pk_test_fixture');
  assert.equal(success.stripeTestMode,true);
  assert.equal('secretKey' in success,false);
  assert.equal(config('sk_live_fixture','pk_test_fixture').stripeTestMode,false);
  assert.equal(config('sk_test_fixture','pk_live_fixture').stripeTestMode,false);
  assert.equal(config('','pk_test_fixture').stripeTestMode,false);
});
