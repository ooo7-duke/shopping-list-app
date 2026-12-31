import {describe,it,expect} from 'vitest';
import {FIT,clampPhoto,photoPan,photoZoom} from '../src/lib/photoZoom.js';
const g={width:300,height:400,imageWidth:300,imageHeight:200};
describe('item photo geometry',()=>{
 it('fits the original without cropping or pan at 100%',()=>{expect(clampPhoto({scale:1,x:200,y:-100},g)).toEqual(FIT)});
 it('clamps panning to rendered photo bounds in each axis',()=>{const v=photoZoom(FIT,3,g);expect(photoPan(v,1000,-1000,g)).toEqual({scale:3,x:300,y:-100});});
 it('keeps the pinch focal photo point beneath the moving center unless an edge clamps',()=>{const v=photoZoom(FIT,3,g,{x:30,y:10},{x:40,y:20});expect(v).toEqual({scale:3,x:-50,y:-10});});
 it('limits zoom to 1–5 and returns to fit without stale offset',()=>{const v=photoZoom(FIT,99,g);expect(v.scale).toBe(5);expect(photoZoom({...v,x:200,y:50},.1,g)).toEqual(FIT)});
});
