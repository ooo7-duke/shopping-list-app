import { describe, it, expect, vi } from 'vitest';
import { receiptPhotoIds, verifiedReceiptPhoto, loadReceiptPhotos, receiptPdfName } from './receiptDownload.js';

const capture = { id: 'receipt', store: 'Walmart Supercenter #12', date: new Date(2027,0,1,12).getTime(), captureHash: 'test', imageIds: ['a','b'] };
const photo = n => ({receiptId:'receipt',sectionNumber:n,dataUrl:'data:image/jpeg;base64,photo'+n});
describe('saved receipt evidence export', () => {
  it('uses stored section order and does not create an incomplete export', async () => {
    const getter = vi.fn(async id => id === 'a' ? photo(1) : photo(2));
    expect(await loadReceiptPhotos(capture,getter)).toEqual([photo(1).dataUrl,photo(2).dataUrl]);
    expect(getter.mock.calls).toEqual([['a'],['b']]);
    await expect(loadReceiptPhotos(capture,async id => id === 'a' ? photo(1) : null)).rejects.toThrow('No incomplete PDF');
  });
  it('rejects an image from a different receipt or wrong section', () => {
    expect(verifiedReceiptPhoto(capture,{...photo(1),receiptId:'another'},0)).toBe(false);
    expect(verifiedReceiptPhoto(capture,photo(2),0)).toBe(false);
    expect(verifiedReceiptPhoto(capture,{...photo(1),dataUrl:'https://example.com/photo'},0)).toBe(false);
    expect(verifiedReceiptPhoto(capture,photo(1),0)).toBe(true);
  });
  it('supports legacy photos and names files by saved store and date', async () => {
    const legacy={id:'old',hasImage:true};
    expect(receiptPhotoIds(legacy)).toEqual(['old']);
    expect(await loadReceiptPhotos(legacy,async()=>({dataUrl:photo(1).dataUrl}))).toEqual([photo(1).dataUrl]);
    await expect(loadReceiptPhotos({id:'none'},async()=>null)).rejects.toThrow('No photo');
    expect(receiptPdfName(capture)).toBe('Walmart-Supercenter-12-2027-01-01.pdf');
    expect(receiptPdfName({...capture,kind:'refund'})).toBe('refund-Walmart-Supercenter-12-2027-01-01.pdf');
  });
});
