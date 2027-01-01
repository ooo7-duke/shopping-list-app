// Browser regression check. Run against compiled dev-server assets in an isolated demo browser.
// Usage: npm install --prefix /tmp/refund-qa playwright-core@1.49.1 @sparticuz/chromium@131.0.1
// RECEIPT_QA_DEPS=/tmp/refund-qa node scripts/check-linked-refund.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { resolve, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const deps=process.env.RECEIPT_QA_DEPS;
if(!deps)throw Error('Set RECEIPT_QA_DEPS to the isolated capture dependency directory.');
const require=createRequire(join(deps,'package.json'));
const {chromium}=require('playwright-core'), chrome=require('@sparticuz/chromium');
const dist=resolve(fileURLToPath(new URL('../dist/',import.meta.url)));
const mime={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const server=createServer((req,res)=>{const file=resolve(dist,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(file!==dist&&!file.startsWith(dist+'/'))return res.writeHead(403).end();const f=existsSync(file)&&statSync(file).isFile()?file:resolve(dist,'index.html');res.writeHead(200,{'Content-Type':mime[extname(f)]||'application/octet-stream'});res.end(readFileSync(f));});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+server.address().port;
let browser;const screenshots=process.env.RECEIPT_QA_SHOTS;if(screenshots)mkdirSync(screenshots,{recursive:true});


const now=Date.now(),date=now-864e5,bread={id:'bread',name:'White bread',qty:1,status:'stocked',category:'Bakery'};
const p=(id,qty)=>({id,itemId:'bread',name:bread.name,store:'Giant (demo receipt)',source:'check',category:'Bakery',qty,purchasedAt:date});
const purchases={p1:p('p1',1),p2:p('p2',2)};
const seed={signedIn:true,accounts:{'demo-household':{id:'demo-household',name:'Demo household',type:'household',categories:['Bakery','Other'],members:{'demo-user':{role:'owner',name:'Demo User',email:'demo@example.com'}},memberUids:['demo-user'],settings:{lookaheadDays:10},createdAt:now}},data:{'demo-household':{items:{bread},purchases,receipts:{},batches:{},receiptImages:{}}},invites:{},mine:{'demo-user':{expenseTrips:{},expenses:{},expenseImages:{}}}};
try{for(const width of [360,390,820,1440]){
  browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
  const ctx=await browser.newContext({viewport:{width,height:850},deviceScaleFactor:1,isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await ctx.addInitScript(s=>{if(!localStorage.getItem('sla-demo-v3'))localStorage.setItem('sla-demo-v3',JSON.stringify(s));},seed);
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const wait=loc=>loc.waitFor({state:'visible',timeout:15000});
  await page.goto(origin+'/?demo#/receipts');await wait(page.getByRole('heading',{name:'Past receipts'}));
  const jpgs=await page.evaluate(()=>[1,2].map(n=>{const c=document.createElement('canvas');c.width=420;c.height=640;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,420,640);x.font='24px monospace';x.fillStyle='black';['DEMO RECEIPT '+n,'Bread 3.29','Total 32.71'].forEach((t,i)=>x.fillText(t,20,48+i*42));return c.toDataURL('image/jpeg').split(',')[1];}));
  await page.locator('.receipt-capture-drop input[multiple]').setInputFiles(jpgs.map((jpg,i)=>({name:'receipt-'+i+'.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpg,'base64')})));
  await wait(page.getByText('2 / 6',{exact:true}));await page.getByRole('button',{name:'Read receipt',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Check the receipt'});await wait(dialog.getByRole('heading',{name:'Check the totals'}));
  const save=dialog.getByRole('button',{name:/Save 1 receipt/}), confirmation=dialog.getByRole('checkbox',{name:/I checked all sections/});
  const issue=dialog.getByRole('region',{name:'Why Save is unavailable'});
  await confirmation.check();await wait(issue.getByText(/Can't save yet · 2 issues to resolve/));
  assert.equal(await save.isDisabled(),true);
  const issues=issue.getByRole('button');assert.equal(await issues.count(),2);
  assert.match(await issues.nth(0).innerText(),/Line 2: White bread/);assert.match(await issues.nth(1).innerText(),/Line 3: White bread/);
  const geometry=await dialog.evaluate(el=>({fit:el.scrollWidth<=el.clientWidth+2,pageFit:document.documentElement.scrollWidth<=innerWidth+2}));
  assert.deepEqual(geometry,{fit:true,pageFit:true});
  if(screenshots){await save.scrollIntoViewIfNeeded();await page.screenshot({path:resolve(screenshots,'save-blocked-'+width+'.png'),animations:'disabled'});}
  const select=dialog.getByRole('combobox',{name:/Purchase record for WHT BRD/});assert.equal(await select.count(),2);
  await issues.first().click();assert.equal(await select.nth(0).evaluate(e=>e===document.activeElement),true);
  await select.nth(0).selectOption('p1');await select.nth(1).selectOption('p1');
  assert.equal(await issue.getByRole('button',{name:/same existing purchase/}).count(),2);assert.equal(await save.isDisabled(),true);
  await select.nth(1).selectOption('new');await confirmation.check();assert.equal(await issue.count(),0);assert.equal(await save.isEnabled(),true);
  await save.click();await wait(page.getByText(/Saved receipt with 8 purchases/));
  const data=await page.evaluate(()=>JSON.parse(localStorage.getItem('sla-demo-v3')).data['demo-household']);
  assert.equal(Object.keys(data.receipts).length,1);assert.equal(Object.keys(data.receiptImages).length,2);assert.equal(data.purchases.p2.receiptId,undefined);assert.ok(data.purchases.p1.receiptId);
  assert.equal(Object.values(data.purchases).filter(p=>p.receiptId).length,8);assert.deepEqual(errors,[]);
  await browser.close();browser=null;console.log('Verified receipt-specific blockers, focus jump, duplicate-link guard, confirmation, exact one-receipt save and no overflow at '+width+'px');
}}finally{await browser?.close();server.close();}
