import React, { useState } from 'react';
import WebRTCVideoPlayer from './WebRTCVideoPlayer';
import HLSVideoPlayer from './HLSVideoPlayer';
import ConnectionStatus from './ConnectionStatus';
import type { Stream, FeedStatus, FeedProtocol } from '../../types';

interface FeedGridProps {
  streams: Stream[];
  protocol: FeedProtocol;
}

const FeedGrid: React.FC<FeedGridProps> = ({ streams, protocol }) => {
  const [selectedStream, setSelectedStream] = useState<string | null>(null);

  if (streams.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 bg-gray-800 rounded-lg">
        <div className="text-center text-gray-400">
          <svg className="h-16 w-16 mx-auto mb-4 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
          </svg>
          <p className="text-lg font-medium">No active streams</p>
          <p className="text-sm mt-1">Push a stream via RTMP to see it here</p>
          <code className="block mt-3 text-xs bg-gray-900 px-3 py-2 rounded text-green-400">
            ffmpeg -re -f lavfi -i testsrc=size=1280x720:rate=30 -c:v libx264 -f flv rtmp://localhost:1935/test
          </code>
        </div>
      </div>
    );
  }

  const gridCols = streams.length === 1 ? 'grid-cols-1' : streams.length <= 4 ? 'grid-cols-2' : 'grid-cols-3';

  return (
    <div className={`grid ${gridCols} gap-4`}>
      {streams.map((stream, index) => {
        const feedStatus: FeedStatus = {
          id: `feed_${index}`,
          name: stream.name,
          isPlaying: true,
          isMuted: true,
        };

        return (
          <div
            key={stream.name}
            className={`relative rounded-lg overflow-hidden bg-gray-800 aspect-video cursor-pointer border-2 transition-colors ${
              selectedStream === stream.name ? 'border-blue-500' : 'border-transparent hover:border-gray-600'
            }`}
            onClick={() => setSelectedStream(stream.name === selectedStream ? null : stream.name)}
          >
            <ConnectionStatus streamName={stream.name} isActive={stream.is_active} />
            {protocol === 'webrtc' ? (
              <WebRTCVideoPlayer
                feedStatus={feedStatus}
                streams={[stream]}
                showControls={true}
                showQualitySelector={selectedStream === stream.name}
                className="w-full h-full"
              />
            ) : (
              <HLSVideoPlayer
                feedStatus={feedStatus}
                streams={[stream]}
                showControls={true}
                className="w-full h-full"
              />
            )}
          </div>
        );
      })}
    </div>
  );
};

export default FeedGrid;
