import React, { useEffect, useRef } from 'react';

interface ParticipantCardProps {
  participantId: string;
  stream: MediaStream;
  displayName: string;
  ccText?: string;
  onPlayVideo: (el: HTMLVideoElement, participantId: string) => Promise<void>;
}

const ParticipantCardComponent: React.FC<ParticipantCardProps> = ({
  participantId,
  stream,
  displayName,
  ccText,
  onPlayVideo,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) return;

    if (video.srcObject === stream) return;

    video.srcObject = stream;

    video.play()
      .then(() => console.log(`Video playing for ${participantId}`))
      .catch(error => {
        if (error.name === 'NotAllowedError') {
          console.log('Autoplay blocked - video will play after user interaction');
        }
      });

    return () => {
      if (video && video.srcObject === stream) {
        video.srcObject = null;
      }
    };
  }, [stream, participantId, onPlayVideo]);

  return (
    <div className="relative bg-gray-800 rounded-lg overflow-hidden aspect-video">
      <video
        ref={videoRef}
        data-participant={participantId}
        autoPlay
        playsInline
        className="w-full h-full object-cover"
      />

      <div className="absolute bottom-2 left-2 text-xs text-white bg-black/60 px-2 py-1 rounded-lg backdrop-blur-sm">
        <span className="font-medium">{displayName}</span>
      </div>

      {ccText && (
        <div className="absolute bottom-10 left-0 right-0 px-3 flex justify-center pointer-events-none">
          <p className="text-sm text-yellow-400 bg-black/75 px-3 py-1.5 rounded text-center leading-snug max-w-full backdrop-blur-sm font-medium">
            {ccText}
          </p>
        </div>
      )}
    </div>
  );
};

export const ParticipantCard = React.memo(ParticipantCardComponent, (prev, next) => {
  return (
    prev.participantId === next.participantId &&
    prev.stream?.id === next.stream?.id &&
    prev.displayName === next.displayName &&
    prev.ccText === next.ccText
  );
});
