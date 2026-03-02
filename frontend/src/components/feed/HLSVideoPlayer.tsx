import React, { memo, useEffect, useRef, useState, useCallback } from 'react';
import { useHLSManager } from '../../hooks/feed/useHLSManager';
import VideoControls from './VideoControls';
import type { Stream } from '../../types';

interface FeedStatus {
  id: string;
  name: string;
  description?: string;
  isPlaying: boolean;
  isMuted: boolean;
}

interface HLSVideoPlayerProps {
  feedStatus: FeedStatus;
  streams: Stream[];
  isMainVideo?: boolean;
  showControls?: boolean;
  onError?: (feedId: string, error: string) => void;
  onPlayStateChange?: (feedId: string, isPlaying: boolean) => void;
  onMuteStateChange?: (feedId: string, isMuted: boolean) => void;
  onVideoRef?: (element: HTMLVideoElement | null) => void;
  className?: string;
  videoClassName?: string;
  videoStyle?: React.CSSProperties;
}

/**
 * HLS Video Player Component
 * Manages video element and HLS.js instance for RTMP stream playback
 */
const HLSVideoPlayer = memo(function HLSVideoPlayer({
  feedStatus,
  streams,
  isMainVideo = false,
  showControls = true,
  onError,
  onPlayStateChange,
  onMuteStateChange: _onMuteStateChange,
  onVideoRef,
  className = '',
  videoClassName = '',
  videoStyle,
}: HLSVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(feedStatus.isPlaying);
  const [isMuted] = useState(feedStatus.isMuted);
  const [error, setError] = useState<string | null>(null);

  const { setupHLS, destroyHLS } = useHLSManager({
    streams,
    onError: (_feedId, errorMsg) => {
      setError(errorMsg);
      onError?.(_feedId, errorMsg);
    },
    onSuccess: () => {
      setError(null);
    },
  });

  // Expose video ref to parent via callback
  useEffect(() => {
    if (onVideoRef) {
      onVideoRef(videoRef.current);
    }
  }, [onVideoRef]);

  // Setup HLS when component mounts or feed changes
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    setupHLS(feedStatus, videoEl, isMainVideo);

    return () => {
      const feedId = isMainVideo ? `main_${feedStatus.id}` : feedStatus.id;
      destroyHLS(feedId);
    };
  }, [feedStatus, setupHLS, destroyHLS, isMainVideo]);

  // Sync play state with video element
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const handlePlay = () => {
      setIsPlaying(true);
      onPlayStateChange?.(feedStatus.id, true);
    };

    const handlePause = () => {
      setIsPlaying(false);
      onPlayStateChange?.(feedStatus.id, false);
    };

    videoEl.addEventListener('play', handlePlay);
    videoEl.addEventListener('pause', handlePause);

    return () => {
      videoEl.removeEventListener('play', handlePlay);
      videoEl.removeEventListener('pause', handlePause);
    };
  }, [feedStatus.id, onPlayStateChange]);

  const handleTogglePlay = useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (videoEl.paused) {
      videoEl.play().catch(console.error);
    } else {
      videoEl.pause();
    }
  }, []);


  return (
    <div className={`relative ${className}`}>
      {/* Video Element */}
      <video
        ref={videoRef}
        className={`w-full h-full object-contain bg-black ${videoClassName}`}
        style={videoStyle}
        playsInline
        muted={isMuted}
        autoPlay
      />

      {/* Error Overlay */}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-75">
          <div className="text-center text-white p-4">
            <p className="text-sm font-medium mb-2">Failed to load video</p>
            <p className="text-xs text-gray-300">{error}</p>
          </div>
        </div>
      )}

      {/* Video Controls */}
      {showControls && !error && (
        <div className="absolute bottom-4 left-4 z-10">
          <VideoControls
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
          />
        </div>
      )}

      {/* Feed Name Overlay */}
      <div className="absolute top-4 left-4 z-10">
        <div className="bg-black bg-opacity-60 px-3 py-1.5 rounded-lg">
          <p className="text-white text-sm font-medium">{feedStatus.name}</p>
          {feedStatus.description && (
            <p className="text-gray-300 text-xs">{feedStatus.description}</p>
          )}
        </div>
      </div>
    </div>
  );
});

export default HLSVideoPlayer;
