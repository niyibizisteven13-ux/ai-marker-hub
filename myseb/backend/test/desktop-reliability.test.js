import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {desktopIce, resetPrivateAuth, displayPhase} from '../src/desktopReliability.js';
import {pushSignal,pullSignal,dropSignals} from '../src/live.js';

test('TURN credentials are temporary and shared secret remains private',()=>{
 const env={MYSEB_STUN_URLS:'stun:stun.example.org:3478',MYSEB_TURN_URLS:'turn:turn.example.org:3478,turns:turn.example.org:5349',MYSEB_TURN_SECRET:'test-secret'};
 const result=desktopIce(env,100000);
 assert.equal(result.turn,true);
 const server=result.iceServers[1];
 assert.equal(server.username,'21700:myseb');
 assert.equal(server.credential,createHmac('sha1','test-secret').update(server.username).digest('base64'));
 assert.equal(JSON.stringify(result).includes('test-secret'),false);
 assert.equal(desktopIce({...env,MYSEB_TURN_SECRET:''}).turn,false);
});
test('reconnect only resets external desktop preparation',()=>{
 assert.equal(resetPrivateAuth({preparing:true},true,'desktop',true),true);
 assert.equal(resetPrivateAuth({preparing:false},true,'desktop',true),false);
 assert.equal(resetPrivateAuth({preparing:true},false,'desktop',true),false);
 assert.equal(resetPrivateAuth({preparing:true},true,'mobile',true),false);
});
test('private login and preparation are not active test phases',()=>{
 assert.equal(displayPhase({status:'IN_EXAM',preparing:true,auth_pending:true}),'AUTHENTICATING');
 assert.equal(displayPhase({status:'IN_EXAM',preparing:true}),'PREPARING');
 assert.equal(displayPhase({status:'IN_EXAM',preparing:false}),'IN_EXAM');
 assert.equal(displayPhase({status:'ENDED',preparing:true}),'ENDED');
});
test('expired signaling cursor recovers new messages',async()=>{
 const key='test-reliability';
 pushSignal(key,{type:'watch',viewer:'v'});
 dropSignals([key]);
 pushSignal(key,{type:'watch',viewer:'v2'});
 const result=await pullSignal(key,50,0);
 assert.equal(result.msgs[0].viewer,'v2');
 assert.equal(result.next,1);
 dropSignals([key]);
});
