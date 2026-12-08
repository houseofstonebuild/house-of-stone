import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {createApp} from '../server.mjs';

const dataDir=mkdtempSync(join(tmpdir(),'hos-ar-')),password=randomUUID();
const app=createApp({dataDir,env:{ADMIN_PASSWORD:password},backgroundNotifications:false});
await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+app.server.address().port;
let browser;
try {
  const engine=process.env.QA_ENGINE==='webkit'?webkit:chromium;
  browser=await engine.launch(process.env.QA_ENGINE==='webkit'?{}:{args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const desktop=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  await desktop.goto(origin+'/');
  await desktop.locator('#hos-concept[data-ready="true"]').waitFor();
  await desktop.evaluate(async()=>{
    const {initializeRoomPreview}=await import('/room-preview.js');
    await initializeRoomPreview(document.querySelector('#hos-concept')).open({id:'hos-queen-mother',title:'Queen Mother',slug:'queen-mother'},{workId:'hos-queen-mother',file:'/models/queen-mother-uploaded-v1.glb',uploaded:true,ownerApproved:true});
  });
  assert(await desktop.locator('.hos-ar-handoff-panel svg').isVisible(),'Desktop must receive a QR handoff');
  assert.equal(await desktop.locator('#hos-ar-stage model-viewer').count(),0,'Desktop should not load the AR viewer');
  assert.equal(await desktop.locator('.hos-ar-place').count(),0,'Desktop must not offer camera activation');
  assert.equal(await desktop.locator('.hos-ar-handoff-link').getAttribute('href'),'https://houseofmabwe.com/works/queen-mother');
  await desktop.close();
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce',hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'});
  const failures=[];
  page.on('requestfailed',request=>failures.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('pageerror',error=>failures.push(`page: ${error.message}`));
  page.on('console',message=>{if(message.type()==='error'||message.type()==='warning')failures.push(`console: ${message.text()}`);});
  page.on('response',response=>{if(response.url().includes('/models/'))failures.push(`model HTTP ${response.status()} ${response.headers()['content-type']} ${response.url()}`);});
  for(const [id,title,file,dimensions] of [
    ['hos-queen-mother','Queen Mother','/models/queen-mother-uploaded-v1.glb'],
    ['zsa-023','Reflection','/models/reflection-uploaded-v1.glb'],
    ['zsa-024','Family','/models/family-uploaded-v1.glb'],
    ['zsa-028','Red Interlace','/models/red-interlace-uploaded-v1.glb','58 × 34 × 25 cm'],
    ['zsa-006','Coil','/models/coil-uploaded-v1.glb','60 × 36 × 24 cm'],
    ['zsa-020','Lovers','/models/lovers-uploaded-v1.glb','52 × 26 × 22 cm'],
  ]) {
    await page.goto(origin+'/');
    await page.locator('#hos-concept[data-ready="true"]').waitFor();
    await page.evaluate(async ({id,title,file,dimensions})=>{
      const {initializeRoomPreview}=await import('/room-preview.js');
      await initializeRoomPreview(document.querySelector('#hos-concept')).open({id,title,dimensions},{workId:id,file,uploaded:true,ownerApproved:true},document.querySelector('#hos-work-ar-trigger'));
    },{id,title,file,dimensions});
    const viewer=page.locator('#hos-ar-stage model-viewer');
    assert(await viewer.count(),`${id} component failed: ${await page.locator('#hos-ar-status').textContent()}; ${failures.join('; ')}`);
    await page.waitForFunction(()=>{
      const message=document.querySelector('#hos-ar-status')?.textContent||'';
      return message.includes('approximately')||message.includes('Illustrative size')||message.includes('could not')||message.includes('unavailable');
    },null,{timeout:30000});
    const result=await viewer.evaluate(element=>({src:element.getAttribute('src'),loaded:element.loaded,errorType:element.dataset.errorType,errorSource:element.dataset.errorSource,dimensions:element.getDimensions?.(),scale:element.scale,status:document.querySelector('#hos-ar-status').textContent}));
    console.log(id,JSON.stringify({result,failures}));
    assert(result.status.includes('approximately')||result.status.includes('Illustrative size')||result.status.includes('unavailable'),`${id} room preview failed: ${result.status}; ${failures.join('; ')}`);
    assert(result.dimensions?.y>0,`${id} has no model height`);
    const supported=await viewer.evaluate(element=>Boolean(element.canActivateAR));
    assert.equal(await page.locator('.hos-ar-place').isEnabled(),supported,'Camera action must reflect browser AR capability');
    if(!supported)assert(await page.locator('.hos-ar-mobile-fallback').isVisible(),'Unsupported devices must receive a 3D fallback');
    assert(await page.locator('.hos-ar-launch-panel').isVisible(),`${id} camera launch panel missing`);
    await page.locator('[data-ar-close]').click();
  }
} finally {
  await browser?.close();
  await new Promise(resolve=>app.server.close(resolve));
  rmSync(dataDir,{recursive:true,force:true});
}
