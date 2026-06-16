const VALID_BUFFER_SIZES = [256, 512, 1024, 2048, 4096, 8192, 16384] as const;
type BufferSize = typeof VALID_BUFFER_SIZES[number];

function parseBufferSize(raw: string | undefined): BufferSize {
  const n = parseInt(raw ?? '', 10);
  return (VALID_BUFFER_SIZES as readonly number[]).includes(n)
    ? (n as BufferSize)
    : 4096;
}

export const config = {
  mediamtxHlsUrl: process.env.REACT_APP_MEDIAMTX_HLS_URL || 'http://localhost:8888',
  mediamtxWebrtcUrl: process.env.REACT_APP_MEDIAMTX_WEBRTC_URL || 'http://localhost:8889',
  mediamtxApiUrl: process.env.REACT_APP_MEDIAMTX_API_URL || 'http://localhost:9997',
  mediasoupUrl: process.env.REACT_APP_MEDIASOUP_URL || 'http://localhost:3001',

  /**
   * ScriptProcessorNode buffer size for transcription audio chunks.
   * Valid: 256 | 512 | 1024 | 2048 | 4096 | 8192 | 16384
   * Smaller = lower latency, more WS sends, higher cost.
   * Larger = higher latency, fewer WS sends, lower cost.
   * Default: 4096
   */
  transcriptionBufferSize: parseBufferSize(process.env.REACT_APP_TRANSCRIPTION_BUFFER_SIZE),
};
