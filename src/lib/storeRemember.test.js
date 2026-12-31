import { describe, it, expect, vi } from 'vitest';
import { rememberNamedStores } from '../data/actions.js';
const F='Walmart Supercenter · Frederick, MD',G='Walmart Supercenter · Germantown, MD';
const row=(name,place='')=>({id:name,name,place,type:'supermarket',miles:null});
describe('remember stores without losing branch identities',()=>{
  it('leaves an exact saved store or legacy alias unchanged',async()=>{
    const updateAccount=vi.fn();const stores=[row('Walmart Supercenter','Frederick, MD'),row('Walmart Supercenter · Germanto')];
    const account={id:'household-a',settings:{stores}};
    await rememberNamedStores({account,backend:{updateAccount}},[F,G,'Walmart Supercenter · Frederic']);
    expect(updateAccount).not.toHaveBeenCalled();expect(account.settings.stores).toEqual(stores);
  });
  it('saves a full new name once and does not resurrect hidden suggestions',async()=>{
    const updateAccount=vi.fn(),stores=[row('Different location')],newName='Walmart Supercenter · Mount Airy, MD';
    const account={id:'household-a',settings:{stores,storePreferences:{aliases:[{from:'Former name',to:newName}],hidden:['Hidden Market']}}};
    await rememberNamedStores({account,backend:{updateAccount}},['Former name',newName,'Hidden Market',newName.toUpperCase()]);
    expect(updateAccount).toHaveBeenCalledTimes(1);const [id,patch]=updateAccount.mock.calls[0];
    expect(id).toBe('household-a');expect(patch['settings.stores'].map(s=>s.name)).toEqual(['Different location',newName]);expect(account.settings.stores).toEqual(stores);
  });
});