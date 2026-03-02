/**
 * WHEP (WebRTC-HTTP Egress Protocol) Client for MediaMTX
 *
 * This client implements the WHEP protocol for consuming WebRTC streams from MediaMTX.
 * WHEP simplifies WebRTC by using HTTP for signaling instead of WebSockets.
 *
 * Protocol Flow:
 * 1. OPTIONS request to get ICE servers
 * 2. POST request with SDP offer → receive SDP answer + session URL
 * 3. PATCH requests to send ICE candidates (trickle ICE)
 * 4. DELETE request to cleanup session
 *
 * Based on: https://github.com/bluenviron/mediamtx/blob/main/internal/servers/webrtc/reader.js
 */

export interface WHEPClientConfig {
  url: string;
  onTrack?: (event: RTCTrackEvent) => void;
  onError?: (error: string) => void;
  onConnectionStateChange?: (state: RTCPeerConnectionState) => void;
  onStats?: (stats: WHEPStats) => void;
  retryPause?: number; // milliseconds
  maxRetries?: number;
}

export interface WHEPStats {
  bitrate: number; // bits per second
  packetLoss: number; // percentage
  roundTripTime: number; // milliseconds
  framesPerSecond: number;
  resolution: { width: number; height: number };
  bytesReceived: number;
}

type ConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'closed';

export class WHEPClient {
  private config: Required<WHEPClientConfig>;
  private pc: RTCPeerConnection | null = null;
  private sessionUrl: string | null = null;
  private queuedCandidates: RTCIceCandidate[] = [];
  private restartTimeout: number | null = null;
  private state: ConnectionState = 'idle';
  private statsInterval: number | null = null;
  private retryCount: number = 0;

  constructor(config: WHEPClientConfig) {
    this.config = {
      ...config,
      retryPause: config.retryPause ?? 2000,
      maxRetries: config.maxRetries ?? 3,
      onTrack: config.onTrack ?? (() => {}),
      onError: config.onError ?? (() => {}),
      onConnectionStateChange: config.onConnectionStateChange ?? (() => {}),
      onStats: config.onStats ?? (() => {}),
    };
  }

  /**
   * Start the WebRTC connection
   */
  async connect(): Promise<void> {
    if (this.state !== 'idle' && this.state !== 'failed') {
      console.warn('WHEPClient: Already connected or connecting');
      return;
    }

    this.state = 'connecting';
    this.retryCount = 0;

    try {
      await this.start();
    } catch (error) {
      this.handleError(`Connection failed: ${error}`);
    }
  }

  /**
   * Close the WebRTC connection and cleanup resources
   */
  close(): void {
    this.state = 'closed';
    this.cleanup();
  }

  /**
   * Get current connection state
   */
  getState(): ConnectionState {
    return this.state;
  }

  /**
   * Main connection logic
   */
  private async start(): Promise<void> {
    // Get ICE servers from MediaMTX
    const iceServers = await this.getIceServers();

    // Setup peer connection
    this.setupPeerConnection(iceServers);

    // Verify peer connection was created successfully
    if (!this.pc) {
      throw new Error('Peer connection was not created in setupPeerConnection');
    }

    // Add transceivers for receiving media
    this.pc.addTransceiver('video', { direction: 'recvonly' });
    this.pc.addTransceiver('audio', { direction: 'recvonly' });

    // Create and send offer
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);

    // Verify peer connection is still valid before sending offer
    if (!this.pc) {
      throw new Error('Peer connection was unexpectedly destroyed before sending offer');
    }

    // Send offer to MediaMTX and get answer
    await this.sendOffer(offer);
  }

  /**
   * Get ICE servers from MediaMTX via OPTIONS request
   */
  private async getIceServers(): Promise<RTCIceServer[]> {
    try {
      const response = await fetch(this.config.url, {
        method: 'OPTIONS',
      });

      const iceServers: RTCIceServer[] = [];

      // Parse Link header for ICE servers
      const links = response.headers.get('Link');
      if (links) {
        const linkParts = links.split(', ');
        for (const link of linkParts) {
          const matches = link.match(/<(.+?)>; rel="ice-server"/);
          if (matches) {
            const iceUrl = matches[1];
            const username = new URL(iceUrl).searchParams.get('username');
            const credential = new URL(iceUrl).searchParams.get('credential');

            iceServers.push({
              urls: [iceUrl],
              ...(username && { username }),
              ...(credential && { credential }),
            });
          }
        }
      }

      console.log('WHEPClient: ICE servers:', iceServers);
      return iceServers;
    } catch (error) {
      console.warn('WHEPClient: Failed to get ICE servers, using defaults:', error);
      // Return default STUN servers if MediaMTX doesn't provide any
      return [{ urls: ['stun:stun.l.google.com:19302'] }];
    }
  }

  /**
   * Setup RTCPeerConnection with event handlers
   */
  private setupPeerConnection(iceServers: RTCIceServer[]): void {
    try {
      this.pc = new RTCPeerConnection({
        iceServers,
        iceTransportPolicy: 'all',
      });
    } catch (error) {
      console.error('WHEPClient: Failed to create RTCPeerConnection:', error);
      throw new Error(`Failed to create peer connection: ${error}`);
    }

    // ICE candidate handler
    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.onLocalCandidate(event.candidate);
      }
    };

    // Connection state change handler
    this.pc.onconnectionstatechange = () => {
      if (!this.pc) return;

      console.log('WHEPClient: Connection state:', this.pc.connectionState);
      this.config.onConnectionStateChange(this.pc.connectionState);

      switch (this.pc.connectionState) {
        case 'connected':
          this.state = 'connected';
          this.retryCount = 0;
          this.startStatsCollection();
          break;

        case 'failed':
        case 'closed':
          this.handleError(`Connection ${this.pc.connectionState}`);
          break;
      }
    };

    // Track handler - when we receive media
    this.pc.ontrack = (event) => {
      console.log('WHEPClient: Received track:', event.track.kind);
      this.config.onTrack(event);
    };

    // ICE connection state handler
    this.pc.oniceconnectionstatechange = () => {
      if (!this.pc) return;
      console.log('WHEPClient: ICE connection state:', this.pc.iceConnectionState);
    };

    // ICE gathering state handler
    this.pc.onicegatheringstatechange = () => {
      if (!this.pc) return;
      console.log('WHEPClient: ICE gathering state:', this.pc.iceGatheringState);
    };
  }

  /**
   * Send SDP offer to MediaMTX and receive answer
   */
  private async sendOffer(offer: RTCSessionDescriptionInit): Promise<void> {
    if (!offer.sdp) {
      throw new Error('No SDP in offer');
    }

    const response = await fetch(this.config.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/sdp',
      },
      body: offer.sdp,
    });

    if (response.status !== 201) {
      throw new Error(`WHEP offer failed: ${response.status} ${response.statusText}`);
    }

    // Get session URL from Location header
    this.sessionUrl = response.headers.get('Location');
    if (!this.sessionUrl) {
      throw new Error('No session URL in response');
    }

    // Make session URL absolute if it's relative
    if (!this.sessionUrl.startsWith('http')) {
      const baseUrl = new URL(this.config.url);
      this.sessionUrl = new URL(this.sessionUrl, baseUrl.origin).toString();
    }

    console.log('WHEPClient: Session URL:', this.sessionUrl);

    // Get SDP answer from response body
    const answerSdp = await response.text();
    const answer: RTCSessionDescriptionInit = {
      type: 'answer',
      sdp: answerSdp,
    };

    if (!this.pc) {
      throw new Error('Peer connection not initialized');
    }

    await this.pc.setRemoteDescription(answer);

    // Send any queued ICE candidates
    if (this.queuedCandidates.length > 0) {
      await this.sendLocalCandidates(this.queuedCandidates);
      this.queuedCandidates = [];
    }
  }

  /**
   * Handle local ICE candidate generation
   */
  private onLocalCandidate(candidate: RTCIceCandidate): void {
    if (this.sessionUrl) {
      // Send immediately if session is established
      this.sendLocalCandidates([candidate]).catch((error) => {
        console.error('WHEPClient: Failed to send ICE candidate:', error);
      });
    } else {
      // Queue for later if session not established yet
      this.queuedCandidates.push(candidate);
    }
  }

  /**
   * Send ICE candidates to MediaMTX via trickle ICE
   */
  private async sendLocalCandidates(candidates: RTCIceCandidate[]): Promise<void> {
    if (!this.sessionUrl || candidates.length === 0) {
      return;
    }

    // Generate SDP fragment with ICE candidates
    const sdpFragment = this.generateSdpFragment(candidates);

    try {
      const response = await fetch(this.sessionUrl, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/trickle-ice-sdpfrag',
        },
        body: sdpFragment,
      });

      if (!response.ok) {
        console.warn('WHEPClient: Failed to send ICE candidates:', response.status);
      }
    } catch (error) {
      console.error('WHEPClient: Error sending ICE candidates:', error);
    }
  }

  /**
   * Generate SDP fragment for trickle ICE
   */
  private generateSdpFragment(candidates: RTCIceCandidate[]): string {
    let sdp = '';

    // Generate SDP fragment with all candidates
    // Note: MediaMTX WHEP implementation accepts a simplified SDP fragment
    for (const candidate of candidates) {
      sdp += `a=${candidate.candidate}\r\n`;
    }

    return sdp;
  }

  /**
   * Start collecting WebRTC statistics
   */
  private startStatsCollection(): void {
    if (this.statsInterval !== null) {
      clearInterval(this.statsInterval);
    }

    this.statsInterval = window.setInterval(async () => {
      if (!this.pc || this.pc.connectionState !== 'connected') {
        return;
      }

      try {
        const stats = await this.getStats();
        this.config.onStats(stats);
      } catch (error) {
        console.error('WHEPClient: Error collecting stats:', error);
      }
    }, 1000); // Collect stats every second
  }

  /**
   * Get WebRTC statistics
   */
  async getStats(): Promise<WHEPStats> {
    if (!this.pc) {
      throw new Error('No peer connection');
    }

    const stats = await this.pc.getStats();
    const result: WHEPStats = {
      bitrate: 0,
      packetLoss: 0,
      roundTripTime: 0,
      framesPerSecond: 0,
      resolution: { width: 0, height: 0 },
      bytesReceived: 0,
    };

    let lastBytesReceived = 0;
    let lastTimestamp = 0;

    stats.forEach((report) => {
      if (report.type === 'inbound-rtp' && report.kind === 'video') {
        // Calculate bitrate
        if (lastTimestamp > 0) {
          const timeDiff = report.timestamp - lastTimestamp;
          const bytesDiff = report.bytesReceived - lastBytesReceived;
          result.bitrate = (bytesDiff * 8) / (timeDiff / 1000); // bits per second
        }
        lastBytesReceived = report.bytesReceived;
        lastTimestamp = report.timestamp;

        result.bytesReceived = report.bytesReceived;
        result.framesPerSecond = report.framesPerSecond || 0;
        result.packetLoss = report.packetsLost
          ? (report.packetsLost / (report.packetsReceived + report.packetsLost)) * 100
          : 0;
      }

      if (report.type === 'track' && report.kind === 'video') {
        result.resolution = {
          width: report.frameWidth || 0,
          height: report.frameHeight || 0,
        };
      }

      if (report.type === 'candidate-pair' && report.state === 'succeeded') {
        result.roundTripTime = report.currentRoundTripTime
          ? report.currentRoundTripTime * 1000
          : 0;
      }
    });

    return result;
  }

  /**
   * Handle errors and attempt reconnection
   */
  private handleError(error: string): void {
    console.error('WHEPClient:', error);
    this.config.onError(error);

    // Attempt reconnection if not exceeded max retries
    if (this.retryCount < this.config.maxRetries && this.state !== 'closed') {
      this.retryCount++;
      this.state = 'reconnecting';

      console.log(
        `WHEPClient: Attempting reconnection ${this.retryCount}/${this.config.maxRetries}`
      );

      this.restartTimeout = window.setTimeout(() => {
        this.cleanup(false); // Cleanup but don't reset retry count
        this.start().catch((err) => {
          this.handleError(`Reconnection failed: ${err}`);
        });
      }, this.config.retryPause);
    } else {
      this.state = 'failed';
      this.cleanup();
    }
  }

  /**
   * Cleanup resources
   */
  private cleanup(resetRetry: boolean = true): void {
    // Stop stats collection
    if (this.statsInterval !== null) {
      clearInterval(this.statsInterval);
      this.statsInterval = null;
    }

    // Clear restart timeout
    if (this.restartTimeout !== null) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }

    // Close peer connection and remove event handlers
    if (this.pc) {
      // Remove event handlers to prevent memory leaks
      this.pc.onicecandidate = null;
      this.pc.onconnectionstatechange = null;
      this.pc.ontrack = null;
      this.pc.oniceconnectionstatechange = null;
      this.pc.onicegatheringstatechange = null;

      // Close the connection
      this.pc.close();
      this.pc = null;
    }

    // Delete session on server (best effort, don't wait)
    if (this.sessionUrl && this.state === 'closed') {
      fetch(this.sessionUrl, { method: 'DELETE' }).catch(() => {
        // Ignore errors
      });
    }

    // Reset state
    this.sessionUrl = null;
    this.queuedCandidates = [];

    if (resetRetry) {
      this.retryCount = 0;
    }
  }
}
