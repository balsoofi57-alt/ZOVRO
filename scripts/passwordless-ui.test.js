'use strict';
// Local Chromium test. Install Playwright separately if running this fixture.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {chromium}=require('playwright');
test('first sign-in uses a code, returns the existing role, and restores on reload', {timeout:30000}, async () => {
  const preview=spawn(process.execPath,[require.resolve('./passwordless-preview'),'--serve'],{stdio:['ignore','pipe','inherit']});
  let browser;
  try {
    const url=await new Promise((resolve,reject)=>{
      let output='';
      preview.stdout.on('data',data=>{
        output+=data;
        const target=output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if(target)resolve(target);
      });
      preview.once('error',reject);
      preview.once('exit',code=>reject(new Error('Preview exited: '+code)));
    });
    browser=await chromium.launch({headless:true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?
      {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url);
    const phone=page.getByLabel('Phone number');
    await phone.fill('313-555-0100');
    assert.equal(await page.locator('input[type=password]').count(),0);
    await page.getByRole('button',{name:'Send verification code'}).click();
    const code=page.getByLabel('Verification code');
    await code.waitFor();
    assert.equal(await code.getAttribute('autocomplete'),'one-time-code');
    assert.equal(await code.getAttribute('inputmode'),'numeric');
    await code.fill('000000');
    await page.getByRole('button',{name:'Verify and sign in'}).click();
    await page.getByText('That code did not work.',{exact:false}).waitFor();
    await code.fill('012345');
    assert.equal(await code.inputValue(),'012345');
    await page.getByRole('button',{name:'Verify and sign in'}).click();
    await page.getByRole('heading',{name:"You're signed in"}).waitFor();
    await page.getByText('Demo account role: provider').waitFor();
    await page.getByRole('button',{name:'Browse services'}).click();
    await page.getByText('Roadside Assistance · Home Services').waitFor();
    await page.reload();
    await page.getByRole('heading',{name:"You're signed in"}).waitFor();
    assert.equal(await phone.isVisible(),false);
    assert.equal(await page.evaluate(()=>document.cookie),'');
    assert.deepEqual(errors,[]);
  } finally {
    if(browser)await browser.close();
    if(preview.exitCode===null){preview.kill('SIGTERM');await once(preview,'exit');}
  }
});
