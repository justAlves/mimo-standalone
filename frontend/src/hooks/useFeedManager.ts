import { useState, useRef, useCallback, useEffect } from 'react';
import type { FeedStatus } from '../types';

interface UseFeedManagerOptions {
  feeds: string[];
  autoSelectFirst?: boolean;
}

interface UseFeedManagerReturn {
  feedStatuses: FeedStatus[];
  selectedFeed: string | null;
  videoRefs: React.MutableRefObject<{ [key: string]: HTMLVideoElement | null }>;
  mainVideoRef: React.RefObject<HTMLVideoElement>;

  selectFeed: (feedId: string) => void;
  togglePlayPause: (feedId: string, showMainStage?: boolean) => void;
  toggleMute: (feedId: string, showMainStage?: boolean) => void;
  updateFeedStatus: (feedId: string, updates: Partial<FeedStatus>) => void;
  getSelectedFeedStatus: () => FeedStatus | undefined;
}

export function useFeedManager(options: UseFeedManagerOptions): UseFeedManagerReturn {
  const { feeds, autoSelectFirst = true } = options;

  const [feedStatuses, setFeedStatuses] = useState<FeedStatus[]>([]);
  const [selectedFeed, setSelectedFeed] = useState<string | null>(null);

  const videoRefs = useRef<{ [key: string]: HTMLVideoElement | null }>({});
  const mainVideoRef = useRef<HTMLVideoElement>(null);

  // Initialize feed statuses when feeds change
  useEffect(() => {
    const initialStatuses: FeedStatus[] = feeds.map((feed, index) => ({
      id: `feed_${index}`,
      name: feed,
      isPlaying: true,
      isMuted: true,
    }));

    setFeedStatuses(initialStatuses);

    if (autoSelectFirst && initialStatuses.length > 0) {
      setSelectedFeed(initialStatuses[0].id);
    }
  }, [feeds, autoSelectFirst]);

  const selectFeed = useCallback((feedId: string) => {
    setSelectedFeed(feedId);
  }, []);

  const togglePlayPause = useCallback((feedId: string, showMainStage = false) => {
    const videoEl = (showMainStage && feedId === selectedFeed)
      ? mainVideoRef.current
      : videoRefs.current[feedId];

    if (videoEl) {
      if (videoEl.paused) {
        videoEl.play().catch(error => {
          console.log(`Toggle play interrupted for ${feedId}:`, error);
        });
      } else {
        videoEl.pause();
      }

      // Update the status based on the actual video state
      setTimeout(() => {
        setFeedStatuses(prev => prev.map(s =>
          s.id === feedId ? { ...s, isPlaying: !videoEl.paused } : s
        ));
      }, 50);
    }
  }, [selectedFeed]);

  const toggleMute = useCallback((feedId: string, showMainStage = false) => {
    const videoEl = (showMainStage && feedId === selectedFeed)
      ? mainVideoRef.current
      : videoRefs.current[feedId];

    if (videoEl) {
      videoEl.muted = !videoEl.muted;
      setFeedStatuses(prev => prev.map(s =>
        s.id === feedId ? { ...s, isMuted: videoEl.muted } : s
      ));
    }
  }, [selectedFeed]);

  const updateFeedStatus = useCallback((feedId: string, updates: Partial<FeedStatus>) => {
    setFeedStatuses(prev => prev.map(s =>
      s.id === feedId ? { ...s, ...updates } : s
    ));
  }, []);

  const getSelectedFeedStatus = useCallback(() => {
    return feedStatuses.find(f => f.id === selectedFeed);
  }, [feedStatuses, selectedFeed]);

  // Sync main video muted state with selected feed status
  useEffect(() => {
    if (mainVideoRef.current && selectedFeed) {
      const selectedStatus = feedStatuses.find(s => s.id === selectedFeed);
      if (selectedStatus && mainVideoRef.current.muted !== selectedStatus.isMuted) {
        mainVideoRef.current.muted = selectedStatus.isMuted;
      }
    }
  }, [selectedFeed, feedStatuses]);

  return {
    feedStatuses,
    selectedFeed,
    videoRefs,
    mainVideoRef,
    selectFeed,
    togglePlayPause,
    toggleMute,
    updateFeedStatus,
    getSelectedFeedStatus,
  };
}
