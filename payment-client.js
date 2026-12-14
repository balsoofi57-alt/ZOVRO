(function(){
  'use strict';
  const cfg=()=>window.ZOVRO_CONFIG||{};
  const apiBase=()=>String(cfg().apiBase||'https://zovro-api-final.onrender.com').replace(/\/$/,'');
  const token=()=>window.ZOVRO_SESSION_TOKEN||'';
  const stripePlugin=()=>window.Capacitor?.Plugins?.Stripe||window.Capacitor?.Plugins?.StripePlugin||null;

  const platform=()=>window.Capacitor?.getPlatform?.();
  const applePayReady=c=>platform()==='ios'&&c?.applePayEnabled===true
    && /^merchant\.[A-Za-z0-9.-]+$/.test(String(c.applePayMerchantId||''));
  const googlePayReady=c=>platform()==='android'&&c?.googlePayEnabled===true;

  function checkedSheetResult(result,label){
    if(result?.paymentResult==='paymentSheetCompleted')return result;
    if(result?.paymentResult==='paymentSheetCanceled')throw new Error(label+' cancelled');
    throw new Error(label+' could not be confirmed');
  }

  async function api(path,options={}){
    const headers=Object.assign({'content-type':'application/json'},options.headers||{});
    const t=token(); if(t) headers.authorization='Bearer '+t;
    const res=await fetch(apiBase()+path,Object.assign({},options,{headers}));
    const data=await res.json().catch(()=>({}));
    if(!res.ok) throw new Error(data.error||('Request failed: '+res.status));
    return data;
  }

  async function getPaymentConfig(){
    return api('/api/payments/config',{method:'GET',headers:{}});
  }

  async function initializeStripe(){
    const p=stripePlugin();
    if(!p) throw new Error('Native Stripe plugin is unavailable on this device');
    const c=await getPaymentConfig();
    if(!c.publishableKey) throw new Error('Stripe publishable key is not configured');
    if(cfg().paymentSandboxOnly===true&&!(c.stripeTestMode===true&&c.publishableKey.startsWith('pk_test_'))){
      throw new Error('Stripe test mode must be verified before using this preview');
    }
    await p.initialize({publishableKey:c.publishableKey});
    return {plugin:p,config:c};
  }

  async function payRequest(requestId){
    if(!requestId) throw new Error('requestId is required');
    const {plugin,config}=await initializeStripe();
    const intent=await api('/api/requests/'+encodeURIComponent(requestId)+'/payment-intent',{method:'POST',body:'{}'});
    const opts={
      paymentIntentClientSecret:intent.clientSecret,
      merchantDisplayName:'ZOVRO',
      returnURL:'zovro://stripe-redirect',
      countryCode:'US'
    };
    if(intent.customerId&&intent.customerEphemeralKeySecret){
      opts.customerId=intent.customerId;
      opts.customerEphemeralKeySecret=intent.customerEphemeralKeySecret;
    }
    if(applePayReady(config)){
      opts.enableApplePay=true;
      opts.applePayMerchantId=config.applePayMerchantId;
    }
    if(googlePayReady(config)){
      opts.enableGooglePay=true;
      opts.GooglePayIsTesting=!!config.googlePayTestEnv;
    }
    await plugin.createPaymentSheet(opts);
    const result=await plugin.presentPaymentSheet();
    return checkedSheetResult(result,'Payment');
  }

  async function tipRequest(requestId,amountCents){
    if(!requestId) throw new Error('requestId is required');
    const amount=Math.round(Number(amountCents));
    if(!Number.isInteger(amount)||amount<100||amount>100000) throw new Error('Tip must be between $1 and $1,000');
    const {plugin,config}=await initializeStripe();
    const intent=await api('/api/requests/'+encodeURIComponent(requestId)+'/tip-intent',{method:'POST',body:JSON.stringify({amountCents:amount})});
    const opts={
      paymentIntentClientSecret:intent.clientSecret,
      merchantDisplayName:'ZOVRO',
      returnURL:'zovro://stripe-redirect',
      countryCode:'US'
    };
    if(intent.customerId&&intent.customerEphemeralKeySecret){
      opts.customerId=intent.customerId;
      opts.customerEphemeralKeySecret=intent.customerEphemeralKeySecret;
    }
    if(applePayReady(config)){
      opts.enableApplePay=true;
      opts.applePayMerchantId=config.applePayMerchantId;
    }
    if(googlePayReady(config)){
      opts.enableGooglePay=true;
      opts.GooglePayIsTesting=!!config.googlePayTestEnv;
    }
    await plugin.createPaymentSheet(opts);
    const result=await plugin.presentPaymentSheet();
    return checkedSheetResult(result,'Tip payment');
  }

  async function capabilities(){
    const c=await getPaymentConfig().catch(()=>({}));
    return {
      native:!!stripePlugin(),
      configured:!!c.stripeConfigured,
      applePay:!!stripePlugin()&&applePayReady(c),
      googlePay:!!stripePlugin()&&googlePayReady(c),
      savedCards:!!c.savedCardsEnabled,
      cardScan:'native-when-supported'
    };
  }

  window.ZOVRO_PAYMENTS={getPaymentConfig,initializeStripe,payRequest,tipRequest,capabilities};
})();
