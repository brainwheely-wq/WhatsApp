import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, MonitorUp, Phone, PhoneOff, Video, VideoOff, Volume2 } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { wsClient } from '../utils/wsClient';
import type { CallSession } from '../shared/types';
import { AvatarView } from './AvatarView';

interface CallOverlayProps {
  activeCall: CallSession | null;
  incomingCall: CallSession | null;
  currentUserId: string;
  onAcceptIncoming: (call: CallSession) => void;
  onRejectIncoming: (call: CallSession) => void;
  onUpdateCall: (call: CallSession | null) => void;
}

export function CallOverlay({
  activeCall,
  incomingCall,
  currentUserId,
  onAcceptIncoming,
  onRejectIncoming,
  onUpdateCall,
}: CallOverlayProps) {
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [speakerVolume, setSpeakerVolume] = useState(90);
  const [mediaWarning, setMediaWarning] = useState('');

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());

  // Initialize local media when entering call
  useEffect(() => {
    if (!activeCall) {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      peerConnectionsRef.current.forEach((pc) => pc.close());
      peerConnectionsRef.current.clear();
      return;
    }

    const wantsVideo = activeCall.callType === 'video';
    setCameraOn(wantsVideo);
    setMuted(false);
    setMediaWarning('');

    navigator.mediaDevices
      ?.getUserMedia({ audio: true, video: wantsVideo })
      .then((stream) => {
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      })
      .catch(() => {
        setMediaWarning('Sin dispositivo de micrófono/cámara disponible; conectado en modo escucha.');
      });

    // Listen for WebRTC signaling messages over WebSocket
    const offSignal = wsClient.on('call:signal', async (payload) => {
      const data = payload as { callId: string; fromUserId: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
      if (!activeCall || data.callId !== activeCall.id) return;

      let pc = peerConnectionsRef.current.get(data.fromUserId);
      if (!pc) {
        pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
        localStreamRef.current?.getTracks().forEach((track) => pc!.addTrack(track, localStreamRef.current!));
        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            wsClient.send('call:signal', { callId: activeCall.id, targetUserId: data.fromUserId, candidate: ev.candidate });
          }
        };
        peerConnectionsRef.current.set(data.fromUserId, pc);
      }

      if (data.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        if (data.sdp.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          wsClient.send('call:signal', { callId: activeCall.id, targetUserId: data.fromUserId, sdp: answer });
        }
      } else if (data.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
      }
    });

    return () => {
      offSignal();
    };
  }, [activeCall?.id]);

  async function syncState(next: { muted?: boolean; cameraOn?: boolean; screenSharing?: boolean }) {
    if (!activeCall) return;
    const res = await apiFetch<{ call: CallSession }>(`/api/calls/${activeCall.id}/state`, {
      method: 'POST',
      body: JSON.stringify(next),
    });
    onUpdateCall(res.call);
  }

  async function toggleMute() {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    await syncState({ muted: next });
  }

  async function toggleCamera() {
    const next = !cameraOn;
    setCameraOn(next);
    if (next && (!localStreamRef.current || localStreamRef.current.getVideoTracks().length === 0)) {
      try {
        const vidStream = await navigator.mediaDevices.getUserMedia({ video: true });
        const track = vidStream.getVideoTracks()[0];
        if (track) {
          if (!localStreamRef.current) localStreamRef.current = new MediaStream();
          localStreamRef.current.addTrack(track);
          if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
        }
      } catch {
        setMediaWarning('No se detectó cámara física.');
      }
    } else {
      localStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
    }
    await syncState({ cameraOn: next });
  }

  async function toggleScreenShare() {
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
      await syncState({ screenSharing: false });
      return;
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenStreamRef.current = display;
      if (localVideoRef.current) localVideoRef.current.srcObject = display;
      display.getVideoTracks()[0].onended = () => {
        setScreenSharing(false);
        syncState({ screenSharing: false });
      };
      setScreenSharing(true);
      await syncState({ screenSharing: true });
    } catch {
      setMediaWarning('Compartir pantalla cancelado o no disponible.');
    }
  }

  async function hangUp() {
    if (!activeCall) return;
    await apiFetch(`/api/calls/${activeCall.id}/end`, { method: 'POST', body: JSON.stringify({ missed: false }) });
    onUpdateCall(null);
  }

  return (
    <>
      {incomingCall && !activeCall && (
        <div className="fixed bottom-5 right-5 z-50 w-80 rounded-2xl bg-[#111722] border border-emerald-500/50 p-4 shadow-2xl text-white space-y-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-full bg-emerald-600">
              {incomingCall.callType === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">Llamada entrante</div>
              <div className="text-xs text-slate-300 truncate">{incomingCall.scopeName}</div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onAcceptIncoming(incomingCall)}
              className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium"
            >
              Aceptar
            </button>
            <button
              type="button"
              onClick={() => onRejectIncoming(incomingCall)}
              className="flex-1 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-medium"
            >
              Rechazar
            </button>
          </div>
        </div>
      )}

      {activeCall && (
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-950 text-white px-5 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-emerald-400">
                {activeCall.callType === 'video' ? 'Videollamada activa' : 'Llamada de voz activa'} · {activeCall.scopeName}
              </div>
              {mediaWarning && <div className="text-[11px] text-amber-400">{mediaWarning}</div>}
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800">
                <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                <input
                  aria-label="Volumen de altavoces"
                  type="range"
                  min={0}
                  max={100}
                  value={speakerVolume}
                  onChange={(e) => setSpeakerVolume(Number(e.target.value))}
                  className="w-20"
                />
              </div>

              <button
                type="button"
                aria-label={muted ? 'Activar micrófono' : 'Silenciar micrófono'}
                onClick={toggleMute}
                className={`p-2 rounded-lg ${muted ? 'bg-rose-600' : 'bg-slate-800 hover:bg-slate-700'}`}
              >
                {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="button"
                aria-label={cameraOn ? 'Apagar cámara' : 'Encender cámara'}
                onClick={toggleCamera}
                className={`p-2 rounded-lg ${cameraOn ? 'bg-emerald-600' : 'bg-slate-800 hover:bg-slate-700'}`}
              >
                {cameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              </button>
              <button
                type="button"
                aria-label="Compartir pantalla"
                onClick={toggleScreenShare}
                className={`p-2 rounded-lg ${screenSharing ? 'bg-sky-600' : 'bg-slate-800 hover:bg-slate-700'}`}
              >
                <MonitorUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Colgar llamada"
                onClick={hangUp}
                className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-medium flex items-center gap-1.5"
              >
                <PhoneOff className="w-4 h-4" />
                <span>Finalizar</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 items-center">
            {(cameraOn || screenSharing) && (
              <video ref={localVideoRef} autoPlay muted playsInline className="w-48 h-28 rounded-xl bg-black object-cover border border-slate-700" />
            )}
            {activeCall.participants.map((p) => (
              <div
                key={p.userId}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border ${
                  p.speaking ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-800 bg-slate-900'
                }`}
              >
                <AvatarView src={p.avatarUrl} name={p.displayName} size="sm" showPresence={false} />
                <div className="text-xs">
                  <div className="font-medium">
                    {p.displayName} {p.userId === currentUserId ? '(Tú)' : ''}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {p.muted ? 'Silenciado' : 'Micrófono activo'}
                    {p.screenSharing ? ' · Compartiendo pantalla' : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
