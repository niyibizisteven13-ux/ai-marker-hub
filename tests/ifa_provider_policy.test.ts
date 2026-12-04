import test from 'node:test';
import assert from 'node:assert/strict';
import {selectIfaRoute,isIfaModel,localToolNames} from '../server/services/ai/router/ifaPolicy.js';
import {evaluateArithmetic} from '../server/services/ai/tools/ifaArithmetic.js';
import {tryAcquireIfa,acquireIfa} from '../server/services/ai/providers/ifaCapacity.js';
test('rollout off preserves every existing route',()=>{assert.equal(selectIfaRoute('FREE','SIMPLE',{},false),'legacy');assert.equal(selectIfaRoute('PRO','COMPLEX',{},false),'legacy');});
test('free chat is local without paid fallback; unsupported modality is blocked',()=>{assert.equal(selectIfaRoute('FREE','STANDARD',{},true),'local');assert.equal(selectIfaRoute('FREE','COMPLEX',{hasImages:true},true),'premium_required');assert.equal(selectIfaRoute('FREE','STANDARD',{requiresPremium:true},true),'premium_required');});
test('paid routine work is local and complex or file tasks retain external provider',()=>{for(const plan of ['GO','STARTER','PRO','PLUS','INSTITUTION'] as const){assert.equal(selectIfaRoute(plan,'SIMPLE',{},true),'local');assert.equal(selectIfaRoute(plan,'COMPLEX',{},true),'external');assert.equal(selectIfaRoute(plan,'SIMPLE',{hasFiles:true},true),'external');assert.equal(selectIfaRoute(plan,'STANDARD',{hasTools:true},true),'external');}});
test('reserved model alias and local tool allowlist',()=>{assert.equal(isIfaModel('ifa-afrique-4b'),true);assert.equal(isIfaModel('claude-haiku-5-5'),false);assert.deepEqual(localToolNames(true,false),[]);assert.deepEqual(localToolNames(true,true),['create_text_file']);});
test('capacity is shared and bounded',async()=>{const release=tryAcquireIfa();assert.ok(release);assert.equal(tryAcquireIfa(),null);assert.equal(await acquireIfa(undefined,0),null);release();const next=tryAcquireIfa();assert.ok(next);next();});

test('arithmetic tool is deterministic and bounded',()=>{assert.equal(evaluateArithmetic('2+3*4'),14);assert.equal(evaluateArithmetic('(2+3)*4'),20);assert.equal(evaluateArithmetic('-(3+2)/2'),-2.5);assert.throws(()=>evaluateArithmetic('1/0'));assert.throws(()=>evaluateArithmetic('process.exit(0)'));assert.throws(()=>evaluateArithmetic('2**3'));assert.deepEqual(localToolNames(false,true,true),['calculate_arithmetic']);assert.equal(selectIfaRoute('PRO','DETERMINISTIC',{hasTools:true,localSafeTools:true},true),'local');});
