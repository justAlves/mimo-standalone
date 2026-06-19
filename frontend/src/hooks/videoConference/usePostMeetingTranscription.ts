import { useState, useRef, useCallback } from 'react';
import { config } from '../../config/environment';

export interface TranscriptionWord {
  text: string;
  start: number;
  end: number;
  confidence: number;
  speaker?: string;
}

export interface TranscriptionResult {
  status: 'completed';
  roomId: string;
  recordedAt: string;
  finalizedAt: string;
  participants: { participantId: string; displayName: string }[];
  transcript: {
    text: string;
    words: TranscriptionWord[];
    utterances?: { speaker: string; text: string; start: number; end: number }[];
  };
}

export type TranscriptionState =
  | { phase: 'idle' }
  | { phase: 'processing' }
  | { phase: 'completed'; result: TranscriptionResult }
  | { phase: 'error'; message: string };

export const usePostMeetingTranscription = (roomId: string) => {
  const [state, setState] = useState<TranscriptionState>({ phase: 'idle' });
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startPolling = useCallback(() => {
    setState({ phase: 'processing' });

    const poll = async () => {
      try {
        const res = await fetch(`${config.mediasoupUrl}/api/transcriptions/${roomId}`);
        if (!res.ok) return;

        const data = await res.json();
        if (data.status === 'completed') {
          if (intervalRef.current) clearInterval(intervalRef.current);
          setState({ phase: 'completed', result: data as TranscriptionResult });
        }
      } catch {
        // network error — keep polling
      }
    };

    poll();
    intervalRef.current = setInterval(poll, 8000);
  }, [roomId]);

  const stopPolling = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const downloadTranscript = useCallback((result: TranscriptionResult) => {
    const lines: string[] = [
      `Transcrição - Sala: ${result.roomId}`,
      `Gravado em: ${new Date(result.recordedAt).toLocaleString()}`,
      `Participantes: ${result.participants.map(p => p.displayName).join(', ')}`,
      '',
    ];

    if (result.transcript.utterances && result.transcript.utterances.length > 0) {
      for (const u of result.transcript.utterances) {
        const ts = formatMs(u.start);
        lines.push(`[${ts}] Speaker ${u.speaker}: ${u.text}`);
      }
    } else {
      lines.push(result.transcript.text);
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcricao-${result.roomId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  return { state, startPolling, stopPolling, downloadTranscript };
};

function formatMs(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${pad(h)}:${pad(m % 60)}:${pad(s % 60)}`;
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}
