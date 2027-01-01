import {describe,it,expect} from 'vitest';
import {receiptSaveIssues,receiptSaveFailure} from './receiptSaveIssues.js';
import {validManualEmailReceipt} from './manualEmailReceipt.js';
const now=new Date(2027,0,1,12).getTime(), head={store:'Store',date:now,total:119.38,subtotal:117.52,tax:1.86,discount:null};
const line=(newName='Raybern’s corned beef sandwiches')=>({newName,quantity:1,lineTotal:4.98});
const base={head,lines:[line()],reconciliation:[{choice:'new'}],capture:true,confirmed:true,now};
const validate=patch=>receiptSaveIssues({...base,...patch});
describe('receipt save blockers',()=>{
  it('names the precise unresolved line despite matching totals and confirmation',()=>{
    expect(validate({reconciliation:[{choice:''}]})).toEqual([{target:'choice-0',message:'Line 1: Raybern’s corned beef sandwiches. Choose an existing purchase or Record as a separate purchase.'}]);
    expect(validate({})).toEqual([]);
  });
  it('identifies all separately unresolved lines and clears when resolved',()=>{
    const lines=[line('Milk'),line('Bread'),line('Coffee')];
    expect(validate({lines,reconciliation:[{choice:''},{choice:'new'},{choice:''}]}).map(x=>x.target)).toEqual(['choice-0','choice-2']);
    expect(validate({lines,reconciliation:[{choice:'first'},{choice:'new'},{choice:'second'}]})).toEqual([]);
  });
  it('identifies both repeated purchase selections, not a generic disabled button',()=>{
    expect(validate({lines:[line('Bread'),line('Bread')],reconciliation:[{choice:'existing'},{choice:'existing'}]}).map(x=>x.target)).toEqual(['choice-0','choice-1']);
  });
  it('does not demand selections for skipped or duplicated lines',()=>{
    expect(validate({lines:[{...line(),skip:true},{...line(),duplicate:true}],reconciliation:[{choice:''},{choice:''}]})).toEqual([]);
  });
  it('reports header, line, duplicate and confirmation problems together',()=>{
    expect(validate({head:{store:'',date:now+864e5,total:-5,tax:NaN},lines:[{newName:'',quantity:0,lineTotal:Infinity}],reconciliation:[{choice:'new'}],sameAmountCount:1,confirmed:false}).map(x=>x.target)).toEqual(['date','store','total','tax','name-0','qty-0','price-0','duplicate','confirmed']);
  });
  it('allows a negative signed capture line but blocks zero and invalid amounts',()=>{
    expect(validate({lines:[{...line(),quantity:-1,lineTotal:-4.98}]})).toEqual([]);
    expect(validate({lines:[{...line(),quantity:'',lineTotal:NaN}]}).map(x=>x.target)).toEqual(['qty-0','price-0']);
  });
  it('matches manual-email backend requirements and supports total-only',()=>{
    for(const [h,ls] of [[head,[line()]],[{...head,tax:120},[line()]],[head,[{...line(),quantity:-1}]],[head,[{...line(),lineTotal:null}]],[head,[]],[{...head,total:''},[]]]){
      const issues=validate({head:h,lines:ls,reconciliation:ls.map(()=>({choice:'new'})),capture:false,manual:true});
      expect(issues.length===0).toBe(validManualEmailReceipt(h,ls,now));
    }
  });
  it('preserves legacy receipt QR/email-total exceptions and names an empty selection',()=>{
    expect(validate({capture:false,source:undefined,lines:[],reconciliation:[]}).map(x=>x.target)).toEqual(['lines']);
    expect(validate({capture:false,qr:{raw:'x'},lines:[],reconciliation:[]})).toEqual([]);
    expect(validate({capture:false,source:'email',lines:[],reconciliation:[]})).toEqual([]);
  });
  it('distinguishes database refusal and unknown save outcome without leaking raw errors',()=>{
    expect(receiptSaveFailure({code:'firestore/permission-denied',message:'private credentials'})).toContain('account permissions');
    expect(receiptSaveFailure({code:'unavailable'})).toContain('Check Past receipts first');
    expect(receiptSaveFailure({message:'A purchase match changed. Review the receipt and try again.'})).toContain('purchase match changed');
    expect(receiptSaveFailure({message:'secret token XYZ'})).not.toContain('XYZ');
  });
});
