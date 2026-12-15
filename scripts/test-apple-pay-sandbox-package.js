'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const {test}=require('node:test');

test('packaged preview has no release fallback and blocks non-test payments',async()=>{
  const root=path.resolve(__dirname,'..');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'zovro-sandbox-package-'));
  try {
    const prepare=fs.readFileSync(path.join(root,'scripts/prepare-mobile.js'),'utf8');
    const write=(file,content='')=>{
      fs.mkdirSync(path.dirname(path.join(tmp,file)),{recursive:true});
      fs.writeFileSync(path.join(tmp,file),content);
    };
    // Use the genuine entry point and payment code; stub unrelated static assets.
    for(const file of ['index.html','package.json','payment-client.js']) {
      write(file,fs.readFileSync(path.join(root,file)));
    }
    write('scripts/prepare-mobile.js',prepare);
    for(const file of prepare.match(/'[^']+\.(?:js|css|html|webmanifest)'/g)||[]) {
      const name=file.slice(1,-1);
      if(!name.includes('/')&&!fs.existsSync(path.join(tmp,name)))write(name);
    }
    for(const file of ['src/service-catalog.js','src/provider-services.js','node_modules/leaflet/dist/leaflet.js','node_modules/leaflet/dist/leaflet.css','node_modules/leaflet/dist/images/icon.png','assets/placeholder'])write(file);
    const origin='https://zovro-sandbox.example.invalid';
    const run=(env={})=>spawnSync(process.execPath,['scripts/prepare-mobile.js'],{cwd:tmp,env:{ZOVRO_API_URL:'https://zovro-api-final.onrender.com',...env},encoding:'utf8'});
    assert.match(run().stderr,/requires ZOVRO_BUILD_CHANNEL/);
    const sandbox={ZOVRO_BUILD_CHANNEL:'apple-pay-sandbox'};
    assert.match(run(sandbox).stderr,/Set ZOVRO_SANDBOX_API_URL/);
    for(const unsafe of ['http://example.invalid','https://zovro-api-final.onrender.com','https://zovro-api-final.onrender.com.','https://api.zovro.work','https://example.invalid/api','https://user:pass@example.invalid']){
      assert.match(run({...sandbox,ZOVRO_SANDBOX_API_URL:unsafe}).stderr,/separate HTTPS origin/);
    }
    assert.equal(fs.existsSync(path.join(tmp,'www','index.html')),false);
    const result=run({...sandbox,ZOVRO_SANDBOX_API_URL:origin});
    assert.equal(result.status,0,result.stderr);
    const html=fs.readFileSync(path.join(tmp,'www/index.html'),'utf8');
    const setup=html.match(/<script>(window\.ZOVRO_CONFIG=.*?)<\/script>/)?.[1];
    assert.ok(setup);
    const client=fs.readFileSync(path.join(tmp,'www/payment-client.js'),'utf8');
    for(const config of [{stripeTestMode:false,publishableKey:'pk_test_fake'},{stripeTestMode:true,publishableKey:'pk_live_fake'},{publishableKey:'pk_test_fake'}]){
      const requests=[];
      const stripe={initialize:()=>assert.fail('Unexpected Stripe call')};
      const context=vm.createContext({window:{Capacitor:{Plugins:{Stripe:stripe}}},fetch:async url=>{
        requests.push(url);
        return {ok:true,json:async()=>config};
      }});
      vm.runInContext(setup,context);
      assert.equal(context.window.ZOVRO_CONFIG.paymentSandboxOnly,true);
      assert.equal(context.window.ZOVRO_CONFIG.apiBase,origin);
      vm.runInContext(client,context);
      const payments=context.window.ZOVRO_PAYMENTS;
      await assert.rejects(payments.payRequest('abc'),/test mode must be verified/);
      await assert.rejects(payments.tipRequest('abc',100),/test mode must be verified/);
      assert.deepEqual(requests,Array(2).fill(origin+'/api/payments/config'));
    }
  } finally {
    fs.rmSync(tmp,{recursive:true,force:true});
  }
});
