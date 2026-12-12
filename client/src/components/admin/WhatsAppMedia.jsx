import {useCallback,useContext,useEffect,useRef,useState} from 'react';
import {SocketContext} from '../../context/SocketContext';
import {getCallAudioConstraints,loadWebRtcIceServers} from '../../config/webrtcConfig';
import useCallSounds from '../../hooks/useCallSounds';
import useWhatsAppCall from '../../hooks/useWhatsAppCall';
import api from '../../services/api';

const engine={
  loadIceServers:loadWebRtcIceServers,
  getAudio:()=>navigator.mediaDevices.getUserMedia({audio:getCallAudioConstraints(),video:false}),
  createPeer:iceServers=>new RTCPeerConnection({iceServers}),
  streamForTrack:track=>new MediaStream([track])
};

export function WhatsAppCallsPanel(){
  const audio=useRef(null);
  const remote=useRef(null);
  const socket=useContext(SocketContext);
  const onRemoteStream=useCallback(stream=>{
    remote.current=stream;
    if(audio.current){audio.current.srcObject=stream;if(stream)audio.current.play().catch(()=>{});}
  },[]);
  const {calls,current,error,accept,muted,toggleMute,end}=useWhatsAppCall({
    enabled:true,engine,onRemoteStream,otherCall:Boolean(socket?.activeMediaCall||socket?.activeCallNotice)
  });
  const incoming=!current&&!socket?.activeMediaCall&&!socket?.activeCallNotice?calls[0]:null;
  const ring=useCallSounds(incoming?{callId:'whatsapp:'+incoming.id,expiresAt:incoming.expires_at}:null,'incoming');
  useEffect(()=>{if(audio.current&&remote.current){audio.current.srcObject=remote.current;audio.current.play().catch(()=>{});}},[current?.id]);
  return (
    <section aria-label="WhatsApp calls" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <h2 className="font-semibold text-slate-900">WhatsApp calls</h2>
      {ring.blocked&&incoming&&<button type="button" className="btn btn-secondary" onClick={ring.enable}>Enable call sound</button>}
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      {current&&<div className="flex flex-wrap items-center gap-2">
        <p role="status">{current.phase}</p>
        <button type="button" className="btn btn-secondary" onClick={toggleMute}>{muted?'Unmute':'Mute'}</button>
        <button type="button" className="btn btn-secondary" onClick={end}>End call</button>
        <audio ref={audio} autoPlay controls aria-label="WhatsApp call audio"/>
      </div>}
      {!current&&calls.length===0&&<p className="text-sm text-slate-600">No incoming calls</p>}
      {!current&&calls.map(call=>(
        <div key={call.id} className="flex flex-wrap items-center justify-between gap-3">
          <p role="status">Incoming WhatsApp call {call.caller_hint||''}</p>
          <button type="button" className="btn btn-primary" disabled={Boolean(socket?.activeMediaCall||socket?.activeCallNotice)} onClick={()=>accept(call)}>Answer call</button>
        </div>
      ))}
    </section>
  );
}

export function WhatsAppAttachment({ticketId,message}){
  const [source,setSource]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const url=useRef('');
  const alive=useRef(true);
  useEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;if(url.current)URL.revokeObjectURL(url.current);};
  },[]);
  const audio=message.media_kind==='audio';
  async function open(){
    setBusy(true);setError('');
    try {
      const response=await api.get('/whatsapp-support/'+ticketId+'/messages/'+message.id+'/media',{responseType:'blob',timeout:45000});
      if(!alive.current)return;
      url.current=URL.createObjectURL(response.data);
      setSource(url.current);
    }catch(e){
      const details=await e.response?.data?.text?.().then(JSON.parse).catch(()=>null);
      if(alive.current)setError(details?.message||'This attachment could not be opened.');
    }finally{if(alive.current)setBusy(false);}
  }
  return (
    <div className="mt-2">
      {!source?<button type="button" disabled={busy} onClick={open} className="btn btn-secondary">
        {busy?'Preparing…':audio?'Open voice note':'Open video clip'}
      </button>:audio?<audio className="w-full" controls src={source} aria-label="WhatsApp voice note"/>:
        <video className="max-h-80 w-full rounded-lg bg-slate-900" controls playsInline src={source} aria-label="WhatsApp video clip"/>}
      {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
