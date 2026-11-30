import test from 'node:test';
import assert from 'node:assert/strict';
import { openPlatformConversation, platformUserText, platformMessageText, waitForPlatformRequest } from '../lib/platform-conversation.mjs';

function fakePlatform(list) {
  const calls=[];
  const request=async(path,body)=>{calls.push([path,body]);return path==='sessions'?list:{session_id:body.session_id??'created'};};
  return {request,calls};
}
test('every opening starts a fresh conversation without reading account history',async()=>{
  const f=fakePlatform([{session_id:'old',title:'舊對話'}]);
  assert.equal((await openPlatformConversation(f.request)).sessionId,'created');
  assert.deepEqual(f.calls,[['session',{session_id:null,force_new:true}]]);
});

test('send the original input and preserve raw platform wording, including errors for comparison',()=>{
  assert.equal(platformUserText(' 你做得教𠊎無？ '),'你做得教𠊎無？');
  assert.equal(platformMessageText([{type:'text',text:'做到，'},{type:'thinking',text:'hidden'},{type:'text',text:'當然做到！'}]),'做到，當然做到！');
  assert.equal(platformMessageText([{type:'text',text:'請用客語回答以下訊息：\n這是使用者原文'}]),'請用客語回答以下訊息：\n這是使用者原文');
});
test('a lost stream polls the same request until completed without submitting another turn',async()=>{
  let reads=0;const sleeps=[];
  const result=await waitForPlatformRequest(async()=>({status:++reads===3?'completed':'running'}),{sleep:async ms=>{sleeps.push(ms);}});
  assert.equal(result.status,'completed');assert.equal(reads,3);assert.deepEqual(sleeps,[1000,1000]);
});
test('aborted and unresolved requests stop polling; cancelled requests settle normally',async()=>{
  const c=new AbortController();c.abort();let reads=0;
  assert.equal(await waitForPlatformRequest(async()=>{reads++;return {status:'running'};},{signal:c.signal}),null);assert.equal(reads,0);
  assert.equal(await waitForPlatformRequest(async()=>({status:'running'}),{attempts:2,sleep:async()=>{}}),null);
  assert.equal((await waitForPlatformRequest(async()=>({status:'cancelled'}))).status,'cancelled');
});
