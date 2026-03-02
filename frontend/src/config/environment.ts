/**
 * Simplified environment configuration for MIMO Standalone.
 * Only contains MediaMTX and Mediasoup URLs.
 */
export const config = {
  /** MediaMTX HLS streaming URL */
  mediamtxHlsUrl: process.env.REACT_APP_MEDIAMTX_HLS_URL || 'http://localhost:8888',

  /** MediaMTX WebRTC (WHEP) URL */
  mediamtxWebrtcUrl: process.env.REACT_APP_MEDIAMTX_WEBRTC_URL || 'http://localhost:8889',

  /** MediaMTX HTTP API URL */
  mediamtxApiUrl: process.env.REACT_APP_MEDIAMTX_API_URL || 'http://localhost:9997',

  /** Mediasoup signaling server URL */
  mediasoupUrl: process.env.REACT_APP_MEDIASOUP_URL || 'http://localhost:3001',
};
