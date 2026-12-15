'use strict';
const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..'),out=path.join(root,'www');
// This branch builds only a payment sandbox preview. Never inherit the
// normal API URL or channel from signed release workflows.
const channel=process.env.ZOVRO_BUILD_CHANNEL;
if(channel!=='apple-pay-sandbox')throw new Error('This branch requires ZOVRO_BUILD_CHANNEL=apple-pay-sandbox');
if(!process.env.ZOVRO_SANDBOX_API_URL)throw new Error('Set ZOVRO_SANDBOX_API_URL to the isolated sandbox API origin');
const sandboxApi=new URL(process.env.ZOVRO_SANDBOX_API_URL);
const productionHosts=['zovro-api-final.onrender.com','zovro.work'];
const host=sandboxApi.hostname.replace(/\.$/,'');
if(sandboxApi.protocol!=='https:'||sandboxApi.username||sandboxApi.password||
   sandboxApi.pathname!=='/'||sandboxApi.search||sandboxApi.hash||
   productionHosts.some(domain=>host===domain||host.endsWith('.'+domain))){
  throw new Error('ZOVRO_SANDBOX_API_URL must be a separate HTTPS origin, not production');
}
const api=sandboxApi.origin;
fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
let html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const oneSignalAppId=String(process.env.ONESIGNAL_APP_ID||'7992b022-6c11-4a66-bad4-8cbd114266d0').trim();
const mapTileUrl=String(process.env.ZOVRO_MAP_TILE_URL||'https://tile.openstreetmap.org/{z}/{x}/{y}.png').trim();
html=html.replace('<head>','<head><script>window.ZOVRO_CONFIG={paymentSandboxOnly:true,apiBase:'+JSON.stringify(api)+',appVersion:'+JSON.stringify(pkg.version)+',buildChannel:'+JSON.stringify(channel)+',oneSignalAppId:'+JSON.stringify(oneSignalAppId)+',mapTileUrl:'+JSON.stringify(mapTileUrl)+'};<\/script>');
// The native bundle must track the actual production index.html, not older bootstrap strings.
function replaceExactly(label, before, after) {
  const matches = html.split(before).length - 1;
  if (matches !== 1) throw new Error('Mobile parity: expected one ' + label + ', found ' + matches);
  html = html.replace(before, after);
}
if (!html.includes("const API=(window.ZOVRO_CONFIG?.apiBase||'https://zovro-api-final.onrender.com')")) {
  throw new Error('Mobile parity: web API configuration changed; review native packaging');
}
replaceExactly('session bootstrap',
  "let token='';try{token=localStorage.getItem('zovroToken')||''}catch(_){token=''}",
  "let token='';");
replaceExactly('session save',
  'try{localStorage.zovroToken=token}catch(_){}',
  'void window.ZOVRO_SECURE_SESSION?.set?.(token);');
const tokenClear = "localStorage.removeItem('zovroToken')";
const clears = html.split(tokenClear).length - 1;
if (clears !== 3) throw new Error('Mobile parity: expected three session-clear paths, found ' + clears);
html = html.replaceAll(tokenClear, 'void window.ZOVRO_SECURE_SESSION?.remove?.()');
// secure-session.js is loaded after the inline app and restores native credentials.
// Keep the original web boot path, request flow, visuals and all linked client files.
const state='<div id="state" class="state">Checking API…</div>';
const chooser='<div style="display:flex;align-items:center;gap:8px"><select id="zovroLanguage" class="state" aria-label="Language" onchange="ZOVRO_I18N.setLanguage(this.value)"><option value="en">English</option><option value="es">Español</option></select><div id="state" class="state">Checking API…</div></div>';
if(html.includes(state))html=html.replace(state,chooser);
// The website already includes private-profile UI; inject it only once in mobile.
html=html.replace('<script src="profile-security-client.js"></script>','');
if(!html.includes('<script src="i18n.js"></script>'))html=html.replace('</body>','<script src="biometric-client.js"></script>\n<script src="secure-session.js"></script>\n<script src="i18n.js"></script>\n<script src="consent-client.js"></script>\n<script src="profile-security-client.js"></script>\n<script src="payment-client.js"></script>\n<script src="push-client.js"></script>\n<script src="payment-ui.js"></script>\n<script src="support-center.js"></script>\n</body>');
fs.writeFileSync(path.join(out,'index.html'),html);
for(const name of ['manifest.webmanifest','service-worker.js','privacy.html','terms.html','support.html','biometric-client.js','secure-session.js','i18n.js','consent-client.js','profile-security-client.js','profile-photo-client.js','provider-identity-client.js','phone-verification-client.js','support-chat.js','support-assistant.js','admin.html','admin-requests-client.js','support-policy.js','support-policy-page.js','phone-input-client.js','password-recovery-client.js','payment-client.js','push-client.js','payment-ui.js','support-center.js','website-final.css','website-final.js','service-art.js','provider-service-picker.js','transport-client.js','home-ux-client.js','home-ux.css','address-autocomplete.js'])fs.copyFileSync(path.join(root,name),path.join(out,name));
fs.mkdirSync(path.join(out,'src'),{recursive:true});
for(const name of ['service-catalog.js','provider-services.js'])fs.copyFileSync(path.join(root,'src',name),path.join(out,'src',name));
const leafletDist=path.join(root,'node_modules','leaflet','dist');
fs.mkdirSync(path.join(out,'assets','leaflet'),{recursive:true});
fs.copyFileSync(path.join(root,'live-map.js'),path.join(out,'live-map.js'));
fs.copyFileSync(path.join(leafletDist,'leaflet.js'),path.join(out,'assets','leaflet','leaflet.js'));
fs.copyFileSync(path.join(leafletDist,'leaflet.css'),path.join(out,'assets','leaflet','leaflet.css'));
fs.cpSync(path.join(leafletDist,'images'),path.join(out,'assets','leaflet','images'),{recursive:true});
fs.cpSync(path.join(root,'assets'),path.join(out,'assets'),{recursive:true});
console.log('Prepared ZOVRO mobile bundle',JSON.stringify({api,version:pkg.version,channel,paymentSandboxOnly:true,oneSignalAppId,webDir:'www',secureSession:true,biometricUnlock:true,legalConsent:true,privateProfile:true,liveMaps:true,supportCenter:true,mapLibrary:'leaflet-local',mapTileUrl}));
