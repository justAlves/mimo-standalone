/**
 * Simplified environment configuration for MIMO Standalone.
 * Only contains MediaMTX and Mediasoup URLs.
 */
export const config = {
  /** API base URL for auth/session/preferences */
  apiBaseUrl: process.env.REACT_APP_API_BASE_URL || process.env.REACT_APP_MEDIASOUP_URL || 'http://localhost:3001',

  /** Better Auth base URL, defaults to the same backend */
  authBaseUrl: process.env.REACT_APP_AUTH_BASE_URL || process.env.REACT_APP_API_BASE_URL || process.env.REACT_APP_MEDIASOUP_URL || 'http://localhost:3001',

  /** MediaMTX HLS streaming URL */
  mediamtxHlsUrl: process.env.REACT_APP_MEDIAMTX_HLS_URL || 'http://localhost:8888',

  /** MediaMTX WebRTC (WHEP) URL */
  mediamtxWebrtcUrl: process.env.REACT_APP_MEDIAMTX_WEBRTC_URL || 'http://localhost:8889',

  /** MediaMTX HTTP API URL */
  mediamtxApiUrl: process.env.REACT_APP_MEDIAMTX_API_URL || 'http://localhost:9997',

  /** Mediasoup signaling server URL */
  mediasoupUrl: process.env.REACT_APP_MEDIASOUP_URL || 'http://localhost:3001',
};
