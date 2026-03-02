import React, { useRef, useEffect } from 'react';
import { UsersIcon, VideoCameraIcon } from '@heroicons/react/24/outline';
import { ParticipantCard } from './ParticipantCard';
import { ControlBar } from './ControlBar';
import type { ParticipantInfo } from '../../services/mediasoupClient';

interface VideoGridProps {
  localStream: MediaStream | null;
  remoteStreams: Map<string, MediaStream>;
  participants: ParticipantInfo[];
  displayName: string;
  isVideoEnabled: boolean;
  isAudioEnabled: boolean;
  onToggleVideo: () => void;
  onToggleAudio: () => void;
  onHangUp: () => void;
  onPlayRemoteVideo: (el: HTMLVideoElement, participantId: string) => Promise<void>;
}

export const VideoGrid: React.FC<VideoGridProps> = ({
  localStream,
  remoteStreams,
  participants,
  displayName,
  isVideoEnabled,
  isAudioEnabled,
  onToggleVideo,
  onToggleAudio,
  onHangUp,
  onPlayRemoteVideo,
}) => {
  const localVideoRef = useRef<HTMLVideoElement>(null);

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
    <div className="flex flex-col h-full">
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
        onToggleAudio={onToggleAudio}
        onToggleVideo={onToggleVideo}
        onHangUp={onHangUp}
      />
    </div>
  );
};
