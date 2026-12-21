import test from 'node:test';
import assert from 'node:assert/strict';
import { spaceTimelinePoints } from '../src/features/timeline/timelineUtils.js';
import { sampleSpine } from '../src/features/timeline/timelinePath.js';

test('nearby dates get separate touch targets at overview, with original positions restored on zoom',()=>{
  const path=sampleSpine(1200);
  const items=[path[0],path[10],path[250]].map((p,id)=>({id,x:p.x,y:p.y}));
  const [a,b,c]=spaceTimelinePoints(items,.14,path);
  assert.ok(.14*Math.hypot(a.x-b.x,a.y-b.y)>=25);
  assert.equal(c,items[2]);
  assert.equal(b.id,1);
  assert.ok(path.some(p=>p.x===b.x && p.y===b.y));
  assert.deepEqual(spaceTimelinePoints(items,2,path),items);
});
