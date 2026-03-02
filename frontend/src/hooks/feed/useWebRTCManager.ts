/**
 * useWebRTCManager Hook
 *
 * Manages WebRTC connections for multiple video streams using MediaMTX WHEP protocol.
 * Provides connection lifecycle management, error handling, and statistics monitoring.
 *
 * Mirrors: useHLSManager.ts but for WebRTC connections
 */

import { useCallback, useEffect, useRef } from 'react';
import { config } from '../../config/environment';
import { WHEPClient, WHEPStats } from '../../utils/WHEPClient';
import type { Stream } from '../../types';

interface FeedStatus {
  id: string;
  name: string;
  description?: string;
  isPlaying: boolean;
  isMuted: boolean;
}

interface UseWebRTCManagerProps {
  streams: Stream[];
  onError?: (feedId: string, error: string) => void;
  onConnected?: (feedId: string) => void;
  onConnectionStateChange?: (feedId: string, state: RTCPeerConnectionState) => void;
  onStats?: (feedId: string, stats: WHEPStats) => void;
  maxRetries?: number;
  retryPause?: number;
}

export interface WebRTCInstance {
  client: WHEPClient;
  feedId: string;
  streamName: string;
}

export function useWebRTCManager({
  streams,
  onError,
  onConnected,
  onConnectionStateChange,
  onStats,
  maxRetries = 3,
  retryPause = 2000,
}: UseWebRTCManagerProps) {
  // Store WebRTC client instances
  const clientsRef = useRef<Map<string, WebRTCInstance>>(new Map());

  // Track component mount status to prevent state updates after unmount
  const isMountedRef = useRef(true);

  /**
   * Setup WebRTC connection for a specific feed
   */
  const setupWebRTC = useCallback(
    async (
      feedStatus: FeedStatus,
      videoElement: HTMLVideoElement,
      isMainVideo: boolean = false
    ): Promise<void> => {
      const clientKey = isMainVideo ? `main_${feedStatus.id}` : feedStatus.id;

      console.log(`Setting up WebRTC for ${feedStatus.name} (key: ${clientKey})`);

      // Find the stream object for this feed
      const stream = streams.find((s) => s.name === feedStatus.name);

      if (!stream) {
        console.error(`Stream not found for feed: ${feedStatus.name}`);
        onError?.(clientKey, 'Stream configuration not found');
        return;
      }

      // Get WebRTC URL from stream
      if (!stream.webrtc_url) {
        const errorMsg = `WebRTC URL not configured for stream '${feedStatus.name}'. ` +
          `Please ensure the backend provides 'webrtc_url' in the stream configuration. ` +
          `Expected format: ${config.mediamtxWebrtcUrl}/${feedStatus.name}`;
        console.error(errorMsg);
        console.error('Stream configuration:', stream);
        onError?.(clientKey, errorMsg);
        return;
      }

      // Build WHEP endpoint URL
      const whepUrl = `${stream.webrtc_url}/whep`;
      console.log(`WebRTC URL for ${feedStatus.name}: ${whepUrl}`);

      // Check if client already exists and is connected
      const existingClient = clientsRef.current.get(clientKey);
      if (existingClient) {
        const state = existingClient.client.getState();
        if (state === 'connected' || state === 'connecting') {
          console.log(`WebRTC client for ${clientKey} already exists (state: ${state}), skipping setup`);
          return;
        }
        console.log(`Cleaning up existing WebRTC client for ${clientKey} (state: ${state})`);
        existingClient.client.close();
        clientsRef.current.delete(clientKey);
      }

      // Create new WHEP client
      const client = new WHEPClient({
        url: whepUrl,
        maxRetries,
        retryPause,

        // Handle incoming media tracks
        onTrack: (event) => {
          console.log(`Received track for ${feedStatus.name}:`, event.track.kind);

          // Assign media stream to video element
          if (event.streams && event.streams[0]) {
            videoElement.srcObject = event.streams[0];

            // Auto-play video
            setTimeout(() => {
              if (isMountedRef.current && videoElement.paused) {
                videoElement.play().catch((error) => {
                  if (error.name !== 'AbortError') {
                    console.log(`Play error for ${feedStatus.id}:`, error.message);
                  }
                });
              }
            }, 100);
          }
        },

        // Handle errors
        onError: (error) => {
          if (!isMountedRef.current) return;
          console.error(`WebRTC error for ${feedStatus.name}:`, error);
          onError?.(clientKey, error);
        },

        // Handle connection state changes
        onConnectionStateChange: (state) => {
          if (!isMountedRef.current) return;
          console.log(`WebRTC connection state for ${feedStatus.name}:`, state);
          onConnectionStateChange?.(clientKey, state);

          // Notify when connected
          if (state === 'connected') {
            onConnected?.(clientKey);
          }
        },

        // Handle statistics
        onStats: (stats) => {
          if (!isMountedRef.current) return;
          onStats?.(clientKey, stats);
        },
      });

      // Store client instance
      clientsRef.current.set(clientKey, {
        client,
        feedId: feedStatus.id,
        streamName: feedStatus.name,
      });

      // Start connection
      try {
        await client.connect();
      } catch (error) {
        console.error(`Failed to connect WebRTC for ${feedStatus.name}:`, error);
        onError?.(clientKey, `Connection failed: ${error}`);
      }
    },
    [streams, onError, onConnected, onConnectionStateChange, onStats, maxRetries, retryPause]
  );

  /**
   * Destroy WebRTC client for a specific feed
   */
  const destroyWebRTC = useCallback((feedId: string, isMainVideo: boolean = false): void => {
    const clientKey = isMainVideo ? `main_${feedId}` : feedId;
    const instance = clientsRef.current.get(clientKey);

    if (instance) {
      console.log(`Destroying WebRTC client for ${clientKey}`);
      instance.client.close();
      clientsRef.current.delete(clientKey);
    }
  }, []);

  /**
   * Destroy all WebRTC clients
   */
  const destroyAllWebRTC = useCallback((): void => {
    console.log('Destroying all WebRTC clients');
    clientsRef.current.forEach((instance, key) => {
      console.log(`Closing WebRTC client: ${key}`);
      instance.client.close();
    });
    clientsRef.current.clear();
  }, []);

  /**
   * Get WebRTC client instance for a specific feed
   */
  const getWebRTCInstance = useCallback(
    (feedId: string, isMainVideo: boolean = false): WebRTCInstance | undefined => {
      const clientKey = isMainVideo ? `main_${feedId}` : feedId;
      return clientsRef.current.get(clientKey);
    },
    []
  );

  /**
   * Get statistics for a specific feed
   */
  const getStats = useCallback(
    async (feedId: string, isMainVideo: boolean = false): Promise<WHEPStats | null> => {
      const instance = getWebRTCInstance(feedId, isMainVideo);
      if (!instance) {
        return null;
      }

      try {
        return await instance.client.getStats();
      } catch (error) {
        console.error(`Failed to get stats for ${feedId}:`, error);
        return null;
      }
    },
    [getWebRTCInstance]
  );

  /**
   * Get connection state for a specific feed
   */
  const getConnectionState = useCallback(
    (feedId: string, isMainVideo: boolean = false): string => {
      const instance = getWebRTCInstance(feedId, isMainVideo);
      return instance ? instance.client.getState() : 'idle';
    },
    [getWebRTCInstance]
  );

  /**
   * Retry connection for a specific feed
   */
  const retryConnection = useCallback(
    async (
      feedId: string,
      videoElement: HTMLVideoElement,
      feedStatus: FeedStatus,
      isMainVideo: boolean = false
    ): Promise<void> => {
      console.log(`Retrying WebRTC connection for ${feedId}`);

      // Destroy existing connection
      destroyWebRTC(feedId, isMainVideo);

      // Small delay before retry
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Setup new connection
      await setupWebRTC(feedStatus, videoElement, isMainVideo);
    },
    [destroyWebRTC, setupWebRTC]
  );

  // Cleanup all connections on unmount
  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      destroyAllWebRTC();
    };
  }, [destroyAllWebRTC]);

  return {
    setupWebRTC,
    destroyWebRTC,
    destroyAllWebRTC,
    getWebRTCInstance,
    getStats,
    getConnectionState,
    retryConnection,
  };
}
