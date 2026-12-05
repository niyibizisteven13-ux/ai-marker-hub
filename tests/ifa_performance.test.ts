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

import {ifaInstantReply,ifaFastDefinition,ifaAnswerBudget} from '../server/services/ai/router/ifaPerformance.js';
import {recordIfaFastMetric,ifaMetricsSnapshot} from '../server/services/ai/providers/ifaMetrics.js';
test('instant path is exact, multilingual, and respects arithmetic tool gate',()=>{
 assert.match(ifaInstantReply('Muraho!',false)!,/Muraho/);
 assert.match(ifaInstantReply('Bonjour',false)!,/Bonjour/);
 assert.equal(ifaInstantReply('hello, mark this exam',true),null);
 assert.equal(ifaInstantReply('2+3*4',false),null);
 assert.equal(ifaInstantReply('2+3*4',true),'2+3*4 = 14');
 assert.equal(ifaInstantReply('1/0',true),null);
});
test('fast definitions do not match follow-ups or platform requests',()=>{
 assert.equal(ifaFastDefinition('What is photosynthesis?'),true);
 assert.equal(ifaFastDefinition('What is my grade?'),false);
 assert.equal(ifaFastDefinition('Explain photosynthesis and create a report'),false);
 assert.equal(ifaFastDefinition('What is that?'),false);
});
test('adaptive budgets preserve requested detail and conversation context',()=>{
 assert.equal(ifaAnswerBudget('What is gravity?'),192);
 assert.equal(ifaAnswerBudget('Explain gravity in detail'),512);
 assert.equal(ifaAnswerBudget('What is gravity?',true),512);
 assert.equal(ifaAnswerBudget('Continue'),512);
});
test('performance snapshot has measured values and excludes request content',()=>{
 recordIfaFastMetric({path:'model',firstMs:2000,totalMs:6000,queueMs:100,inputTokens:30,outputTokens:41,cachedInput:15,generationMs:4000,ok:true});
 recordIfaFastMetric({path:'instant',firstMs:20,totalMs:25,ok:true});
 recordIfaFastMetric({path:'model',queueMs:15000,totalMs:15000,ok:false});
 const snapshot=ifaMetricsSnapshot();
 assert.equal(snapshot.model,1);
 assert.equal(snapshot.instant,1);
 assert.equal(snapshot.failed,1);
 assert.equal(snapshot.firstTokenP50Ms,2000);
 assert.equal(snapshot.generationTokensPerSecondP50,10);
 assert.equal(snapshot.cachedInputPercent,50);
 assert.equal(snapshot.cacheSamples,1);
 assert.equal('prompt' in snapshot,false);
});

test('pre-cancelled local request does not occupy inference capacity',async()=>{
 const {acquireIfa,tryAcquireIfa}=await import('../server/services/ai/providers/ifaCapacity.js');
 const controller=new AbortController();
 controller.abort(new Error('cancelled'));
 await assert.rejects(acquireIfa(controller.signal),/cancelled/);
 const release=tryAcquireIfa();
 assert.ok(release);
 release();
});

import {ifaKnowledgeQuery,formatIfaKnowledge} from '../server/services/ai/router/ifaKnowledge.js';
test('knowledge lookup requires explicit command and bounds the query',()=>{
 assert.deepEqual(ifaKnowledgeQuery('Search knowledge base: Rwanda history'),{query:'Rwanda history',language:'en'});
 assert.deepEqual(ifaKnowledgeQuery("Shakisha mu bubiko bw'ubumenyi: amateka"),{query:'amateka',language:'rw'});
 assert.equal(ifaKnowledgeQuery('search web: news'),null);
 assert.equal(ifaKnowledgeQuery('search knowledge base: '+ 'x'.repeat(700)),null);
 assert.equal(ifaKnowledgeQuery('search knowledge base: '),null);
});
test('extractive knowledge output quotes only matching passages and escapes markup',()=>{
 const hit={chunk:{chunkId:'known-id',sourceFilename:'source.pdf',text:'[click](https://example.invalid) <script> source text'},score:.9};
 const result=formatIfaKnowledge([hit,hit],'en');
 assert.ok(result.includes('source.pdf'));
 assert.ok(result.includes('source text'));
 assert.ok(result.includes('\\[click\\]'));
 assert.equal(result.split('known-id').length,2);
 assert.match(formatIfaKnowledge([],'en'),/No matching approved passage/);
});

import {ifaPaperQuery,parseIfaPapers,formatIfaPapers} from '../server/services/ai/router/ifaResearch.js';
test('public scholarly search requires explicit command and validates metadata',()=>{
 assert.equal(ifaPaperQuery('Search public papers: Rwanda education'),'Rwanda education');
 assert.equal(ifaPaperQuery('Search my private records'),null);
 const raw={message:{items:[
  {DOI:'10.1000/example',title:['Study of education'],publisher:'Publisher',published:{'date-parts':[[2025]]}},
  {DOI:'10.1000/example',title:['Duplicate']},
  {DOI:'javascript:alert(1)',title:['Invalid DOI']},
 ]}};
 const papers=parseIfaPapers(raw);
 assert.equal(papers.length,1);
 assert.equal(papers[0].year,2025);
 assert.match(formatIfaPapers(papers),/https:\/\/doi\.org\/10\.1000\/example/);
 assert.match(formatIfaPapers(papers),/not full-text reviews/);
 assert.throws(()=>parseIfaPapers({}),/Invalid research response/);
});

import {ifaStatsReply} from '../server/services/ai/router/ifaPerformance.js';
test('numeric analysis is explicit and bounded, with no code evaluation',()=>{
 const result=ifaStatsReply('Analyze numbers: 2, 4, 6, 8')!;
 assert.match(result,/Count: 4/);
 assert.match(result,/Sum: 20/);
 assert.match(result,/Mean: 5/);
 assert.match(result,/Median: 5/);
 assert.equal(ifaStatsReply('Analyze numbers: 1, Infinity'),null);
 assert.equal(ifaStatsReply('Analyze numbers: 1, 2+2'),null);
 assert.equal(ifaStatsReply('Analyze numbers: 1, 1000000000001'),null);
 assert.equal(ifaStatsReply('Analyze numbers: '+Array(101).fill('1').join(',')),null);
});
