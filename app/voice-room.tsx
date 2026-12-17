'use client';

import { useEffect, useRef, useState } from 'react';
import { createApi, createChat, createVoice, tokenCache, type ChatController, type ChatState, type VoiceController, type VoiceState, type UserToken } from '@aihakkalab/agent-client';
import { playCallCue } from '../lib/call-cues.mjs';
import { captionMessages, problemText, HAKKA_UNAVAILABLE, isMandarinFallback, suppressReplyAudio } from '../lib/hakka-view';
type PageToken = UserToken & {user_id:string;access:string;message?:string};
const prompts = ['陪我用客語聊聊', '教我一句生活客語', '介紹客家美食'];
function Icon({ name, ...props }: { name: string; className?: string }) {
  const paths: Record<string, React.ReactNode> = {
    mic: <><rect x="8" y="2" width="8" height="13" rx="4"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></>,
    mute: <><path d="m3 3 18 18M8 8v3a4 4 0 0 0 6.8 2.8M16 9V6a4 4 0 0 0-7-2.6M5 10v2a7 7 0 0 0 12 4.9M19 10v2M12 19v3m-4 0h8"/></>,
    chat: <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/>,
    plus: <path d="M12 5v14M5 12h14"/>,
    phone: <path d="M7.2 3H4.8C3.8 3 3 3.8 3 4.8A16.2 16.2 0 0 0 19.2 21c1 0 1.8-.8 1.8-1.8v-2.4c0-.8-.5-1.5-1.3-1.7l-2.7-.8c-.6-.2-1.3 0-1.7.4l-1.2 1.2a13 13 0 0 1-6-6l1.2-1.2c.4-.4.6-1.1.4-1.7l-.8-2.7C8.7 3.5 8 3 7.2 3Z"/>,
    hangup: <path d="M3 15v-3c0-.5.2-1 .7-1.3a16 16 0 0 1 16.6 0c.5.3.7.8.7 1.3v3c0 .6-.5 1-1 1h-3c-.6 0-1-.4-1-1v-2a13 13 0 0 0-8 0v2c0 .6-.4 1-1 1H4c-.6 0-1-.4-1-1Z"/>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
    send: <><path d="m21 3-7 18-4-7-7-4 18-7ZM10 14 21 3"/></>,
    sound: <><path d="m11 5-6 4H2v6h3l6 4V5ZM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/></>,
    quiet: <><path d="m11 5-6 4H2v6h3l6 4V5ZM17 9l5 6m0-6-5 6"/></>,
    shield: <><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/></>,
  };
  return <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? paths.chat}</svg>;
}
export default function VoiceRoom() {
  const [chatView,setChatView]=useState<ChatState|null>(null);
  const [voiceView,setVoiceView]=useState<VoiceState|null>(null);
  const [text,setText]=useState('');
  const [error,setError]=useState('');
  const [sessionLoading,setSessionLoading]=useState(true);
  const [starting,setStarting]=useState(false);
  const [showSubtitles,setShowSubtitles]=useState(false);
  const [muted,setMuted]=useState(false);
  const [cueSpeaking,setCueSpeaking]=useState(false);
  const [farewell,setFarewell]=useState(false);
  const [callStartedAt,setCallStartedAt]=useState<number|null>(null);
  const [elapsed,setElapsed]=useState(0);
  const chat=useRef<ChatController|null>(null);
  const voice=useRef<VoiceController|null>(null);
  const cueAudio=useRef<HTMLAudioElement>(null);
  const cueStop=useRef<()=>void>(()=>{});
  const helloPlayed=useRef(false);
  const mounted=useRef(false);
  const changing=useRef(false);
  const mutedRef=useRef(false);
  const suppressAudio=useRef(false);
  const orb=useRef<HTMLDivElement>(null);
  const bars=useRef<HTMLDivElement>(null);
  const audio=useRef<HTMLDivElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const context=useRef<AudioContext|null>(null);
  const analysers=useRef(new Map<string,{analyser:AnalyserNode;source:MediaStreamAudioSourceNode}>());
  const phase=voiceView?.phase??'off';
  const mode=phase==='muted'?'idle':phase==='reconnecting'?'reconnecting':phase==='connecting'||phase==='waiting'||starting?'connecting':'listening';
  const connecting=mode==='connecting'||mode==='reconnecting';
  const callActive=phase!=='off'&&phase!=='ended';
  const micActive=phase==='hearing';
  const speaking=phase==='speaking'&&!isMandarinFallback(voiceView?.speakingUnit);
  const canRepair=phase==='ended'&&voiceView?.ended!=='user';
  const audioBlocked=voiceView?.audioBlocked??false;
  const busy=!!chatView?.turns.some(t=>!['completed','cancelled','failed','interrupted','unresolved'].includes(t.status))||phase==='thinking';
  const sending=starting;
  const messages=captionMessages(chatView);
  const voiceNotice=isMandarinFallback(voiceView?.speakingUnit)?HAKKA_UNAVAILABLE:'';
  const shownError=error||(voiceView?.error?problemText(voiceView.error.kind):chatView?.error?problemText(chatView.error.code):'');

  function attachMeter(track:MediaStreamTrack) {
    if(!context.current||analysers.current.has(track.id))return;
    const source=context.current.createMediaStreamSource(new MediaStream([track]));
    const analyser=context.current.createAnalyser();analyser.fftSize=256;source.connect(analyser);
    analysers.current.set(track.id,{source,analyser});
    track.addEventListener('ended',()=>{source.disconnect();analysers.current.delete(track.id);},{once:true});
  }
  useEffect(()=>{
    mounted.current=true;let cancelled=false;let frame=0;let unsubscribeChat=()=>{};let unsubscribeVoice=()=>{};
    const url=new URL(location.href);url.searchParams.delete('session');url.searchParams.delete('user');history.replaceState(null,'',url);
    const offline=()=>chat.current?.dropConnections();addEventListener('offline',offline);
    const muteNewAudio=()=>audio.current?.querySelectorAll('audio').forEach(el=>{el.muted=mutedRef.current||suppressAudio.current;});
    const observer=new MutationObserver(muteNewAudio);if(audio.current)observer.observe(audio.current,{childList:true});
    const sample=new Uint8Array(256);let smooth=0;
    const tick=(time:number)=>{
      let level=0;for(const {analyser} of analysers.current.values()){analyser.getByteTimeDomainData(sample);let sum=0;for(const v of sample)sum+=((v-128)/128)**2;level=Math.max(level,Math.min(1,Math.sqrt(sum/sample.length)*6));}
      smooth=smooth*.65+level*.35;orb.current?.style.setProperty('--level',String(smooth));
      if(bars.current)Array.from(bars.current.children).forEach((bar,i)=>(bar as HTMLElement).style.height=`${4+smooth*(10+18*Math.abs(Math.sin(i*.9+time/260)))}px`);
      frame=requestAnimationFrame(tick);
    };frame=requestAnimationFrame(tick);
    void playCue('hello');
    void (async()=>{
      try {
        const bootstrap=await fetch('/api/hakka/token',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
        const issued=await bootstrap.json() as PageToken;if(!bootstrap.ok)throw new Error(issued.message||'無法連線至客語平台。');
        if(cancelled)return;
        let first=true;let access=issued.access;
        const api=createApi({baseUrl:'',getToken:tokenCache(async()=>{
          if(first){first=false;return issued;}
          const response=await fetch('/api/hakka/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({access})});
          const body=await response.json() as PageToken;if(!response.ok)throw new Error(body.message||'連線已過期，請重新整理。');access=body.access;return body;
        })});
        const sdk=await import('livekit-client');if(cancelled)return;
        const nextChat=createChat({api,userId:issued.user_id});chat.current=nextChat;
        unsubscribeChat=nextChat.subscribe(s=>{if(!cancelled)setChatView(s);});
        const nextVoice=createVoice({api,chat:nextChat,language:'hak',audioContainer:()=>audio.current!,createRoom:()=>{
          const room=new sdk.Room({adaptiveStream:true,dynacast:true,audioCaptureDefaults:{echoCancellation:true,noiseSuppression:false,autoGainControl:true}});
          room.on(sdk.RoomEvent.TrackSubscribed,track=>{if(track.kind===sdk.Track.Kind.Audio)attachMeter(track.mediaStreamTrack);});
          room.on(sdk.RoomEvent.LocalTrackPublished,pub=>{const track=pub.track?.mediaStreamTrack;if(track&&track.kind==='audio')attachMeter(track);});
          return room;
        }});voice.current=nextVoice;
        unsubscribeVoice=nextVoice.subscribe(s=>{
          if(cancelled)return;
          suppressAudio.current=suppressReplyAudio(suppressAudio.current,s);
          muteNewAudio();
          setVoiceView(s);
        });
        const id=await nextChat.createSession();if(!id)throw new Error('無法建立客語對話，請重新整理。');
      }catch(e){if(!cancelled)setError(e instanceof Error?e.message:'無法連線至客語平台。');}
      finally {if(!cancelled)setSessionLoading(false);}
    })();
    return ()=>{cancelled=true;mounted.current=false;observer.disconnect();removeEventListener('offline',offline);unsubscribeChat();unsubscribeVoice();voice.current?.dispose();chat.current?.dispose();voice.current=null;chat.current=null;cueStop.current();cancelAnimationFrame(frame);analysers.current.forEach(v=>v.source.disconnect());analysers.current.clear();void context.current?.close();context.current=null;};
  },[]);
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;},[chatView,showSubtitles]);
  useEffect(()=>{if(!callActive||callStartedAt===null)return;const update=()=>setElapsed(Math.floor((Date.now()-callStartedAt)/1000));update();const timer=setInterval(update,1000);return()=>clearInterval(timer);},[callActive,callStartedAt]);
  async function playCue(kind:'hello'|'goodbye') {
    cueStop.current();const element=cueAudio.current;if(!element)return;element.muted=mutedRef.current;
    const cue=playCallCue(element,`/audio/hani-${kind}.wav`,()=>{if(kind==='hello')helloPlayed.current=true;if(mounted.current)setCueSpeaking(true);});
    cueStop.current=cue.stop;await cue.done;if(mounted.current)setCueSpeaking(false);
  }
  async function toggleMic(repair=false) {
    if(changing.current||!voice.current||!chat.current?.getState().sessionId)return;
    if(callActive&&!repair){voice.current.setMicrophone(!voiceView?.micWanted);return;}
    changing.current=true;setStarting(true);setError('');setFarewell(false);
    try {
      context.current??=new AudioContext();await context.current.resume();
      if(repair)await voice.current.stop();
      if(!helloPlayed.current)await playCue('hello');
      const ok=await voice.current.start();if(ok&&mounted.current){setCallStartedAt(Date.now());setElapsed(0);}
    }catch{if(mounted.current)setError('無法開啟語音，請檢查麥克風權限後再試。');}
    finally{changing.current=false;if(mounted.current)setStarting(false);}
  }
  async function endCall() {
    if(changing.current)return;changing.current=true;
    try{await voice.current?.stop();setCallStartedAt(null);setFarewell(true);setError('');helloPlayed.current=false;await playCue('goodbye');}
    finally{changing.current=false;}
  }
  async function newConversation() {
    if(changing.current||busy)return;changing.current=true;setSessionLoading(true);setError('');
    try{cueStop.current();await voice.current?.stop();const id=await chat.current?.createSession();if(!id)throw new Error('無法建立新對話。');helloPlayed.current=false;setFarewell(false);setCallStartedAt(null);setElapsed(0);}
    catch(e){setError(e instanceof Error?e.message:'無法建立新對話。');}finally{changing.current=false;setSessionLoading(false);}
  }
  function send(value:string){if(!value.trim()||sessionLoading)return;setError('');chat.current?.clearError();if(chat.current?.send(value.trim()))setText('');}
  function toggleSound(){const next=!muted;setMuted(next);mutedRef.current=next;if(cueAudio.current)cueAudio.current.muted=next;audio.current?.querySelectorAll('audio').forEach(el=>{el.muted=next||suppressAudio.current;});}
  async function unlockAudio(){await voice.current?.resumeAudio();}
  const status=cueSpeaking?(farewell?'承蒙你，正來尞':'你好，食飽吂？'):mode==='connecting'?'正在撥給哈妮…':mode==='reconnecting'?'正在恢復通話…':callActive?'':farewell?'承蒙你，正來尞':'你好，食飽吂？';
  const duration=`${String(Math.floor(elapsed/60)).padStart(2,'0')}:${String(elapsed%60).padStart(2,'0')}`;
  return <div className="app">
    <header className="topbar"><a className="wordmark" href="/" aria-label="國立聯合大學客家研究學院客家AI生態系首頁">國立聯合大學客家研究學院客家AI生態系</a><span className="header-note">一通電話，用客語聊聊。</span><span className="language"><span/>客語</span></header>
    <main className={`call-layout ${showSubtitles?'with-subtitles':''}`}>
      <section className="call-area" aria-label="與哈妮通話">
        <div className="call-intro"><h1>想講客話，打分哈妮</h1></div>
        <div className={`contact-card ${callActive?'in-call':''}`}>
          <div className="contact-heading"><div><h2>哈妮</h2><span>Hani</span></div><span className={`availability ${callActive?'live':''}`}>{callActive?<><span/>{duration}</>:<>客語夥伴</>}</span></div>
          <div ref={orb} className={`orb-stage ${micActive||speaking||cueSpeaking?'is-active':''} ${connecting?'is-connecting':''}`}>
            <span className="orbit"/><span className="orbit"/><span className="ripple"/><span className="ripple delay"/>
            <div className="hani-avatar" aria-hidden="true"/>
          </div>
          <div className="contact-status" role="status">{status}</div><div ref={bars} className="wave-bars" aria-hidden="true">{Array.from({length:17},(_,i)=><i key={i}/>)}</div>
          {!callActive&&<p className="card-caption">說說今天，或只是打聲招呼。</p>}
        </div>
        {!callActive?<button className="call-button" disabled={connecting||cueSpeaking||sessionLoading} onClick={()=>toggleMic()}><Icon name="phone"/>{sessionLoading?'載入對話…':connecting?'正在連線…':cueSpeaking&&farewell?'道別中…':'開始通話'}</button>:<div className="call-controls"><button className={`control-button ${mode==='idle'?'selected':''}`} onClick={()=>toggleMic()} disabled={connecting} aria-pressed={mode==='idle'} aria-label={mode==='idle'?'開啟麥克風':'暫停麥克風'}><Icon name={mode==='idle'?'mute':'mic'}/><span>{mode==='idle'?'開啟麥克風':'麥克風'}</span></button><button className="hangup-button" onClick={endCall} disabled={connecting} aria-label="結束通話"><Icon name="hangup"/></button><button className={`control-button ${muted?'selected':''}`} onClick={toggleSound} aria-pressed={muted} aria-label={muted?'開啟哈妮的聲音':'靜音哈妮的聲音'}><Icon name={muted?'quiet':'sound'}/><span>{muted?'開啟聲音':'聲音'}</span></button></div>}
        <button className={`subtitle-toggle ${showSubtitles?'enabled':''}`} role="switch" aria-checked={showSubtitles} aria-controls="conversation-subtitles" onClick={()=>setShowSubtitles(v=>!v)}><Icon name="chat"/><span>{showSubtitles?'關閉對話字幕':'開啟對話字幕'}</span><span className="switch-track"><span/></span></button>
        {canRepair&&<button className="repair-voice" disabled={connecting} onClick={()=>toggleMic(true)}>恢復語音</button>}
        <div className="call-notices">{voiceNotice&&<p className="voice-notice" role="status">{voiceNotice}</p>}{shownError&&<p className="error" role="alert">{shownError}</p>}{audioBlocked&&<button className="audio-unlock" onClick={()=>unlockAudio().catch(()=>setError('請檢查瀏覽器的聲音播放權限。'))}>點一下，開啟哈妮的聲音</button>}</div>
      </section>
      <section id="conversation-subtitles" className="chat-panel" hidden={!showSubtitles} aria-label="對話字幕">
        <header className="chat-header"><div className="chat-title">對話字幕<span>與哈妮</span></div><div className="chat-tools"><button className="icon-btn" disabled={sending||busy||connecting||sessionLoading} onClick={newConversation} aria-label="開始新對話"><Icon name="plus"/></button><button className="icon-btn" onClick={()=>setShowSubtitles(false)} aria-label="關閉對話字幕"><Icon name="close"/></button></div></header>
        <div className="chat-scroll" ref={scroll} role="log" aria-label="對話紀錄" aria-live={showSubtitles?'polite':'off'} aria-relevant="additions text">
          {messages.length===0?<div className="empty-subtitles"><Icon name="chat"/><h3>你好，食飽吂？</h3><p>開始通話後，字幕會即時顯示在這裡。</p><div className="suggestions">{prompts.map(p=><button key={p} disabled={sending||sessionLoading} onClick={()=>send(p)}>{p}</button>)}</div></div>:messages.map(m=><article key={m.id} className={`message ${m.role} ${m.partial?'partial':''}`}><div className="message-label">{m.role==='user'?'你':'哈妮'}{m.partial&&<span>・{m.role==='user'?'辨識中':'回覆中'}</span>}</div><div className="bubble">{m.text}</div></article>)}
          {busy&&<div className="thinking" role="status" aria-label="哈妮正在回覆"><i/><i/><i/></div>}
        </div><div className="chat-bottom"><form className="inputbox" onSubmit={e=>{e.preventDefault();void send(text);}}><label htmlFor="message" className="sr-only">輸入文字訊息</label><input id="message" value={text} onChange={e=>setText(e.target.value)} maxLength={7900} placeholder="也可以打字給哈妮…" disabled={sending||sessionLoading}/><button type="submit" aria-label="傳送訊息" disabled={!text.trim()||sending||sessionLoading}><Icon name="send"/></button></form><p className="input-meta">語音與文字，共用同一段對話。</p></div>
      </section>
    </main><footer className="page-footer"><span>隨時，來講兩句。</span><small>語音及訊息由 hakkaGPT V2 處理 · AI 回覆可能有誤</small></footer><div ref={audio} className="replay-audio"/><audio ref={cueAudio} preload="auto" src="/audio/hani-hello.wav" className="replay-audio"/>
  </div>;
}
