import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FaMicrophone,
  FaMicrophoneSlash,
  FaPhoneSlash,
  FaDesktop,
  FaVideo,
  FaVideoSlash,
  FaUserPlus,
  FaExpand,
  FaCompress,
} from 'react-icons/fa';
import { useTranslation } from 'react-i18next';
import './callWindow.css';
import CallParticipantPicker from './CallParticipantPicker';

const ConferenceMedia = ({ stream, name }) => {
  const audio = useRef(null);
  const video = useRef(null);
  useEffect(() => {
    if (audio.current) audio.current.srcObject = stream;
    if (video.current) video.current.srcObject = stream;
  }, [stream]);
  return <div className="min-w-0 rounded-lg bg-slate-900 text-white">
    <audio ref={audio} autoPlay />
    {stream.getVideoTracks().length > 0 && <video ref={video} autoPlay playsInline muted className="max-h-32 w-full rounded-t-lg object-contain" />}
    <div className="truncate px-2 py-1 text-xs">{name}</div>
  </div>;
};

const AudioCallPanel = ({
  call,
  currentUserId,
  canSearchParticipants,
  onSearchParticipants,
  status,
  connectedAt,
  callQuality,
  microphoneEnabled,
  cameraEnabled,
  screenSharing,
  screenShareSupported,
  localStream,
  remoteStream,
  remoteMediaMode,
  conferenceStreams = [],
  onToggleMute,
  onToggleCamera,
  onToggleScreenShare,
  onEnd,
  onAddParticipant,
  onRemoveParticipant,
  onTransferHost,
}) => {
  const { t } = useTranslation();
  const audioRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);
  const [showAddParticipant, setShowAddParticipant] = useState(false);
  const [participantUserId, setParticipantUserId] = useState('');
  const [maximized, setMaximized] = useState(false);
  // Timer counts from pickup (server acceptedAt/connectedAt), not from ringing.
  const connectedAtMs = connectedAt ? Date.parse(connectedAt) : (call?.connectedAt ? Date.parse(call.connectedAt) : (call?.acceptedAt ? Date.parse(call.acceptedAt) : null));
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!connectedAtMs) return undefined;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [connectedAtMs, call?.callId]);
  const elapsedSeconds = connectedAtMs ? Math.max(0, Math.floor((nowMs - connectedAtMs) / 1000)) : 0;
  const elapsedLabel = [Math.floor(elapsedSeconds / 3600), Math.floor((elapsedSeconds % 3600) / 60), elapsedSeconds % 60]
    .filter((value, index) => index > 0 || value > 0)
    .map((value) => String(value).padStart(2, '0'))
    .join(':');

  const statusText = {
    requesting_microphone: t('audio_call.requesting_microphone', 'Requesting microphone access'),
    requesting_camera: t('audio_call.requesting_camera', 'Requesting camera and microphone access'),
    connecting: t('audio_call.connecting', 'Connecting call'),
    connected: t('audio_call.connected', 'Call connected'),
    reconnecting: t('audio_call.reconnecting', 'Reconnecting call'),
    failed: t('audio_call.failed', 'Call connection failed'),
  };

  const otherPartyName = (call, currentUserId) => {
    if (!call) return t('audio_call.participant', 'Participant');
    return Number(call.caller?.id) === Number(currentUserId)
      ? call.receiver?.full_name || t('audio_call.receiver', 'Receiver')
      : call.caller?.full_name || t('audio_call.caller', 'Caller');
  };

  const getCallLabel = (call) => {
    if (call?.callType === 'virtual_tour') return t('audio_call.virtual_tour', 'Virtual tour');
    if (call?.callType === 'video') return t('audio_call.video', 'Video');
    return t('audio_call.audio', 'Audio');
  };

  const handleAddParticipant = async (selectedId = participantUserId) => {
    const parsedId = Number(String(selectedId).trim());
    if (!onAddParticipant || !call?.callId || !parsedId) {
      return;
    }

    const response = await onAddParticipant(call.callId, parsedId);
    if (response?.success) {
      setParticipantUserId('');
      setShowAddParticipant(false);
    }
  };

  const participants = Array.isArray(call?.participants) ? call.participants : [];
  const activeHostUserId = Number(call?.hostUserId || call?.caller?.id || 0);
  const isCurrentHost = Number(currentUserId) === activeHostUserId;

  const originallyVideo = ['video', 'virtual_tour'].includes(call?.callType);
  const remoteHasVideo = Boolean(remoteStream?.getVideoTracks?.().some(track => track.readyState === 'live' && !track.muted));
  const [videoAccepted, setVideoAccepted] = useState(false);
  const [hadRemoteVideo, setHadRemoteVideo] = useState(false);
  useEffect(() => { setVideoAccepted(false); setHadRemoteVideo(false); setMaximized(false); setShowAddParticipant(false); setParticipantUserId(''); }, [call?.callId]);
  useEffect(() => {
    if (remoteHasVideo || ['camera', 'screen'].includes(remoteMediaMode)) setHadRemoteVideo(true);
  }, [remoteHasVideo, remoteMediaMode]);
  const showVideoRequest = !originallyVideo && !videoAccepted && !cameraEnabled && remoteMediaMode === 'camera';
  const isVideoCall = originallyVideo || cameraEnabled || screenSharing || hadRemoteVideo || remoteHasVideo || ['camera', 'screen'].includes(remoteMediaMode);
  const callOnHold = remoteMediaMode === 'hold';
  const showRemoteVideo = remoteHasVideo && remoteMediaMode !== 'off' && !callOnHold && !showVideoRequest;
  const mediaLabel = getCallLabel(isVideoCall && !originallyVideo ? { ...call, callType: 'video' } : call);
  const expanded = isVideoCall && maximized;

  useEffect(() => {
    if (audioRef.current && remoteStream) {
      audioRef.current.srcObject = remoteStream;
    }
  }, [remoteStream, call?.callId]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream, isVideoCall]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, isVideoCall]);

  if (!call || typeof document === 'undefined') return null;

  return createPortal(
    <div role="region" aria-label={t('audio_call.call_window', 'Call window')}
      onKeyDown={event => { if (event.key === 'Escape' && expanded) { event.stopPropagation(); setMaximized(false); } }}
      className={`rh-call-window rh-call-window--active flex flex-col overflow-hidden rounded-xl border border-gray-100 bg-white shadow-2xl sm:rounded-2xl ${expanded ? 'rh-call-window--maximized' : ''}`}>
      <audio ref={audioRef} autoPlay playsInline muted={callOnHold} />
      <header className="flex shrink-0 items-center gap-3 border-b border-gray-100 bg-white px-3 py-2 sm:px-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-700">
          {isVideoCall ? <FaVideo /> : microphoneEnabled ? <FaMicrophone /> : <FaMicrophoneSlash />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-gray-900">
            {t('audio_call.call_with', '{{label}} call with {{name}}', { label: mediaLabel, name: otherPartyName(call, currentUserId) })}
          </p>
          <p className="mt-0.5 text-xs text-gray-600" role="status">
            {callOnHold ? t('audio_call.on_hold', 'Call on hold') : statusText[status] ||
              t('audio_call.preparing_call', 'Preparing {{label}} call', { label: mediaLabel.toLowerCase() })}
          </p>
          {connectedAtMs ? <p className="mt-0.5 text-xs font-medium tabular-nums text-gray-700" role="timer" aria-label={t('audio_call.duration', 'Call duration {{duration}}', { duration: elapsedLabel })}>{elapsedLabel}</p> : null}
          {callQuality?.poor && cameraEnabled && <p role="status" className="text-xs text-amber-700">{t('audio_call.weak_connection','Weak connection. Turn off your camera for clearer audio.')}</p>}
        </div>
        {isVideoCall && <button type="button" aria-pressed={expanded}
          aria-label={expanded ? t('audio_call.restore_window', 'Restore call window') : t('audio_call.maximize_window', 'Maximize call window')}
          title={expanded ? t('audio_call.restore_window', 'Restore call window') : t('audio_call.maximize_window', 'Maximize call window')}
          onClick={() => setMaximized(value => !value)}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-gray-200 px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600">
          {expanded ? <FaCompress aria-hidden="true" /> : <FaExpand aria-hidden="true" />}
          <span className="hidden sm:inline">{expanded ? t('audio_call.restore', 'Restore') : t('audio_call.maximize', 'Maximize')}</span>
        </button>}
        <button type="button" onClick={() => onEnd(call.callId)} aria-label={t('audio_call.end_call', 'End call')}
          title={t('audio_call.end_call', 'End call')}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-red-600 px-3 text-sm font-semibold text-white transition hover:bg-red-700">
          <FaPhoneSlash aria-hidden="true" />
          <span className="hidden lg:inline">{t('audio_call.end_call', 'End call')}</span>
        </button>
      </header>
      <div className="rh-call-body flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">

      {isVideoCall && (
        <div className={`rh-call-video relative overflow-hidden bg-gray-950 ${expanded ? 'min-h-[min(24vh,12rem)] flex-1' : 'aspect-video shrink-0'}`}>
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            className={`absolute inset-0 h-full w-full ${remoteMediaMode === 'screen' || expanded ? 'object-contain' : 'object-cover'} ${showRemoteVideo ? '' : 'invisible'}`}
          />

          {!showRemoteVideo && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gray-950 text-sm text-white">
            <img src="/rentalhub-mark.svg" alt="Amana RentalHub" className="h-14 w-14" />
            {showVideoRequest ? <><span>Video call requested</span><button type="button" className="rounded bg-green-600 px-3 py-2 font-semibold" onClick={() => setVideoAccepted(true)}>Accept video</button></>
              : <span>{callOnHold ? t('audio_call.on_hold', 'Call on hold') : remoteMediaMode === 'off' || hadRemoteVideo ? 'Video paused' : t('audio_call.waiting_for_video', 'Waiting for video')}</span>}
          </div>}

          <div className={`absolute bottom-2 right-2 h-20 w-28 overflow-hidden rounded-lg border border-white/30 bg-gray-900 shadow-lg sm:bottom-3 sm:right-3 sm:h-28 sm:w-40 sm:rounded-xl ${remoteMediaMode === 'screen' ? 'hidden' : ''}`}>
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-cover"
            />
            {screenSharing && (
              <div className="absolute left-1 top-1 rounded bg-black/60 px-2 py-1 text-[10px] font-semibold text-white">
                {t('audio_call.screen', 'Screen')}
              </div>
            )}
            {!cameraEnabled && !screenSharing && (
              <div className="absolute inset-0 flex items-center justify-center bg-gray-900 text-xs font-semibold text-white">
                {t('audio_call.camera_off', 'Camera off')}
              </div>
            )}
          </div>
        </div>
      )}

      {conferenceStreams.length > 0 && <div className="grid grid-cols-2 gap-2 px-3">
        {conferenceStreams.map(({ id, stream }) => <ConferenceMedia key={id} stream={stream}
          name={participants.find(person => Number(person.id) === id)?.name || t('audio_call.participant', 'Participant')} />)}
      </div>}
      <div className="rh-call-controls shrink-0 p-3 sm:p-4">
        <div className="min-w-0">

          {call.propertyTitle && (
            <p className="mt-2 truncate rounded-lg bg-gray-50 px-2 py-1 text-xs text-gray-600">
              {t('audio_call.property', 'Property: {{title}}', { title: call.propertyTitle })}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {(canSearchParticipants || call.disputeId) && isCurrentHost && <button
              type="button"
              aria-expanded={showAddParticipant}
              onClick={() => setShowAddParticipant((current) => !current)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100 sm:w-auto"
            >
              <FaUserPlus className="text-xs" />
              {t('audio_call.add_user', 'Add participant')}
            </button>}

            <button
              type="button"
              onClick={onToggleMute}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition sm:w-auto ${
                microphoneEnabled
                  ? 'border border-gray-200 text-gray-700 hover:bg-gray-50'
                  : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
              }`}
            >
              {microphoneEnabled ? (
                <FaMicrophone className="text-xs" />
              ) : (
                <FaMicrophoneSlash className="text-xs" />
              )}
              {microphoneEnabled
                ? t('audio_call.mute', 'Mute')
                : t('audio_call.unmute', 'Unmute')}
            </button>

            {(status === 'connected' || isVideoCall) && (
              <button
                type="button"
                onClick={onToggleCamera}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition sm:w-auto ${
                  cameraEnabled
                    ? 'border border-gray-200 text-gray-700 hover:bg-gray-50'
                    : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                }`}
              >
                {cameraEnabled ? (
                  <FaVideo className="text-xs" />
                ) : (
                  <FaVideoSlash className="text-xs" />
                )}
                {cameraEnabled
                  ? t('audio_call.camera_off_button', 'Camera off')
                  : t('audio_call.camera_on_button', 'Camera on')}
              </button>
            )}

            {(status === 'connected' || isVideoCall) && (
              <button
                type="button"
                onClick={onToggleScreenShare}
                disabled={!screenShareSupported}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition sm:w-auto ${
                  screenSharing
                    ? 'bg-primary-100 text-primary-800 hover:bg-primary-200'
                    : 'border border-gray-200 text-gray-700 hover:bg-gray-50'
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <FaDesktop className="text-xs" />
                {screenSharing
                  ? t('audio_call.stop_share', 'Stop share')
                  : t('audio_call.share_screen', 'Share screen')}
              </button>
            )}

          </div>

          {showAddParticipant && isCurrentHost && canSearchParticipants &&
            <CallParticipantPicker key={call.callId} callId={call.callId} searchPeople={onSearchParticipants} addPerson={handleAddParticipant} t={t} />}
          {showAddParticipant && isCurrentHost && !canSearchParticipants && call.disputeId && (
            <div className="mt-3 flex gap-2">
              <input
                type="number"
                min="1"
                value={participantUserId}
                onChange={(event) => setParticipantUserId(event.target.value)}
                placeholder={t('audio_call.user_id_placeholder', 'User ID to add')}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none ring-0 focus:border-indigo-400"
              />
              <button
                type="button"
                onClick={() => handleAddParticipant()}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                {t('audio_call.add_button', 'Add')}
              </button>
            </div>
          )}

          {participants.length > 1 && (
            <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-500">
                Room participants
              </div>
              <div className="space-y-2">
                {participants.map((participant) => {
                  const participantId = Number(participant.id ?? participant.userId ?? 0);
                  const isParticipantHost = Number(activeHostUserId) === participantId;
                  const isPrimary = [Number(call.caller?.id), Number(call.receiver?.id)].includes(participantId);
                  return (
                    <div key={participantId || participant.name || participant.role} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1.5">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-gray-800">{participant.name || 'Participant'}</div>
                        <div className="text-[11px] text-gray-500">{participant.role || 'participant'}</div>
                      </div>

                      {isCurrentHost && !isParticipantHost && (
                        <div className="flex gap-1">
                          {isPrimary && <button
                            type="button"
                            onClick={() => onTransferHost?.(call.callId, participantId)}
                            className="rounded bg-indigo-100 px-2 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-200"
                          >
                            Host
                          </button>}
                          {!isPrimary && <button
                            type="button"
                            onClick={() => onRemoveParticipant?.(call.callId, participantId)}
                            className="rounded bg-red-100 px-2 py-1 text-[10px] font-semibold text-red-700 hover:bg-red-200"
                          >
                            Remove
                          </button>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
      </div>
    </div>,
    document.body
  );
};

export default AudioCallPanel;
