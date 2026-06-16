import { useState, useRef, useCallback, useEffect } from 'react';
import { config } from '../../config/environment';

export interface TranscriptEntry {
  participantId: string;
  displayName: string;
  text: string;
  isFinal: boolean;
  timestamp: number;
}

interface UseTranscriptionProps {
  socket: any;
  roomId: string;
  participantId: string;
  displayName: string;
  localStream: MediaStream | null;
  enabled: boolean;
}

export const useTranscription = ({
  socket,
  roomId,
  participantId,
  displayName,
  localStream,
  enabled,
}: UseTranscriptionProps) => {
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [partials, setPartials] = useState<Map<string, string>>(new Map());
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [preferredLanguage, setPreferredLanguage] = useState('pt-BR');

  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);

  const stop = useCallback(() => {
    processorRef.current?.disconnect();
    processorRef.current = null;
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    audioContextRef.current?.close();
    audioContextRef.current = null;
    wsRef.current?.close();
    wsRef.current = null;
    setIsTranscribing(false);
  }, []);

  const start = useCallback(async () => {
    if (!localStream || !socket || isTranscribing) return;

    try {
      const proxyUrl = config.mediasoupUrl
        .replace(/^https/, 'wss')
        .replace(/^http/, 'ws');

      // Use native AudioContext sample rate to avoid resampling issues in Firefox
      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;
      const sampleRate = audioContext.sampleRate;

      const ws = new WebSocket(
        `${proxyUrl}/transcript/ws?sample_rate=${sampleRate}&speech_model=u3-rt-pro`
      );
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('[Transcription] WS connected, sampleRate:', sampleRate);
        socket.emit('set-language', { language: preferredLanguage });
        const source = audioContext.createMediaStreamSource(localStream);
        sourceRef.current = source;

        const processor = audioContext.createScriptProcessor(config.transcriptionBufferSize, 1, 1);
        processorRef.current = processor;

        // AssemblyAI requires chunks between 50ms–1000ms.
        // Accumulate samples until we have at least 50ms worth before sending.
        const minSamples = Math.ceil(sampleRate * 0.05);
        let accumulator: number[] = [];

        processor.onaudioprocess = (e) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const float32 = e.inputBuffer.getChannelData(0);
          for (let i = 0; i < float32.length; i++) {
            accumulator.push(float32[i]);
          }
          if (accumulator.length < minSamples) return;
          const int16 = new Int16Array(accumulator.length);
          for (let i = 0; i < accumulator.length; i++) {
            int16[i] = Math.max(-32768, Math.min(32767, accumulator[i] * 32768));
          }
          accumulator = [];
          ws.send(int16.buffer);
        };

        source.connect(processor);
        processor.connect(audioContext.destination);
        setIsTranscribing(true);
      };

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        const msg = JSON.parse(event.data);
        console.log('[Transcription] msg:', msg);

        if (msg.type !== 'Turn' || !msg.transcript) return;

        const isFinal = msg.end_of_turn === true;
        const entry: TranscriptEntry = {
          participantId,
          displayName,
          text: msg.transcript,
          isFinal,
          timestamp: Date.now(),
        };

        if (isFinal) {
          setPartials(prev => {
            const next = new Map(prev);
            next.delete(participantId);
            return next;
          });
        } else {
          setPartials(prev => new Map(prev).set(participantId, msg.transcript));
        }

        socket.emit('transcript', { roomId, ...entry });
      };

      ws.onerror = (e) => { console.error('[Transcription] WS error:', e); stop(); };
      ws.onclose = () => {
        // Only close AudioContext if stop() hasn't already done it
        if (audioContextRef.current) {
          audioContextRef.current.close();
          audioContextRef.current = null;
        }
        setIsTranscribing(false);
      };
    } catch (error) {
      console.error('Error starting transcription:', error);
    }
  }, [localStream, socket, roomId, participantId, displayName, isTranscribing, stop, preferredLanguage]);

  // Recebe transcrições dos outros participantes
  useEffect(() => {
    if (!socket) return;

    const handleTranscript = (entry: TranscriptEntry) => {
      if (entry.isFinal) {
        setTranscripts(prev => [...prev.slice(-20), entry]);
        setPartials(prev => {
          const next = new Map(prev);
          next.delete(entry.participantId);
          return next;
        });
      } else {
        setPartials(prev => new Map(prev).set(entry.participantId, entry.text));
      }
    };

    socket.on('transcript', handleTranscript);
    return () => socket.off('transcript', handleTranscript);
  }, [socket, participantId]);

  useEffect(() => {
    if (!socket || !isTranscribing) return;
    socket.emit('set-language', { language: preferredLanguage });
  }, [preferredLanguage, socket, isTranscribing]);

  useEffect(() => {
    if (enabled && localStream && !isTranscribing) {
      start();
    } else if (!enabled && isTranscribing) {
      stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, localStream]);

  useEffect(() => () => stop(), [stop]);

  return { transcripts, partials, isTranscribing, preferredLanguage, setPreferredLanguage, start, stop };
};
