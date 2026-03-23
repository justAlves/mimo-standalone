import { Device } from 'mediasoup-client';
import { io, Socket } from 'socket.io-client';

export interface ParticipantInfo {
  id: string;
  userId?: string;
  displayName?: string;
  joinedAt: string;
  producers: { id: string, kind: string }[];
  consumers: number;
}

export interface MediasoupStats {
  id: string;
  createdAt: string;
  participants: number;
  producers: number;
  consumers: number;
  transports: number;
}

export interface StreamInfo {
  participantId: string;
  kind: 'audio' | 'video';
  track: MediaStreamTrack;
  stream: MediaStream;
}

export interface QualityLayer {
  spatialLayer: number;
  temporalLayer: number;
}

export interface MediaStats {
  participantId: string;
  kind: 'audio' | 'video';
  bitrate: number;
  packetLoss: number;
  rtt: number;
  jitter: number;
  timestamp: number;
}

export interface ConnectionQuality {
  participantId: string;
  overall: 'excellent' | 'good' | 'fair' | 'poor';
  video: MediaStats | null;
  audio: MediaStats | null;
  timestamp: number;
}

class MediasoupClientService {
  private socket: Socket | null = null;
  private device: Device | null = null;
  private sendTransport: any = null;
  private recvTransport: any = null;
  private producers: Map<string, any> = new Map();
  private consumers: Map<string, any> = new Map();
  private participantStreams: Map<string, MediaStream> = new Map(); // Combined streams per participant
  private participantId: string = '';
  private roomId: string = '';
  private pendingConsumers: Set<string> = new Set(); // Track in-progress consume operations to prevent race conditions
  private cleanupInProgress: Set<string> = new Set(); // Track participants being cleaned up

  // Event handlers
  private onParticipantJoined: ((participantId: string) => void) | null = null;
  private onParticipantLeft: ((participantId: string) => void) | null = null;
  private onNewProducer: ((data: any) => void) | null = null;
  private onStreamReceived: ((streamInfo: StreamInfo) => void) | null = null;
  private onScreenShareStarted: ((participantId: string) => void) | null = null;
  private onScreenShareStopped: ((participantId: string) => void) | null = null;
  private onChatMessage: ((data: any) => void) | null = null;
  private onMeetingEnded: ((data: { roomId: string; reason: string }) => void) | null = null;
  private onStatsUpdate: ((stats: ConnectionQuality) => void) | null = null;
  private onQualityLayerChanged: ((participantId: string, layer: QualityLayer) => void) | null = null;

  // Stats collection
  private statsInterval: NodeJS.Timeout | null = null;
  private statsCollectionEnabled: boolean = false;

  // Enhanced error recovery
  private failedConsumers: Map<string, any> = new Map();

  // Event queue for handling early events
  private eventQueue: Array<{ event: string; data: any; timestamp: number }> = [];
  private handlersReady = false;
  private readonly EVENT_QUEUE_MAX_AGE = 30000; // 30 seconds
  private retryInterval: NodeJS.Timeout | null = null;
  private connectionHealthy: boolean = true;

  constructor(displayName: string) {
    if (!displayName) {
      throw new Error('MediaSoup client requires displayName to be provided');
    }

    this.displayName = displayName;
    this.participantId = `participant_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;

    console.log('MediaSoup client created:', {
      displayName: this.displayName,
      participantId: this.participantId,
    });

    this.pendingConsumers.clear();
    this.cleanupInProgress.clear();
  }

  private displayName: string = '';

  async connect(mediasoupServerUrl: string): Promise<void> {
    return new Promise((resolve, reject) => {
      console.log('MediasoupClient connecting to:', mediasoupServerUrl);
      this.socket = io(mediasoupServerUrl, {
        transports: ['websocket'],
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
        timeout: 10000
      });

      // Set up socket listeners BEFORE connecting to prevent race conditions
      this.setupSocketListeners();
      this.setupEnhancedErrorRecovery();

      this.socket.on('connect', () => {
        console.log('Connected to mediasoup server - event handlers already set up');
        this.connectionHealthy = true;

        // CRITICAL FIX: Clear pending consumers on socket connect/reconnect
        this.pendingConsumers.clear();
        this.cleanupInProgress.clear();
        console.log('Cleared pendingConsumers and cleanupInProgress on socket connect');

        // Mark handlers as ready and process queued events
        this.handlersReady = true;
        this.processEventQueue();

        resolve();
      });

      this.socket.on('connect_error', (error) => {
        console.error('Connection error:', error);
        this.connectionHealthy = false;
        reject(error);
      });

      this.socket.on('disconnect', (reason) => {
        console.warn('🔌 Socket disconnected:', reason);
        this.connectionHealthy = false;
        this.handlersReady = false;

        // Clear event queue on disconnect to prevent stale events
        this.eventQueue = [];

        // CRITICAL FIX: Clear pending consumers on disconnect (invalidates all pending operations)
        this.pendingConsumers.clear();
        this.cleanupInProgress.clear();
        console.log('Cleared pendingConsumers and cleanupInProgress on socket disconnect');
      });
    });
  }

  // Event queue management methods
  private queueEvent(event: string, data: any): void {
    const timestamp = Date.now();

    // Clean old events before adding new ones
    this.cleanOldQueuedEvents();

    this.eventQueue.push({ event, data, timestamp });
    console.log(`📥 Queued event '${event}' (${this.eventQueue.length} total queued)`);
  }

  private processEventQueue(): void {
    if (this.eventQueue.length === 0) return;

    console.log(`🔄 Processing ${this.eventQueue.length} queued events...`);

    // Process all queued events
    const eventsToProcess = [...this.eventQueue];
    this.eventQueue = []; // Clear queue

    eventsToProcess.forEach(({ event, data }) => {
      try {
        console.log(`⚡ Processing queued event: ${event}`);
        this.handleSocketEvent(event, data);
      } catch (error) {
        console.error(`❌ Error processing queued event '${event}':`, error);
      }
    });
  }

  private cleanOldQueuedEvents(): void {
    const now = Date.now();
    const initialLength = this.eventQueue.length;

    this.eventQueue = this.eventQueue.filter(
      ({ timestamp }) => (now - timestamp) < this.EVENT_QUEUE_MAX_AGE
    );

    const removedCount = initialLength - this.eventQueue.length;
    if (removedCount > 0) {
      console.log(`🧹 Cleaned ${removedCount} old events from queue`);
    }
  }

  private async handleNewProducer(data: any): Promise<void> {
    const timestamp = Date.now();
    console.log('New producer available:', {
      timestamp,
      participantId: data.participantId,
      kind: data.kind,
      producerId: data.producerId,
      pendingCount: this.pendingConsumers.size,
      cleanupInProgress: Array.from(this.cleanupInProgress)
    });

    if (this.onNewProducer) {
      this.onNewProducer(data);
    }

    // CRITICAL: Check if this participant is being cleaned up
    if (this.cleanupInProgress.has(data.participantId)) {
      console.log(`⚠️ DEFERRING: Participant ${data.participantId} is being cleaned up, will retry in 500ms`);
      // Defer this new producer event until cleanup is complete
      setTimeout(() => {
        if (!this.cleanupInProgress.has(data.participantId)) {
          console.log(`🔄 RETRYING: Cleanup complete for ${data.participantId}, processing deferred producer`);
          this.handleNewProducer(data);
        } else {
          console.log(`⏭️ SKIPPING: Participant ${data.participantId} still in cleanup, abandoning producer`);
        }
      }, 500);
      return;
    }

    // Check if consumer already exists before attempting to consume
    // Use composite key to match server-side storage: participantId_producerParticipantId_kind
    const consumerId = `${this.participantId}_${data.participantId}_${data.kind}`;

    // Check by composite consumerId (more accurate than producerId alone)
    if (this.consumers.has(consumerId)) {
      const existingConsumer = this.consumers.get(consumerId);
      if (existingConsumer && !existingConsumer.closed) {
        console.log(`🔄 Consumer already exists: ${consumerId}, skipping auto-consume`);
        return;
      } else {
        console.log(`🧹 Existing consumer ${consumerId} is closed, cleaning up before recreate`);
        this.consumers.delete(consumerId);
      }
    }

    // ATOMIC CHECK-AND-ADD: Prevent race condition between multiple 'new-producer' events
    // Use Set.size to detect if we successfully acquired the lock (this is atomic!)
    const sizeBefore = this.pendingConsumers.size;
    this.pendingConsumers.add(consumerId);
    const sizeAfter = this.pendingConsumers.size;

    if (sizeBefore === sizeAfter) {
      // consumerId was already in the set - another event is handling this
      console.log(`⏳ Consumer already being processed: ${consumerId}, skipping duplicate`);
      return;
    }

    // We successfully added consumerId (size increased) - we won the race and handle this
    console.log(`🔒 Acquired lock for: ${consumerId}`);

    // Auto-consume new producers with enhanced retry logic
    const maxRetries = 5;
    let retries = 0;

    while (retries < maxRetries) {
      try {
        console.log(`🔄 Attempting to consume producer ${data.producerId} (attempt ${retries + 1}/${maxRetries})`);

        // Add transport state check before consuming
        if (this.recvTransport && this.recvTransport.connectionState !== 'connected') {
          console.log(`⏳ Recv transport not ready (${this.recvTransport.connectionState}), waiting...`);
          await new Promise(resolve => setTimeout(resolve, 1000));
        }

        await this.consume(data.producerId);
        console.log(`✅ Successfully consumed producer ${data.producerId}`);
        // Don't remove from pending here - consume() will handle cleanup
        break; // Success, exit retry loop
      } catch (error) {
        retries++;
        console.error(`❌ Error auto-consuming producer (attempt ${retries}/${maxRetries}):`, error);

        if (retries >= maxRetries) {
          console.error(`🚫 Failed to consume producer ${data.producerId} after ${maxRetries} attempts`);
          // Clean up pending tracker on final failure
          this.pendingConsumers.delete(consumerId);
          console.log(`🔓 Removed from pending after max retries: ${consumerId}`);
          // Store failed producer for later retry
          this.storeFailedConsumer(data);
          break;
        }

        // Exponential backoff with jitter
        const delay = Math.min(1000 * Math.pow(2, retries - 1), 5000) + Math.random() * 1000;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  private handleSocketEvent(event: string, data: any): void {
    switch (event) {
      case 'participant-joined':
        if (this.onParticipantJoined) {
          this.onParticipantJoined(data.participantId);
        }
        break;

      case 'participant-left':
        if (this.onParticipantLeft) {
          this.onParticipantLeft(data.participantId);
        }
        break;

      case 'new-producer':
        this.handleNewProducer(data);
        break;

      case 'screen-share-started':
        if (this.onScreenShareStarted) {
          this.onScreenShareStarted(data.participantId);
        }
        break;

      case 'screen-share-stopped':
        if (this.onScreenShareStopped) {
          this.onScreenShareStopped(data.participantId);
        }
        break;

      case 'chat-message':
        if (this.onChatMessage) {
          this.onChatMessage(data);
        }
        break;

      default:
        console.warn(`🤷 Unknown event type: ${event}`);
    }
  }

  private setupSocketListeners(): void {
    if (!this.socket) return;

    this.socket.on('participant-joined', (data) => {
      console.log('Participant joined:', data.participantId);

      if (!this.handlersReady) {
        this.queueEvent('participant-joined', data);
        return;
      }

      if (this.onParticipantJoined) {
        this.onParticipantJoined(data.participantId);
      }
    });

    this.socket.on('participant-left', (data) => {
      console.log('Participant left:', data.participantId);

      if (!this.handlersReady) {
        this.queueEvent('participant-left', data);
        return;
      }

      // Clean up all resources for the disconnected participant
      this.cleanupParticipant(data.participantId);

      if (this.onParticipantLeft) {
        this.onParticipantLeft(data.participantId);
      }
    });

    this.socket.on('new-producer', (data) => {
      if (!this.handlersReady) {
        this.queueEvent('new-producer', data);
        return;
      }

      this.handleNewProducer(data);
    });

    this.socket.on('screen-share-started', (data) => {
      console.log('Screen share started:', data.participantId);

      if (!this.handlersReady) {
        this.queueEvent('screen-share-started', data);
        return;
      }

      if (this.onScreenShareStarted) {
        this.onScreenShareStarted(data.participantId);
      }
    });

    this.socket.on('screen-share-stopped', (data) => {
      console.log('Screen share stopped:', data.participantId);

      if (!this.handlersReady) {
        this.queueEvent('screen-share-stopped', data);
        return;
      }

      if (this.onScreenShareStopped) {
        this.onScreenShareStopped(data.participantId);
      }
    });

    this.socket.on('chat-message', (data) => {
      console.log('Chat message received:', data);

      if (!this.handlersReady) {
        this.queueEvent('chat-message', data);
        return;
      }

      if (this.onChatMessage) {
        this.onChatMessage(data);
      }
    });

    this.socket.on('meeting-ended', async (data: { roomId: string; reason: string }) => {
      console.log('Meeting ended by host:', data);

      // Perform full cleanup when meeting is ended by host
      await this.leaveRoom();

      if (this.onMeetingEnded) {
        this.onMeetingEnded(data);
      }
    });
  }

  async joinRoom(roomId: string): Promise<ParticipantInfo[]> {
    if (!this.socket) {
      throw new Error('Not connected to mediasoup server');
    }

    this.roomId = roomId;

    const joinData = {
      roomId,
      participantId: this.participantId,
      userId: this.participantId,
      displayName: this.displayName,
      meetingId: '',
    };

    console.log('Sending join-room to server:', joinData);

    return new Promise((resolve, reject) => {
      this.socket!.emit('join-room', joinData, async (response: any) => {
        if (!response.success) {
          reject(new Error(response.error));
          return;
        }

        try {
          // Initialize device
          this.device = new Device();
          await this.device.load({ routerRtpCapabilities: response.rtpCapabilities });

          console.log('Device loaded successfully');
          console.log('CLIENT: Received participants from server:', response.participants.map((p: any) => ({
            id: p.id,
            displayName: p.displayName,
            userId: p.userId
          })));

          resolve(response.participants);
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  async createSendTransport(): Promise<any> {
    if (!this.socket || !this.device) {
      throw new Error('Socket or device not initialized');
    }

    // Check if we have a valid existing transport
    if (this.sendTransport) {
      // Validate the transport is usable
      if (this.sendTransport.closed) {
        console.log('Send transport exists but is closed, creating new one');
        this.sendTransport = null;
      } else if (this.sendTransport.connectionState === 'failed') {
        console.log('Send transport exists but failed, creating new one');
        this.sendTransport = null;
      } else {
        console.log(`📦 Send transport already exists and valid (state: ${this.sendTransport.connectionState}), reusing`);
        return this.sendTransport;
      }
    }

    return new Promise((resolve, reject) => {
      this.socket!.emit('create-transport', {
        roomId: this.roomId,
        participantId: this.participantId,
        direction: 'send'
      }, (response: any) => {
        if (!response.success) {
          reject(new Error(response.error));
          return;
        }

        try {
          // Log server ICE candidates
          console.log('SERVER ICE Candidates for SEND transport:', JSON.stringify(response.iceCandidates, null, 2));
          console.log('SERVER ICE Parameters for SEND transport:', JSON.stringify(response.iceParameters, null, 2));

          const transport = this.device!.createSendTransport({
            id: response.id,
            iceParameters: response.iceParameters,
            iceCandidates: response.iceCandidates,
            dtlsParameters: response.dtlsParameters,
            iceServers: [
              {
                urls: [
                  'stun:stun.l.google.com:19302',
                  'stun:stun1.l.google.com:19302'
                ]
              }
            ]
          });

          // Log STUN configuration
          console.log('SEND Transport STUN servers configured:', ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302']);

          // Add connection state monitoring
          transport.on('connectionstatechange', (connectionState: string) => {
            console.log(`🔌 SEND Transport connection state: ${connectionState}`);
          });

          transport.on('icegatheringstatechange', (gatheringState: string) => {
            console.log(`📡 SEND Transport ICE gathering state: ${gatheringState}`);
          });

          transport.on('connect', ({ dtlsParameters }, callback, errback) => {
            console.log('🔗 SEND Transport connect event triggered');
            this.socket!.emit('connect-transport', {
              roomId: this.roomId,
              participantId: this.participantId,
              direction: 'send',
              dtlsParameters
            }, (response: any) => {
              if (response.success) {
                console.log('SEND Transport connect-transport acknowledged by server');
                callback();
              } else {
                console.error('SEND Transport connect-transport failed:', response.error);
                errback(new Error(response.error));
              }
            });
          });

          transport.on('produce', ({ kind, rtpParameters }, callback, errback) => {
            this.socket!.emit('create-producer', {
              roomId: this.roomId,
              participantId: this.participantId,
              kind,
              rtpParameters
            }, (response: any) => {
              if (response.success) {
                callback({ id: response.id });
              } else {
                errback(new Error(response.error));
              }
            });
          });

          // CRITICAL: Handle transport closure to prevent stale reference
          // Use connectionstatechange to detect when transport is closed/failed
          transport.on('connectionstatechange', (state: string) => {
            if (state === 'closed' || state === 'failed') {
              console.log(`📦 Send transport ${state}`);
              if (this.sendTransport === transport) {
                this.sendTransport = null;
                console.log('Cleared stale send transport reference');
              }
            }
          });

          this.sendTransport = transport;
          resolve(transport);
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  async createRecvTransport(): Promise<any> {
    if (!this.socket || !this.device) {
      throw new Error('Socket or device not initialized');
    }

    // Check if we have a valid existing transport
    if (this.recvTransport) {
      // Validate the transport is usable
      if (this.recvTransport.closed) {
        console.log('Receive transport exists but is closed, creating new one');
        this.recvTransport = null;
      } else if (this.recvTransport.connectionState === 'failed') {
        console.log('Receive transport exists but failed, creating new one');
        this.recvTransport = null;
      } else {
        console.log(`📦 Receive transport already exists and valid (state: ${this.recvTransport.connectionState}), reusing`);
        return this.recvTransport;
      }
    }

    return new Promise((resolve, reject) => {
      this.socket!.emit('create-transport', {
        roomId: this.roomId,
        participantId: this.participantId,
        direction: 'recv'
      }, (response: any) => {
        if (!response.success) {
          reject(new Error(response.error));
          return;
        }

        try {
          // Log server ICE candidates
          console.log('SERVER ICE Candidates for RECV transport:', JSON.stringify(response.iceCandidates, null, 2));
          console.log('SERVER ICE Parameters for RECV transport:', JSON.stringify(response.iceParameters, null, 2));

          const transport = this.device!.createRecvTransport({
            id: response.id,
            iceParameters: response.iceParameters,
            iceCandidates: response.iceCandidates,
            dtlsParameters: response.dtlsParameters,
            iceServers: [
              {
                urls: [
                  'stun:stun.l.google.com:19302',
                  'stun:stun1.l.google.com:19302'
                ]
              }
            ]
          });

          // Log STUN configuration
          console.log('RECV Transport STUN servers configured:', ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302']);

          // Add connection state monitoring
          transport.on('connectionstatechange', (connectionState: string) => {
            console.log(`🔌 RECV Transport connection state: ${connectionState}`);
          });

          transport.on('icegatheringstatechange', (gatheringState: string) => {
            console.log(`📡 RECV Transport ICE gathering state: ${gatheringState}`);
          });

          transport.on('connect', ({ dtlsParameters }, callback, errback) => {
            console.log('🔗 RECV Transport connect event triggered');
            this.socket!.emit('connect-transport', {
              roomId: this.roomId,
              participantId: this.participantId,
              direction: 'recv',
              dtlsParameters
            }, (response: any) => {
              if (response.success) {
                console.log('RECV Transport connect-transport acknowledged by server');
                callback();
              } else {
                console.error('RECV Transport connect-transport failed:', response.error);
                errback(new Error(response.error));
              }
            });
          });

          // CRITICAL: Handle transport closure to prevent stale reference
          // Use connectionstatechange to detect when transport is closed/failed
          transport.on('connectionstatechange', (state: string) => {
            if (state === 'closed' || state === 'failed') {
              console.log(`📦 Recv transport ${state}`);
              if (this.recvTransport === transport) {
                this.recvTransport = null;
                console.log('Cleared stale recv transport reference');
              }
            }
          });

          this.recvTransport = transport;
          resolve(transport);
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  async publishMedia(stream: MediaStream, enableSimulcast: boolean = true): Promise<void> {
    if (!this.sendTransport) {
      await this.createSendTransport();
    }

    const tracks = stream.getTracks();

    for (const track of tracks) {
      try {
        const produceOptions: any = { track };

        // Enable simulcast for video tracks
        if (track.kind === 'video' && enableSimulcast) {
          produceOptions.encodings = [
            {
              rid: 'r0',
              maxBitrate: 100000,
              scalabilityMode: 'S1T3'
            },
            {
              rid: 'r1',
              maxBitrate: 300000,
              scalabilityMode: 'S1T3'
            },
            {
              rid: 'r2',
              maxBitrate: 900000,
              scalabilityMode: 'S1T3'
            }
          ];
          produceOptions.codecOptions = {
            videoGoogleStartBitrate: 1000
          };
        }

        const producer = await this.sendTransport!.produce(produceOptions);
        this.producers.set(`${this.participantId}_${track.kind}`, producer);

        producer.on('trackended', () => {
          console.log('Track ended');
          this.stopProducing(track.kind as 'audio' | 'video');
        });

        producer.on('transportclose', () => {
          console.log('Producer transport closed');
          this.producers.delete(`${this.participantId}_${track.kind}`);
        });

        console.log(`Started producing ${track.kind}${track.kind === 'video' && enableSimulcast ? ' with simulcast' : ''}`);
      } catch (error) {
        console.error(`Error producing ${track.kind}:`, error);
      }
    }
  }

  async consume(producerId: string, preferredLayers?: QualityLayer): Promise<void> {
    console.log(`🎯 CONSUME START: producer ${producerId}`);

    // Basic validation
    if (!this.device || !this.socket) {
      throw new Error('Device or socket not initialized');
    }

    if (!this.device.loaded) {
      throw new Error('Device not loaded with RTP capabilities');
    }

    // NOTE: Removed the producerId: check that was causing a deadlock.
    // Previously, handleNewProducer would add `producerId:${producerId}` to pending,
    // then call consume(), but consume() would see it's pending and skip!
    // Now that we removed the duplicate external callback (useMediasoup.ts),
    // this check is no longer needed and was actively preventing consumers from being created.

    // Also check by examining existing consumers to see if this producer is already consumed
    const existingByProducer = Array.from(this.consumers.values()).find(
      consumer => consumer.producerId === producerId
    );

    if (existingByProducer) {
      console.log(`⏭️ Consumer already exists for producer ${producerId}, skipping`);
      return; // Silently skip - not an error
    }

    // Mark as pending with a temporary key (in case consume() is called directly, not via handleNewProducer)
    const tempPendingKey = `temp_${producerId}_${Date.now()}`;
    this.pendingConsumers.add(tempPendingKey);
    console.log(`🔒 Marked consumer as pending (temp): ${tempPendingKey}`);

    // Check if consumer already exists for this producer
    const existingConsumer = Array.from(this.consumers.values()).find(
      consumer => consumer.producerId === producerId
    );

    if (existingConsumer) {
      console.log(`🔄 Consumer already exists for producer ${producerId}, skipping duplicate creation`);
      this.pendingConsumers.delete(tempPendingKey); // Clean up pending tracker
      return;
    }

    // Ensure receive transport exists
    if (!this.recvTransport) {
      console.log(`📦 Creating receive transport for participant: ${this.participantId}`);
      console.log(`📦 Room ID: ${this.roomId}`);
      try {
        await this.createRecvTransport();
        console.log(`✅ Receive transport created successfully`);
      } catch (error) {
        console.error(`❌ Failed to create receive transport:`, error);
        throw error;
      }
    } else {
      console.log(`📦 Receive transport already exists, state: ${this.recvTransport.connectionState}`);
    }

    console.log(`📋 Transport state: ${this.recvTransport.connectionState}`);
    console.log(`📋 Room ID: ${this.roomId}`);
    console.log(`📋 Participant ID: ${this.participantId}`);

    // Note: Transport will connect automatically when transport.consume() is called
    // The "connect" event (lines 506-519) will fire and handle the connection
    console.log(`📦 Transport ready for consume (state: ${this.recvTransport.connectionState})`);
    console.log(`ℹ️ Transport will connect automatically during consume() call`);

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        console.error(`⏰ TIMEOUT consuming producer ${producerId}`);
        reject(new Error(`Timeout consuming producer ${producerId}`));
      }, 15000);

      this.socket!.emit('create-consumer', {
        roomId: this.roomId,
        participantId: this.participantId,
        producerId,
        rtpCapabilities: this.device!.rtpCapabilities,
        preferredLayers
      }, async (response: any) => {
        clearTimeout(timeout);
        console.log(`📨 SERVER RESPONSE for producer ${producerId}:`, {
          success: response.success,
          error: response.error,
          id: response.id,
          producerId: response.producerId,
          kind: response.kind,
          hasAppData: 'appData' in response,
          appData: response.appData,
          fullResponse: response
        });

        if (!response.success) {
          console.error(`❌ SERVER ERROR: ${response.error}`);
          reject(new Error(response.error));
          return;
        }

        // Declare consumerId outside try block so it's available in catch block
        let consumerId: string | undefined;

        try {
          console.log(`🏭 Creating consumer with:`, {
            id: response.id,
            producerId: response.producerId,
            kind: response.kind,
            hasRtpParameters: !!response.rtpParameters
          });

          const consumer = await this.recvTransport!.consume({
            id: response.id,
            producerId: response.producerId,
            kind: response.kind,
            rtpParameters: response.rtpParameters,
            appData: response.appData || {} // Pass appData from server response
          });

          console.log(`🔍 CONSUMER APPDATA DEBUG:`, {
            appData: consumer.appData,
            appDataKeys: consumer.appData ? Object.keys(consumer.appData) : 'undefined',
            appDataValues: consumer.appData ? Object.values(consumer.appData) : 'undefined',
            responseData: {
              id: response.id,
              producerId: response.producerId,
              kind: response.kind,
              hasAppData: 'appData' in response,
              appData: response.appData
            }
          });

          // Primary: Get appData from server response, fallback to consumer.appData
          let appData = response.appData || consumer.appData || {};
          const { kind, producerParticipantId } = appData;

          console.log(`🔍 FINAL APPDATA USED - COMPREHENSIVE:`, {
            source: response.appData ? 'server response' : 'consumer object',
            serverResponseAppData: response.appData,
            consumerAppData: consumer.appData,
            mergedAppData: appData,
            extractedProducerParticipantId: producerParticipantId,
            extractedKind: kind,
            responseHasAppData: 'appData' in response,
            consumerHasAppData: !!consumer.appData,
            allAppDataKeys: appData ? Object.keys(appData) : 'none'
          });

          let finalProducerParticipantId = producerParticipantId;

          if (!finalProducerParticipantId) {
            console.error(`❌ CRITICAL: No producerParticipantId found - DEBUG:`, {
              serverResponseAppData: response.appData,
              consumerAppData: consumer.appData,
              mergedAppData: appData,
              responseKeys: Object.keys(response),
              consumerKeys: consumer.appData ? Object.keys(consumer.appData) : 'none'
            });
            reject(new Error('No producerParticipantId found'));
            return;
          }

          consumerId = `${this.participantId}_${finalProducerParticipantId}_${kind}`;

          // Remove temporary pending key
          this.pendingConsumers.delete(tempPendingKey);

          // CRITICAL: Check if this consumerId is already pending or exists
          // This check MUST happen before we try to add it
          // if (this.pendingConsumers.has(consumerId)) {
          //   console.error(`❌ RACE CONDITION: consumerId ${consumerId} is already being processed by another call!`);
          //   consumer.close();
          //   reject(new Error(`Consumer ${consumerId} is already being created`));
          //   return;
          // }

          // IMMEDIATELY mark as pending to prevent any other call from getting past the check above
          // This MUST happen right after the check, before any other async operations
          this.pendingConsumers.add(consumerId);
          console.log(`🔒 Added consumerId to pending (in socket callback): ${consumerId}`);

          if (this.consumers.has(consumerId)) {
            const existing = this.consumers.get(consumerId);
            if (existing && !existing.closed) {
              console.error(`❌ RACE CONDITION DETECTED: Consumer ${consumerId} already exists!`);
              // Close the consumer we just created since a duplicate exists
              consumer.close();
              reject(new Error(`Duplicate consumer detected: ${consumerId}`));
              return;
            }
            console.log(`🧹 Replacing closed consumer: ${consumerId}`);
            this.consumers.delete(consumerId);
          }

          // consumerId already added to pending at line 857 (right after computing it)
          this.consumers.set(consumerId, consumer);
          console.log(`✅ CONSUMER CREATED: ${consumerId}`);

          // Set up event handlers
          consumer.on('transportclose', () => {
            console.log(`🚪 Consumer transport closed: ${consumerId}`);
            if (consumerId) {
              this.consumers.delete(consumerId);
            }
          });

          // CRITICAL: Handle producer closure (when remote participant stops their camera/mic or disconnects)
          // This prevents stale consumers from blocking new consumer creation on reconnection
          consumer.on('producerclose', () => {
            console.log(`🏭 Consumer ${consumerId} producer closed`);
            if (consumerId) {
              this.consumers.delete(consumerId);
              console.log(`✅ Cleaned up consumer ${consumerId} (producer closed)`);
            }

            // Also remove the track from the participant stream
            const participantStream = this.participantStreams.get(finalProducerParticipantId);
            if (participantStream) {
              const track = participantStream.getTracks().find(t => t.id === consumer.track.id);
              if (track) {
                participantStream.removeTrack(track);
                console.log(`🗑️ Removed ${kind} track from ${finalProducerParticipantId} stream`);

                // If stream has no more tracks, remove it entirely
                if (participantStream.getTracks().length === 0) {
                  this.participantStreams.delete(finalProducerParticipantId);
                  console.log(`🗑️ Removed empty stream for ${finalProducerParticipantId}`);
                }
              }
            }
          });

          // Get or create stream for this participant
          let participantStream = this.participantStreams.get(finalProducerParticipantId);
          if (!participantStream) {
            participantStream = new MediaStream();
            this.participantStreams.set(finalProducerParticipantId, participantStream);
            console.log(`🆕 CREATED NEW STREAM for ${finalProducerParticipantId}`);
          }

          // Add track to stream
          participantStream.addTrack(consumer.track);
          console.log(`🎵 ADDED ${kind} TRACK. Stream now has ${participantStream.getTracks().length} tracks`);

          // Notify UI with comprehensive debugging
          if (this.onStreamReceived) {
            console.log(`📡 NOTIFYING UI about ${kind} stream from ${finalProducerParticipantId} - FULL DEBUG:`, {
              producerParticipantId: finalProducerParticipantId,
              kind,
              trackId: consumer.track.id,
              trackKind: consumer.track.kind,
              trackReadyState: consumer.track.readyState,
              streamId: participantStream.id,
              streamActive: participantStream.active,
              streamTrackCount: participantStream.getTracks().length,
              streamTracks: participantStream.getTracks().map(t => `${t.kind}(${t.readyState})`),
              timestamp: new Date().toISOString()
            });

            try {
              this.onStreamReceived({
                participantId: finalProducerParticipantId,
                kind,
                track: consumer.track,
                stream: participantStream
              });
              console.log(`✅ UI notification sent successfully for ${finalProducerParticipantId}`);
            } catch (error) {
              console.error(`❌ Error notifying UI about stream:`, error);
            }
          } else {
            console.error(`❌ CRITICAL: NO onStreamReceived HANDLER SET! Stream will not be displayed.`);
          }

          console.log(`🎉 CONSUME SUCCESS: producer ${producerId}`);

          // Clean up pending tracker on success
          this.pendingConsumers.delete(consumerId);
          this.pendingConsumers.delete(tempPendingKey);
          console.log(`🔓 Removed consumer from pending: ${consumerId}`);

          resolve();
        } catch (error) {
          console.error(`❌ CONSUMER CREATION ERROR:`, error);

          // Clean up pending tracker on error
          this.pendingConsumers.delete(tempPendingKey);
          // Also clean up by consumerId if it was computed
          if (typeof consumerId !== 'undefined') {
            this.pendingConsumers.delete(consumerId);
          }

          reject(error);
        }
      });
    });
  }

  async stopProducing(kind: 'audio' | 'video'): Promise<void> {
    const producerKey = `${this.participantId}_${kind}`;
    const producer = this.producers.get(producerKey);

    if (producer && !producer.closed) {
      try {
        producer.close();
        console.log(`Stopped producing ${kind}`);
      } catch (error) {
        console.warn(`Error closing ${kind} producer:`, error);
      }
      this.producers.delete(producerKey);
    }
  }

  async pauseProducing(kind: 'audio' | 'video'): Promise<void> {
    const producerKey = `${this.participantId}_${kind}`;
    const producer = this.producers.get(producerKey);

    if (producer && !producer.paused) {
      await producer.pause();
      console.log(`Paused producing ${kind}`);
    }
  }

  async resumeProducing(kind: 'audio' | 'video'): Promise<void> {
    const producerKey = `${this.participantId}_${kind}`;
    const producer = this.producers.get(producerKey);

    if (producer && producer.paused) {
      await producer.resume();
      console.log(`Resumed producing ${kind}`);
    }
  }

  async pauseConsumer(consumerId: string): Promise<void> {
    if (!this.socket) return;

    this.socket.emit('pause-consumer', {
      roomId: this.roomId,
      participantId: this.participantId,
      consumerId
    });
  }

  async resumeConsumer(consumerId: string): Promise<void> {
    if (!this.socket) return;

    this.socket.emit('resume-consumer', {
      roomId: this.roomId,
      participantId: this.participantId,
      consumerId
    });
  }

  async sendChatMessage(message: string, participantName: string): Promise<void> {
    if (!this.socket) return;

    this.socket.emit('chat-message', {
      roomId: this.roomId,
      participantId: this.participantId,
      participantName,
      message
    });
  }

  async notifyScreenShare(started: boolean): Promise<void> {
    if (!this.socket) return;

    const event = started ? 'screen-share-started' : 'screen-share-stopped';
    this.socket.emit(event, {
      roomId: this.roomId,
      participantId: this.participantId
    });
  }

  async getRoomParticipants(): Promise<ParticipantInfo[]> {
    if (!this.socket) {
      throw new Error('Not connected to mediasoup server');
    }

    return new Promise((resolve, reject) => {
      this.socket!.emit('get-room-participants', {
        roomId: this.roomId
      }, (response: any) => {
        if (response.success) {
          resolve(response.participants);
        } else {
          reject(new Error(response.error));
        }
      });
    });
  }

  async getRoomStats(): Promise<MediasoupStats | null> {
    // Room stats require a direct HTTP call to the mediasoup server.
    // Not available in standalone mode without storing the server URL.
    return null;
  }

  async leaveRoom(): Promise<void> {
    if (!this.socket) return;

    // Disable stats collection
    this.disableStatsCollection();

    // Stop retry mechanism
    this.stopFailedConsumerRetry();
    this.failedConsumers.clear();

    // Close all producers safely
    Array.from(this.producers.values()).forEach(producer => {
      if (!producer.closed) {
        try {
          producer.close();
        } catch (error) {
          console.warn('Error closing producer during leave:', error);
        }
      }
    });
    this.producers.clear();

    // Close all consumers safely
    Array.from(this.consumers.values()).forEach(consumer => {
      if (!consumer.closed) {
        try {
          consumer.close();
        } catch (error) {
          console.warn('Error closing consumer during leave:', error);
        }
      }
    });
    this.consumers.clear();

    // CRITICAL FIX: Clear pending consumers when leaving room
    this.pendingConsumers.clear();
    this.cleanupInProgress.clear();
    console.log('Cleared pendingConsumers and cleanupInProgress on leaveRoom()');

    // Stop all participant streams and clear them
    Array.from(this.participantStreams.values()).forEach(stream => {
      stream.getTracks().forEach(track => track.stop());
    });
    this.participantStreams.clear();

    // Close transports safely
    if (this.sendTransport && !this.sendTransport.closed) {
      try {
        this.sendTransport.close();
      } catch (error) {
        console.warn('Error closing send transport:', error);
      }
      this.sendTransport = null;
    }

    if (this.recvTransport && !this.recvTransport.closed) {
      try {
        this.recvTransport.close();
      } catch (error) {
        console.warn('Error closing recv transport:', error);
      }
      this.recvTransport = null;
    }

    // Leave room
    return new Promise((resolve) => {
      this.socket!.emit('leave-room', {
        roomId: this.roomId,
        participantId: this.participantId
      }, () => {
        resolve();
      });
    });
  }

  /**
   * Clean up all resources associated with a disconnected participant
   * This is called when we receive a 'participant-left' event
   */
  private cleanupParticipant(participantId: string): void {
    console.log(`🧹 Cleaning up resources for participant: ${participantId}`);

    // Mark this participant as being cleaned up
    this.cleanupInProgress.add(participantId);

    // 1. Close and remove all consumers for this participant
    // CRITICAL FIX: Use appData.producerParticipantId instead of parsing consumerId string
    // because participantIds contain underscores, making string parsing unreliable
    const consumersToDelete: string[] = [];
    this.consumers.forEach((consumer, consumerId) => {
      const producerParticipantId = consumer.appData?.producerParticipantId;

      if (producerParticipantId === participantId) {
        consumersToDelete.push(consumerId);
        if (!consumer.closed) {
          try {
            consumer.close();
            console.log(`🗑️ Closed consumer ${consumerId} for leaving participant ${participantId}`);
          } catch (error) {
            console.warn(`Error closing consumer ${consumerId}:`, error);
          }
        }
      }
    });

    // Delete the consumers from our map
    consumersToDelete.forEach(consumerId => {
      this.consumers.delete(consumerId);
    });

    // 2. Clear any pending consumer operations for this participant
    const pendingToDelete: string[] = [];
    this.pendingConsumers.forEach(pendingKey => {
      // Check if this pending operation is for the leaving participant
      if (pendingKey.includes(participantId)) {
        pendingToDelete.push(pendingKey);
      }
    });

    pendingToDelete.forEach(pendingKey => {
      this.pendingConsumers.delete(pendingKey);
      console.log(`🗑️ Cleared pending operation: ${pendingKey}`);
    });

    // 3. Clean up participant stream
    const participantStream = this.participantStreams.get(participantId);
    if (participantStream) {
      // Stop all tracks in the stream
      participantStream.getTracks().forEach(track => {
        track.stop();
        console.log(`🛑 Stopped track: ${track.kind} for participant ${participantId}`);
      });
      this.participantStreams.delete(participantId);
      console.log(`🗑️ Deleted stream for participant: ${participantId}`);
    }

    // 4. Note: Participant info is managed by the component, not here

    console.log(`✅ Cleanup completed for participant: ${participantId}`, {
      consumersDeleted: consumersToDelete.length,
      pendingCleared: pendingToDelete.length,
      streamDeleted: !!participantStream
    });

    // Remove from cleanup tracking
    this.cleanupInProgress.delete(participantId);
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.device = null;

    // CRITICAL FIX: Clear pending consumers on explicit disconnect
    this.pendingConsumers.clear();
    this.cleanupInProgress.clear();
    console.log('Cleared pendingConsumers and cleanupInProgress on disconnect()');
  }

  // Event handler setters
  setOnParticipantJoined(handler: (participantId: string) => void): void {
    this.onParticipantJoined = handler;
  }

  setOnParticipantLeft(handler: (participantId: string) => void): void {
    this.onParticipantLeft = handler;
  }

  setOnNewProducer(handler: (data: any) => void): void {
    this.onNewProducer = handler;
  }

  setOnStreamReceived(handler: (streamInfo: StreamInfo) => void): void {
    this.onStreamReceived = handler;
  }

  setOnScreenShareStarted(handler: (participantId: string) => void): void {
    this.onScreenShareStarted = handler;
  }

  setOnScreenShareStopped(handler: (participantId: string) => void): void {
    this.onScreenShareStopped = handler;
  }

  setOnChatMessage(handler: (data: any) => void): void {
    this.onChatMessage = handler;
  }

  setOnMeetingEnded(handler: (data: { roomId: string; reason: string }) => void): void {
    this.onMeetingEnded = handler;
  }

  setOnStatsUpdate(handler: (stats: ConnectionQuality) => void): void {
    this.onStatsUpdate = handler;
  }

  setOnQualityLayerChanged(handler: (participantId: string, layer: QualityLayer) => void): void {
    this.onQualityLayerChanged = handler;
  }

  // Getters
  getParticipantId(): string {
    return this.participantId;
  }

  getSocket(): Socket | null {
    return this.socket;
  }

  getDisplayName(): string {
    return this.displayName;
  }

  setDisplayName(displayName: string): void {
    console.log('MediaSoup client displayName updated:', {
      old: this.displayName,
      new: displayName
    });
    this.displayName = displayName;
  }

  getRoomId(): string {
    return this.roomId;
  }

  isConnected(): boolean {
    return this.socket?.connected || false;
  }

  // Enhanced failed consumer tracking
  private storeFailedConsumer(data: any): void {
    const key = `${data.participantId}_${data.kind}`;
    this.failedConsumers.set(key, {
      ...data,
      attempts: (this.failedConsumers.get(key)?.attempts || 0) + 1,
      lastAttempt: Date.now()
    });
    console.log(`📝 Stored failed consumer: ${key}, total failed: ${this.failedConsumers.size}`);

    // Start retry mechanism if not already running
    if (!this.retryInterval && this.failedConsumers.size > 0) {
      this.startFailedConsumerRetry();
    }
  }

  private startFailedConsumerRetry(): void {
    console.log('Starting failed consumer retry mechanism');
    this.retryInterval = setInterval(async () => {
      if (this.failedConsumers.size === 0) {
        this.stopFailedConsumerRetry();
        return;
      }

      // Only retry if connection is healthy
      if (!this.connectionHealthy || !this.socket?.connected) {
        console.log('Connection not healthy, skipping retry');
        return;
      }

      const now = Date.now();
      const retryDelay = 30000; // 30 seconds between retries

      for (const [key, failedData] of this.failedConsumers.entries()) {
        // Skip if recently attempted or too many attempts
        if (now - failedData.lastAttempt < retryDelay || failedData.attempts > 10) {
          continue;
        }

        try {
          console.log(`🔄 Retrying failed consumer: ${key} (attempt ${failedData.attempts + 1})`);
          await this.consume(failedData.producerId);
          console.log(`✅ Successfully recovered failed consumer: ${key}`);
          this.failedConsumers.delete(key);
        } catch (error) {
          console.warn(`❌ Failed to recover consumer ${key}:`, error);
          failedData.attempts++;
          failedData.lastAttempt = now;
        }
      }
    }, 15000); // Check every 15 seconds
  }

  private stopFailedConsumerRetry(): void {
    if (this.retryInterval) {
      clearInterval(this.retryInterval);
      this.retryInterval = null;
      console.log('Stopped failed consumer retry mechanism');
    }
  }

  // Manual stream refresh method
  async refreshParticipantStreams(): Promise<void> {
    console.log('Manually refreshing participant streams...');

    if (!this.socket || !this.device) {
      console.warn('Cannot refresh streams - socket or device not ready');
      return;
    }

    try {
      // Get current room participants
      const participants = await this.getRoomParticipants();
      console.log('👥 Current participants for refresh:', participants);

      for (const participant of participants) {
        if (participant.id !== this.participantId) {
          console.log(`🔍 Checking participant ${participant.id}, producers: ${participant.producers.map(p => p.kind).join(',')}`);

          // Try to consume any missing streams
          for (const producer of participant.producers) {
            const consumerId = `${this.participantId}_${participant.id}_${producer.kind}`;
            const existingConsumer = this.consumers.get(consumerId);

            if (!existingConsumer || existingConsumer.closed) {
              console.log(`🎯 Attempting to consume missing producer ${producer.id}`);
              try {
                await this.consume(producer.id);
              } catch (error) {
                console.warn(`Failed to consume producer ${producer.id}:`, error);
                // Store for retry
                this.storeFailedConsumer({
                  participantId: participant.id,
                  kind: producer.kind,
                  producerId: producer.id
                });
              }
            } else {
              console.log(`✅ Already consuming producer ${producer.id}`);
            }
          }
        }
      }

      console.log(`🏁 Stream refresh complete. Current streams: ${this.participantStreams.size}`);
    } catch (error) {
      console.error('Error during stream refresh:', error);
    }
  }

  // Stats collection methods
  enableStatsCollection(intervalMs: number = 2000): void {
    if (this.statsInterval) {
      clearInterval(this.statsInterval);
    }

    this.statsCollectionEnabled = true;
    this.statsInterval = setInterval(() => {
      this.collectAndEmitStats();
    }, intervalMs);

    console.log(`Stats collection enabled with ${intervalMs}ms interval`);
  }

  disableStatsCollection(): void {
    this.statsCollectionEnabled = false;
    if (this.statsInterval) {
      clearInterval(this.statsInterval);
      this.statsInterval = null;
    }
    console.log('Stats collection disabled');
  }

  private async collectAndEmitStats(): Promise<void> {
    if (!this.statsCollectionEnabled) return;

    try {
      // Collect stats for all participants
      const participantIds = Array.from(this.participantStreams.keys());
      for (const participantId of participantIds) {
        const quality = await this.getParticipantConnectionQuality(participantId);
        if (quality && this.onStatsUpdate) {
          this.onStatsUpdate(quality);
        }
      }
    } catch (error) {
      console.warn('Error collecting stats:', error);
    }
  }

  private async getParticipantConnectionQuality(participantId: string): Promise<ConnectionQuality | null> {
    try {
      const videoStats = await this.getMediaStats(participantId, 'video');
      const audioStats = await this.getMediaStats(participantId, 'audio');

      let overall: 'excellent' | 'good' | 'fair' | 'poor' = 'excellent';

      // Determine overall quality based on video stats (primary indicator)
      if (videoStats) {
        if (videoStats.packetLoss > 5 || videoStats.rtt > 300) {
          overall = 'poor';
        } else if (videoStats.packetLoss > 2 || videoStats.rtt > 200) {
          overall = 'fair';
        } else if (videoStats.packetLoss > 1 || videoStats.rtt > 100) {
          overall = 'good';
        }
      }

      return {
        participantId,
        overall,
        video: videoStats,
        audio: audioStats,
        timestamp: Date.now()
      };
    } catch (error) {
      console.warn(`Error getting quality for ${participantId}:`, error);
      return null;
    }
  }

  private async getMediaStats(participantId: string, kind: 'audio' | 'video'): Promise<MediaStats | null> {
    try {
      const consumerId = `${this.participantId}_${participantId}_${kind}`;
      const consumer = this.consumers.get(consumerId);

      if (!consumer) return null;

      const stats = await consumer.getStats();
      const report = Array.from(stats.values()).find((stat: any) =>
        stat.type === 'inbound-rtp' && stat.mediaType === kind
      ) as any;

      if (!report) return null;

      return {
        participantId,
        kind,
        bitrate: report.bytesReceived ? (report.bytesReceived * 8) / 1000 : 0, // kbps
        packetLoss: report.packetsLost || 0,
        rtt: report.roundTripTime || 0,
        jitter: report.jitter || 0,
        timestamp: Date.now()
      };
    } catch (error) {
      console.warn(`Error getting ${kind} stats for ${participantId}:`, error);
      return null;
    }
  }

  // Quality control methods
  async setPreferredQualityLayer(participantId: string, layer: QualityLayer): Promise<void> {
    if (!this.socket) return;

    const consumerId = `${this.participantId}_${participantId}_video`;

    this.socket.emit('set-consumer-preferred-layers', {
      roomId: this.roomId,
      participantId: this.participantId,
      consumerId,
      spatialLayer: layer.spatialLayer,
      temporalLayer: layer.temporalLayer
    });

    console.log(`Set preferred quality layer for ${participantId}:`, layer);
  }

  async setMaxIncomingBitrate(bitrate: number): Promise<void> {
    // Note: setMaxIncomingBitrate is not available on mediasoup transports
    // Instead, we should use consumer.setPreferredLayers() for bandwidth control
    console.log(`Bandwidth control requested: ${bitrate} bps`);
    console.log('Note: Using consumer-based bandwidth control instead of transport-level');

    // Apply bandwidth control to all video consumers
    this.consumers.forEach(async (consumer, consumerId) => {
      if (consumer.kind === 'video') {
        try {
          // Convert bitrate to spatial/temporal layers
          let spatialLayer = 2; // high quality by default
          let temporalLayer = 2;

          if (bitrate < 200000) { // < 200kbps = low quality
            spatialLayer = 0;
            temporalLayer = 0;
          } else if (bitrate < 500000) { // < 500kbps = medium quality
            spatialLayer = 1;
            temporalLayer = 1;
          }

          // Apply preferred layers to the consumer
          await consumer.setPreferredLayers({ spatialLayer, temporalLayer });
          console.log(`Applied bandwidth limit to consumer ${consumerId}: spatial=${spatialLayer}, temporal=${temporalLayer}`);
        } catch (error) {
          console.warn(`Failed to apply bandwidth limit to consumer ${consumerId}:`, error);
        }
      }
    });
  }

  // Enhanced error recovery
  private setupEnhancedErrorRecovery(): void {
    if (!this.socket) return;

    this.socket.on('connect', () => {
      console.log('Socket connected - marking connection as healthy');
      this.connectionHealthy = true;
    });

    this.socket.on('disconnect', () => {
      console.log('Socket disconnected, attempting reconnection...');
      this.connectionHealthy = false;
      this.handleDisconnection();
    });

    this.socket.on('connect_error', (error) => {
      console.error('Connection error:', error);
      this.connectionHealthy = false;
      this.handleConnectionError(error);
    });

    // Monitor transport connection states
    this.setupTransportMonitoring();
  }

  private setupTransportMonitoring(): void {
    const checkTransportHealth = () => {
      if (this.sendTransport) {
        this.sendTransport.on('connectionstatechange', (connectionState: string) => {
          console.log(`📡 Send transport connection state: ${connectionState}`);

          if (connectionState === 'failed') {
            console.error('🚨 SEND TRANSPORT CONNECTION FAILED - Diagnostic info:');
            console.error('- Check firewall rules for UDP ports 10000-10100');
            console.error('- Verify STUN servers are accessible');
            console.error('- Check if MediaSoup announced IP is configured correctly');

            // Get ICE connection state if available
            if (this.sendTransport.iceConnectionState) {
              console.error(`- ICE connection state: ${this.sendTransport.iceConnectionState}`);
            }

            // Attempt transport recovery after a delay
            setTimeout(() => {
              console.log('Attempting to recover failed send transport...');
              this.recoverSendTransport();
            }, 3000);
          }

          this.connectionHealthy = connectionState === 'connected';
        });

        this.sendTransport.on('icestatechange', (iceState: string) => {
          console.log(`🧊 Send transport ICE state: ${iceState}`);
          if (iceState === 'failed' || iceState === 'disconnected') {
            console.error('🚨 Send transport ICE connection issues detected');
          }
        });
      }

      if (this.recvTransport) {
        this.recvTransport.on('connectionstatechange', (connectionState: string) => {
          console.log(`📡 Recv transport connection state: ${connectionState}`);

          if (connectionState === 'failed') {
            console.error('🚨 RECV TRANSPORT CONNECTION FAILED - Diagnostic info:');
            console.error('- Check firewall rules for UDP ports 10000-10100');
            console.error('- Verify STUN servers are accessible');
            console.error('- Check if MediaSoup announced IP is configured correctly');

            if (this.recvTransport.iceConnectionState) {
              console.error(`- ICE connection state: ${this.recvTransport.iceConnectionState}`);
            }
          }

          if (connectionState !== 'connected') {
            this.connectionHealthy = false;
          }
        });

        this.recvTransport.on('icestatechange', (iceState: string) => {
          console.log(`🧊 Recv transport ICE state: ${iceState}`);
          if (iceState === 'failed' || iceState === 'disconnected') {
            console.error('🚨 Recv transport ICE connection issues detected');
          }
        });
      }
    };

    // Monitor transports when they are created
    const originalCreateSendTransport = this.createSendTransport.bind(this);
    const originalCreateRecvTransport = this.createRecvTransport.bind(this);

    this.createSendTransport = async function() {
      const result = await originalCreateSendTransport();
      checkTransportHealth();
      return result;
    };

    this.createRecvTransport = async function() {
      const result = await originalCreateRecvTransport();
      checkTransportHealth();
      return result;
    };
  }

  private handleDisconnection(): void {
    // Pause stats collection during disconnection
    const wasCollectingStats = this.statsCollectionEnabled;
    if (wasCollectingStats) {
      this.disableStatsCollection();
    }

    // Set up reconnection logic
    const reconnectInterval = setInterval(() => {
      if (this.socket?.connected) {
        clearInterval(reconnectInterval);
        console.log('Reconnected successfully');

        // Resume stats collection if it was enabled
        if (wasCollectingStats) {
          this.enableStatsCollection();
        }

        // Rejoin room and re-establish streams
        this.handleReconnection();
      }
    }, 1000);
  }

  private async handleReconnection(): Promise<void> {
    try {
      // Clear existing consumers and streams
      this.consumers.clear();
      this.participantStreams.clear();

      // CRITICAL FIX: Clear pending consumers on reconnection
      this.pendingConsumers.clear();
      this.cleanupInProgress.clear();
      console.log('Cleared pendingConsumers and cleanupInProgress on reconnection');

      // Rejoin room
      await this.joinRoom(this.roomId);
      console.log('Successfully rejoined room after reconnection');
    } catch (error) {
      console.error('Error during reconnection:', error);
    }
  }

  private handleConnectionError(error: any): void {
    console.error('Handling connection error:', error);
    // Implement exponential backoff for reconnection attempts
    // This is handled by socket.io by default, but we can add custom logic here
  }

  private async recoverSendTransport(): Promise<void> {
    try {
      console.log('Starting send transport recovery...');

      // Close existing failed transport
      if (this.sendTransport && !this.sendTransport.closed) {
        this.sendTransport.close();
        console.log('Closed failed send transport');
      }

      // Reset transport reference
      this.sendTransport = null;

      // Wait a moment for cleanup
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Recreate send transport
      await this.createSendTransport();
      console.log('Send transport recovery completed');

      // Set up monitoring for the new transport
      this.setupTransportMonitoring();

    } catch (error) {
      console.error('Failed to recover send transport:', error);

      // Schedule another recovery attempt
      setTimeout(() => {
        console.log('Retrying send transport recovery...');
        this.recoverSendTransport();
      }, 10000);
    }
  }
}

export default MediasoupClientService;
