import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import MediasoupClientService, { StreamInfo, ParticipantInfo, ConnectionQuality } from '../../services/mediasoupClient';
import { config } from '../../config/environment';

interface UseMediasoupProps {
  displayName: string;
  roomId: string;
}

export const useMediasoup = ({ displayName, roomId }: UseMediasoupProps) => {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Map<string, MediaStream>>(new Map());
  const [isConnected, setIsConnected] = useState(false);
  const [participants, setParticipants] = useState<ParticipantInfo[]>([]);
  const [connectionQualities, setConnectionQualities] = useState<Map<string, ConnectionQuality>>(new Map());
  const [isJoined, setIsJoined] = useState(false);

  const playingVideos = useRef<Set<string>>(new Set());
  const consumingProducers = useRef(new Set<string>());
  const mediasoupRef = useRef<MediasoupClientService | null>(null);

  // Create mediasoup client once
  const mediasoup = useMemo(() => {
    if (!displayName) return null;
    const client = new MediasoupClientService(displayName);
    mediasoupRef.current = client;
    return client;
  }, [displayName]);

  // Safe consume with lock to prevent race conditions
  const safeConsume = useCallback(async (producerId: string) => {
    if (!mediasoup) return;
    if (consumingProducers.current.has(producerId)) return;

    try {
      consumingProducers.current.add(producerId);
      await mediasoup.consume(producerId);
    } catch (error) {
      console.error('Error consuming producer:', error);
    } finally {
      consumingProducers.current.delete(producerId);
    }
  }, [mediasoup]);

  // Setup event handlers
  useEffect(() => {
    if (!mediasoup) return;

    mediasoup.setOnParticipantJoined(async (participantId: string) => {
      console.log('Participant joined:', participantId);
      try {
        const participants = await mediasoup.getRoomParticipants();
        setParticipants(participants);
        const newParticipant = participants.find(p => p.id === participantId);
        if (newParticipant && newParticipant.producers.length > 0) {
          for (const producer of newParticipant.producers) {
            await safeConsume(producer.id);
          }
        }
      } catch (error) {
        console.error('Error handling participant join:', error);
      }
    });

    mediasoup.setOnNewProducer(async (data: any) => {
      console.log('New producer detected:', data);
      // Internal handler in mediasoupClient will auto-consume
    });

    mediasoup.setOnParticipantLeft(async (participantId: string) => {
      console.log('Participant left:', participantId);
      setRemoteStreams(prev => {
        const next = new Map(prev);
        next.delete(participantId);
        return next;
      });
      try {
        const participants = await mediasoup.getRoomParticipants();
        setParticipants(participants);
      } catch (error) {
        console.error('Error handling participant leave:', error);
      }
    });

    mediasoup.setOnStreamReceived((streamInfo: StreamInfo) => {
      console.log('Stream received:', streamInfo.participantId, streamInfo.kind);
      if (!streamInfo.participantId || !streamInfo.stream || streamInfo.stream.getTracks().length === 0) return;
      streamInfo.stream.getTracks().forEach(track => { track.enabled = true; });
      setRemoteStreams(prev => new Map(prev).set(streamInfo.participantId, streamInfo.stream));
    });

    mediasoup.setOnScreenShareStarted((pid: string) => console.log('Screen share started:', pid));
    mediasoup.setOnScreenShareStopped((pid: string) => console.log('Screen share stopped:', pid));

    mediasoup.setOnStatsUpdate((stats: ConnectionQuality) => {
      setConnectionQualities(prev => new Map(prev).set(stats.participantId, stats));
    });

    mediasoup.setOnMeetingEnded(() => {
      setIsConnected(false);
      setIsJoined(false);
      setLocalStream(null);
      setRemoteStreams(new Map());
      setParticipants([]);
    });

    return () => {
      if (mediasoup) {
        mediasoup.setOnParticipantJoined(() => {});
        mediasoup.setOnNewProducer(() => {});
        mediasoup.setOnParticipantLeft(() => {});
        mediasoup.setOnStreamReceived(() => {});
        mediasoup.setOnScreenShareStarted(() => {});
        mediasoup.setOnScreenShareStopped(() => {});
        mediasoup.setOnStatsUpdate(() => {});
        mediasoup.setOnMeetingEnded(() => {});
        mediasoup.disableStatsCollection();
      }
    };
  }, [mediasoup, safeConsume]);

  const playRemoteVideo = useCallback(async (videoElement: HTMLVideoElement, participantId: string): Promise<void> => {
    if (playingVideos.current.has(participantId)) return;
    playingVideos.current.add(participantId);
    try {
      await videoElement.play();
    } catch (e: any) {
      if (e.name !== 'AbortError') {
        console.warn('Remote video play failed:', e.message);
      }
    } finally {
      setTimeout(() => { playingVideos.current.delete(participantId); }, 200);
    }
  }, []);

  const joinConference = useCallback(async () => {
    if (!mediasoup || !roomId || !displayName) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true },
      });

      setLocalStream(stream);

      await mediasoup.connect(config.mediasoupUrl);
      console.log('Connected to mediasoup server');

      const roomParticipants = await mediasoup.joinRoom(roomId);
      console.log('Joined room, participants:', roomParticipants);

      const currentId = mediasoup.getParticipantId();
      if (!roomParticipants.some(p => p.id === currentId)) {
        roomParticipants.push({
          id: currentId,
          displayName,
          joinedAt: new Date().toISOString(),
          producers: [],
          consumers: 0,
        });
      }
      setParticipants(roomParticipants);

      stream.getTracks().forEach(track => { track.enabled = true; });
      await mediasoup.publishMedia(stream, true);
      console.log('Published local media');

      // Consume existing participants
      for (const participant of roomParticipants) {
        if (participant.id !== currentId) {
          for (const producer of participant.producers) {
            await safeConsume(producer.id);
          }
        }
      }

      mediasoup.enableStatsCollection(2000);
      setIsConnected(true);
      setIsJoined(true);

      // Refresh after short delay to catch late producers
      setTimeout(async () => {
        try {
          const updated = await mediasoup.getRoomParticipants();
          setParticipants(updated);
          const withProducers = updated.filter(p => p.id !== currentId && p.producers.length > 0);
          if (withProducers.length > 0 && remoteStreams.size === 0) {
            setTimeout(() => { mediasoup.refreshParticipantStreams(); }, 2000);
          }
        } catch (e) {
          console.error('Error refreshing participants:', e);
        }
      }, 1000);

    } catch (error) {
      console.error('Error joining conference:', error);
      setIsConnected(false);
      setIsJoined(false);
      throw error;
    }
  }, [mediasoup, roomId, displayName, safeConsume, remoteStreams.size]);

  const hangUp = useCallback(async () => {
    if (!mediasoup) return;

    try {
      await mediasoup.leaveRoom();
      mediasoup.disconnect();
    } catch (error) {
      console.error('Error leaving room:', error);
    }

    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      setLocalStream(null);
    }

    setRemoteStreams(new Map());
    setParticipants([]);
    setIsConnected(false);
    setIsJoined(false);
  }, [mediasoup, localStream]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (mediasoupRef.current) {
        try {
          mediasoupRef.current.leaveRoom();
          mediasoupRef.current.disconnect();
        } catch (e) {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  return {
    mediasoup,
    localStream,
    remoteStreams,
    isConnected,
    isJoined,
    participants,
    connectionQualities,
    playRemoteVideo,
    joinConference,
    hangUp,
  };
};
