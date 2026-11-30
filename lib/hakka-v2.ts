// Server-only gateway. Long-lived API credentials never reach the browser.
type Env = { HAKKA_API_KEY?: string };
const BASE = 'https://hakka-v2-test.ouob.net';
const json = (error: string, message: string, status: number) => Response.json({error,message}, {status,headers:{'Cache-Control':'no-store'}});
const allowed = /^\/api\/v2\/assistant\/(?:sessions(?:\/[a-zA-Z0-9_-]+(?:\/messages|\/pending|\/requests\/[a-zA-Z0-9_-]+(?:\/stream)?)?)?|text\/(?:stream|promote|cancel)|voice\/pass)$/;
async function signingKey(secret: string) {
  return crypto.subtle.importKey('raw',new TextEncoder().encode(`hani-v2:${secret}`),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
async function grant(user: string, expires: number, secret: string) {
  const payload=`${user}.${expires}`;
  const bytes=await crypto.subtle.sign('HMAC',await signingKey(secret),new TextEncoder().encode(payload));
  return `${payload}.${Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')}`;
}
async function identity(access: unknown, secret: string): Promise<string|null> {
  if(typeof access!=='string')return null;
  const match=/^(hani-[0-9a-f-]{36})\.(\d{13})\.([0-9a-f]{64})$/.exec(access);
  if(!match||Number(match[2])<=Date.now())return null;
  const bytes=Uint8Array.from(match[3].match(/../g)!,b=>parseInt(b,16));
  return await crypto.subtle.verify('HMAC',await signingKey(secret),bytes,new TextEncoder().encode(`${match[1]}.${match[2]}`))?match[1]:null;
}
export async function hakkaV2(request: Request, env: Env): Promise<Response> {
  const url=new URL(request.url);
  const origin=request.headers.get('Origin');
  if(origin&&origin!==url.origin)return json('cross_origin','不允許此來源。',403);
  try {
    if(url.pathname==='/api/hakka/token'&&request.method==='POST') {
      if(!env.HAKKA_API_KEY)return json('not_configured','尚未設定客語平台連線。',503);
      const body=await request.json() as {access?:unknown};
      const user=body.access===undefined?`hani-${crypto.randomUUID()}`:await identity(body.access,env.HAKKA_API_KEY);
      if(!user)return json('invalid_access','這段連線已過期，請重新整理開始新對話。',403);
      const upstream=await fetch(`${BASE}/api/v2/auth/tokens`,{method:'POST',headers:{Authorization:`Bearer ${env.HAKKA_API_KEY}`,'X-User-ID':user},signal:AbortSignal.timeout(20000)});
      if(!upstream.ok){await upstream.body?.cancel();return json('token_unavailable','客語平台暫時無法連線，請稍後再試。',502);}
      const issued=await upstream.json() as {token:string;expires_at:string};
      return Response.json({token:issued.token,expires_at:issued.expires_at,user_id:user,access:await grant(user,Date.now()+86400000,env.HAKKA_API_KEY)}, {headers:{'Cache-Control':'no-store'}});
    }
    if(!allowed.test(url.pathname)||!['GET','POST','DELETE'].includes(request.method))return json('not_found','找不到此操作。',404);
    const authorization=request.headers.get('Authorization')??'';
    if(!/^Bearer hkt_[A-Za-z0-9_-]+$/.test(authorization))return json('invalid_token','請重新整理開始新對話。',401);
    const headers=new Headers({Authorization:authorization,Accept:request.headers.get('Accept')??'application/json'});
    if(request.method==='POST')headers.set('Content-Type','application/json');
    const upstream=await fetch(BASE+url.pathname+url.search,{method:request.method,headers,...(request.method==='POST'?{body:await request.text()}:{}),signal:AbortSignal.timeout(url.pathname.endsWith('/stream')?240000:30000)});
    return new Response(upstream.body,{status:upstream.status,headers:{'Content-Type':upstream.headers.get('Content-Type')??'application/json','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'}});
  } catch(e) {return json(e instanceof SyntaxError?'invalid_json':'gateway_unavailable',e instanceof SyntaxError?'請求格式有誤。':'客語平台連線暫時中斷，請稍後再試。',e instanceof SyntaxError?400:502);}
}
