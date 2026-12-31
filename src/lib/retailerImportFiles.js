import { unzipSync } from 'fflate';
import { parseHistoryCSV, MAX_HISTORY_ROWS } from './retailerHistory.js';
const LIMIT=20*1024*1024, UNPACKED=32*1024*1024;
const knownOrderCsv=name=>/(?:^|\/)(?:Retail\.OrderHistory(?:\.\d+)?|Order[ _-]?History|Amazon[ _-]?Orders)\.csv$/i.test(name);
const knownOrderZip=name=>/(?:^|\/)(?:Retail\.OrderHistory(?:\.\d+)?|Your[ _-]?Orders|Order[ _-]?History)\.zip$/i.test(name);
const validPath=name=>!name.includes('\\')&&!name.split('/').includes('..')&&!name.startsWith('/')&&name.length<512;
const decoder=new TextDecoder('utf-8',{fatal:true});
const metadataFile=name=>/(?:^|[\/\\])(?:FileDescriptions|FileDescription|File[ _-]?List|Readme)(?:\.\w+)?$/i.test(name);
export const ORDER_FILE_HINT='Choose the original Amazon order-history ZIP, or a file named Retail.OrderHistory.csv / Retail.OrderHistory.1.csv (including numbered parts). FileDescriptions.csv is only an index; it contains no orders.';
export function readRetailerFileBytes(name,bytes,retailer){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>LIMIT)throw Error('Choose a nonempty file under 20 MB.');
 if(metadataFile(name))throw Error(retailer==='Amazon'?ORDER_FILE_HINT:'This is an export file index, not a purchase file. Choose the actual Walmart order-history CSV or TSV.');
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
 if(!files.length)throw Error('No recognized Amazon order-history CSV was found. '+ORDER_FILE_HINT+' Other personal files are not read.');
 return combineOrderFiles(files);
}
// Amazon splits large exports into numbered CSVs. Group matching schemas before
// order aggregation so one order split at a file boundary is not partially saved.
function combineOrderFiles(files){
 if(files.length<=1)return files;
 const headers=files[0].table.headers;
 if(!files.every(f=>JSON.stringify(f.table.headers)===JSON.stringify(headers)))throw Error('The selected files have different order schemas. Choose one consistent order-history export.');
 const count=files.reduce((n,f)=>n+f.table.rows.length,0);
 if(count>MAX_HISTORY_ROWS)throw Error('The combined order files exceed 50,000 rows. Export a smaller date range.');
 return [{name:'Combined '+files.length+' order-history files',table:{headers,rows:files.flatMap(f=>f.table.rows)}}];
}
export async function readRetailerFile(file,retailer){
 if(!file||file.size>LIMIT)throw Error('Choose a file under 20 MB.');
 return readRetailerFileBytes(file.name,new Uint8Array(await file.arrayBuffer()),retailer);
}

// A shopper may select the original ZIP or all numbered CSVs from an extracted
// folder. For multi-select, only recognized order-file names are read, and any
// index/profile files are ignored before opening their contents.
export async function readRetailerFiles(selection,retailer){
 const files=Array.from(selection||[]);if(!files.length)return [];
 if(files.length===1)return readRetailerFile(files[0],retailer);
 if(retailer!=='Amazon')throw Error('Choose a single Walmart purchase CSV or TSV.');
 const orders=files.filter(f=>knownOrderCsv(f.name));
 const archives=files.filter(f=>/\.zip$/i.test(f.name));
 const orderArchives=archives.filter(f=>knownOrderZip(f.name));
 if(!orders.length){
   if(orderArchives.length===1)return readRetailerFile(orderArchives[0],retailer);
   if(!orderArchives.length&&archives.length===1)return readRetailerFile(archives[0],retailer);
   if(archives.length)throw Error('More than one possible order archive is selected. Choose the original Amazon order-history ZIP.');
   throw Error(ORDER_FILE_HINT);
 }
 if(orderArchives.length)throw Error('Choose the order-history ZIP or the extracted order CSVs, but not both.');
 if(orders.length>12||orders.reduce((sum,f)=>sum+f.size,0)>UNPACKED)throw Error('The selected order files are too large. Choose a smaller order-history export.');
 if(new Set(orders.map(f=>f.name.toLowerCase())).size!==orders.length)throw Error('Duplicate order filenames are selected. Choose the original ZIP or one set of numbered CSVs.');
 const result=[];for(const file of orders)result.push(...await readRetailerFile(file,retailer));
 return combineOrderFiles(result);
}
