import React, { useState, useCallback, useEffect, useRef } from 'react';
import { VideoGrid } from './VideoGrid';
import { useMediasoup } from '../../hooks/videoConference/useMediasoup';
import { useTranscription } from '../../hooks/videoConference/useTranscription';
import { usePostMeetingTranscription } from '../../hooks/videoConference/usePostMeetingTranscription';

interface ConferenceRoomProps {
  displayName: string;
  roomId: string;
  onLeave: () => void;
}

const ConferenceRoom: React.FC<ConferenceRoomProps> = ({ displayName, roomId, onLeave }) => {
  const [isVideoEnabled, setIsVideoEnabled] = useState(true);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const [isCaptionsEnabled, setIsCaptionsEnabled] = useState(false);
  const [isCCEnabled, setIsCCEnabled] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const hasJoined = useRef(false);

  const {
    mediasoup,
    localStream,
    remoteStreams,
    participants,
    isConnected,
    playRemoteVideo,
    joinConference,
    hangUp,
  } = useMediasoup({ displayName, roomId });

  const { transcripts, partials, preferredLanguage, setPreferredLanguage } = useTranscription({
    socket: mediasoup?.getSocket() ?? null,
    roomId,
    participantId: mediasoup?.getParticipantId() ?? '',
    displayName,
    localStream,
    enabled: isConnected,
  });

  const { state: transcriptionState, startPolling, stopPolling, downloadTranscript } = usePostMeetingTranscription(roomId);

  // Auto-join when component mounts
  useEffect(() => {
    if (hasJoined.current) return;
    hasJoined.current = true;

    joinConference().catch((err) => {
      console.error('Failed to join conference:', err);
      setJoinError(err instanceof Error ? err.message : 'Failed to join conference');
    });
  }, [joinConference]);

  const handleToggleVideo = useCallback(() => {
    if (localStream) {
      const videoTrack = localStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        setIsVideoEnabled(videoTrack.enabled);
      }
    }
  }, [localStream]);

  const handleToggleAudio = useCallback(() => {
    if (localStream) {
      const audioTrack = localStream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        setIsAudioEnabled(audioTrack.enabled);
      }
    }
  }, [localStream]);

  const handleToggleCaptions = useCallback(() => {
    setIsCaptionsEnabled(prev => !prev);
  }, []);

  const handleToggleCC = useCallback(() => {
    setIsCCEnabled(prev => !prev);
  }, []);

  const handleHangUp = useCallback(async () => {
    const isLast = participants.length <= 1;
    await hangUp();
    if (isLast) {
      startPolling();
    } else {
      onLeave();
    }
  }, [hangUp, startPolling, onLeave, participants]);

  // When host closes the room, meeting is definitively over — all can poll
  useEffect(() => {
    const socket = mediasoup?.getSocket();
    if (!socket) return;
    const handler = () => { hangUp().then(() => startPolling()); };
    socket.on('meeting-ended', handler);
    return () => { socket.off('meeting-ended', handler); };
  }, [mediasoup, hangUp, startPolling]);

  useEffect(() => {
    return () => stopPolling();
  }, [stopPolling]);

  if (joinError) {
    return (
      <div className="h-[calc(100vh-64px)] bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <p className="text-red-400 text-lg mb-4">{joinError}</p>
          <button onClick={onLeave} className="px-4 py-2 bg-gray-700 text-white rounded hover:bg-gray-600">
            Go Back
          </button>
        </div>
      </div>
    );
  }

  if (transcriptionState.phase !== 'idle') {
    return (
      <div className="h-[calc(100vh-64px)] bg-gray-900 flex items-center justify-center">
        <div className="text-center max-w-md">
          {transcriptionState.phase === 'processing' && (
            <>
              <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500 mx-auto mb-4"></div>
              <p className="text-white text-lg mb-2">Processando transcrição...</p>
              <p className="text-gray-400 text-sm">Isso pode levar alguns minutos dependendo da duração da reunião.</p>
            </>
          )}
          {transcriptionState.phase === 'completed' && (
            <>
              <div className="text-green-400 text-5xl mb-4">✓</div>
              <p className="text-white text-lg mb-4">Transcrição pronta!</p>
              <div className="flex gap-3 justify-center">
                <button
                  onClick={() => downloadTranscript(transcriptionState.result)}
                  className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-500"
                >
                  Baixar transcrição
                </button>
                <button onClick={onLeave} className="px-4 py-2 bg-gray-700 text-white rounded hover:bg-gray-600">
                  Sair
                </button>
              </div>
            </>
          )}
          {transcriptionState.phase === 'error' && (
            <>
              <p className="text-red-400 text-lg mb-4">Erro na transcrição: {transcriptionState.message}</p>
              <button onClick={onLeave} className="px-4 py-2 bg-gray-700 text-white rounded hover:bg-gray-600">
                Sair
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (!isConnected) {
    return (
      <div className="h-[calc(100vh-64px)] bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-gray-400">Joining conference...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-64px)] bg-gray-900">
      <div className="h-full flex flex-col">
        {/* Room info header */}
        <div className="px-4 py-2 bg-gray-800 border-b border-gray-700 flex items-center justify-between">
          <div>
            <span className="text-white font-medium">Room: {roomId}</span>
            <span className="text-gray-400 text-sm ml-3">
              {participants.length} participant{participants.length !== 1 ? 's' : ''}
            </span>
          </div>
          <span className="text-gray-500 text-sm">Connected as {displayName}</span>
        </div>

        {/* Video grid */}
        <div className="flex-1">
          <VideoGrid
            localStream={localStream}
            remoteStreams={remoteStreams}
            participants={participants}
            displayName={displayName}
            localParticipantId={mediasoup?.getParticipantId() ?? ''}
            isVideoEnabled={isVideoEnabled}
            isAudioEnabled={isAudioEnabled}
            isCaptionsEnabled={isCaptionsEnabled}
            isCCEnabled={isCCEnabled}
            transcripts={transcripts}
            partials={partials}
            preferredLanguage={preferredLanguage}
            onLanguageChange={setPreferredLanguage}
            onToggleVideo={handleToggleVideo}
            onToggleAudio={handleToggleAudio}
            onToggleCaptions={handleToggleCaptions}
            onToggleCC={handleToggleCC}
            onHangUp={handleHangUp}
            onPlayRemoteVideo={playRemoteVideo}
          />
        </div>
      </div>
    </div>
  );
};

export default ConferenceRoom;
