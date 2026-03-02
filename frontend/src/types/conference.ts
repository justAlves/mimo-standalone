/**
 * Minimal conference types for MIMO Standalone
 */

export interface Participant {
  id: string;
  displayName: string;
  joinedAt: string;
  producers: { id: string; kind: string }[];
  consumers: number;
}

export type ConnectionQualityLevel = 'excellent' | 'good' | 'fair' | 'poor';

export interface ConnectionQuality {
  participantId: string;
  overall: ConnectionQualityLevel;
  video: MediaStats | null;
  audio: MediaStats | null;
  timestamp: number;
}

export interface MediaStats {
  participantId: string;
  kind: 'audio' | 'video';
  bitrate: number;
  packetLoss: number;
  rtt: number;
  jitter: number;
  timestamp: number;
}

export interface QualityLayer {
  spatialLayer: number;
  temporalLayer: number;
}
