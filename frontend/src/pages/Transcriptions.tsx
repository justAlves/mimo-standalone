import React, { useEffect, useState, useCallback } from 'react';
import { config } from '../config/environment';

interface TranscriptionSummary {
  roomId: string;
  recordedAt: string;
  finalizedAt: string;
  participants: { participantId: string; displayName: string }[];
  durationSeconds: number | null;
  textPreview: string;
}

interface Utterance {
  speaker: string;
  text: string;
  start: number;
  end: number;
}

interface TranscriptionDetail extends TranscriptionSummary {
  transcript: {
    text: string;
    utterances?: Utterance[];
    audio_duration?: number;
  };
}

function formatDuration(seconds: number | null) {
  if (!seconds) return '—';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}m ${s}s`;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('pt-BR');
}

function formatMs(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const SPEAKER_COLORS = [
  'text-blue-400',
  'text-green-400',
  'text-yellow-400',
  'text-purple-400',
  'text-pink-400',
  'text-orange-400',
];

const Transcriptions: React.FC = () => {
  const [list, setList] = useState<TranscriptionSummary[]>([]);
  const [selected, setSelected] = useState<TranscriptionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    fetch(`${config.mediasoupUrl}/api/transcriptions`)
      .then(r => r.json())
      .then(data => { setList(data); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  const openDetail = useCallback(async (roomId: string) => {
    setDetailLoading(true);
    try {
      const res = await fetch(`${config.mediasoupUrl}/api/transcriptions/${roomId}`);
      const data = await res.json();
      if (data.status === 'completed') setSelected(data as TranscriptionDetail);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const download = useCallback((detail: TranscriptionDetail) => {
    const lines: string[] = [
      `Transcrição — Sala: ${detail.roomId}`,
      `Data: ${formatDate(detail.recordedAt)}`,
      `Participantes: ${detail.participants.map(p => p.displayName).join(', ')}`,
      '',
    ];

    if (detail.transcript.utterances?.length) {
      for (const u of detail.transcript.utterances) {
        lines.push(`[${formatMs(u.start)}] ${u.speaker}: ${u.text}`);
      }
    } else {
      lines.push(detail.transcript.text);
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcricao-${detail.roomId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const speakerColor = (speaker: string) => {
    const index = parseInt(speaker.replace(/\D/g, '') || '0', 10) % SPEAKER_COLORS.length;
    return SPEAKER_COLORS[index];
  };

  return (
    <div className="min-h-screen bg-gray-900 text-white px-6 py-8">
      <h1 className="text-2xl font-bold mb-6">Transcrições</h1>

      {selected ? (
        <div>
          <button
            onClick={() => setSelected(null)}
            className="mb-4 text-sm text-gray-400 hover:text-white flex items-center gap-1"
          >
            ← Voltar
          </button>

          <div className="bg-gray-800 rounded-xl p-6 mb-4">
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-lg font-semibold">Sala: {selected.roomId}</p>
                <p className="text-sm text-gray-400">{formatDate(selected.recordedAt)}</p>
                <p className="text-sm text-gray-400 mt-1">
                  Participantes: {selected.participants.map(p => p.displayName).join(', ')}
                </p>
                {selected.durationSeconds && (
                  <p className="text-sm text-gray-400">Duração: {formatDuration(selected.durationSeconds)}</p>
                )}
              </div>
              <button
                onClick={() => download(selected)}
                className="px-4 py-2 bg-blue-600 rounded-lg text-sm hover:bg-blue-500"
              >
                Baixar .txt
              </button>
            </div>
          </div>

          <div className="bg-gray-800 rounded-xl p-6 space-y-4 max-h-[60vh] overflow-y-auto">
            {selected.transcript.utterances?.length ? (
              selected.transcript.utterances.map((u, i) => (
                <div key={i} className="flex gap-3">
                  <span className="text-xs text-gray-500 mt-1 w-12 shrink-0">{formatMs(u.start)}</span>
                  <div>
                    <span className={`text-xs font-semibold ${speakerColor(u.speaker)} mr-2`}>
                      {u.speaker}
                    </span>
                    <span className="text-gray-100">{u.text}</span>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-gray-300 leading-relaxed whitespace-pre-wrap">
                {selected.transcript.text || 'Sem conteúdo de transcrição.'}
              </p>
            )}
          </div>
        </div>
      ) : (
        <>
          {loading && (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-blue-500" />
            </div>
          )}

          {!loading && list.length === 0 && (
            <p className="text-gray-400 text-center py-12">Nenhuma transcrição disponível ainda.</p>
          )}

          {detailLoading && (
            <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
              <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-blue-500" />
            </div>
          )}

          <div className="space-y-3">
            {list.map(item => (
              <button
                key={item.roomId}
                onClick={() => openDetail(item.roomId)}
                className="w-full text-left bg-gray-800 hover:bg-gray-750 border border-gray-700 hover:border-gray-500 rounded-xl p-5 transition-colors"
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-1">
                      <span className="font-semibold text-white">Sala: {item.roomId}</span>
                      <span className="text-xs text-gray-500">{formatDuration(item.durationSeconds)}</span>
                    </div>
                    <p className="text-xs text-gray-400 mb-2">
                      {formatDate(item.recordedAt)} · {item.participants.map(p => p.displayName).join(', ')}
                    </p>
                    {item.textPreview && (
                      <p className="text-sm text-gray-400 truncate">{item.textPreview}…</p>
                    )}
                  </div>
                  <span className="text-gray-500 ml-4">→</span>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default Transcriptions;
