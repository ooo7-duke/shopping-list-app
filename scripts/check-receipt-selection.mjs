// Browser regression check. Run against compiled dev-server assets in an isolated demo browser.
// Usage: npm install --prefix /tmp/refund-qa playwright-core@1.49.1 @sparticuz/chromium@131.0.1
// REFUND_QA_DEPS=/tmp/refund-qa node scripts/check-receipt-selection.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { resolve, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const deps=process.env.REFUND_QA_DEPS;
if(!deps)throw Error('Set REFUND_QA_DEPS to the isolated capture dependency directory.');
const require=createRequire(join(deps,'package.json'));
const {chromium}=require('playwright-core'), chrome=require('@sparticuz/chromium');
const dist=resolve(fileURLToPath(new URL('../dist/',import.meta.url)));
const mime={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const server=createServer((req,res)=>{const file=resolve(dist,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(file!==dist&&!file.startsWith(dist+'/'))return res.writeHead(403).end();const f=existsSync(file)&&statSync(file).isFile()?file:resolve(dist,'index.html');res.writeHead(200,{'Content-Type':mime[extname(f)]||'application/octet-stream'});res.end(readFileSync(f));});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+server.address().port;
let browser;const screenshots=process.env.REFUND_QA_SHOTS;if(screenshots)mkdirSync(screenshots,{recursive:true});

const now=Date.now(),day=864e5;
const r=(id,store,extra={})=>({id,store,date:now-day,total:40,tax:0,lineCount:2,matched:0,hasImage:false,...extra});
const receipts={
 legacy:r('legacy','Legacy A',{hasImage:true}),
 legacy2:r('legacy2','Legacy B'),
 capture:r('capture','Captured Store',{hasImage:true,captureHash:'fixture',sectionCount:2,imageIds:['cap-1','cap-2']}),
 imported:r('imported','Imported Store',{source:'retailer_import'}),
 linked:r('linked','Original Store'),
 refund:r('refund','Refund Store',{kind:'refund',originalReceiptId:'linked',hasImage:true,captureHash:'refundfixture',imageIds:['ref-1'],total:-10}),
};
const seed={signedIn:true,accounts:{'demo-household':{id:'demo-household',name:'Demo household',type:'household',categories:['Pantry','Other'],members:{'demo-user':{role:'owner',name:'Demo User',email:'demo@example.com'}},memberUids:['demo-user'],settings:{lookaheadDays:10},createdAt:now}},data:{'demo-household':{items:{},purchases:{},receipts,batches:{},receiptImages:{}}},invites:{},mine:{'demo-user':{expenseTrips:{},expenses:{},expenseImages:{}}}};
try{for(const width of [360,390,820,1440]){
 browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 const ctx=await browser.newContext({viewport:{width,height:850},deviceScaleFactor:1,isMobile:width<600,hasTouch:width<600,serviceWorkers:'block',acceptDownloads:true});
 await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
 await ctx.addInitScript(s=>{if(!localStorage.getItem('sla-demo-v3')){
   const canvas=document.createElement('canvas');canvas.width=420;canvas.height=640;
   const g=canvas.getContext('2d');g.fillStyle='white';g.fillRect(0,0,420,640);g.fillStyle='black';g.font='24px monospace';g.fillText('DEMO RECEIPT',20,48);
   const url=canvas.toDataURL('image/jpeg');
   s.data['demo-household'].receiptImages={legacy:{dataUrl:url},'cap-1':{dataUrl:url,receiptId:'capture',sectionNumber:1},'cap-2':{dataUrl:url,receiptId:'capture',sectionNumber:2},'ref-1':{dataUrl:url,receiptId:'refund',sectionNumber:1}};
   localStorage.setItem('sla-demo-v3',JSON.stringify(s));
 }},seed);
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const b=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
 const wait=loc=>loc.waitFor({state:'visible',timeout:15000});
 await page.goto(origin+'/?demo#/receipts');await wait(page.getByRole('heading',{name:/Past receipts/}));
 const initial=await page.evaluate(()=>JSON.parse(localStorage.getItem('sla-demo-v3')).data['demo-household']);
 const cards=page.locator('.receipt-card-list > .past-receipt-row');
 assert.equal(await cards.count(),6);
 const geometry=await cards.evaluateAll(rows=>({gap:rows[1].getBoundingClientRect().top-rows[0].getBoundingClientRect().bottom,border:getComputedStyle(rows[0]).borderTopWidth,radius:getComputedStyle(rows[0]).borderTopLeftRadius,font:getComputedStyle(rows[0].querySelector('.receipt-card-meta')).fontSize}));
 assert.ok(geometry.gap>=10);assert.notEqual(geometry.border,'0px');assert.notEqual(geometry.radius,'0px');assert.ok(parseFloat(geometry.font)>=16);
 if(width>=820){
   const first=cards.first();await first.hover();await page.waitForTimeout(250);assert.notEqual(await first.evaluate(e=>getComputedStyle(e).transform),'none');
   await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await first.evaluate(e=>getComputedStyle(e).transform),'none');await page.emulateMedia({reducedMotion:'no-preference'});
 }

 const checkboxes=page.getByRole('checkbox',{name:/^Select /});
 assert.equal(await checkboxes.count(),0);
 assert.equal(await page.getByText('Protected',{exact:true}).count(),4);
 const captureCheckbox=page.getByRole('checkbox',{name:/^Select Captured Store/});
 await b('Select receipts').click();await wait(page.getByText('0 selected',{exact:true}));assert.equal(await checkboxes.count(),6);
 await captureCheckbox.check();await wait(page.getByText('1 selected',{exact:true}));
 assert.equal(await page.getByRole('dialog').count(),0);
 assert.equal(await b('Delete selected').isDisabled(),true);
 assert.equal(await b('Download selected (PDF)').isEnabled(),true);
 const dl=page.waitForEvent('download');await b('Download selected (PDF)').click();
 const download=await dl;assert.match(download.suggestedFilename(),/^Captured-Store-.*\.pdf$/);
 const buffer=readFileSync(await download.path());assert.match(buffer.toString('latin1'),/^%PDF-/);assert.equal((buffer.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,2);
 await b('Select all').click();await wait(page.getByText('6 selected',{exact:true}));assert.equal(await b('Delete selected').isDisabled(),true);assert.equal(await b('Download selected (PDF)').isDisabled(),true);
 await b('Select none').click();await wait(page.getByText('0 selected',{exact:true}));
 await page.getByRole('checkbox',{name:/^Select Legacy A/}).check();
 await page.getByRole('checkbox',{name:/^Select Legacy B/}).check();
 await b('Delete selected').click();const dialog=page.getByRole('dialog',{name:'Delete 2 receipts?'});await wait(dialog);await b('Cancel',dialog).click();
 await b('Cancel').click();assert.equal(await checkboxes.count(),0);await page.locator('[aria-label="Captured Store"]').click();
 const details=page.getByRole('dialog',{name:/Captured Store/});await wait(details);
 await wait(b('Download receipt (PDF)',details));
 const direct=page.waitForEvent('download');await b('Download receipt (PDF)',details).click();const directDownload=await direct;
 assert.equal((readFileSync(await directDownload.path()).toString('latin1').match(/\/Type \/Page\b/g)||[]).length,2);
 // Stub only the OS handoff, never contact real recipients.
 await page.evaluate(()=>{window.sharedReceipts=[];Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>!!files?.length});Object.defineProperty(navigator,'share',{configurable:true,value:async payload=>{window.sharedReceipts.push({title:payload.title,text:payload.text,file:payload.files?.[0]?.name,type:payload.files?.[0]?.type,size:payload.files?.[0]?.size});}});});
 await b('Share receipt PDF',details).click();
 await page.waitForFunction(()=>window.sharedReceipts.length===1||document.querySelector('.receipt-download-top [role=status]')?.textContent.includes('ready'));
 if(await page.evaluate(()=>window.sharedReceipts.length===0))await b('Share receipt PDF',details).click();
 await page.waitForFunction(()=>window.sharedReceipts.length===1);
 const handoff=await page.evaluate(()=>window.sharedReceipts[0]);assert.match(handoff.file,/^Captured-Store-.*\.pdf$/);assert.equal(handoff.type,'application/pdf');assert.ok(handoff.size>100);
 await b('Share receipt details',details).click();await page.waitForFunction(()=>window.sharedReceipts.length===2);assert.match(await page.evaluate(()=>window.sharedReceipts[1].text),/Captured Store.*Total: \$40.00/s);
 await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));await b('Share receipt PDF',details).click();await wait(details.getByText(/File sharing is unavailable/));
 if(screenshots)await page.screenshot({path:resolve(screenshots,'receipt-detail-'+width+'.png'),animations:'disabled'});
 await b('Close',details).click();
 const rowDownload=page.waitForEvent('download');await b('Download Legacy A receipt').click();const rowFile=await rowDownload;assert.match(rowFile.suggestedFilename(),/^Legacy-A-.*\.pdf$/);
 assert.equal((readFileSync(await rowFile.path()).toString('latin1').match(/\/Type \/Page\b/g)||[]).length,1);
 assert.equal(await page.getByRole('dialog').count(),0);
 const fit=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2);assert.equal(fit,true);
 await page.getByRole('heading',{name:/Past receipts/}).evaluate(e=>{e.scrollIntoView({block:'start'});window.scrollBy(0,-110)});
 if(screenshots)await page.screenshot({path:resolve(screenshots,'receipt-selection-'+width+'.png'),animations:'disabled'});
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('sla-demo-v3')).data['demo-household']),initial);
 assert.deepEqual(errors,[]);
 await browser.close();browser=null;console.log('Verified visible checkboxes, protected selection, two-page PDF, single-row download, share file and text, unsupported sharing fallback, deletion confirmation cancellation and no record change at '+width+'px');
}}finally{await browser?.close();server.close();}
