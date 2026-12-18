'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {Readable} = require('node:stream');
const {test} = require('node:test');

function deferred(){
  let resolve;
  const promise=new Promise(r=>{resolve=r;});
  return {promise,resolve};
}

function harness(request,{holdRefund=false}={}){
  const secret='regression-only';
  const state={
    requests:[{id:'req_1',customerId:'customer',providerId:'provider',quotedAmountCents:1000,providerAmountCents:900,...request}],
    users:[{id:'customer',stripeCustomerId:'cus_mock'},{id:'provider',stripeRecipientAccountId:'acct_mock',stripePayoutsEnabled:true}],
    deviceSessions:['customer','provider'].map(role=>({id:role,userId:role,expiresAt:Date.now()+60000})),
    audit:[],notifications:[]
  };
  const entered=deferred(), release=deferred();
  const calls=[],refundAmounts=[];
  const stripe={
    configured:()=>true, currency:'usd',
    moneySplit:amountCents=>({amountCents,platformFeeCents:100,providerAmountCents:amountCents-100}),
    createEphemeralKey:async()=>({secret:'mock'}),
    createPaymentIntent:async({amountCents})=>{
      calls.push('intent'); entered.resolve(); await release.promise;
      return {intent:{id:'pi_mock',status:'requires_payment_method',client_secret:'mock'},split:{amountCents,platformFeeCents:100,providerAmountCents:amountCents-100}};
    },
    createTipPaymentIntent:async({amountCents})=>{calls.push('tip');return {intent:{id:'pi_tip_mock',status:'requires_payment_method',client_secret:'mock'},amountCents,providerAmountCents:amountCents};},
    createTransfer:async()=>{
      calls.push('transfer'); entered.resolve(); await release.promise;
      return {id:'tr_mock'};
    },
    createRefund:async({amountCents})=>{calls.push('refund');refundAmounts.push(amountCents);if(holdRefund){entered.resolve();await release.promise;}return {id:'re_mock',status:'pending'};}
  };
  let router;
  const fakeHttp={createServer:handler=>{router=handler;return {};}};
  const database={readDb:()=>structuredClone(state),writeDb:d=>Object.assign(state,structuredClone(d))};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../backend/server-payments.js'),'utf8'),{
    require(name){
      if(name==='http')return fakeHttp;
      if(name==='crypto')return crypto;
      if(name==='./payments')return stripe;
      if(name==='./database')return database;
      if(name==='./payment-event-state')return {};
      if(name==='./payment-event-queue')return require('../backend/payment-event-queue');
      if(name==='./server-core'){fakeHttp.createServer((req,res)=>{res.writeHead(404);res.end();});return {};}
      throw Error('Unexpected dependency '+name);
    },
    process:{env:{ZOVRO_SECRET:secret}},Buffer,URL,console
  });
  function send(action,role,data={}){
    const payload=Buffer.from(JSON.stringify({uid:role,role,sid:role,exp:Date.now()+60000})).toString('base64url');
    const signature=crypto.createHmac('sha256',secret).update(payload).digest('base64url');
    const req=Readable.from([JSON.stringify(data)]);
    req.method='POST';req.url='/api/requests/req_1/'+action;req.headers={authorization:'Bearer '+payload+'.'+signature};
    return new Promise((resolve,reject)=>{
      let status;
      const res={writeHead(code){status=code;},end(raw){resolve({status,body:raw?JSON.parse(raw):null});},destroy:reject};
      Promise.resolve(router(req,res)).catch(reject);
    });
  }
  return {state,calls,refundAmounts,entered,release,send};
}

test('a concurrent quote or change order cannot change a payment being initialized', {timeout:5000},async()=>{
  for(const action of ['quote','change-order']){
    const h=harness({status:'Accepted',paymentState:'quote_ready'});
    const payment=h.send('payment-intent','customer');
    await h.entered.promise;
    const change=h.send(action,'provider',{amountCents:2000,reason:'Additional work'});
    await new Promise(resolve=>setImmediate(resolve));
    h.release.resolve();
    const [paid,changed]=await Promise.all([payment,change]);
    assert.equal(paid.status,201);
    assert.equal(changed.status,409);
    assert.equal(h.state.requests[0].quotedAmountCents,1000);
    assert.equal(h.state.requests[0].paymentState,'payment_pending');
  }
});

test('a concurrent refund cannot release and refund the same payment', {timeout:5000},async()=>{
  const h=harness({status:'Completed',paymentState:'paid_held',stripePaymentIntentId:'pi_mock',stripeChargeId:'ch_mock'});
  const transfer=h.send('confirm-completion','customer');
  await h.entered.promise;
  const refund=h.send('refund','customer',{amountCents:1000});
  await new Promise(resolve=>setImmediate(resolve));
  h.release.resolve();
  const [a,b]=await Promise.all([transfer,refund]);
  assert.equal(a.status,200);
  assert.equal(b.status,409);
  assert.deepEqual(h.calls,['transfer']);
  assert.equal(h.state.requests[0].paymentState,'released');
});

const refundableRequest={status:'Completed',paymentState:'paid_held',stripePaymentIntentId:'pi_mock',stripeChargeId:'ch_mock'};

test('invalid refund amounts cannot become full refunds or invoke Stripe', {timeout:5000},async()=>{
  for(const data of [{amountCents:0},{amountCents:-10},{amountCents:1.5},{amountCents:null},{amountCents:''},{amountCents:'100'},{amountCents:true},{amountCents:Number.MAX_SAFE_INTEGER+1},null,[]]){
    const h=harness(refundableRequest);
    const result=await h.send('refund','customer',data);
    assert.equal(result.status,400,JSON.stringify(data));
    assert.deepEqual(h.calls,[]);
    assert.equal(h.state.requests[0].paymentState,'paid_held');
  }
});

test('explicit partial refund and omitted amount preserve distinct meanings', {timeout:5000},async()=>{
  for(const [data,expected] of [[{amountCents:100},100],[{},undefined]]){
    const h=harness(refundableRequest);
    assert.equal((await h.send('refund','customer',data)).status,202);
    assert.deepEqual(h.refundAmounts,[expected]);
    assert.equal(h.state.requests[0].paymentState,'refund_pending');
  }
});

test('refund started first prevents concurrent provider release', {timeout:5000},async()=>{
  const h=harness(refundableRequest,{holdRefund:true});
  const refund=h.send('refund','customer',{amountCents:100});
  await h.entered.promise;
  const transfer=h.send('confirm-completion','customer');
  await new Promise(resolve=>setImmediate(resolve));
  h.release.resolve();
  const [a,b]=await Promise.all([refund,transfer]);
  assert.equal(a.status,202);
  assert.equal(b.status,409);
  assert.deepEqual(h.calls,['refund']);
  assert.equal(h.state.requests[0].paymentState,'refund_pending');
});

const settledStates=['paid_held','released','refund_pending','partially_refunded','refunded','transfer_reversed'];

test('settled and refunded service payments cannot be restarted', {timeout:5000},async()=>{
  for(const paymentState of settledStates){
    const h=harness({status:'Completed',paymentState,stripePaymentIntentId:'pi_existing'});
    h.release.resolve();
    const result=await h.send('payment-intent','customer');
    assert.equal(result.status,409,paymentState);
    assert.deepEqual(h.calls,[]);
    assert.equal(h.state.requests[0].paymentState,paymentState);
    assert.equal(h.state.requests[0].stripePaymentIntentId,'pi_existing');
  }
});

test('price edits cannot reopen refunded or reversed payment states', {timeout:5000},async()=>{
  for(const paymentState of settledStates){
    for(const action of ['quote','change-order']){
      const h=harness({status:'Accepted',paymentState,stripePaymentIntentId:'pi_existing'});
      const result=await h.send(action,'provider',{amountCents:2000,reason:'New work'});
      assert.equal(result.status,409,paymentState+' '+action);
      assert.equal(h.state.requests[0].quotedAmountCents,1000);
      assert.equal(h.state.requests[0].paymentState,paymentState);
    }
  }
});

test('cancelled requests cannot initialize a payment or approve a change order', {timeout:5000},async()=>{
  const h=harness({status:'Cancelled',paymentState:'quote_ready'});
  h.release.resolve();
  assert.equal((await h.send('payment-intent','customer')).status,409);
  assert.deepEqual(h.calls,[]);
  const order=harness({status:'Cancelled',paymentState:'change_order_pending',changeOrder:{amountCents:1000,approvedAt:null}});
  assert.equal((await order.send('change-order/approve','customer')).status,409);
  assert.equal(order.state.requests[0].changeOrder.approvedAt,null);
  assert.equal(order.state.requests[0].paymentState,'change_order_pending');
});

test('refunded or reversed tips cannot issue another intent without reconciliation', {timeout:5000},async()=>{
  for(const tipState of [...settledStates,'payment_pending']){
    const h=harness({status:'Completed',paymentState:'released',tipState,stripeTipPaymentIntentId:'pi_existing'});
    assert.equal((await h.send('tip-intent','customer',{amountCents:500})).status,409,tipState);
    assert.deepEqual(h.calls,[]);
    assert.equal(h.state.requests[0].tipState,tipState);
  }
});

test('legitimate payment and tip retry states remain available', {timeout:5000},async()=>{
  for(const paymentState of ['quote_ready','payment_pending','failed']){
    const h=harness({status:'Completed',paymentState});
    h.release.resolve();
    assert.equal((await h.send('payment-intent','customer')).status,201,paymentState);
    assert.deepEqual(h.calls,['intent']);
  }
  for(const tipState of [undefined,'failed']){
    const h=harness({status:'Completed',paymentState:'released',tipState});
    assert.equal((await h.send('tip-intent','customer',{amountCents:500})).status,201,String(tipState));
    assert.deepEqual(h.calls,['tip']);
  }
});


test('financial routes reject malformed bodies and non-integer cents before side effects', {timeout:5000},async()=>{
  for(const [action,role,request] of [
    ['quote','provider',{status:'Accepted',paymentState:'quote_ready'}],
    ['change-order','provider',{status:'Accepted',paymentState:'quote_ready'}],
    ['tip-intent','customer',{status:'Completed',paymentState:'released'}]
  ]){
    for(const data of [null,[],true,'100',{}, {amountCents:null},{amountCents:true},{amountCents:[1000]},{amountCents:'1000'},{amountCents:100.5},{amountCents:99},{amountCents:0},{amountCents:action==='tip-intent'?100001:5000001}]){
      const h=harness(request);
      const result=await h.send(action,role,data);
      assert.equal(result.status,400,action+' '+JSON.stringify(data));
      assert.deepEqual(h.calls,[]);
      assert.equal(h.state.requests[0].quotedAmountCents,1000);
      assert.equal(h.state.requests[0].paymentState,request.paymentState);
    }
  }
});
test('integer-cent quote, change order and tip remain functional', {timeout:5000},async()=>{
  const quote=harness({status:'Accepted',paymentState:'quote_ready'});
  assert.equal((await quote.send('quote','provider',{amountCents:2000})).status,200);
  assert.equal(quote.state.requests[0].quotedAmountCents,2000);
  const order=harness({status:'Accepted',paymentState:'quote_ready'});
  assert.equal((await order.send('change-order','provider',{amountCents:2000,reason:'Additional work'})).status,201);
  const tip=harness({status:'Completed',paymentState:'released'});
  assert.equal((await tip.send('tip-intent','customer',{amountCents:500})).status,201);
  assert.deepEqual(tip.calls,['tip']);
});
