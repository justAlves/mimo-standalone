/**
 * WebRTCVideoPlayer Component
 *
 * Complete video player with WebRTC streaming using MediaMTX WHEP protocol.
 * Integrates quality controls, connection status, and error recovery.
 *
 * Mirrors: HLSVideoPlayer.tsx but for WebRTC connections
 */

import React, { useRef, useEffect, useState, useCallback, memo } from 'react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useWebRTCManager } from '../../hooks/feed/useWebRTCManager';
import VideoControls from './VideoControls';
import QualitySelector, { type QualityPreset } from './QualitySelector';
import type { Stream } from '../../types';
import type { WHEPStats } from '../../utils/WHEPClient';

interface FeedStatus {
  id: string;
  name: string;
  description?: string;
  isPlaying: boolean;
  isMuted: boolean;
}

export interface WebRTCVideoPlayerProps {
  feedStatus: FeedStatus;
  streams: Stream[];
  isMainVideo?: boolean;
  showControls?: boolean;
  showQualitySelector?: boolean;
  isFullscreen?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onError?: (feedId: string, error: string) => void;
  onConnected?: (feedId: string) => void;
  onPlayStateChange?: (feedId: string, isPlaying: boolean) => void;
  onMuteStateChange?: (feedId: string, isMuted: boolean) => void;
  onVideoRef?: (element: HTMLVideoElement | null) => void;
}

const WebRTCVideoPlayer = memo<WebRTCVideoPlayerProps>(({
  feedStatus,
  streams,
  isMainVideo = false,
  showControls = true,
  showQualitySelector = true,
  isFullscreen = false,
  className = '',
  style,
  onError,
  onConnected,
  onPlayStateChange,
  onMuteStateChange,
  onVideoRef,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState>('new');
  const [stats, setStats] = useState<WHEPStats | null>(null);
  const [quality, setQuality] = useState<QualityPreset>('auto');
  const [isPlaying, setIsPlaying] = useState(feedStatus.isPlaying);
  const [isMuted, setIsMuted] = useState(feedStatus.isMuted);

  // Initialize WebRTC manager
  const {
    setupWebRTC,
    destroyWebRTC,
    retryConnection,
  } = useWebRTCManager({
    streams,
    onError: (feedId, errorMsg) => {
      console.error(`WebRTC error for ${feedId}:`, errorMsg);
      setError(errorMsg);
      onError?.(feedId, errorMsg);
    },
    onConnected: (feedId) => {
      console.log(`WebRTC connected for ${feedId}`);
      setError(null);
      onConnected?.(feedId);
    },
    onConnectionStateChange: (_feedId, state) => {
      console.log(`WebRTC connection state for ${_feedId}:`, state);
      setConnectionState(state);
    },
    onStats: (_feedId, newStats) => {
      setStats(newStats);
    },
  });

  // Set video ref callback
  const setVideoRef = useCallback((element: HTMLVideoElement | null) => {
    videoRef.current = element;
    onVideoRef?.(element);
  }, [onVideoRef]);

  // Setup WebRTC connection when component mounts or feed identity changes
  // IMPORTANT: Only depend on feed ID and name, NOT the entire feedStatus object
  // to avoid recreating connections when play/mute state changes
  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;

    console.log(`Setting up WebRTC for feed: ${feedStatus.name}`);
    setupWebRTC(feedStatus, videoElement, isMainVideo);

    return () => {
      console.log(`Cleaning up WebRTC for feed: ${feedStatus.name}`);
      destroyWebRTC(feedStatus.id, isMainVideo);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedStatus.id, feedStatus.name, isMainVideo]);

  // Sync video muted state with feed status
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = feedStatus.isMuted;
      setIsMuted(feedStatus.isMuted);
    }
  }, [feedStatus.isMuted]);

  // Handle play/pause toggle
  const handleTogglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    if (video.paused) {
      video.play().catch((err) => {
        console.error('Play failed:', err);
      });
    } else {
      video.pause();
    }

    // Update state after a brief delay to reflect actual video state
    setTimeout(() => {
      const newIsPlaying = !video.paused;
      setIsPlaying(newIsPlaying);
      onPlayStateChange?.(feedStatus.id, newIsPlaying);
    }, 50);
  }, [feedStatus.id, onPlayStateChange]);

  // Handle quality change
  const handleQualityChange = useCallback((newQuality: QualityPreset) => {
    console.log(`Quality changed to: ${newQuality}`);
    setQuality(newQuality);

    // Note: Actual bitrate limiting would require MediaMTX server-side configuration
    // or RTP parameters modification. For now, this is a UI feature showing stats.
    // In a full implementation, you would use RTCRtpSender.setParameters() to adjust
    // encoding parameters based on the selected quality preset.
  }, []);

  // Handle retry connection
  const handleRetry = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    setError(null);
    retryConnection(feedStatus.id, video, feedStatus, isMainVideo);
  }, [feedStatus, isMainVideo, retryConnection]);

  // Get connection status label
  const getConnectionLabel = (): string => {
    switch (connectionState) {
      case 'connecting':
        return 'Connecting...';
      case 'connected':
        return 'Connected';
      case 'disconnected':
        return 'Disconnected';
      case 'failed':
        return 'Connection Failed';
      case 'closed':
        return 'Closed';
      default:
        return 'Initializing...';
    }
  };

  // Show connection status color
  const getConnectionColor = (): string => {
    switch (connectionState) {
      case 'connected':
        return 'bg-green-500';
      case 'connecting':
      case 'new':
        return 'bg-yellow-500';
      case 'disconnected':
      case 'failed':
      case 'closed':
        return 'bg-red-500';
      default:
        return 'bg-gray-500';
    }
  };

  return (
    <div className={`relative ${className}`}>
      {/* Video Element */}
      <video
        ref={setVideoRef}
        className="w-full h-full object-contain bg-black"
        autoPlay
        playsInline
        muted={isMuted}
        style={style}
      />

      {/* Connection Status Indicator */}
      {!error && connectionState !== 'connected' && (
        <div className="absolute top-2 left-2 z-10">
          <div className="flex items-center space-x-2 px-3 py-1.5 bg-black/70 rounded-full text-white text-xs">
            <div className={`w-2 h-2 rounded-full ${getConnectionColor()} animate-pulse`} />
            <span>{getConnectionLabel()}</span>
          </div>
        </div>
      )}

      {/* Feed Name Overlay */}
      {feedStatus.description && !showControls && (
        <div className="absolute bottom-1 left-1 z-10">
          <span className="px-1.5 py-0.5 text-[10px] bg-black/70 text-white rounded truncate max-w-[90%]">
            {feedStatus.description}
          </span>
        </div>
      )}

      {/* Error Overlay */}
      {error && (
        <div className="absolute inset-0 bg-red-900/90 flex items-center justify-center z-20">
          <div className="text-white text-center px-6 max-w-md">
            <ExclamationTriangleIcon className="h-12 w-12 mx-auto mb-3 opacity-90" />
            <div className="text-xl font-medium mb-2">WebRTC Error</div>
            <div className="opacity-90 text-sm leading-relaxed mb-4">{error}</div>
            <button
              onClick={handleRetry}
              className="px-4 py-2 bg-white/20 hover:bg-white/30 text-white rounded transition-colors"
            >
              Retry Connection
            </button>
            <div className="mt-2 text-xs opacity-75">Check MediaMTX server status</div>
          </div>
        </div>
      )}

      {/* Video Controls - Hidden in fullscreen mode */}
      {showControls && !error && !isFullscreen && (
        <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between z-30">
          <VideoControls
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
          />

          {/* Quality Selector */}
          {showQualitySelector && (
            <QualitySelector
              currentQuality={quality}
              stats={stats}
              onQualityChange={handleQualityChange}
              disabled={connectionState !== 'connected'}
            />
          )}
        </div>
      )}
    </div>
  );
});

WebRTCVideoPlayer.displayName = 'WebRTCVideoPlayer';

export default WebRTCVideoPlayer;
