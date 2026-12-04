import test from 'node:test';
import assert from 'node:assert/strict';
import {ifaProfile,ifaSystemPrompt} from '../server/routes/ifaLocalChat.js';
test('Afrique and original baseline remain distinctly attributed',()=>{assert.equal(ifaProfile('ifa-afrique-4b').name,'IFA Afrique 4B');assert.match(ifaSystemPrompt('ifa-afrique-4b'),/McGill-NLP/);assert.match(ifaSystemPrompt('ifa-mini-qwen-baseline'),/Qwen2.5-1.5B/);assert.match(ifaSystemPrompt('ifa-afrique-4b'),/Witwa IFA/);});
