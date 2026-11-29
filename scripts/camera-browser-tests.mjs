// Run after: npm ci && npm run build && npm install --no-save --package-lock=false playwright
// Install Chromium once: npx playwright install chromium
// Uses only synthetic local data; does not certify a physical phone.
import { chromium, firefox, webkit } from 'playwright';
const engine = process.env.CAMERA_ENGINE || 'chromium';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const server = spawn(process.execPath, ['--experimental-strip-types', 'server.ts'], {env:{...process.env, NODE_ENV:'production', PORT:'3100'},stdio:['ignore',fs.openSync('/tmp/swasthya-server.log','w'),fs.openSync('/tmp/swasthya-server-errors.log','w')]});
let browser;let passed=0;
const check=(v,label)=>{if(!v)throw new Error(label); console.log('PASS '+label);passed++};
try {
 for(let i=0;i<100;i++){try{if((await fetch('http://localhost:3100/api/health')).ok)break}catch{} await new Promise(r=>setTimeout(r,100));}
 browser=engine==='webkit' ? await webkit.launch({headless:true}) : engine==='firefox'
  ? await firefox.launch({headless:true,firefoxUserPrefs:{'media.navigator.streams.fake':true,'media.navigator.permission.disabled':true}})
  : await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox']});
 const context=await browser.newContext({viewport:{width:390,height:844},...(engine==='chromium'?{permissions:['camera']}:{})});
 const page=await context.newPage();
 await page.addInitScript(()=>{window.__mediaCalls=0;window.__streams=[];const orig=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async(...args)=>{window.__mediaCalls++;const stream=await orig(...args);window.__streams.push(stream);return stream}});
 await page.goto('http://localhost:3100');
 await page.getByRole('button',{name:'Doctor Workspace',exact:true}).click();
 await page.getByRole('button',{name:'Scan QR Camera',exact:true}).waitFor();
 const mounted=await page.locator('#swasthya-qr-reader').count();
 check(mounted===1,'camera reader is mounted before first tap');
 if(engine==='webkit') {
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Permission denied','NotAllowedError')}});
  await page.getByRole('button',{name:'Scan QR Camera',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Camera permission denied'}).waitFor();
  check(await page.getByRole('button',{name:'Scan from photo',exact:true}).isVisible(),'WebKit photo fallback remains visible after denied camera');
  check(await page.getByRole('button',{name:'Lookup Health ID',exact:true}).isVisible(),'WebKit manual fallback remains visible');
  await page.screenshot({path:'/downloads/swasthya-camera-webkit-fallback.png',fullPage:true});
  console.log(`${engine}: ${passed} fallback-only checks passed. No active WebKit camera certification.`);
 } else {
 await page.getByRole('button',{name:'Scan QR Camera',exact:true}).click();
 try { await page.getByRole('button',{name:'Stop Camera',exact:true}).waitFor({timeout:15000}); } catch(err) { console.log(await page.locator('body').innerText()); await page.screenshot({path:`/downloads/swasthya-camera-${engine}-failure.png`,fullPage:true}); throw err; }
 await page.waitForFunction(()=>{const v=document.querySelector('#swasthya-qr-reader video');return v&&v.readyState>=2});
 check(await page.evaluate(()=>window.__mediaCalls>0),'camera tap requests real media API');
 check(await page.locator('#swasthya-qr-reader video').isVisible(),'fake camera video is visible');
 check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'390px phone viewport has no horizontal overflow');
 await page.screenshot({path:`/downloads/swasthya-camera-${engine}-fake-device.png`,fullPage:true});
 await page.getByRole('button',{name:'Stop Camera',exact:true}).click();
 check(await page.evaluate(()=>window.__streams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))),'stop releases every camera track');
 await page.getByRole('button',{name:'Scan QR Camera',exact:true}).click();
 await page.getByRole('button',{name:'Stop Camera',exact:true}).waitFor();
 check(await page.locator('#swasthya-qr-reader video').count()===1,'retry creates only one video');
 await page.getByRole('button',{name:'Stop Camera',exact:true}).click();
 await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Permission denied','NotAllowedError')}});
 await page.getByRole('button',{name:'Scan QR Camera',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'Camera permission denied'}).waitFor();
 check(await page.getByRole('alert').filter({hasText:'Samsung/Android Chrome'}).count()===1,'permission error persists with Samsung Chrome instructions');
 check(await page.getByRole('button',{name:'Scan QR Camera',exact:true}).isVisible(),'failed start restores retry button');
 await page.screenshot({path:`/downloads/swasthya-camera-${engine}-permission-error.png`,fullPage:true});
 console.log(`${engine}: ${passed} camera browser checks passed. Synthetic camera, not physical Samsung hardware.`);
 }
 if (process.env.SKIP_API_TESTS === 'true') { console.log('API suite explicitly omitted for engine-only run.'); } else {
 const suite=spawn(process.execPath,['scripts/demo-tests.mjs'],{env:{...process.env,BASE_URL:'http://localhost:3100'},stdio:'inherit'});
 await new Promise((resolve,reject)=>suite.on('exit',c=>c===0?resolve():reject(new Error('API suite failed '+c))));
 }
} finally {await browser?.close();server.kill('SIGTERM')}
