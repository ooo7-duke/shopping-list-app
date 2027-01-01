// Browser regression check. Run against compiled dev-server assets in an isolated demo browser.
// Usage: npm install --prefix /tmp/refund-qa playwright-core@1.49.1 @sparticuz/chromium@131.0.1
// REFUND_QA_DEPS=/tmp/refund-qa node scripts/check-linked-refund.mjs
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

const now=Date.now(),day=864e5,original={id:'original',store:'Demo Store',date:now-2*day,total:100,tax:10,lineCount:2,matched:2,hasImage:false};
const p=(id,name,total,qty)=>({id,name,store:original.store,receiptId:'original',source:'receipt',category:'Pantry',qty,total,purchasedAt:original.date});
const purchases={p1:p('p1','Olive oil',45,2),p2:p('p2','Rice',45,1)};
const seed={signedIn:true,accounts:{'demo-household':{id:'demo-household',name:'Demo household',type:'household',categories:['Pantry','Other'],members:{'demo-user':{role:'owner',name:'Demo User',email:'demo@example.com'}},memberUids:['demo-user'],settings:{lookaheadDays:10},createdAt:now}},data:{'demo-household':{items:{},purchases,receipts:{original},batches:{},receiptImages:{}}},invites:{},mine:{'demo-user':{expenseTrips:{},expenses:{},expenseImages:{}}}};
try{for(const width of [390,820,1440]){
  browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
  const ctx=await browser.newContext({viewport:{width,height:850},deviceScaleFactor:1,isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await ctx.addInitScript(s=>{if(!localStorage.getItem('sla-demo-v3'))localStorage.setItem('sla-demo-v3',JSON.stringify(s));},seed);
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const b=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const wait=loc=>loc.waitFor({state:'visible',timeout:15000});
  await page.goto(origin+'/?demo#/receipts');await wait(page.getByRole('heading',{name:'Past receipts'}));
  await page.locator('[aria-label="Demo Store"]').click();await b('Record refund').click();
  const dialog=page.getByRole('dialog',{name:'Record refund'});await wait(dialog.getByText('Add refund receipt',{exact:true}));
  const jpg=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=420;c.height=640;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,420,640);x.font='24px monospace';x.fillStyle='black';['DEMO RETURN','Olive oil  22.50','Returned tax 2.50','Refund total 25.00'].forEach((t,i)=>x.fillText(t,20,48+i*42));return c.toDataURL('image/jpeg').split(',')[1];});
  await dialog.locator('input[type=file]').nth(1).setInputFiles({name:'refund.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpg,'base64')});
  await wait(dialog.getByRole('heading',{name:'Returned items'}));
  await dialog.getByRole('checkbox',{name:'Return Olive oil'}).check();
  await dialog.getByLabel('Olive oil quantity returned').fill('1');await dialog.getByLabel('Olive oil refund amount').fill('22.50');
  const dayString=await page.evaluate(()=>{const d=new Date(Date.now()-864e5);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');});
  await dialog.getByLabel('Refund date').fill(dayString);
  await dialog.getByLabel('Refunded tax ($)',{exact:true}).fill('2.50');
  await dialog.getByLabel('Total refund received ($)',{exact:true}).fill('25.00');
  await dialog.getByLabel('Return transaction number (optional)').fill('DEMO-R001');
  await dialog.getByRole('checkbox',{name:'I verified the returned items, date and refund amounts against the return receipt.'}).check();
  const geometry=await dialog.evaluate(el=>({fit:el.scrollWidth<=el.clientWidth+2,pageFit:document.documentElement.scrollWidth<=innerWidth+2}));
  assert.deepEqual(geometry,{fit:true,pageFit:true});
  if(screenshots)await page.screenshot({path:resolve(screenshots,'refund-'+width+'.png'),animations:'disabled'});
  await b('Save linked refund',dialog).click();
  await wait(page.getByText('Net paid: $75.00',{exact:true}));
  const data=await page.evaluate(()=>JSON.parse(localStorage.getItem('sla-demo-v3')).data['demo-household']);
  assert.deepEqual(data.receipts.original,original);assert.deepEqual(data.purchases,purchases);
  const refund=Object.values(data.receipts).find(r=>r.kind==='refund');assert.equal(refund.total,-25);assert.equal(refund.originalReceiptId,'original');assert.equal(data.receiptImages[refund.imageIds[0]].receiptId,refund.id);
  await page.getByRole('button',{name:/^Refund .*25.00$/}).click();await wait(page.getByRole('button',{name:'View original receipt'}));await b('View original receipt').click();await wait(page.getByText('Net paid: $75.00',{exact:true}));
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
  await page.goto(origin+'/?demo#/insights');await wait(page.getByRole('heading',{name:'Insights',exact:true}));
  await page.locator('summary').filter({hasText:'Filters'}).click();await page.locator('select:has(option[value=all])').selectOption('all');
  await wait(page.getByText('Refunds: $25.00',{exact:true}));await wait(page.getByText('$75.00',{exact:true}).first());assert.deepEqual(errors,[]);
  await browser.close();browser=null;console.log('Verified linked refund capture, accounting, preserved source records, navigation and no horizontal overflow at '+width+'px');
}}finally{await browser?.close();server.close();}
