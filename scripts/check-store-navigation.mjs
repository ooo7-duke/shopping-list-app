// Browser regression check. Run against compiled dev-server assets in an isolated demo browser.
// Usage: npm install --prefix /tmp/store-qa playwright-core@1.49.1 @sparticuz/chromium@131.0.1
// STORE_QA_DEPS=/tmp/store-qa node scripts/check-store-navigation.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { resolve, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const deps=process.env.STORE_QA_DEPS;
if(!deps)throw Error('Set STORE_QA_DEPS to the isolated capture dependency directory.');
const require=createRequire(join(deps,'package.json'));
const {chromium}=require('playwright-core'), chrome=require('@sparticuz/chromium');
const dist=resolve(fileURLToPath(new URL('../dist/',import.meta.url)));
const mime={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const server=createServer((req,res)=>{const file=resolve(dist,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(file!==dist&&!file.startsWith(dist+'/'))return res.writeHead(403).end();const f=existsSync(file)&&statSync(file).isFile()?file:resolve(dist,'index.html');res.writeHead(200,{'Content-Type':mime[extname(f)]||'application/octet-stream'});res.end(readFileSync(f));});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+server.address().port;
let browser;const screenshots=process.env.STORE_QA_SHOTS;if(screenshots)mkdirSync(screenshots,{recursive:true});
const F='Walmart Supercenter · Frederick, MD',G='Walmart Supercenter · Germantown, MD',TYPO='Giant Urbanna',GIANT='Giant Urbana',NEW='Lotte Plaza · Ellicott City, MD';const now=Date.now(),day=864e5;
const item={id:'milk',name:'Milk',store:F,category:'Meat, dairy & eggs',qty:1,status:'needed',sortPass:3,categoryByHand:true,addedAt:now,cadence:{mode:'auto'}};
const rec=(id,store,d)=>({id,store,date:now-d*day,total:12,lineCount:1,matched:1});
const purchase=(id,store,receiptId,d)=>({id,name:'Milk',store,receiptId,source:'receipt',category:'Meat, dairy & eggs',qty:1,total:12,purchasedAt:now-d*day});
const seed={signedIn:true,accounts:{'demo-household':{id:'demo-household',name:'Demo household',type:'household',categories:['Meat, dairy & eggs','Other'],members:{'demo-user':{role:'owner',name:'Demo User',email:'demo@example.com'}},memberUids:['demo-user'],settings:{lookaheadDays:10,stores:[{id:'f',name:F,type:'walmart',place:'',miles:8},{id:'g',name:G,type:'walmart',place:'',miles:12},{id:'t',name:TYPO,type:'grocery',place:'',miles:null},{id:'c',name:GIANT,type:'grocery',place:'',miles:null}]},createdAt:now}},data:{'demo-household':{items:{milk:item},purchases:{p1:purchase('p1',F,'r1',1),p2:purchase('p2',F,'r1',1),p3:purchase('p3',F,'r2',4),p4:purchase('p4',G,'r3',5)},receipts:{r1:rec('r1',F,1),r2:rec('r2',F,4),r3:rec('r3',G,5)},batches:{},receiptImages:{}}},invites:{},mine:{'demo-user':{expenseTrips:{},expenses:{},expenseImages:{}}}};
try{for(const width of (process.env.STORE_QA_WIDTHS||'360,390,820,922,1366,1440').split(',').map(Number)){
 browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 const ctx=await browser.newContext({viewport:{width,height:850},deviceScaleFactor:1,isMobile:width<600,hasTouch:width<600,serviceWorkers:'block'});
 await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await ctx.addInitScript(s=>{if(!localStorage.getItem('sla-demo-v3'))localStorage.setItem('sla-demo-v3',JSON.stringify(s));},seed);
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));const b=(name,scope=page)=>scope.getByRole('button',{name,exact:true});const wait=async loc=>loc.waitFor({state:'visible',timeout:15000});
 const snapshot=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('sla-demo-v3')));
 const storeMain=page.locator('main .store-direct').first();const row=name=>storeMain.getByRole('article',{name,exact:true});
 const search=storeMain.getByRole('searchbox',{name:'Search stores'});
 await page.goto(origin+'/?demo#/list');await wait(page.getByPlaceholder('Add an item'));
 const menu=page.getByRole('button',{name:'Menu',exact:true});if(await menu.isVisible())await menu.click();
 const nav=page.getByRole('navigation',{name:'Main'});await wait(b('Stores',nav));await b('Stores',nav).click();
 await wait(b('Add store',storeMain));assert(page.url().endsWith('#/stores'));
 assert.equal(await storeMain.locator('.store-direct-name').first().textContent(),F,'frequent rank');
 assert.equal(await row(F).count(),1);assert.equal(await row(G).count(),1);
 const geometry=await storeMain.evaluate(el=>({wide:el.scrollWidth>el.clientWidth+1,body:getComputedStyle(document.body).fontSize,min:Math.min(...[...el.querySelectorAll('button,input,p,span,strong,h3')].filter(x=>x.getClientRects().length&&x.textContent.trim()||x.tagName==='INPUT').map(x=>parseFloat(getComputedStyle(x).fontSize))),tap:Math.min(...[...el.querySelectorAll('button')].filter(x=>x.getClientRects().length).map(x=>x.getBoundingClientRect().height))}));
 assert.equal(geometry.wide,false);assert(geometry.min>=parseFloat(geometry.body));assert(geometry.tap>=43.5);
 if(screenshots)await page.screenshot({path:resolve(screenshots,'stores-'+width+'.png'),animations:'disabled'});
 await search.fill('Frederick');await wait(row(F));assert.equal(await row(G).count(),0);
 await b('Remove '+F,row(F)).click();await wait(b('Remove store',row(F)));await b('Remove store',row(F)).click();
 await row(F).waitFor({state:'detached'});await b('Removed',storeMain).click();await wait(b('Restore '+F,storeMain));
 if(screenshots&&width===390)await page.screenshot({path:resolve(screenshots,'removed-390.png'),animations:'disabled'});
 await b('Restore '+F,storeMain).click();await wait(storeMain.getByRole('heading',{name:'Removed stores (0)',exact:true}));await b('Active',storeMain).click();await wait(row(F));await search.fill('');
 await b('Add store',storeMain).click();await storeMain.getByRole('textbox',{name:'Store name',exact:true}).fill(NEW);await b('Save store',storeMain).click();await wait(row(NEW));
 await b('Add store',storeMain).click();await storeMain.getByRole('textbox',{name:'Store name',exact:true}).fill(NEW);await b('Save store',storeMain).click();await wait(storeMain.getByRole('alert').filter({hasText:'already saved'}));await b('Cancel',storeMain).click();
 await search.fill('Urbanna');await b('Rename '+TYPO,row(TYPO)).click();await row(TYPO).getByRole('textbox',{name:'New store name'}).fill('Giant Urbana East');await b('Save name',row(TYPO)).click();
 await search.fill('');await wait(row('Giant Urbana East'));await b('Changes',storeMain).click();await wait(storeMain.getByRole('heading',{name:'Renamed or merged stores (1)',exact:true}));await b('Undo edit of '+TYPO,storeMain).click();await wait(storeMain.getByRole('heading',{name:'Renamed or merged stores (0)',exact:true}));await b('Active',storeMain).click();
 await b('Merge '+TYPO,row(TYPO)).click();await row(TYPO).getByRole('combobox',{name:'Keep this store'}).selectOption(GIANT);await b('Merge stores',row(TYPO)).click();await row(TYPO).waitFor({state:'detached'});assert.equal(await row(TYPO).count(),0);await wait(row(GIANT));
 await b('Changes',storeMain).click();await wait(storeMain.getByRole('heading',{name:'Renamed or merged stores (1)',exact:true}));await b('Undo edit of '+TYPO,storeMain).click();await wait(storeMain.getByRole('heading',{name:'Renamed or merged stores (0)',exact:true}));await b('Active',storeMain).click();await wait(row(TYPO));
 await b('Trip locations',storeMain).click();await wait(page.getByRole('dialog',{name:'Your nearby stores'}));await page.getByRole('dialog',{name:'Your nearby stores'}).getByRole('button',{name:'Close',exact:true}).click();
 const actual=await snapshot();assert.equal(actual.accounts['demo-household'].settings.stores.filter(s=>s.name===NEW).length,1);assert.deepEqual(actual.data['demo-household'],seed.data['demo-household'],'do not mutate shopping records');
 await b('Back to previous page').click();await wait(page.getByPlaceholder('Add an item'));await page.getByPlaceholder('Add an item').fill('Demo draft item');
 await page.locator('.qa-store .store-management>summary').click();await wait(page.locator('.qa-store .store-direct').getByRole('button',{name:'Add store',exact:true}));assert.equal(await page.getByPlaceholder('Add an item').inputValue(),'Demo draft item');
 const contextual=page.locator('.qa-store .store-direct');await contextual.getByRole('searchbox',{name:'Search stores'}).fill('Ellicott');await wait(contextual.getByRole('article',{name:NEW,exact:true}));assert.equal(await page.getByPlaceholder('Add an item').inputValue(),'Demo draft item');
 assert.deepEqual(errors,[]);await browser.close();browser=null;console.log('Verified Stores navigation, add/duplicate, remove/restore, rename/merge/undo, location editor, draft and records at '+width+'px; '+JSON.stringify(geometry));
}}
finally{await browser?.close();server.close();}
