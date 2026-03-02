import React, { memo } from 'react';
import {
  PlayIcon,
  PauseIcon,
} from '@heroicons/react/24/outline';

interface VideoControlsProps {
  isPlaying: boolean;
  onTogglePlay: () => void;
  className?: string;
}

/**
 * Video playback controls component
 * Provides play/pause button
 */
const VideoControls = memo(function VideoControls({
  isPlaying,
  onTogglePlay,
  className = '',
}: VideoControlsProps) {
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {/* Play/Pause Button */}
      <button
        onClick={onTogglePlay}
        className="p-2 rounded-lg bg-gray-800 dark:bg-gray-700 hover:bg-gray-700 dark:hover:bg-gray-600 text-white transition-colors"
        title={isPlaying ? 'Pause' : 'Play'}
        aria-label={isPlaying ? 'Pause video' : 'Play video'}
      >
        {isPlaying ? (
          <PauseIcon className="h-5 w-5" />
        ) : (
          <PlayIcon className="h-5 w-5" />
        )}
      </button>
    </div>
  );
});

export default VideoControls;
