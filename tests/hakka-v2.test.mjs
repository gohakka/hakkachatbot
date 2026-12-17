import test from 'node:test';
import assert from 'node:assert/strict';
import { hakkaV2 } from '../lib/hakka-v2.ts';
import { captionMessages, HAKKA_UNAVAILABLE, suppressReplyAudio } from '../lib/hakka-view.ts';
const env={HAKKA_API_KEY:'unit-test-only-key'};
const mint=body=>new Request('https://app.test/api/hakka/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

test('page identities are separate, renew in memory, reject forged grants, and never expose the API key',async()=>{
  const original=globalThis.fetch;const users=[];
  globalThis.fetch=async(url,options)=>{assert.equal(options.headers.Authorization,`Bearer ${env.HAKKA_API_KEY}`);users.push(options.headers['X-User-ID']);return Response.json({token:'hkt_unit',expires_at:'2099-01-01T00:00:00Z'});};
  try{
    const a=await (await hakkaV2(mint({}),env)).json();
    const b=await (await hakkaV2(mint({}),env)).json();
    const renewed=await (await hakkaV2(mint({access:a.access}),env)).json();
    assert.notEqual(a.user_id,b.user_id);assert.equal(a.user_id,renewed.user_id);assert.equal(users.length,3);
    assert.ok(!JSON.stringify(a).includes(env.HAKKA_API_KEY));
    assert.equal((await hakkaV2(mint({access:a.access.replace(a.user_id,b.user_id)}),env)).status,403);
    assert.equal(users.length,3);
  }finally{globalThis.fetch=original;}
});

test('proxy forwards only the user token, streams without buffering, and blocks unrelated paths and credentials',async()=>{
  const original=globalThis.fetch;let received;
  globalThis.fetch=async(url,options)=>{received={url,options};return new Response('event: final\ndata: {"status":"completed"}\n\n',{headers:{'Content-Type':'text/event-stream'}});};
  try{
    const response=await hakkaV2(new Request('https://app.test/api/v2/assistant/text/stream',{method:'POST',headers:{Authorization:'Bearer hkt_user','X-User-ID':'someone-else','Content-Type':'application/json'},body:'{"text":"你好"}'}),env);
    assert.equal(response.status,200);assert.match(await response.text(),/completed/);
    assert.equal(received.url,'https://hakka-v2-test.ouob.net/api/v2/assistant/text/stream');
    assert.equal(received.options.headers.get('Authorization'),'Bearer hkt_user');assert.equal(received.options.headers.get('X-User-ID'),null);
    assert.equal(response.headers.get('Cache-Control'),'no-store, no-transform');
    assert.equal((await hakkaV2(new Request('https://app.test/api/v2/admin'),env)).status,404);
    assert.equal((await hakkaV2(new Request('https://app.test/api/v2/assistant/sessions',{headers:{Authorization:'Bearer hkg_not-a-user'}}),env)).status,401);
    assert.equal((await hakkaV2(new Request('https://app.test/api/hakka/token',{method:'POST',headers:{Origin:'https://elsewhere.test'},body:'{}'}),env)).status,403);
  }finally{globalThis.fetch=original;}
});

test('upstream credential errors stay private and malformed requests return a controlled error',async()=>{
  const original=globalThis.fetch;globalThis.fetch=async()=>Response.json({detail:'private-provider-detail'},{status:401});
  try{const r=await hakkaV2(mint({}),env);assert.equal(r.status,502);assert.ok(!(await r.text()).includes('private-provider-detail'));}finally{globalThis.fetch=original;}
  assert.equal((await hakkaV2(new Request('https://app.test/api/hakka/token',{method:'POST',body:'{'}),env)).status,400);
});

test('captions keep Hakka wording but replace failed Mandarin segments with an error',()=>{
  const state={history:[{id:'u',role:'user',content:[{type:'text',text:'你好'}]}],turns:[{requestId:'r',text:'你好',phase:'live',status:'running',blocks:[{kind:'text',text:'做得。'},{kind:'tool',result:'private tool details'},{kind:'text',text:'暫未翻譯',unit:{label:'此段為華語'}}]}]};
  const messages=captionMessages(state);assert.equal(messages.length,2);assert.equal(messages[1].text,'做得。\n'+HAKKA_UNAVAILABLE);assert.equal(messages[1].partial,true);
  const stored=captionMessages({history:[{id:'a',role:'assistant',content:[],units:[{text:'客語'},{text:'華語',label:'此段為華語'}]}],turns:[]});
  assert.equal(stored[0].text,'客語\n'+HAKKA_UNAVAILABLE);
});


test('Mandarin fallback audio stays suppressed until a confirmed Hakka segment or a new call',()=>{
  let blocked=suppressReplyAudio(false,{phase:'speaking',speakingUnit:{language:'zh'}});
  assert.equal(blocked,true);
  blocked=suppressReplyAudio(blocked,{phase:'thinking',speakingUnit:null});assert.equal(blocked,true);
  assert.equal(suppressReplyAudio(blocked,{phase:'speaking',speakingUnit:{language:'hak'}}),false);
  assert.equal(suppressReplyAudio(blocked,{phase:'ended'}),false);
  assert.equal(suppressReplyAudio(false,{phase:'speaking',speakingUnit:{label:'此段為華語'}}),true);
});

test('consecutive failed segments produce one error while user input remains unchanged',()=>{
  const original='【此段為華語】使用者原文';
  const messages=captionMessages({history:[{id:'u',role:'user',content:original},{id:'a',role:'assistant',content:[],units:[{language:'zh',text:'第一段華語'},{language:'zh',text:'第二段華語'}]}],turns:[]});
  assert.equal(messages[0].text,original);assert.equal(messages[1].text,HAKKA_UNAVAILABLE);
});
