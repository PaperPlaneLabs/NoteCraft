import { describe, expect, it } from 'vitest';
import { createPage, createNotebook, clone, validateLibrary, type Stroke, type PageObject } from './model';
import { eraseStroke, strokeHit } from './geometry';
import { selectionBounds, transformSelection, copySelection, pasteSelection } from './selection';
import { fittedZoom, clampZoom } from './zoom';

describe('partial erasing', () => {
  const stroke: Stroke = { id: 'ink', tool: 'brush', color: '#2586ed', size: 4, pressure: true, points: [[0, 0, .2], [100, 0, .8]] };
  it('cuts a sparse segment at both circle intersections and keeps pressure', () => {
    const pieces = eraseStroke(stroke, [50, 0, .5], 8);
    expect(pieces).toHaveLength(2);
    expect(pieces[0].points[1][0]).toBeCloseTo(40);
    expect(pieces[1].points[0][0]).toBeCloseTo(60);
    expect(pieces[0].points[1][2]).toBeCloseTo(.44);
    expect(pieces[0].id).not.toBe(pieces[1].id);
    expect(stroke.points).toHaveLength(2);
  });
  it('keeps untouched ink and removes a fully covered dot', () => {
    expect(eraseStroke(stroke, [50, 80, .5], 8)).toEqual([stroke]);
    expect(eraseStroke({ ...stroke, points: [[50, 0, .5]] }, [50, 0, .5], 8)).toEqual([]);
  });
  it('does not erase a whole sparse segment when the eraser only touches its edge', () => {
    const tangent = { ...stroke, points: [[0, 10, .5], [100, 10, .5]] as Stroke['points'] };
    const result = eraseStroke(tangent, [50, 0, .5], 8);
    expect(result).toHaveLength(1); expect(result[0].points).toEqual(tangent.points);
  });
  it('hits both wings of an arrow head', () => {
    const arrow: Stroke = { ...stroke, tool:'arrow', size:3, points:[[0,0,.5],[100,0,.5]] };
    expect(strokeHit(arrow,[90,5,.5],1)).toBe(true);
    expect(strokeHit(arrow,[90,-5,.5],1)).toBe(true);
    expect(strokeHit(arrow,[50,20,.5],1)).toBe(false);
  });
});
describe('editable objects and selections', () => {
  const objects: PageObject[] = [
    { id:'image',kind:'image',x:10,y:20,width:100,height:80,source:'data:image/png;base64,AAAA' },
    { id:'sticky',kind:'sticky',x:150,y:40,width:200,height:180,text:'Study',color:'#ffeca1',fontSize:20 },
    { id:'table',kind:'table',x:40,y:250,width:300,height:130,cells:[['A','B'],['1','2']],color:'#2586ed',fontSize:18 },
    { id:'sticker',kind:'sticker',x:500,y:40,width:80,height:80,sticker:'star',color:'#ff9148' },
    { id:'tape',kind:'tape',x:50,y:500,width:200,height:40,color:'#9959f5',revealed:false },
  ];
  it('round trips all object kinds and keeps old backups compatible', () => {
    const n = createNotebook('Test','#2586ed','grid'); n.pages[0].objects = clone(objects);
    const library = { version:1 as const, folders:[], notebooks:[n] };
    expect(validateLibrary(JSON.parse(JSON.stringify(library)))).toEqual(library);
    delete n.pages[0].objects; expect(validateLibrary(library)).toEqual(library);
  });
  it('rejects executable image URLs, malformed tables and duplicate object IDs', () => {
    const n = createNotebook('Test','#2586ed','grid'); n.pages[0].objects = clone(objects);
    const library = { version:1 as const, folders:[], notebooks:[n] };
    (n.pages[0].objects[0] as Extract<PageObject,{kind:'image'}>).source = 'javascript:alert(1)';
    expect(() => validateLibrary(library)).toThrow();
    n.pages[0].objects = clone(objects); (n.pages[0].objects[2] as Extract<PageObject,{kind:'table'}>).cells[1] = ['only one'];
    expect(() => validateLibrary(library)).toThrow();
    n.pages[0].objects = clone(objects); n.pages[0].objects[1].id = 'image'; expect(() => validateLibrary(library)).toThrow();
  });
  it('moves/resizes selected objects, leaves originals intact and pastes with unique IDs', () => {
    const page = createPage(); page.objects = clone(objects);
    const next = transformSelection(page,['sticky'],20,30,1.5,[150,40,.5]);
    expect(next.objects?.[1]).toMatchObject({x:170,y:70,width:300,height:270,fontSize:30});
    expect(next.objects?.[0]).toEqual(page.objects[0]); expect(page.objects[1].width).toBe(200);
    expect(selectionBounds(page,['image'])).toEqual({x:10,y:20,right:110,bottom:100});
    const pasted = pasteSelection(page,copySelection(page,['image','sticky']));
    expect(pasted.ids).toHaveLength(2); expect(new Set(pasted.page.objects?.map(o=>o.id)).size).toBe(7);
    expect(pasted.page.objects?.[5]).toMatchObject({x:34,y:44,width:100,height:80});
  });
});
describe('tablet zoom', () => {
  it('fits the whole page against both viewport dimensions and width against width', () => {
    expect(fittedZoom('page',1280,800)).toBeCloseTo(752/1160);
    expect(fittedZoom('width',1280,800)).toBeCloseTo(1232/820);
    expect(fittedZoom('page',800,1280)).toBeCloseTo(752/820);
    expect(fittedZoom('width',800,1280)).toBeCloseTo(752/820);
    expect(clampZoom(.1)).toBe(.2); expect(clampZoom(5)).toBe(4);
  });
});
