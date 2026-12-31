// Build the guide from REAL screenshots of the compiled React app.
// Runs only at build time; demo data stays inside an isolated browser context.
// A failed capture fails the build rather than shipping an inaccurate guide.
import { jsPDF } from 'jspdf';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, extname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const dist=resolve(root,'dist');
const pages=JSON.parse(readFileSync(new URL('./user-guide-pages.json',import.meta.url),'utf8'));
const scratch=mkdtempSync(join(tmpdir(),'shopping-guide-'));
const requireFrom=createRequire(join(scratch,'package.json'));
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.pdf':'application/pdf'};
const server=createServer((req,res)=>{
  const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=resolve(dist,'.'+name);
  if(file!==dist&&!file.startsWith(dist+'/')){res.writeHead(403).end();return;}
  const path=existsSync(file)&&statSync(file).isFile()?file:resolve(dist,'index.html');
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'});
  res.end(readFileSync(path));
});
let browser;
try{
  // Install isolated, pinned capture-only dependencies. They are not shipped to users.
  execFileSync('npm',['install','--prefix',scratch,'--no-save','--package-lock=false','--no-audit','--no-fund','playwright-core@1.49.1','@sparticuz/chromium@131.0.1'],{stdio:'inherit',timeout:240000});
  const { chromium: playwright }=requireFrom('playwright-core');
  const chromium=requireFrom('@sparticuz/chromium');
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await playwright.launch({executablePath:await chromium.executablePath(),args:chromium.args,headless:true,timeout:60000});
  const ctx=await browser.newContext({viewport:{width:412,height:850},deviceScaleFactor:2,isMobile:true,hasTouch:true,locale:'en-US',serviceWorkers:'block'});
  // Never make live API calls, sign into a real account, or read private user data.
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const now=Date.now(), day=86400000;
  const cats=['Produce','Meat, dairy & eggs','Frozen','Pantry','Household','Health & personal care','Pets','Electronics','Other'];
  const item=(id,name,category,price,priority=null,store='Market')=>({id,name,category,qty:1,unit:'',store,status:'needed',priority,urgent:priority==='urgent',needBy:priority==='urgent'?now:null,lastPrice:price,addedAt:now,addedBy:'demo-user',addedByName:'Demo user',cadence:{mode:'auto'}});
  const items={milk:item('milk','Milk',cats[1],3.99,'urgent'),bread:item('bread','Bread','Pantry',2.99,'low'),apples:item('apples','Apples','Produce',5.49),soap:item('soap','Dish soap','Household',4.25,null,'Corner store')};
  const purchase=(id,name,category,total,days,store='Market')=>({id,name,category,store,qty:1,unit:'',unitPrice:total,total,purchasedAt:now-days*day,purchasedBy:'demo-user',purchasedByName:'Demo user',source:'receipt',receiptId:'sample-receipt'});
  const purchases={p1:purchase('p1','Apples','Produce',5.49,2),p2:purchase('p2','Milk',cats[1],3.99,2),p3:{...purchase('p3','Dish soap','Household',4.25,12,'Corner store'),source:'check',receiptId:null},p4:{...purchase('p4','Rice','Pantry',14.99,23),source:'check',receiptId:null}};
  const receipt={id:'sample-receipt',store:'Market',date:now-2*day,total:9.48,lineCount:2,matched:2,uploadedBy:'demo-user',uploadedByName:'Demo user',createdAt:now-2*day,hasImage:false};
  const trip=(id,name,location,start,end,status)=>({id,name,location,startDate:now-start*day,endDate:now-end*day,purpose:'Training workshop',status,mealsMode:'actual',createdAt:now-start*day,updatedAt:now});
  const expense=(id,tripId,merchant,category,amount,days)=>({id,tripId,merchant,category,amount,date:now-days*day,paidWith:'personal',source:'manual',currency:'USD',business:amount,imageIds:[],notes:'Demo expense'});
  const seed={signedIn:true,accounts:{'demo-household':{id:'demo-household',name:'Our household',type:'household',categories:cats,members:{'demo-user':{role:'owner',name:'Demo user',email:'demo@example.com'}},memberUids:['demo-user'],settings:{lookaheadDays:10},createdAt:now}},data:{'demo-household':{items,purchases,receipts:{'sample-receipt':receipt},batches:{},receiptImages:{}}},invites:{},mine:{'demo-user':{expenseTrips:{training:trip('training','Training workshop','Atlanta, GA',4,2,'open'),conference:trip('conference','Conference','Chicago, IL',30,27,'submitted')},expenses:{e1:expense('e1','training','Example Hotel','lodging',155,3),e2:expense('e2','training','Example Cafe','meals',24,3),e3:expense('e3','conference','Example Taxi','transport',38,28)},expenseImages:{}}}};
  await ctx.addInitScript(s=>{localStorage.setItem('sla-demo-v3',JSON.stringify(s));sessionStorage.removeItem('sla-open-trip');},seed);
  const page=await ctx.newPage();
  const b=(name)=>page.getByRole('button',{name,exact:true}).first();
  const t=(name)=>page.getByText(name,{exact:true}).first();
  const label=(name)=>page.getByLabel(name,{exact:true}).first();
  page.on('pageerror',err=>console.warn('Capture browser error:',err.message));
  const pause=()=>page.waitForTimeout(550);
  async function open(tab,ready){
    await page.goto(origin+'/?demo&capture='+Date.now()+'#/'+tab,{waitUntil:'domcontentloaded'});
    await ready().waitFor({state:'visible',timeout:20000});await pause();
  }
  async function shot(name,focus,marks=[]){
    if(focus){await focus.waitFor({state:'visible',timeout:15000});await focus.scrollIntoViewIfNeeded();await pause();}
    const boxes=[];
    for(const [n,loc] of marks){
      try { await loc.waitFor({state:'visible',timeout:15000}); } catch(err) { console.error('Capture failed:',name,'callout',n,String(loc),'Visible page:',(await page.locator('body').innerText()).slice(0,5000)); throw err; }
      const r=await loc.boundingBox();
      if(r&&r.x>=0&&r.y>=0&&r.x+r.width<=414&&r.y+r.height<=852)boxes.push({n,...r});
    }
    if(marks.length&&!boxes.length)throw new Error('No highlighted controls visible for '+name);
    const bytes=await page.screenshot({type:'png',animations:'disabled'});
    console.log('Captured real screen: '+name+' ('+boxes.length+' callouts)');
    return {name,bytes,boxes};
  }
  const pics=[];
  await open('list',()=>page.getByPlaceholder('Add an item'));
  pics.push(await shot('Android: app open',null,[]));
  pics.push(await shot('iPhone: app open',null,[]));
  await b('Menu').click();await pause();
  pics.push(await shot('App navigation',page.locator('#main-menu'),[[3,page.locator('#main-menu')]]));
  await page.keyboard.press('Escape');await pause();
  const add=page.getByPlaceholder('Add an item');
  pics.push(await shot('List',add,[[1,add],[1,page.locator('.qa-store > label:first-child > select')],[2,page.getByRole('group',{name:'Milk',exact:true})],[3,label('Mark Milk as bought')]]));
  await open('list',()=>page.locator('#store-runs > summary'));
  await page.locator('#store-runs > summary').click();await pause();
  pics.push(await shot('Shop by store',page.getByRole('heading',{name:'Shop by store'}),[[1,page.getByRole('heading',{name:'Shop by store'})]]));
  await open('meals',()=>page.getByRole('heading',{name:'Meal planning',exact:true}));
  await b('School lunches').click();
  if (await page.locator('.meal-week-day').first().isVisible()) await page.locator('.meal-week-day').first().click();
  pics.push(await shot('School lunches',b('Add your own lunch'),[[1,b('School lunches')],[1,b('Week view')],[2,b('Add your own lunch')],[4,b('Add ingredients to List')]]));
  await open('receipts',()=>page.getByRole('heading',{name:'Receipts',exact:true}));
  pics.push(await shot('Receipts',t('Take photo'),[[1,t('Take photo')],[1,t('Choose photos / PDF')]]));
  await open('insights',()=>page.getByRole('heading',{name:'Insights',exact:true}));
  pics.push(await shot('Insights',page.getByRole('heading',{name:'Spent this month',exact:true}),[[1,page.getByRole('heading',{name:'Spent this month',exact:true})],[2,t('Filters')],[4,b('CSV')]]));
  await open('expenses',()=>b('New trip folder'));
  await b('New trip folder').click();await pause();
  pics.push(await shot('New trip folder',page.locator('input[aria-describedby="trip-name-count"]'),[[2,page.locator('input[aria-describedby="trip-name-count"]')],[2,label('Location')],[2,label('First day of travel')]]));
  await open('expenses',()=>b('New trip folder'));
  await page.getByRole('group',{name:'Training workshop',exact:true}).first().click();await pause();
  pics.push(await shot('Add expenses',b('Manual Entry'),[[1,b('Manual Entry')],[1,t('Take photo')],[1,t('Choose photo/file')]]));
  pics.push(await shot('Generate and archive',b('Generate report'),[[1,b('Generate report')],[3,t('Archive the trip')]]));
  await open('expenses',()=>b('Analysis'));
  await b('Analysis').click();
  await b('Filters').click();await pause();
  // The wrapping label also contains the select's option text, so an exact
  // accessible-name lookup is not reliable here. Locate the label's own span.
  const breakdown=page.locator('#expense-analysis label').filter({has:page.getByText('Break down by',{exact:true})}).locator('select');
  await breakdown.waitFor({state:'visible',timeout:30000});
  const filterSelect=page.locator('#expense-analysis .analysis-filters select').first();
  pics.push(await shot('Expense filters',b('Filters'),[[1,b('Filters')],[1,filterSelect]]));
  const breakdownPic=await shot('Expense breakdown',breakdown,[[2,breakdown]]);
  await open('list',()=>page.getByPlaceholder('Add an item'));
  await b('Accounts and people').click();await pause();
  pics.push(await shot('Account sharing',t('Share the app'),[[2,t('Share the app')],[4,t('User and installation guide (PDF)')]]));
  if(pics.length!==pages.length)throw new Error('Screenshot/page count mismatch');
  // More real screenshots for controls not visible in the primary walkthrough.
  const extra=[{title:'Expense Report: cost breakdown',body:'Choose Break down by to group expenses by category or another dimension. Tap a group to see the matching records. This is the dropdown described in step 2 of the expense analysis instructions.',pic:breakdownPic}];
  await open('receipts',()=>page.getByRole('region',{name:'AI read quota and usage'}));
  extra.push({title:'AI read quota and manual email entry',body:'The Receipts page shows the actual app usage for the signed-in person: used, remaining, limit and reset time. The 30-read limit is shared by receipt, email, product and expense reads. If an emailed receipt cannot be read, select Include manually, enter the receipt date, store and total, and optionally add purchased items. Confirm before saving; manual entry does not consume AI reads.',pic:await shot('AI read quota',page.getByRole('region',{name:'AI read quota and usage'}),[[1,page.getByRole('region',{name:'AI read quota and usage'})]])});
  await open('receipts',()=>b('Import / view purchase history'));
  await b('Import / view purchase history').click();await pause();
  extra.push({title:'Amazon and Walmart purchase history',body:'Open Receipts and tap Import / view purchase history. Select a retailer and dates. Choose the original Amazon ZIP or order-history CSV (not FileDescriptions.csv). Known order fields are detected automatically; preview and select completed orders. Confirm the amounts and save. Receipt email is a separate, manual Gmail search. Saved orders shows older imports. No direct retailer connection or automatic sync is implied.',pic:await shot('Purchase history',page.getByRole('dialog',{name:'Purchase history'}),[[1,b('Import file')],[2,b('Receipt email')],[3,b('Saved orders')]])});
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await open('stores',()=>b('Add store'));
  extra.push({title:'Stores: manage your list',body:'Open Menu, then Stores. Add a store, search by name or location, and use Rename, Merge or Remove beside each store. Removed stores can be restored without changing your shopping records.',pic:await shot('Store management',b('Add store'),[[1,b('Add store')],[2,page.getByRole('searchbox',{name:'Search stores'})],[3,page.getByRole('button',{name:'Rename Market',exact:true})]])});
  await open('insights',()=>t('Filters'));
  await t('Filters').click();
  await page.locator('main .filters select').first().selectOption('30');
  await t('Spending breakdowns').click();
  extra.push({title:'Insights: example spending chart',body:'Insights includes verified receipt totals even when no products were entered. Linked item purchases count once; the unallocated receipt balance covers the difference. Spending breakdowns show category, item and store.',pic:await shot('Insights chart',page.getByRole('heading',{name:'By category',exact:true}),[[1,page.getByRole('heading',{name:'By category',exact:true})]])});
  await open('expenses',()=>b('Analysis'));
  await b('Analysis').click();
  extra.push({title:'Expense Report: example charts',body:'Open Analysis and scroll down to Expense intelligence. These charts use the same expense filters.',pic:await shot('Expense intelligence',page.getByRole('heading',{name:'Expense intelligence',exact:true}),[[1,page.getByRole('heading',{name:'Expense intelligence',exact:true})]])});
  const doc=new jsPDF({unit:'pt',format:'letter',compress:true});
  doc.setProperties({title:'Shopping List | Illustrated User and Installation Guide',author:'Loye 10 Ventures'});
  const ink='#202B2B',teal='#08766D',muted='#485957',accent='#B74424',line='#CCD9D6';
  function text(x,y,value,size=14,bold=false,color=ink){doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(color);doc.text(value,x,y);}
  function para(x,y,value,width,size=14,leading=18,color=ink){doc.setFont('helvetica','normal');doc.setFontSize(size);for(const row of doc.splitTextToSize(value,width)){text(x,y,row,size,false,color);y+=leading;}return y;}
  function number(x,y,n){doc.setFillColor(accent);doc.circle(x,y,10,'F');doc.setTextColor('#FFFFFF');doc.setFont('helvetica','bold');doc.setFontSize(11);doc.text(String(n),x,y+4,{align:'center'});}
  const appUrl='https://shopping.loye10ventures.com';
  const total=pages.length+extra.length;
  function header(i,title,sub){if(i)doc.addPage();doc.setFillColor(teal);doc.rect(0,0,612,9,'F');text(38,37,'SHOPPING LIST  /  USER GUIDE',11,true,teal);text(38,74,title,24,true);para(38,100,sub,536,13,17,muted);doc.setDrawColor(line);doc.line(38,130,574,130);text(38,765,'Loye 10 Ventures  |  User and installation guide',10,false,muted);doc.setFontSize(10);doc.setTextColor(muted);doc.text((i+1)+' / '+total,574,765,{align:'right'});}
  function screenshot(pic,x,y,w){const scale=w/412,h=850*scale;doc.addImage(new Uint8Array(pic.bytes),'PNG',x,y,w,h,undefined,'FAST');doc.setDrawColor('#B74424');doc.setLineWidth(1.7);for(const r of pic.boxes){doc.setDrawColor(accent);doc.setLineWidth(1.7);doc.roundedRect(x+r.x*scale,y+r.y*scale,Math.max(8,r.width*scale),Math.max(8,r.height*scale),3,3,'S');number(Math.max(x+11,x+r.x*scale),Math.max(y+11,y+r.y*scale),r.n);}doc.setDrawColor(line);doc.setLineWidth(.8);doc.rect(x,y,w,h,'S');return y+h;}
  for(const [i,p] of pages.entries()){header(i,p.title,p.sub);let y=158;if(i<2){doc.setFont('helvetica','bold');doc.setFontSize(12);doc.setTextColor(teal);doc.textWithLink('Open Shopping List',38,y,{url:appUrl});y=para(38,y+19,appUrl,290,10,14,muted)+10;}for(const [j,[title,body]] of p.steps.entries()){number(48,y-4,j+1);doc.setFont('helvetica','bold');doc.setFontSize(14);const ts=doc.splitTextToSize(title,263);for(const s of ts){text(65,y,s,14,true);y+=17;}y=para(65,y+3,body,263,13,16.5)+14;}if(y>672)throw new Error('Instructions overflow: '+p.title);const bottom=screenshot(pics[i],345,149,230);para(345,bottom+15,'Actual app screenshot. Fictional demo data only. Numbered outlines show visible controls.',230,10.5,13,muted);doc.setFillColor('#EAF5F2');doc.roundedRect(38,691,536,55,7,7,'F');const end=para(49,709,p.tip,514,11.5,14,ink);if(end>752)throw new Error('Tip overflow: '+p.title);}
  for(const [j,e] of extra.entries()){header(pages.length+j,e.title,'Actual app screen with example data.');para(38,160,e.body,225,14,19);screenshot(e.pic,282,149,285);}
  writeFileSync(resolve(dist,'shopping-list-guide.pdf'),Buffer.from(doc.output('arraybuffer')));
  console.log('Generated '+total+'-page guide using actual app screenshots. No simulated UI.');
}finally{
  await browser?.close();
  if(server.listening)await new Promise(ok=>server.close(ok));
  rmSync(scratch,{recursive:true,force:true});
}
