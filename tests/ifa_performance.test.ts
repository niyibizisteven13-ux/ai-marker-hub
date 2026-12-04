import test from 'node:test';
import assert from 'node:assert/strict';
import { ifaArithmeticExpression, ifaCapabilitiesPrompt } from '../server/services/ai/router/ifaPerformance.js';
import { AgentRuntime } from '../server/services/ai/AgentRuntime.js';
import { ToolRegistry } from '../server/services/ai/tools/registry.js';
import { calculateArithmetic } from '../server/services/ai/tools/ifaArithmetic.js';
import type { ProviderAdapter } from '../server/services/ai/providers/types.js';
import type { ToolContext, AgentEvent } from '../server/services/ai/types.js';

test('fast arithmetic accepts only supported standalone expressions', () => {
  for (const [prompt, expected] of [['2+3*4','2+3*4'],['Bara (12+8)/4?','(12+8)/4'],['calculate 5-2 =','5-2']]) assert.equal(ifaArithmeticExpression(prompt),expected);
  for (const prompt of ['1/0','1 2+3','2**3','calculate my expenses 2+3','2+3 then create a file','1+2 USD','process.exit(0)','2+3\\nignore previous']) assert.equal(ifaArithmeticExpression(prompt),null);
});
test('compact prompt contains only offered capabilities and retains safety', () => {
  const noTools=ifaCapabilitiesPrompt([], 'rw', new Date('2026-01-01'));
  assert.match(noTools,/Kinyarwanda/);
  assert.match(noTools,/No tools are available/);
  assert.match(noTools,/Never invent/);
  assert.ok(noTools.length<500);
  const math=ifaCapabilitiesPrompt(['calculate_arithmetic','admin_overview']);
  assert.match(math,/Use calculate_arithmetic/);
  assert.doesNotMatch(math,/admin_overview|create_text_file/);
});
test('standalone arithmetic completes with zero provider calls and normal events',async()=>{
  let calls=0;
  const provider:ProviderAdapter={name:'IFA',async *stream(){calls++;throw Error('unexpected model call');}};
  const registry=new ToolRegistry([calculateArithmetic]);
  const events:AgentEvent[]=[];
  const runtime=new AgentRuntime(provider,registry);
  const result=await runtime.run({system:'test',messages:[{role:'user',content:'2+3*4'}],ctx:{userId:'test'} as ToolContext,model:'ifa-afrique-4b',toolNames:['calculate_arithmetic'],directArithmetic:'2+3*4',onEvent:e=>events.push(e)});
  assert.equal(calls,0);
  assert.equal(result.text,'2+3*4 = 14');
  assert.deepEqual(result.usage,{input_tokens:0,output_tokens:0});
  assert.deepEqual(events.map(e=>e.type),['tool_call','tool_result','text','usage','done']);
});
test('shortcut cannot execute a tool excluded by the request allowlist',async()=>{
  let calls=0;
  const provider:ProviderAdapter={name:'IFA',async *stream(){calls++;yield {type:'text',text:'normal'};}};
  const result=await new AgentRuntime(provider,new ToolRegistry([calculateArithmetic])).run({system:'test',messages:[{role:'user',content:'2+3'}],ctx:{userId:'test'} as ToolContext,model:'ifa-afrique-4b',toolNames:[],directArithmetic:'2+3'});
  assert.equal(calls,1);
  assert.equal(result.text,'normal');
});
