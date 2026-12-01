// Public illustrated guide. Keep its data in sync with app controls as features change.
import { jsPDF } from 'jspdf';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pages = JSON.parse(readFileSync(new URL('./user-guide-pages.json', import.meta.url), 'utf8'));
const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
doc.setProperties({ title: 'Shopping List | Illustrated User and Installation Guide', author: 'Loye 10 Ventures' });
const ink = '#202B2B', teal = '#08766D', muted = '#485957', pale = '#EAF5F2', gold = '#FCEBB2', accent = '#B74424', line = '#CCD9D6';
const appUrl = 'https://loye10-shopping-list.netlify.app';
function text(x, y, value, size = 14, bold = false, color = ink) {
  doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(color); doc.text(value, x, y);
}
function para(x, y, value, width, size = 14, leading = 18, color = ink) {
  doc.setFont('helvetica', 'normal'); doc.setFontSize(size);
  for (const row of doc.splitTextToSize(value, width)) { text(x, y, row, size, false, color); y += leading; }
  return y;
}
function rect(x,y,w,h,r,fill,stroke = fill) {
  doc.setFillColor(fill); doc.setDrawColor(stroke); doc.roundedRect(x,y,w,h,r,r,'FD');
}
function number(x,y,n) {
  doc.setFillColor(accent); doc.circle(x,y,11,'F'); doc.setFont('helvetica','bold'); doc.setFontSize(12); doc.setTextColor('#FFFFFF');
  doc.text(String(n),x,y+4,{align:'center'});
}
function link(x,y,title,url,size=11) {
  doc.setFont('helvetica','normal');doc.setFontSize(size);doc.setTextColor(teal);doc.textWithLink(title,x,y,{url});
}
function phone(page) {
  const x=348,y=150,w=226,h=489;
  rect(x,y,w,h,20,'#283836');
  rect(x+6,y+6,w-12,h-12,15,'#FFFFFF');
  rect(x+12,y+17,w-24,31,7,pale);
  text(x+21,y+37,page.screen,14,true,teal);
  let top=y+61;
  for (const [label,n] of page.rows) {
    if(label==='CHART'){
      rect(x+13,top,w-26,65,6,'#F2F7F6');
      [35,87,58,114].forEach((v,i)=>{doc.setFillColor(i===3?teal:'#83B6AE');doc.rect(x+35+i*39,top+53-v*0.37,25,v*0.37,'F');});
      number(x+26,top+12,n);
      top+=70;continue;
    }
    const fill=n?gold:'#F5F7F6';
    doc.setFont('helvetica',n?'bold':'normal');doc.setFontSize(12);
    const lines=doc.splitTextToSize(label,w-(n?59:36));
    const rh=Math.max(32,lines.length*14+10);
    rect(x+13,top,w-26,rh,6,fill,n?'#CDA95A':line);
    if(n)number(x+26,top+rh/2,n);
    lines.forEach((s,i)=>text(x+(n?43:22),top+rh/2-(lines.length-1)*7+4+i*14,s,12,!!n));
    top+=rh+5;
  }
  if(top>y+h-12) throw new Error('Illustration overflow: '+page.title);
  para(x,655,'Illustrated screen; actual layout may vary. Match numbered highlights to the steps.',w,11,14,muted);
}
for (const [i,page] of pages.entries()){
  if(i)doc.addPage();
  doc.setFillColor(teal);doc.rect(0,0,612,9,'F');
  text(38,37,'SHOPPING LIST  /  ILLUSTRATED GUIDE',11,true,teal);
  text(38,74,page.title,25,true);
  para(38,99,page.sub,536,13,17,muted);
  doc.setDrawColor(line);doc.line(38,130,574,130);
  if(i<2)link(38,146,appUrl,appUrl,11);
  let y=177;
  for (const [j,[title,body]] of page.steps.entries()){
    number(50,y-4,j+1);
    text(68,y,title,15,true);
    y=para(68,y+21,body,263,14,18)+19;
  }
  if(y>656)throw new Error('Steps overflow: '+page.title);
  phone(page);
  rect(38,696,536,46,7,pale);
  para(49,713,page.tip,515,11.5,14,ink);
  if(page.help)link(38,686,page.help[0],page.help[1],10);
  text(38,765,'Loye 10 Ventures  |  User and installation guide',10,false,muted);
  doc.setFontSize(10);doc.setTextColor(muted);doc.text((i+1)+' / '+pages.length,574,765,{align:'right'});
}
const output=fileURLToPath(new URL('../public/shopping-list-guide.pdf',import.meta.url));
mkdirSync(fileURLToPath(new URL('../public/',import.meta.url)),{recursive:true});
writeFileSync(output,Buffer.from(doc.output('arraybuffer')));
console.log('Generated illustrated shopping-list-guide.pdf');
