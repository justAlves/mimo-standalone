import React, { useEffect, useRef } from 'react';
import type { TranscriptEntry } from '../../hooks/videoConference/useTranscription';

interface CaptionOverlayProps {
  transcripts: TranscriptEntry[];
  partials: Map<string, string>;
  participants: Array<{ id: string; displayName?: string }>;
  preferredLanguage: string;
  onLanguageChange: (lang: string) => void;
}

function initials(name: string) {
  return name
    .split(' ')
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function formatTime(ts: number) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const CaptionOverlay: React.FC<CaptionOverlayProps> = ({
  transcripts,
  partials,
  participants,
  preferredLanguage,
  onLanguageChange,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  const getDisplayName = (pid: string) =>
    participants.find(p => p.id === pid)?.displayName || pid;

  const handleDownload = () => {
    if (transcripts.length === 0) return;
    const content = transcripts
      .map(e => `[${formatTime(e.timestamp)}] ${e.displayName}: ${e.text}`)
      .join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcricao-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcripts, partials]);

  return (
    <div className="flex flex-col h-full bg-gray-900 border-l border-gray-700">
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-700 flex-shrink-0 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-200 flex-shrink-0">Live Captions</h3>
        <div className="flex items-center gap-2">
          <select
            value={preferredLanguage}
            onChange={e => onLanguageChange(e.target.value)}
            className="text-xs bg-gray-800 text-gray-300 border border-gray-600 rounded px-1 py-0.5 cursor-pointer"
          >
            <option value="pt-BR">PT-BR</option>
            <option value="en-US">EN-US</option>
            <option value="es">ES</option>
          </select>
          <button
            onClick={handleDownload}
            disabled={transcripts.length === 0}
            title="Baixar transcrição"
            className="p-1 rounded text-gray-400 hover:text-white hover:bg-gray-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
          </button>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-3 min-h-0">
        {transcripts.length === 0 && partials.size === 0 && (
          <p className="text-xs text-gray-500 text-center mt-4">
            Captions will appear here as people speak…
          </p>
        )}

        {transcripts.map((entry) => (
          <div key={`${entry.participantId}-${entry.timestamp}`} className="flex items-start gap-2">
            <div className="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center flex-shrink-0 text-xs font-bold text-white">
              {initials(entry.displayName)}
            </div>
            <div className="flex-1 min-w-0">
              <span className="text-xs font-semibold text-blue-400">{entry.displayName}</span>
              <p className="text-sm text-gray-100 leading-snug mt-0.5 break-words">{entry.text}</p>
            </div>
          </div>
        ))}

        {Array.from(partials.entries()).map(([pid, text]) => (
          <div key={pid} className="flex items-start gap-2 opacity-60">
            <div className="w-7 h-7 rounded-full bg-gray-600 flex items-center justify-center flex-shrink-0 text-xs font-bold text-white">
              {initials(getDisplayName(pid))}
            </div>
            <div className="flex-1 min-w-0">
              <span className="text-xs font-semibold text-gray-400">{getDisplayName(pid)}</span>
              <p className="text-sm text-gray-300 leading-snug mt-0.5 italic break-words">{text}</p>
            </div>
          </div>
        ))}

      </div>
    </div>
  );
};
