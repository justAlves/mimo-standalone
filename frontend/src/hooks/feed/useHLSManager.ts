import { useRef, useCallback, useEffect } from 'react';
import Hls from 'hls.js';
import { config } from '../../config/environment';
import type { Stream } from '../../types';

interface FeedStatus {
  id: string;
  name: string;
  description?: string;
  isPlaying: boolean;
  isMuted: boolean;
}

interface UseHLSManagerProps {
  streams: Stream[];
  onError?: (feedId: string, error: string) => void;
  onSuccess?: (feedId: string) => void;
}

interface UseHLSManagerReturn {
  setupHLS: (status: FeedStatus, videoEl: HTMLVideoElement, isMainVideo?: boolean) => void;
  destroyHLS: (feedId: string) => void;
  destroyAllHLS: () => void;
  getHLSInstance: (feedId: string) => Hls | null;
}

/**
 * Custom hook to manage HLS.js instances for RTMP feed playback
 * Handles setup, cleanup, error recovery, and retry logic
 *
 * @param streams - Array of stream objects from API
 * @param onError - Callback when HLS error occurs
 * @param onSuccess - Callback when HLS successfully connects
 */
export function useHLSManager({
  streams,
  onError,
  onSuccess,
}: UseHLSManagerProps): UseHLSManagerReturn {
  const hlsRefs = useRef<{ [key: string]: Hls | null }>({});
  const retryCountRef = useRef<{ [key: string]: number }>({});
  const isMountedRef = useRef(true);

  // Cleanup all HLS instances on unmount
  useEffect(() => {
    isMountedRef.current = true;

    const refs = hlsRefs.current;
    return () => {
      isMountedRef.current = false;
      Object.keys(refs).forEach(key => {
        const hls = refs[key];
        if (hls) {
          try {
            hls.destroy();
          } catch (error) {
            console.warn(`Error destroying HLS instance during cleanup for ${key}:`, error);
          } finally {
            delete refs[key];
          }
        }
      });
    };
  }, []);

  const destroyHLS = useCallback((feedId: string) => {
    const hls = hlsRefs.current[feedId];
    if (hls) {
      try {
        hls.destroy();
      } catch (error) {
        console.warn(`Error destroying HLS instance for ${feedId}:`, error);
      } finally {
        delete hlsRefs.current[feedId];
      }
    }
  }, []);

  const destroyAllHLS = useCallback(() => {
    Object.keys(hlsRefs.current).forEach(destroyHLS);
  }, [destroyHLS]);

  const getHLSInstance = useCallback((feedId: string): Hls | null => {
    return hlsRefs.current[feedId] || null;
  }, []);

  const setupHLS = useCallback((
    status: FeedStatus,
    videoEl: HTMLVideoElement,
    isMainVideo = false
  ) => {
    const hlsKey = isMainVideo ? `main_${status.id}` : status.id;
    const maxRetries = 3;
    const currentRetries = retryCountRef.current[hlsKey] || 0;

    if (currentRetries >= maxRetries) {
      const errorMsg = `Failed to load feed after ${maxRetries} attempts`;
      console.error(`HLS setup failed for ${status.name}:`, errorMsg);
      onError?.(hlsKey, errorMsg);
      return;
    }

    console.log(`Setting up HLS for ${status.name} (attempt ${currentRetries + 1})`);

    // Clean up existing HLS instance
    destroyHLS(hlsKey);

    // Clear existing video
    videoEl.src = '';
    videoEl.load();

    // Create new HLS instance with optimized config
    const hls = new Hls({
      enableWorker: true,
      lowLatencyMode: true,
      backBufferLength: 10,
      maxLoadingDelay: 2,
      maxBufferLength: 15,
      maxMaxBufferLength: 30,
      liveSyncDurationCount: 3,
      liveMaxLatencyDurationCount: 10,
      manifestLoadingTimeOut: 5000,
      manifestLoadingMaxRetry: 2,
      manifestLoadingMaxRetryTimeout: 5000,
      levelLoadingTimeOut: 5000,
      fragLoadingTimeOut: 10000,
      fragLoadingMaxRetry: 2,
      fragLoadingMaxRetryTimeout: 5000,
      progressive: true,
    });

    // Find the stream object for this feed
    const stream = streams.find(s => s.name === status.name);

    // Construct feed URL
    const fallbackBaseUrl = config.mediamtxHlsUrl;
    const feedUrl = stream?.hls_url
      ? `${stream.hls_url}/index.m3u8`
      : `${fallbackBaseUrl}/${status.name}/index.m3u8`;

    console.log(`Loading RTMP feed from: ${feedUrl}`, {
      streamId: stream?.id,
      streamStatus: stream?.status,
      usingFallback: !stream?.hls_url
    });

    hls.loadSource(feedUrl);
    hls.attachMedia(videoEl);

    // Event handlers
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      console.log(`HLS manifest parsed for ${status.name}`);
      if (isMountedRef.current) {
        delete retryCountRef.current[hlsKey];
        onSuccess?.(hlsKey);

        // Auto-play video
        videoEl.play().catch(error => {
          console.warn(`Auto-play failed for ${status.name}:`, error);
        });
      }
    });

    hls.on(Hls.Events.ERROR, (event, data) => {
      if (!isMountedRef.current) return;

      console.error(`HLS error for ${status.name}:`, data);

      if (data.fatal) {
        switch (data.type) {
          case Hls.ErrorTypes.NETWORK_ERROR:
            console.warn('Network error, attempting recovery...');
            retryCountRef.current[hlsKey] = (retryCountRef.current[hlsKey] || 0) + 1;

            setTimeout(() => {
              if (isMountedRef.current) {
                setupHLS(status, videoEl, isMainVideo);
              }
            }, 2000);
            break;

          case Hls.ErrorTypes.MEDIA_ERROR:
            console.warn('Media error, attempting recovery...');
            hls.recoverMediaError();
            break;

          default:
            console.error('Fatal HLS error, destroying instance');
            destroyHLS(hlsKey);
            onError?.(hlsKey, `Fatal ${data.type} error: ${data.details}`);
            break;
        }
      }
    });

    // Store HLS instance
    hlsRefs.current[hlsKey] = hls;
  }, [streams, onError, onSuccess, destroyHLS]);

  return {
    setupHLS,
    destroyHLS,
    destroyAllHLS,
    getHLSInstance,
  };
}
