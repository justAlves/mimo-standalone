/**
 * Minimal types for MIMO Standalone
 */

export interface Stream {
  id: string;
  name: string;
  hls_url?: string;
  webrtc_url?: string;
  is_active: boolean;
  source_type?: string;
  status?: string;
  readers?: number;
}

export interface FeedStatus {
  id: string;
  name: string;
  description?: string;
  isPlaying: boolean;
  isMuted: boolean;
}

export type FeedProtocol = 'webrtc' | 'hls';
