import test from 'node:test';
import assert from 'node:assert/strict';
import { preparationMissing } from '../src/preparation.js';
const now=100000;
test('no monitoring requires no media',()=>assert.deepEqual(preparationMissing({live_mode:'off'},null,now),[]));
test('both camera and full screen must report fresh images',()=>{
 const e={live_mode:'pictures',live_source:'both'};
 assert.deepEqual(preparationMissing(e,null,now),['camera','screen sharing']);
 assert.deepEqual(preparationMissing(e,{camera:'on',frameAt:now,screenState:'on',screenAt:now},now),[]);
 assert.deepEqual(preparationMissing(e,{camera:'on',frameAt:now-21000,screenState:'on',screenAt:now},now),['camera']);
});
test('microphone and identity approval required when selected',()=>{
 const e={live_mode:'live',live_source:'camera',live_sound:true,id_check:true,id_status:'pending'};
 assert.deepEqual(preparationMissing(e,{camera:'on',frameAt:now},now),['identity approval','microphone']);
 assert.deepEqual(preparationMissing({...e,id_status:'approved'},{camera:'on',frameAt:now,audioReady:true},now),[]);
});
