import {useCallback,useEffect,useRef,useState} from 'react';
import api from '../services/api';

function waitForIce(peer){
  if(peer.iceGatheringState==='complete')return Promise.resolve();
  return new Promise(resolve=>{
    const complete=()=>{
      clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange',check);
      resolve();
    };
    const check=()=>{if(peer.iceGatheringState==='complete')complete();};
    const timer=setTimeout(complete,7000);
    peer.addEventListener('icegatheringstatechange',check);
    check();
  });
}

function transportReady(peer){
  return peer.connectionState==='connected'||['connected','completed'].includes(peer.iceConnectionState);
}
function waitForTransport(peer){
  if(transportReady(peer))return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const finish=error=>{
      clearTimeout(timer);
      peer.removeEventListener('connectionstatechange',check);
      peer.removeEventListener('iceconnectionstatechange',check);
      if(error)reject(error);else resolve();
    };
    const check=()=>{
      if(transportReady(peer))finish();
      else if(['failed','closed'].includes(peer.connectionState))finish(Error('The network could not connect this call.'));
    };
    const timer=setTimeout(()=>finish(Error('The network did not connect this call in time.')),8000);
    peer.addEventListener('connectionstatechange',check);
    peer.addEventListener('iceconnectionstatechange',check);
    check();
  });
}

export default function useWhatsAppCall({enabled,engine,onRemoteStream,otherCall}){
  const [calls,setCalls]=useState([]);
  const [current,setCurrent]=useState(null);
  const [error,setError]=useState('');
  const [muted,setMuted]=useState(false);
  const running=useRef(null);
  const request=useRef(false);
  const alive=useRef(false);
  const other=useRef(otherCall);
  other.current=otherCall;

  const close=useCallback((call,notify=true)=>{
    if(!call)return;
    call.closed=true;
    if(call.peer)call.peer.close();
    call.stream?.getTracks().forEach(track=>track.stop());
    if(call.prepared)Promise.resolve(engine.restore?.()).catch(()=>{});
    if(notify&&call.token)api.post('/whatsapp-support/calls/'+call.id+'/finish',{token:call.token}).catch(()=>{});
    if(running.current===call){
      running.current=null;
      if(alive.current){setCurrent(null);setMuted(false);onRemoteStream?.(null);}
    }
  },[engine,onRemoteStream]);

  useEffect(()=>{
    if(!enabled){
      setCalls([]);
      setCurrent(null);
      setMuted(false);
      onRemoteStream?.(null);
      return undefined;
    }
    let live=true;
    alive.current=true;
    const poll=async()=>{
      if(request.current)return;
      request.current=true;
      try{
        const r=await api.get('/whatsapp-support/calls');
        if(!live)return;
        const rows=Array.isArray(r.data.data)?r.data.data:[];
        setCalls(rows.filter(row=>row.status==='ringing'));
        const call=running.current;
        if(call?.accepted&&Date.now()-call.acceptedAt>5000&&!rows.some(row=>String(row.id)===call.id&&row.status==='answered'))close(call,false);
      }catch{}finally{request.current=false;}
    };
    void poll();
    const timer=setInterval(poll,4000);
    return ()=>{
      live=false;
      alive.current=false;
      clearInterval(timer);
      close(running.current);
    };
  },[ enabled,close,onRemoteStream ]);

  const accept=async row=>{
    if(running.current||other.current||!alive.current)return;
    const call={id:String(row.id),closed:false};
    running.current=call;
    setError('');
    setCurrent({id:call.id,phase:'Connecting…'});
    try{
      const claim=(await api.post('/whatsapp-support/calls/'+call.id+'/claim')).data.data;
      call.token=claim.token;
      if(call.closed){close(call);return;}
      const iceServers=await engine.loadIceServers();
      if(call.closed)return;
      if(engine.prepare){await engine.prepare();call.prepared=true;if(call.closed){close(call,false);return;}}
      const stream=await engine.getAudio();
      if(call.closed){stream.getTracks().forEach(track=>track.stop());return;}
      call.stream=stream;
      const peer=engine.createPeer(iceServers);
      call.peer=peer;
      peer.addEventListener('track',event=>{
        if(!call.closed)onRemoteStream?.(event.streams?.[0]||engine.streamForTrack(event.track));
      });
      peer.addEventListener('connectionstatechange',()=>{
        if(call.closed)return;
        if(peer.connectionState==='connected'&&call.accepted){
                setCurrent({id:call.id,phase:'On call'});
        }
        if(['failed','closed'].includes(peer.connectionState)){close(call);setError('The WhatsApp call ended.');}
      });
      await peer.setRemoteDescription({type:'offer',sdp:claim.offer});
      for(const track of stream.getAudioTracks()){track.enabled=false;peer.addTrack(track,stream);}
      await peer.setLocalDescription(await peer.createAnswer());
      await waitForIce(peer);
      if(call.closed)return;
      if(!/^a=candidate:/m.test(peer.localDescription?.sdp||''))throw Error('No network path could be prepared for this call.');
      const payload={token:call.token,answer:peer.localDescription.sdp};
      await api.post('/whatsapp-support/calls/'+call.id+'/prepare',payload);
      if(call.closed)return;
      await waitForTransport(peer);
      if(call.closed)return;
      await api.post('/whatsapp-support/calls/'+call.id+'/accept',payload);
      if(call.closed)return;
      call.accepted=true;
      call.acceptedAt=Date.now();
      stream.getAudioTracks().forEach(track=>{track.enabled=true;});
      setCurrent({id:call.id,phase:'On call'});
    }catch(e){
      if(call.closed)return;
      close(call);
      if(alive.current)setError(e.response?.data?.message||e.message||'Could not answer this WhatsApp call.');
    }
  };
  const toggleMute=()=>{
    if(!running.current?.accepted)return;
    const tracks=running.current?.stream?.getAudioTracks()||[];
    if(!tracks.length)return;
    const next=tracks[0].enabled;
    tracks.forEach(track=>{track.enabled=!next;});
    setMuted(next);
  };
  useEffect(()=>{if(otherCall&&running.current)close(running.current);},[otherCall,close]);
  return {calls,current,error,accept,muted,toggleMute,end:()=>close(running.current)};
}
