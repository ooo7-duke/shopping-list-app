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
  const purchases={p1:purchase('p1','Apples','Produce',5.49,2),p2:purchase('p2','Milk',cats[1],3.99,2),p3:purchase('p3','Dish soap','Household',4.25,12,'Corner store'),p4:purchase('p4','Rice','Pantry',14.99,23)};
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
  pics.push(await shot('List',add,[[1,add],[2,label('Priority for Milk')],[3,label('Mark Milk as bought')]]));
  await open('trips',()=>page.getByRole('heading',{name:'Trips and orders'}));
  pics.push(await shot('Trips',b('Shop now'),[[3,b('Shop now')],[4,b('Ordered')]]));
  await open('receipts',()=>page.getByRole('heading',{name:'Receipts',exact:true}));
  pics.push(await shot('Receipts',t('Take photo'),[[1,t('Take photo')],[1,t('Choose photo/file')]]));
  await open('insights',()=>page.getByRole('heading',{name:'Insights',exact:true}));
  pics.push(await shot('Insights',page.getByRole('heading',{name:'Insights',exact:true}),[[1,page.locator('main select').first()],[2,page.locator('main select').nth(1)],[4,b('CSV')]]));
  await open('expenses',()=>b('New trip folder'));
  await b('New trip folder').click();await pause();
  pics.push(await shot('New trip folder',page.locator('input[aria-describedby="trip-name-count"]'),[[2,page.locator('input[aria-describedby="trip-name-count"]')],[2,label('Location')],[2,label('First day of travel')]]));
  await open('expenses',()=>b('New trip folder'));
  await page.getByRole('group',{name:'Training workshop',exact:true}).first().click();await pause();
  pics.push(await shot('Add expenses',b('Manual Entry'),[[1,b('Manual Entry')],[1,t('Take photo')],[1,t('Choose photo/file')]]));
  pics.push(await shot('Generate and archive',b('Generate report'),[[1,b('Generate report')],[3,t('Archive the trip')]]));
  await open('expenses',()=>b('Filters'));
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
  await open('insights',()=>page.getByRole('heading',{name:'By category',exact:true}));
  extra.push({title:'Insights: example spending chart',body:'Scroll down to see the actual chart for each category. The numbers are fictional demo purchases.',pic:await shot('Insights chart',page.getByRole('heading',{name:'By category',exact:true}),[[1,page.getByRole('heading',{name:'By category',exact:true})]])});
  await open('expenses',()=>page.getByRole('heading',{name:'Expense intelligence',exact:true}));
  extra.push({title:'Expense Report: example charts',body:'Scroll below Active trips and Past trips. These charts use the same expense filters.',pic:await shot('Expense intelligence',page.getByRole('heading',{name:'Expense intelligence',exact:true}),[[1,page.getByRole('heading',{name:'Expense intelligence',exact:true})]])});
  // Exercise the real scrolling behavior in the same mobile browser used for the guide.
  // Use a small viewport so real list and account content reliably need scrolling.
  await page.setViewportSize({width:412,height:430});
  await page.emulateMedia({reducedMotion:'reduce'});
  await open('list',()=>page.getByPlaceholder('Add an item'));
  await page.evaluate(()=>window.scrollTo(0,document.scrollingElement.scrollHeight));
  const caret=()=>page.getByRole('button',{name:'Back to top',exact:true});
  await caret().waitFor({state:'visible',timeout:10000});
  await caret().click();
  await page.waitForFunction(()=>window.scrollY<5,{},{timeout:10000});
  console.log('Verified back to top: main shopping list');
  await b('Accounts and people').click();await pause();
  await page.locator('.sheet').evaluate(el=>el.scrollTo(0,el.scrollHeight));
  await page.locator('.sheet').getByRole('button',{name:'Back to top',exact:true}).waitFor({state:'visible',timeout:10000});
  await page.locator('.sheet').getByRole('button',{name:'Back to top',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.sheet')?.scrollTop<5,{},{timeout:10000});
  console.log('Verified back to top: scrollable account sheet');
  // A fresh isolated demo with enough trip folders to overflow the actual search dropdown.
  const moreTrips=structuredClone(seed);
  for(let i=0;i<20;i++){const id='extra-'+i;moreTrips.mine['demo-user'].expenseTrips[id]=trip(id,'Sample trip '+(i+1),'Example City',20+i,19+i,'open');}
  const nestedContext=await browser.newContext({viewport:{width:412,height:650},isMobile:true,hasTouch:true,locale:'en-US',serviceWorkers:'block',reducedMotion:'reduce'});
  await nestedContext.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await nestedContext.addInitScript(s=>localStorage.setItem('sla-demo-v3',JSON.stringify(s)),moreTrips);
  const nested=await nestedContext.newPage();
  await nested.goto(origin+'/?demo#/expenses',{waitUntil:'domcontentloaded'});
  await nested.getByRole('button',{name:'Show all trips',exact:true}).click({timeout:15000});
  const dropdown=nested.locator('.trip-search-options');
  await dropdown.waitFor({state:'visible',timeout:10000});
  await dropdown.evaluate(el=>el.scrollTo(0,el.scrollHeight));
  const nestedCaret=nested.locator('.trip-search').getByRole('button',{name:'Back to top',exact:true});
  await nestedCaret.waitFor({state:'visible',timeout:10000});
  await nestedCaret.click();
  await nested.waitForFunction(()=>{const el=document.querySelector('.trip-search-options');return !!el&&el.scrollTop<5;},{},{timeout:10000});
  console.log('Verified back to top: independent trip search list');
  await nestedContext.close();
  const doc=new jsPDF({unit:'pt',format:'letter',compress:true});
  doc.setProperties({title:'Shopping List | Illustrated User and Installation Guide',author:'Loye 10 Ventures'});
  const ink='#202B2B',teal='#08766D',muted='#485957',accent='#B74424',line='#CCD9D6';
  function text(x,y,value,size=14,bold=false,color=ink){doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(color);doc.text(value,x,y);}
  function para(x,y,value,width,size=14,leading=18,color=ink){doc.setFont('helvetica','normal');doc.setFontSize(size);for(const row of doc.splitTextToSize(value,width)){text(x,y,row,size,false,color);y+=leading;}return y;}
  function number(x,y,n){doc.setFillColor(accent);doc.circle(x,y,10,'F');doc.setTextColor('#FFFFFF');doc.setFont('helvetica','bold');doc.setFontSize(11);doc.text(String(n),x,y+4,{align:'center'});}
  const appUrl='https://loye10-shopping-list.netlify.app';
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
