import React, { useRef, useEffect, useState } from 'react';
import { UsersIcon, VideoCameraIcon } from '@heroicons/react/24/outline';
import { ParticipantCard } from './ParticipantCard';
import { ControlBar } from './ControlBar';
import { CaptionOverlay } from './CaptionOverlay';
import type { ParticipantInfo } from '../../services/mediasoupClient';
import type { TranscriptEntry } from '../../hooks/videoConference/useTranscription';

interface VideoGridProps {
  localStream: MediaStream | null;
  remoteStreams: Map<string, MediaStream>;
  participants: ParticipantInfo[];
  displayName: string;
  localParticipantId: string;
  isVideoEnabled: boolean;
  isAudioEnabled: boolean;
  isCaptionsEnabled: boolean;
  isCCEnabled: boolean;
  transcripts: TranscriptEntry[];
  partials: Map<string, string>;
  preferredLanguage: string;
  onLanguageChange: (lang: string) => void;
  onToggleVideo: () => void;
  onToggleAudio: () => void;
  onToggleCaptions: () => void;
  onToggleCC: () => void;
  onHangUp: () => void;
  onPlayRemoteVideo: (el: HTMLVideoElement, participantId: string) => Promise<void>;
}

const CC_LINGER_MS = 4000;

function getCCText(
  pid: string,
  partials: Map<string, string>,
  transcripts: TranscriptEntry[],
  now: number,
): string | undefined {
  const partial = partials.get(pid);
  if (partial) return partial;
  const last = [...transcripts].reverse().find(t => t.participantId === pid);
  if (last && now - last.timestamp < CC_LINGER_MS) return last.text;
  return undefined;
}

export const VideoGrid: React.FC<VideoGridProps> = ({
  localStream,
  remoteStreams,
  participants,
  displayName,
  localParticipantId,
  isVideoEnabled,
  isAudioEnabled,
  isCaptionsEnabled,
  isCCEnabled,
  transcripts,
  partials,
  preferredLanguage,
  onLanguageChange,
  onToggleVideo,
  onToggleAudio,
  onToggleCaptions,
  onToggleCC,
  onHangUp,
  onPlayRemoteVideo,
}) => {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isCCEnabled) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [isCCEnabled]);

  // Assign local stream to video element
  useEffect(() => {
    if (localStream && localVideoRef.current) {
      const video = localVideoRef.current;
      const timeoutId = setTimeout(() => {
        if (video && localStream) {
          video.srcObject = localStream;
          video.muted = true;
          video.play().catch(e => console.warn('Local video autoplay failed:', e.message));
        }
      }, 300);
      return () => clearTimeout(timeoutId);
    } else if (!localStream && localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
  }, [localStream]);

  const totalParticipants = remoteStreams.size + (localStream ? 1 : 0);
  const gridCols =
    totalParticipants <= 1 ? 'grid-cols-1' :
    totalParticipants <= 4 ? 'grid-cols-2' :
    'grid-cols-3';

  return (
    <div className="flex h-full relative">
      {/* Main area: video + controls */}
      <div className="flex flex-col flex-1 min-w-0">
      {/* CC language selector */}
      {isCCEnabled && (
        <div className="flex items-center gap-2 px-4 py-1.5 bg-gray-800 border-b border-gray-700">
          <span className="text-xs text-gray-400">CC language:</span>
          <select
            value={preferredLanguage}
            onChange={e => onLanguageChange(e.target.value)}
            className="text-xs bg-gray-700 text-gray-200 border border-gray-600 rounded px-1.5 py-0.5 cursor-pointer"
          >
            <option value="pt-BR">PT-BR</option>
            <option value="en-US">EN-US</option>
            <option value="es">ES</option>
          </select>
        </div>
      )}

      {/* Video Grid */}
      <div className={`flex-1 grid ${gridCols} gap-3 p-4`}>
        {/* Local Video */}
        {localStream && (
          <div className="relative bg-gray-800 rounded-lg overflow-hidden aspect-video">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
              style={{
                transform: 'scaleX(-1)',
                display: isVideoEnabled ? 'block' : 'none',
              }}
            />
            {!isVideoEnabled && (
              <div className="absolute inset-0 bg-gray-800 flex items-center justify-center">
                <div className="text-center text-gray-400">
                  <VideoCameraIcon className="h-12 w-12 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">Camera off</p>
                </div>
              </div>
            )}
            <div className="absolute bottom-2 left-2 text-xs text-white bg-black/60 px-2 py-1 rounded-lg backdrop-blur-sm">
              <span className="font-medium">{displayName} (You)</span>
              {!isAudioEnabled && <span className="ml-1 text-red-400">Muted</span>}
            </div>

            {isCCEnabled && (() => {
              const text = getCCText(localParticipantId, partials, transcripts, now);
              return text ? (
                <div className="absolute bottom-10 left-0 right-0 px-3 flex justify-center pointer-events-none">
                  <p className="text-sm text-yellow-400 bg-black/75 px-3 py-1.5 rounded text-center leading-snug max-w-full backdrop-blur-sm font-medium">
                    {text}
                  </p>
                </div>
              ) : null;
            })()}
          </div>
        )}

        {/* Remote Videos */}
        {Array.from(remoteStreams.entries()).map(([participantId, stream]) => {
          const participant = participants.find(p => p.id === participantId);
          return (
            <ParticipantCard
              key={participantId}
              participantId={participantId}
              stream={stream}
              displayName={participant?.displayName || participantId}
              ccText={isCCEnabled ? getCCText(participantId, partials, transcripts, now) : undefined}
              onPlayVideo={onPlayRemoteVideo}
            />
          );
        })}

        {/* Empty state */}
        {remoteStreams.size === 0 && localStream && (
          <div className="bg-gray-800 rounded-lg flex items-center justify-center aspect-video">
            <div className="text-center text-gray-400">
              <UsersIcon className="h-12 w-12 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-medium">Waiting for participants...</p>
              <p className="text-xs mt-1 text-gray-500">Share the room name to invite others</p>
            </div>
          </div>
        )}
      </div>

      {/* Control Bar */}
      <ControlBar
        isAudioEnabled={isAudioEnabled}
        isVideoEnabled={isVideoEnabled}
        isCaptionsEnabled={isCaptionsEnabled}
        isCCEnabled={isCCEnabled}
        onToggleAudio={onToggleAudio}
        onToggleVideo={onToggleVideo}
        onToggleCaptions={onToggleCaptions}
        onToggleCC={onToggleCC}
        onHangUp={onHangUp}
      />
      </div>

      {/* Captions Panel */}
      {isCaptionsEnabled && (
        <div className="w-72 flex-shrink-0">
          <CaptionOverlay
            transcripts={transcripts}
            partials={partials}
            participants={participants}
            preferredLanguage={preferredLanguage}
            onLanguageChange={onLanguageChange}
          />
        </div>
      )}
    </div>
  );
};
