import type { ChatState, StoredMessage } from '@aihakkalab/agent-client';
type Caption = {id:string;role:'user'|'assistant';text:string;partial?:boolean};
export const HAKKA_UNAVAILABLE = '客語翻譯暫時失敗，請再試一次。';
type Unit = {language?:unknown;label?:unknown;text?:unknown};
export function isMandarinFallback(unit: Unit|null|undefined) {
  return unit?.language==='zh'||unit?.label==='此段為華語';
}
function unitsText(units:Unit[]) {
  const parts:string[]=[];
  for(const unit of units){
    const text=isMandarinFallback(unit)?HAKKA_UNAVAILABLE:typeof unit.text==='string'?unit.text:'';
    if(text===HAKKA_UNAVAILABLE&&parts.at(-1)===text)continue;
    parts.push(text);
  }
  return parts.join('\n');
}
// Keep a failed segment suppressed across intermediate SDK updates without a unit.
// Only an explicit Hakka segment or a call boundary releases it.
export function suppressReplyAudio(previous:boolean, state:{phase:string;speakingUnit?:Unit|null}) {
  if(['off','ended','connecting'].includes(state.phase))return false;
  if(isMandarinFallback(state.speakingUnit))return true;
  if(state.speakingUnit?.language==='hak')return false;
  return previous;
}
function textOf(message: StoredMessage) {
  if(message.role==='assistant'&&Array.isArray(message.units)&&message.units.length)return unitsText(message.units);
  return typeof message.content==='string'?message.content:message.content.filter(b=>b.type==='text').map(b=>typeof b.text==='string'?b.text:'').join('');
}
export function captionMessages(state: ChatState|null): Caption[] {
  if(!state)return [];
  const history=state.history.filter(m=>m.role==='user'||m.role==='assistant').map(m=>({id:m.id,role:m.role==='user'?'user' as const:'assistant' as const,text:textOf(m)})).filter(m=>m.text);
  const last=history.at(-1);
  for(const turn of state.turns){
    if(turn.phase==='done'&&turn.status!=='unresolved')continue;
    if(!(last?.role==='user'&&last.text===turn.text))history.push({id:`user-${turn.requestId}`,role:'user',text:turn.text});
    const blocks=turn.blocks.filter(b=>b.kind==='text');
    const reply=blocks.some(b=>isMandarinFallback(b.unit))
      ? unitsText(blocks.map(b=>({...b.unit,text:b.text})))
      : blocks.map(b=>b.text).join('');
    if(reply)history.push({id:`reply-${turn.requestId}`,role:'assistant',text:reply,partial:turn.phase!=='done'} as Caption);
  }
  return history;
}
export function problemText(code: string) {
  const labels:Record<string,string>={microphone_unavailable:'請允許瀏覽器使用麥克風後再試。',language_not_applied:'客語設定尚未完成，請重新連線。',tts_hakka_unavailable:'客語語音暫時無法使用，請先看字幕。',translation_unavailable:HAKKA_UNAVAILABLE,stt_warming:'語音辨識服務啟動中，請稍候再說。',stt_unavailable:'語音辨識暫時無法使用，請再說一次。',pending_input_limit:'目前等待的訊息較多，請稍候再試。',invalid_token:'連線已過期，請重新整理開始新對話。'};
  return labels[code]??'客語平台暫時無法完成請求，請稍後再試。';
}
