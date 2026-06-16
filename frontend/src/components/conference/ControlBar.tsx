import React from 'react';
import { MicrophoneIcon, VideoCameraIcon, PhoneXMarkIcon } from '@heroicons/react/24/outline';

interface ControlBarProps {
  isAudioEnabled: boolean;
  isVideoEnabled: boolean;
  isCaptionsEnabled: boolean;
  isCCEnabled: boolean;
  onToggleAudio: () => void;
  onToggleVideo: () => void;
  onToggleCaptions: () => void;
  onToggleCC: () => void;
  onHangUp: () => void;
}

const ControlBarComponent: React.FC<ControlBarProps> = ({
  isAudioEnabled,
  isVideoEnabled,
  isCaptionsEnabled,
  isCCEnabled,
  onToggleAudio,
  onToggleVideo,
  onToggleCaptions,
  onToggleCC,
  onHangUp,
}) => {
  return (
    <div className="flex items-center justify-center space-x-4 py-4">
      <button
        onClick={onToggleAudio}
        className={`p-3 rounded-full transition-colors ${
          isAudioEnabled
            ? 'bg-gray-700 text-white hover:bg-gray-600'
            : 'bg-red-600 text-white hover:bg-red-700'
        }`}
        title={isAudioEnabled ? 'Mute Audio' : 'Unmute Audio'}
      >
        {isAudioEnabled ? (
          <MicrophoneIcon className="h-6 w-6" />
        ) : (
          <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.707.707L4.586 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.586l3.707-3.707a1 1 0 011.09-.217zM12.293 7.293a1 1 0 011.414 0L15 8.586l1.293-1.293a1 1 0 111.414 1.414L16.414 10l1.293 1.293a1 1 0 01-1.414 1.414L15 11.414l-1.293 1.293a1 1 0 01-1.414-1.414L13.586 10l-1.293-1.293a1 1 0 010-1.414z" clipRule="evenodd" />
          </svg>
        )}
      </button>

      <button
        onClick={onToggleVideo}
        className={`p-3 rounded-full transition-colors ${
          isVideoEnabled
            ? 'bg-gray-700 text-white hover:bg-gray-600'
            : 'bg-red-600 text-white hover:bg-red-700'
        }`}
        title={isVideoEnabled ? 'Turn Off Video' : 'Turn On Video'}
      >
        {isVideoEnabled ? (
          <VideoCameraIcon className="h-6 w-6" />
        ) : (
          <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728L5.636 5.636m12.728 12.728L5.636 5.636" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 16a1 1 0 001 1h8a1 1 0 001-1V8a1 1 0 00-1-1H6a1 1 0 00-1 1v8z" />
          </svg>
        )}
      </button>

      <button
        onClick={onToggleCaptions}
        className={`p-3 rounded-full transition-colors ${
          isCaptionsEnabled
            ? 'bg-blue-600 text-white hover:bg-blue-700'
            : 'bg-gray-700 text-white hover:bg-gray-600'
        }`}
        title={isCaptionsEnabled ? 'Desativar legendas' : 'Ativar legendas'}
      >
        <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M7 8h10M7 12h6m-6 4h10M5 4h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z" />
        </svg>
      </button>

      <button
        onClick={onToggleCC}
        className={`p-3 rounded-full transition-colors ${
          isCCEnabled
            ? 'bg-green-600 text-white hover:bg-green-700'
            : 'bg-gray-700 text-white hover:bg-gray-600'
        }`}
        title={isCCEnabled ? 'Desativar CC' : 'Ativar CC (legenda no vídeo)'}
      >
        <span className="text-xs font-bold tracking-tight leading-none">CC</span>
      </button>

      <button
        onClick={onHangUp}
        className="p-3 bg-red-600 hover:bg-red-700 text-white rounded-full transition-colors"
        title="Leave Conference"
      >
        <PhoneXMarkIcon className="h-6 w-6" />
      </button>
    </div>
  );
};

export const ControlBar = React.memo(ControlBarComponent);
