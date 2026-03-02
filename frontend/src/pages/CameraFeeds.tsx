import React, { useState, useEffect, useCallback } from 'react';
import FeedGrid from '../components/feed/FeedGrid';
import { config } from '../config/environment';
import type { Stream, FeedProtocol } from '../types';

interface MediaMTXPath {
  name: string;
  ready: boolean;
  readyTime?: string;
  tracks?: string[];
  readers?: number;
}

const CameraFeeds: React.FC = () => {
  const [streams, setStreams] = useState<Stream[]>([]);
  const [protocol, setProtocol] = useState<FeedProtocol>('webrtc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStreams = useCallback(async () => {
    try {
      const response = await fetch(`${config.mediamtxApiUrl}/v3/paths/list`);
      if (!response.ok) {
        throw new Error(`MediaMTX API error: ${response.status}`);
      }
      const data = await response.json();
      const items: MediaMTXPath[] = data.items || [];

      const activeStreams: Stream[] = items
        .filter((item) => item.ready)
        .map((item) => ({
          id: item.name,
          name: item.name,
          hls_url: `${config.mediamtxHlsUrl}/${item.name}`,
          webrtc_url: `${config.mediamtxWebrtcUrl}/${item.name}`,
          is_active: true,
          source_type: 'PUBLISHER',
          readers: item.readers || 0,
        }));

      setStreams(activeStreams);
      setError(null);
    } catch (err) {
      console.error('Failed to fetch streams:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch streams');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStreams();
    const interval = setInterval(fetchStreams, 5000);
    return () => clearInterval(interval);
  }, [fetchStreams]);

  return (
    <div className="p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Camera Feeds</h1>
          <p className="text-gray-400 text-sm mt-1">
            Live streams from MediaMTX ({streams.length} active)
          </p>
        </div>

        <div className="flex items-center space-x-3">
          {/* Protocol Toggle */}
          <div className="flex bg-gray-800 rounded-lg p-1">
            <button
              onClick={() => setProtocol('webrtc')}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                protocol === 'webrtc'
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              WebRTC
            </button>
            <button
              onClick={() => setProtocol('hls')}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                protocol === 'hls'
                  ? 'bg-blue-600 text-white'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              HLS
            </button>
          </div>

          {/* Refresh Button */}
          <button
            onClick={fetchStreams}
            className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg text-sm transition-colors"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="mb-4 p-3 bg-red-900/50 border border-red-700 rounded-lg text-red-300 text-sm">
          {error}
          <span className="ml-2 text-red-400">— Make sure MediaMTX is running on {config.mediamtxApiUrl}</span>
        </div>
      )}

      {/* Loading */}
      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
        </div>
      ) : (
        <FeedGrid streams={streams} protocol={protocol} />
      )}
    </div>
  );
};

export default CameraFeeds;
