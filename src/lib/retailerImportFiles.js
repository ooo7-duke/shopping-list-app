import { unzipSync } from 'fflate';
import { parseHistoryCSV, MAX_HISTORY_ROWS } from './retailerHistory.js';
const LIMIT=20*1024*1024, UNPACKED=32*1024*1024;
const knownOrderCsv=name=>/(?:^|\/)(?:Retail\.OrderHistory(?:\.\d+)?|Order[ _-]?History|Amazon[ _-]?Orders)\.csv$/i.test(name);
const knownOrderZip=name=>/(?:^|\/)(?:Retail\.OrderHistory(?:\.\d+)?|Your[ _-]?Orders|Order[ _-]?History)\.zip$/i.test(name);
const validPath=name=>!name.includes('\\')&&!name.split('/').includes('..')&&!name.startsWith('/')&&name.length<512;
const decoder=new TextDecoder('utf-8',{fatal:true});
export function readRetailerFileBytes(name,bytes,retailer){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>LIMIT)throw Error('Choose a nonempty file under 20 MB.');
 if(/\.(csv|tsv)$/i.test(name))return [{name,table:parseHistoryCSV(decoder.decode(bytes),{delimiter:/\.tsv$/i.test(name)?'\t':undefined})}];
 if(!/\.zip$/i.test(name))throw Error('Choose an order CSV or TSV. For Amazon, you can also choose the order-history ZIP.');
 if(retailer!=='Amazon')throw Error('For Walmart, extract the purchase CSV or TSV from the download first.');
 let total=0,files=[];
 const unpack=(data,depth)=>{
  const entries=unzipSync(data,{filter:f=>{
   if(!validPath(f.name)||(!knownOrderCsv(f.name)&&!(depth===0&&knownOrderZip(f.name))))return false;
   if(!Number.isSafeInteger(f.originalSize)||f.originalSize<0||f.originalSize>LIMIT||total+f.originalSize>UNPACKED)throw Error('The order archive is too large. Extract the specific order CSV instead.');
   total+=f.originalSize;return true;
  }});
  for(const [path,body] of Object.entries(entries)){
    if(body.length>LIMIT)throw Error('An order file exceeds the size limit.');
    if(knownOrderCsv(path))files.push({name:path.split('/').at(-1),table:parseHistoryCSV(decoder.decode(body))});
    else if(knownOrderZip(path)&&depth===0)unpack(body,1);
    if(files.length>12)throw Error('Too many order files. Choose one order CSV at a time.');
  }
 };
 unpack(bytes,0);
 if(!files.length)throw Error('No recognized Amazon order-history CSV was found. Extract Order History.csv or Retail.OrderHistory.*.csv. Other personal files are not read.');
 // Amazon splits large exports into numbered CSVs. Group matching schemas before
 // order aggregation so one order split at a file boundary is not partially saved.
 if(files.length>1){
   const headers=files[0].table.headers;
   if(!files.every(f=>JSON.stringify(f.table.headers)===JSON.stringify(headers)))throw Error('The archive contains different order schemas. Export a single consistent order-history file before importing.');
   const count=files.reduce((n,f)=>n+f.table.rows.length,0);
   if(count>MAX_HISTORY_ROWS)throw Error('The combined order files exceed 50,000 rows. Export a smaller date range.');
   return [{name:'Combined '+files.length+' order-history files',table:{headers,rows:files.flatMap(f=>f.table.rows)}}];
 }
 return files;
}
export async function readRetailerFile(file,retailer){
 if(!file||file.size>LIMIT)throw Error('Choose a file under 20 MB.');
 return readRetailerFileBytes(file.name,new Uint8Array(await file.arrayBuffer()),retailer);
}
