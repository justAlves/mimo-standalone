const mediasoup = require('mediasoup');
const RoomRecorder = require('./RoomRecorder');

class MediasoupService {
  constructor() {
    this.worker = null;
    this.routers = new Map();
    this.transports = new Map();
    this.producers = new Map();
    this.consumers = new Map();
    this.rooms = new Map();
    this.recorders = new Map();      // roomId -> RoomRecorder
    this.transcriptions = new Map(); // roomId -> transcription result
  }

  async init() {
    // Create mediasoup worker
    const workerSettings = {
      logLevel: 'debug',
      logTags: [
        'info',
        'ice',
        'dtls',
        'rtp',
        'srtp',
        'rtcp',
        'rtx',
        'bwe',
        'score',
        'simulcast',
        'svc'
      ],
      rtcMinPort: parseInt(process.env.MEDIASOUP_MIN_PORT) || 10000,
      rtcMaxPort: parseInt(process.env.MEDIASOUP_MAX_PORT) || 10100
    };
    console.log('mediasoup worker settings:', workerSettings);
    this.worker = await mediasoup.createWorker(workerSettings);

    this.worker.on('died', () => {
      console.error('mediasoup worker died, exiting in 2 seconds...');
      setTimeout(() => process.exit(1), 2000);
    });

    console.log('MediasoupService initialized');
    this.initializeStartTime();

    // Initialize transport failure tracking
    this.transportFailures = new Map();

    // Start periodic orphaned resource cleanup
    //this.startOrphanedResourceCleanup();
  }

  startOrphanedResourceCleanup() {
    // Clean up orphaned resources every 5 minutes
    this.cleanupInterval = setInterval(async () => {
      await this.cleanupOrphanedResources();
    }, 5 * 60 * 1000);

    console.log('🧹 Started periodic orphaned resource cleanup (every 5 minutes)');
  }

  recordTransportFailure(transportId, reason) {
    console.log(`🚨 Recording transport failure: ${transportId} - ${reason}`);
    this.transportFailures.set(transportId, {
      reason,
      timestamp: new Date().toISOString(),
      count: (this.transportFailures.get(transportId)?.count || 0) + 1
    });
  }

  async createRoom(roomId) {
    if (this.rooms.has(roomId)) {
      return this.rooms.get(roomId);
    }

    // Create router for this room
    const router = await this.worker.createRouter({
      mediaCodecs: [
        {
          kind: 'audio',
          mimeType: 'audio/opus',
          clockRate: 48000,
          channels: 2,
          parameters: {
            useinbandfec: 1,
            usedtx: 1
          }
        },
        {
          kind: 'video',
          mimeType: 'video/VP8',
          clockRate: 90000,
          parameters: {
            'x-google-start-bitrate': 1000
          }
        },
        {
          kind: 'video',
          mimeType: 'video/VP9',
          clockRate: 90000,
          parameters: {
            'profile-id': 2,
            'x-google-start-bitrate': 1000
          }
        },
        {
          kind: 'video',
          mimeType: 'video/h264',
          clockRate: 90000,
          parameters: {
            'packetization-mode': 1,
            'profile-level-id': '4d0032',
            'level-asymmetry-allowed': 1,
            'x-google-start-bitrate': 1000
          }
        },
        {
          kind: 'video',
          mimeType: 'video/h264',
          clockRate: 90000,
          parameters: {
            'packetization-mode': 1,
            'profile-level-id': '42e01f',
            'level-asymmetry-allowed': 1,
            'x-google-start-bitrate': 1000
          }
        }
      ]
    });

    const audioLevelObserver = await router.createAudioLevelObserver({
      maxEntries: 10,
      threshold: -70,
      interval: 500,
    })

    this.routers.set(roomId, router);

    const room = {
      id: roomId,
      router: router,
      audioLevelObserver,
      participants: new Map(),
      createdAt: new Date()
    };

    this.rooms.set(roomId, room);

    const recorder = new RoomRecorder(roomId, router);
    this.recorders.set(roomId, recorder);

    // Clear stale transcription so new session polling doesn't return old result
    this.transcriptions.delete(roomId);

    console.log(`Room ${roomId} created`);
    return room;
  }

  async createWebRtcTransport(roomId, participantId, direction) {
    console.log(`🚚 Creating WebRTC transport for ${participantId} (${direction}) in room ${roomId}`);

    // Ensure room exists
    const room = await this.createRoom(roomId);
    const router = room.router;

    const transportId = `${participantId}_${direction}`;

    // Check if transport already exists and validate its state
    if (this.transports.has(transportId)) {
      const existingTransport = this.transports.get(transportId);

      // Validate transport is usable
      if (existingTransport.closed) {
        console.log(`🔄 Transport ${transportId} exists but is closed, removing and creating new`);
        this.transports.delete(transportId);
      } else if (existingTransport.dtlsState === 'failed') {
        console.log(`🔄 Transport ${transportId} exists but failed, removing and creating new`);
        existingTransport.close();
        this.transports.delete(transportId);
      } else {
        console.log(`🔄 Transport ${transportId} already exists (state: ${existingTransport.dtlsState}), returning existing`);
        return {
          id: existingTransport.id,
          iceParameters: existingTransport.iceParameters,
          iceCandidates: existingTransport.iceCandidates,
          dtlsParameters: existingTransport.dtlsParameters
        };
      }
    }

    // Get announced IP with fallback
    const announcedIp = process.env.MEDIASOUP_ANNOUNCED_IP ||
                       process.env.MEDIASOUP_FALLBACK_IP ||
                       '127.0.0.1';

    console.log(`Transport announced IP configuration:`, {
      MEDIASOUP_ANNOUNCED_IP: process.env.MEDIASOUP_ANNOUNCED_IP,
      MEDIASOUP_FALLBACK_IP: process.env.MEDIASOUP_FALLBACK_IP,
      finalAnnouncedIp: announcedIp
    });

    const transport = await router.createWebRtcTransport({
      listenIps: [
        {
          ip: process.env.MEDIASOUP_LISTEN_IP || '0.0.0.0',
          announcedIp: announcedIp
        }
      ],
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
      initialAvailableOutgoingBitrate: 1000000, // 1Mbps
      // Use proper portRange configuration
      portRange: {
        min: parseInt(process.env.MEDIASOUP_MIN_PORT) || 10000,
        max: parseInt(process.env.MEDIASOUP_MAX_PORT) || 10100
      }
    });

    this.transports.set(transportId, transport);
    console.log(`Transport created and stored with ID: ${transportId}`);

    // Log ICE candidates for debugging
    console.log(`🧊 ICE Candidates for ${transportId}:`, JSON.stringify(transport.iceCandidates, null, 2));
    console.log(`🔑 ICE Parameters for ${transportId}:`, JSON.stringify(transport.iceParameters, null, 2));

    // Single DTLS state change handler
    transport.on('dtlsstatechange', (dtlsState) => {
      console.log(`🔒 Transport ${transportId} DTLS state: ${dtlsState}`);
      if (dtlsState === 'failed') {
        console.error(`❌ DTLS connection failed for transport ${transportId}`);
        this.recordTransportFailure(transportId, `DTLS connection failed`);
      } else if (dtlsState === 'closed') {
        transport.close();
        this.transports.delete(transportId);
        console.log(`Transport ${transportId} closed and removed`);
      }
    });

    // ICE state change handler
    transport.on('icestatechange', (iceState) => {
      console.log(`🧊 Transport ${transportId} ICE state: ${iceState}`);
      if (iceState === 'failed') {
        console.error(`❌ ICE connection failed for transport ${transportId}`);
        this.recordTransportFailure(transportId, `ICE connection failed`);
      }
    });

    // Transport close handler
    transport.on('close', () => {
      console.log(`Transport ${transportId} closed and cleaned up`);
      this.transports.delete(transportId);
    });

    return {
      id: transport.id,
      iceParameters: transport.iceParameters,
      iceCandidates: transport.iceCandidates,
      dtlsParameters: transport.dtlsParameters
    };
  }

  async getRoomRtpCapabilities(roomId) {
    const router = this.routers.get(roomId);
    if (!router) {
      throw new Error(`Room ${roomId} not found`);
    }

    return router.rtpCapabilities;
  }


  async connectTransport(roomId, participantId, direction, dtlsParameters) {
    const transportId = `${participantId}_${direction}`;
    const transport = this.transports.get(transportId);

    if (!transport) {
      throw new Error(`Transport ${transportId} not found`);
    }

    await transport.connect({ dtlsParameters });
    console.log(`Transport ${transportId} connected`);
  }

  async createProducer(roomId, participantId, { kind, rtpParameters, appData }) {
    const transportId = `${participantId}_send`;
    const transport = this.transports.get(transportId);

    if (!transport) {
      throw new Error(`Send transport for participant ${participantId} not found`);
    }

    // Ensure producer appData includes all necessary metadata
    const producerAppData = {
      participantId, // CRITICAL: This is needed for consumer creation
      kind,
      roomId, // Include roomId for debugging
      createdAt: new Date().toISOString(),
      ...appData // Include any additional appData passed from client
    };

    console.log(`🎬 Creating producer with appData:`, {
      participantId,
      kind,
      appData: producerAppData
    });

    const producer = await transport.produce({
      kind,
      rtpParameters,
      appData: producerAppData
    });

    // Store transport reference on the producer for API endpoints
    producer._transportId = transportId;
    producer._transport = transport;

    this.producers.set(producer.id, producer);

    console.log(`🎬 Producer ${producer.id} created with appData:`, {
      appData: producer.appData,
      hasParticipantId: !!producer.appData?.participantId
    });

    producer.on('transportclose', () => {
      console.log(`Producer ${producer.id} transport closed`);
      // Clean up transport references
      producer._transport = null;
      producer._transportId = null;
      this.producers.delete(producer.id);
    });

    // Enhanced producer event handling for simulcast
    if (kind === 'video') {
      producer.on('score', (score) => {
        console.log(`Producer ${producer.id} score:`, score);
      });

      producer.on('videoorientationchange', (videoOrientation) => {
        console.log(`Producer ${producer.id} orientation change:`, videoOrientation);
      });
    }

    // Add producer to room participants
    const room = this.rooms.get(roomId);
    if (room) {
      let participant = room.participants.get(participantId);
      if (!participant) {
        // Participant MUST exist before creating producers
        // This ensures proper order: join-room → createOrUpdateParticipant → create-producer
        console.error(`❌ CRITICAL: Participant ${participantId} not found when creating producer`);
        console.error(`Available participants:`, Array.from(room.participants.keys()));
        console.error(`This indicates a race condition - participant must join room before creating producers`);
        throw new Error(`Participant ${participantId} must join room before creating producers. Call join-room first.`);
      }
      participant.producers.set(kind, producer);
      console.log(`✅ Added producer to participant ${participantId} (${participant.displayName})`);

      // Start recording this participant's audio
      if (kind === 'audio') {
        const recorder = this.recorders.get(roomId);
        if (recorder) {
          recorder.addParticipant(participantId, participant.displayName, producer)
            .catch(err => console.error(`[Recorder] addParticipant error:`, err.message));
        }
      }
    }

    console.log(`Producer ${producer.id} created with simulcast support`);
    return {
      id: producer.id,
      kind: producer.kind,
      type: producer.type,
      rtpParameters: producer.rtpParameters,
      transportId: producer._transportId
    };
  }

  async createConsumer(roomId, participantId, { producerId }, rtpCapabilities, preferredLayers) {
    console.log(`🏭 MEDIASOUP CREATE CONSUMER START:`, {
      roomId,
      participantId,
      producerId,
      hasRtpCapabilities: !!rtpCapabilities,
      preferredLayers
    });

    const router = this.routers.get(roomId);
    const transportId = `${participantId}_recv`;

    console.log(`[GEMINI_DEBUG] Looking for transport with ID: ${transportId}`);
    console.log(`[GEMINI_DEBUG] Available transports:`, Array.from(this.transports.keys()));

    const transport = this.transports.get(transportId);

    console.log(`🏭 Transport and Router check:`, {
      hasRouter: !!router,
      hasTransport: !!transport,
      transportId,
      transportState: transport ? transport.dtlsState : 'N/A',
      iceConnectionState: transport ? transport.iceState : 'N/A'
    });

    if (!router || !transport) {
      const error = `Router or transport not found - Router: ${!!router}, Transport: ${!!transport}`;
      console.error(`🏭 ERROR:`, error);
      throw new Error(error);
    }

    // Note: Transport state validation removed - transport will connect automatically
    // when transport.consume() is called. The DTLS connection happens as part of the
    // consume process, not before it.
    console.log(`🏭 Transport ready for consumer creation (state: ${transport.dtlsState})`);

    const producer = this.producers.get(producerId);

    console.log(`🏭 Producer check:`, {
      producerId,
      hasProducer: !!producer,
      allProducers: Array.from(this.producers.keys()),
      producerState: producer ? { id: producer.id, kind: producer.kind, paused: producer.paused } : 'N/A'
    });

    if (!producer) {
      const error = `Producer with id ${producerId} not found. Available producers: ${Array.from(this.producers.keys()).join(', ')}`;
      console.error(`🏭 ERROR:`, error);
      throw new Error(error);
    }

    // Validate producer state to prevent race conditions
    if (producer.closed) {
      const error = `Producer ${producerId} is closed and cannot be consumed`;
      console.error(`🏭 ERROR:`, error);
      throw new Error(error);
    }

    // Log producer state for debugging
    console.log(`🏭 Producer state validation:`, {
      producerId: producer.id,
      closed: producer.closed,
      paused: producer.paused,
      kind: producer.kind,
      hasAppData: !!producer.appData
    });

    const canConsume = router.canConsume({ producerId: producer.id, rtpCapabilities });
    console.log(`🏭 Can consume check:`, {
      canConsume,
      producerIdCheck: producer.id,
      rtpCapabilitiesPresent: !!rtpCapabilities
    });

    if (!canConsume) {
      const error = 'Cannot consume producer - RTP capabilities mismatch';
      console.error(`🏭 ERROR:`, error);
      throw new Error(error);
    }

    // Extract producer data with fallback handling
    const producerParticipantId = producer.appData?.participantId;
    const kind = producer.appData?.kind || producer.kind;

    console.log(`🏭 Producer appData extraction:`, {
      producerAppData: producer.appData,
      extractedProducerParticipantId: producerParticipantId,
      extractedKind: kind
    });

    if (!producerParticipantId) {
      console.error(`🏭 CRITICAL: Producer ${producerId} missing participantId in appData:`, producer.appData);
      throw new Error(`Producer ${producerId} missing participantId in appData`);
    }

    // CRITICAL: Early duplicate prevention - compute consumerId before creating consumer
    const consumerId = `${participantId}_${producerParticipantId}_${kind}`;
    console.log(`🔍 Checking for existing consumer with ID: ${consumerId}`);

    // Check if consumer already exists
    const existingConsumer = this.consumers.get(consumerId);
    if (existingConsumer) {
      if (existingConsumer.closed) {
        console.log(`🧹 Existing consumer ${consumerId} is closed, cleaning up before recreate`);
        this.consumers.delete(consumerId);
      } else {
        console.log(`🔄 Consumer ${consumerId} already exists and is active, returning existing consumer`);
        // Return existing consumer data instead of creating duplicate
        return {
          id: existingConsumer.id,
          producerId: producer.id,
          kind: existingConsumer.kind,
          rtpParameters: existingConsumer.rtpParameters,
          type: existingConsumer.type,
          supportedCodecPayloadTypes: existingConsumer.supportedCodecPayloadTypes,
          spatialLayers: existingConsumer.spatialLayers,
          temporalLayers: existingConsumer.temporalLayers,
          appData: existingConsumer.appData
        };
      }
    }

    // Enhanced consumer options with simulcast support and proper appData
    const consumerOptions = {
      producerId: producer.id,
      rtpCapabilities,
      paused: true, // Start paused and resume after creation
      appData: {
        participantId, // The consumer participant
        producerParticipantId, // The producer participant - CRITICAL for client-side identification
        kind,
        ...producer.appData // Include all producer metadata
      }
    };

    // Set preferred layers for simulcast
    if (kind === 'video' && preferredLayers) {
      consumerOptions.preferredLayers = {
        spatialLayer: preferredLayers.spatialLayer || 2,
        temporalLayer: preferredLayers.temporalLayer || 2
      };
    }

    console.log(`🏭 Creating consumer with options:`, {
      ...consumerOptions,
      rtpCapabilities: !!consumerOptions.rtpCapabilities,
      appData: consumerOptions.appData
    });

    const consumer = await transport.consume(consumerOptions);

    console.log(`🏭 Consumer created - appData verification:`, {
      hasAppData: !!consumer.appData,
      appData: consumer.appData,
      appDataKeys: consumer.appData ? Object.keys(consumer.appData) : 'none'
    });

    console.log(`🏭 Consumer created successfully:`, {
      consumerId: consumer.id,
      kind: consumer.kind,
      type: consumer.type,
      paused: consumer.paused,
      rtpParameters: !!consumer.rtpParameters
    });

    // Resume the consumer immediately after creation
    try {
      await consumer.resume();
      console.log(`🏭 Consumer ${consumer.id} resumed successfully`);
    } catch (error) {
      console.error(`🏭 Error resuming consumer ${consumer.id}:`, error);
      // Don't throw here, let the consumer continue and retry later
    }

    // consumerId already computed earlier in the method (line 451)
    // CRITICAL: Final safety check before storing - prevent race conditions
    if (this.consumers.has(consumerId)) {
      console.error(`❌ RACE CONDITION: Consumer ${consumerId} was created during processing!`);
      console.error(`This should never happen - early duplicate check should have prevented this`);
      throw new Error(`Duplicate consumer: ${consumerId}`);
    }

    this.consumers.set(consumerId, consumer);

    console.log(`🏭 Consumer stored with key: ${consumerId}, total consumers: ${this.consumers.size}`);

    consumer.on('transportclose', () => {
      console.log(`🏭 Consumer ${consumerId} transport closed`);
      this.consumers.delete(consumerId);
    });

    consumer.on('producerclose', () => {
      console.log(`🏭 Consumer ${consumerId} producer closed`);
      this.consumers.delete(consumerId);
    });

    // Enhanced consumer event handling for quality management
    if (kind === 'video') {
      consumer.on('score', (score) => {
        console.log(`🏭 Consumer ${consumerId} score:`, score);
      });

      consumer.on('layerschange', (layers) => {
        console.log(`🏭 Consumer ${consumerId} layers changed:`, layers);
      });
    }

    // Add consumer to room participant
    const room = this.rooms.get(roomId);
    if (room) {
      let participant = room.participants.get(participantId);
      if (!participant) {
        // Participant MUST exist before creating consumers
        // This ensures proper order: join-room → createOrUpdateParticipant → create-consumer
        console.error(`❌ CRITICAL: Participant ${participantId} not found when creating consumer`);
        console.error(`Available participants:`, Array.from(room.participants.keys()));
        console.error(`This indicates a race condition - participant must join room before creating consumers`);
        throw new Error(`Participant ${participantId} must join room before creating consumers. Call join-room first.`);
      }
      participant.consumers.set(consumerId, consumer);
      console.log(`✅ Consumer added to participant ${participantId} (${participant.displayName}), total consumers: ${participant.consumers.size}`);
    }

    console.log(`🏭 Consumer ${consumerId} created with simulcast support - SUCCESS`);

    const returnData = {
      id: consumer.id,
      producerId: producer.id,
      kind: consumer.kind,
      rtpParameters: consumer.rtpParameters,
      type: consumer.type,
      supportedCodecPayloadTypes: consumer.supportedCodecPayloadTypes,
      spatialLayers: consumer.spatialLayers,
      temporalLayers: consumer.temporalLayers,
      appData: consumer.appData // Include appData with producerParticipantId
    };

    console.log(`🏭 MediasoupService returning:`, {
      hasAppData: 'appData' in returnData,
      appData: returnData.appData,
      returnDataKeys: Object.keys(returnData)
    });

    return returnData;
  }

  async pauseConsumer(roomId, participantId, consumerId) {
    const consumer = this.consumers.get(consumerId);
    if (consumer && !consumer.paused) {
      await consumer.pause();
      console.log(`Consumer ${consumerId} paused`);
    }
  }

  async resumeConsumer(roomId, participantId, consumerId) {
    const consumer = this.consumers.get(consumerId);
    if (consumer && consumer.paused) {
      await consumer.resume();
      console.log(`Consumer ${consumerId} resumed`);
    }
  }

  async removeParticipant(roomId, participantId) {
    const room = this.rooms.get(roomId);
    if (!room) return;

    const participant = room.participants.get(participantId);
    if (!participant) return;

    // Close all producers with error handling
    for (const producer of participant.producers.values()) {
      try {
        if (!producer.closed) {
          producer.close();
        }
        this.producers.delete(producer.id);
        console.log(`✅ Closed producer ${producer.id} for participant ${participantId}`);
      } catch (error) {
        console.warn(`⚠️ Error closing producer ${producer.id}:`, error);
        // Still remove from map even if close fails
        this.producers.delete(producer.id);
      }
    }

    // Close all consumers with error handling
    for (const [consumerId, consumer] of participant.consumers) {
      try {
        if (!consumer.closed) {
          consumer.close();
        }
        this.consumers.delete(consumerId);
        console.log(`✅ Closed consumer ${consumerId} for participant ${participantId}`);
      } catch (error) {
        console.warn(`⚠️ Error closing consumer ${consumerId}:`, error);
        // Still remove from map even if close fails
        this.consumers.delete(consumerId);
      }
    }

    // Close transports with error handling
    const sendTransportId = `${participantId}_send`;
    const recvTransportId = `${participantId}_recv`;

    [sendTransportId, recvTransportId].forEach(transportId => {
      const transport = this.transports.get(transportId);
      if (transport) {
        try {
          if (!transport.closed) {
            transport.close();
          }
          this.transports.delete(transportId);
          console.log(`✅ Closed transport ${transportId} for participant ${participantId}`);
        } catch (error) {
          console.warn(`⚠️ Error closing transport ${transportId}:`, error);
          // Still remove from map even if close fails
          this.transports.delete(transportId);
        }
      }
    });

    // Stop recording this participant
    const recorder = this.recorders.get(roomId);
    if (recorder) recorder.removeParticipant(participantId);

    // Remove from room
    room.participants.delete(participantId);

    console.log(`Participant ${participantId} removed from room ${roomId}`);

    // Clean up any orphaned resources
    //await this.cleanupOrphanedResources();

    // Close room if empty
    if (room.participants.size === 0) {
      await this.closeRoom(roomId);
    }
  }

  async cleanupOrphanedResources() {
    console.log('🧹 Starting orphaned resource cleanup...');

    // Clean up orphaned producers
    const orphanedProducers = [];
    for (const [producerId, producer] of this.producers.entries()) {
      if (producer.closed) {
        orphanedProducers.push(producerId);
      }
    }

    orphanedProducers.forEach(producerId => {
      console.log(`🧹 Cleaning up orphaned producer: ${producerId}`);
      this.producers.delete(producerId);
    });

    // Clean up orphaned consumers
    const orphanedConsumers = [];
    for (const [consumerId, consumer] of this.consumers.entries()) {
      if (consumer.closed) {
        orphanedConsumers.push(consumerId);
      }
    }

    orphanedConsumers.forEach(consumerId => {
      console.log(`🧹 Cleaning up orphaned consumer: ${consumerId}`);
      this.consumers.delete(consumerId);
    });

    // Clean up orphaned transports
    const orphanedTransports = [];
    for (const [transportId, transport] of this.transports.entries()) {
      if (transport.closed) {
        orphanedTransports.push(transportId);
      }
    }

    orphanedTransports.forEach(transportId => {
      console.log(`🧹 Cleaning up orphaned transport: ${transportId}`);
      this.transports.delete(transportId);
    });

    if (orphanedProducers.length > 0 || orphanedConsumers.length > 0 || orphanedTransports.length > 0) {
      console.log(`🧹 Cleaned up ${orphanedProducers.length} producers, ${orphanedConsumers.length} consumers, ${orphanedTransports.length} transports`);
    }
  }

  async closeRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return;

    // Remove all participants (stops their recordings too)
    for (const participantId of room.participants.keys()) {
      await this.removeParticipant(roomId, participantId);
    }

    // Close router
    const router = this.routers.get(roomId);
    if (router) {
      router.close();
      this.routers.delete(roomId);
    }

    this.rooms.delete(roomId);
    console.log(`Room ${roomId} closed`);

    // Kick off transcription async — fires regardless of how the room closed
    this._finalizeRecording(roomId);
  }

  _finalizeRecording(roomId) {
    const recorder = this.recorders.get(roomId);
    if (!recorder) return;

    this.recorders.delete(roomId);

    recorder.finalize(process.env.ASSEMBLYAI_API_KEY)
      .then(result => {
        if (result) {
          this.transcriptions.set(roomId, result);
          console.log(`[Recorder] Transcription stored for room ${roomId}`);
        }
      })
      .catch(err => console.error(`[Recorder] Finalization failed for room ${roomId}:`, err.message));
  }

  // Called by the explicit close endpoint — room may still be open (participants present)
  async finalizeRoomRecording(roomId) {
    // closeRoom already triggers _finalizeRecording, so this is a no-op if room was
    // already closed. If called before closeRoom (explicit host close), delegate there.
    const room = this.rooms.get(roomId);
    if (room) {
      // Room still open — closeRoom will handle finalization
      return;
    }
    // Room already closed — check if transcription is pending
    this._finalizeRecording(roomId);
  }

  getTranscription(roomId) {
    return this.transcriptions.get(roomId) || null;
  }

  getRoomParticipants(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return [];

    const participants = Array.from(room.participants.values()).map(participant => {
      // Log participant data to debug displayName issues
      if (!participant.displayName || participant.displayName === 'Unknown User') {
        console.warn(`⚠️ getRoomParticipants - Missing displayName for participant:`, {
          id: participant.id,
          userId: participant.userId,
          displayName: participant.displayName,
          hasDisplayName: !!participant.displayName
        });
      }

      return {
        id: participant.id,
        userId: participant.userId || null,
        displayName: participant.displayName || 'Unknown User',
        joinedAt: participant.joinedAt,
        producers: Array.from(participant.producers.values()).map(producer => ({
          id: producer.id,
          kind: producer.kind
        })),
        consumers: participant.consumers.size
      };
    });

    console.log(`📊 getRoomParticipants called for room ${roomId}:`,
      participants.map(p => ({ id: p.id, displayName: p.displayName }))
    );

    return participants;
  }

  findParticipantByUserId(roomId, userId) {
    const room = this.rooms.get(roomId);
    if (!room || !userId) return null;

    for (const [participantId, participant] of room.participants.entries()) {
      if (participant.userId === userId) {
        return {
          id: participantId,
          userId: participant.userId,
          displayName: participant.displayName,
          joinedAt: participant.joinedAt,
          producers: Array.from(participant.producers.keys()),
          consumers: participant.consumers.size
        };
      }
    }
    return null;
  }

  createOrUpdateParticipant(roomId, participantId, userId, displayName, meetingId) {
    const room = this.rooms.get(roomId);
    if (!room) return null;

    // Validate displayName
    if (!displayName || displayName.trim() === '' || displayName === 'Unknown User') {
      console.error(`❌ createOrUpdateParticipant called with invalid displayName:`, {
        participantId,
        userId,
        displayName,
        meetingId
      });
    }

    let participant = room.participants.get(participantId);
    if (!participant) {
      participant = {
        id: participantId,
        userId: userId,
        displayName: displayName,
        meetingId: meetingId,
        producers: new Map(),
        consumers: new Map(),
        joinedAt: new Date()
      };
      room.participants.set(participantId, participant);
      console.log(`✅ Created participant ${participantId} for user ${userId} with displayName: "${displayName}"`);
    } else {
      // Update participant info
      participant.userId = userId;
      participant.displayName = displayName;
      participant.meetingId = meetingId;
      console.log(`✅ Updated participant ${participantId} for user ${userId} with displayName: "${displayName}"`);
    }

    return participant;
  }

  getRoomStats(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return null;

    return {
      id: roomId,
      createdAt: room.createdAt,
      participants: room.participants.size,
      producers: this.producers.size,
      consumers: this.consumers.size,
      transports: this.transports.size
    };
  }

  async getProducerStats(producerId) {
    console.log(`🔍 Getting stats for producer ${producerId}`);
    console.log(`📊 Total producers: ${this.producers.size}`);
    console.log(`📊 Producer IDs: ${Array.from(this.producers.values()).map(p => p.id).join(', ')}`);

    const producer = Array.from(this.producers.values()).find(p => p.id === producerId);
    if (!producer) {
      console.error(`❌ Producer ${producerId} not found`);
      return null;
    }

    console.log(`📊 Producer found - Kind: ${producer.kind}, Closed: ${producer.closed}, Paused: ${producer.paused}`);

    try {
      const stats = await producer.getStats();
      console.log(`📊 Producer stats retrieved: ${JSON.stringify(stats, null, 2)}`);

      if (!stats || stats.length === 0) {
        console.warn(`⚠️ Producer ${producerId} returned empty stats - possible inactive producer`);

        // Additional producer diagnostics
        console.log(`🔍 Producer diagnostic info:`, {
          id: producer.id,
          kind: producer.kind,
          closed: producer.closed,
          paused: producer.paused,
          rtpParameters: producer.rtpParameters ? 'Present' : 'Missing',
          transportId: producer.transport ? producer.transport.id : 'No transport'
        });
      }

      return stats;
    } catch (error) {
      console.error(`❌ Error getting producer stats for ${producerId}:`, error);
      throw error;
    }
  }

  async getConsumerStats(consumerId) {
    const consumer = Array.from(this.consumers.values()).find(c => c.id === consumerId);
    if (!consumer) return null;

    return await consumer.getStats();
  }

  async restartIce(transportId) {
    const transport = this.transports.get(transportId);
    if (!transport) {
      throw new Error(`Transport ${transportId} not found`);
    }
    console.log(`Restarting ICE for transport ${transportId}`);
    const iceParameters = await transport.restartIce();
    return iceParameters;
  }

  // Quality layer management methods
  async setConsumerPreferredLayers(roomId, participantId, consumerId, spatialLayer, temporalLayer) {
    const consumerKey = `${participantId}_${consumerId.split('_')[1]}_${consumerId.split('_')[2]}`;
    const consumer = this.consumers.get(consumerKey) ||
                     Array.from(this.consumers.values()).find(c => c.id === consumerId);

    if (!consumer) {
      throw new Error(`Consumer ${consumerId} not found`);
    }

    if (consumer.kind === 'video') {
      await consumer.setPreferredLayers({
        spatialLayer: spatialLayer,
        temporalLayer: temporalLayer
      });
      console.log(`Set preferred layers for consumer ${consumerId}:`, { spatialLayer, temporalLayer });
    }
  }

  async setConsumerPriority(roomId, participantId, consumerId, priority) {
    const consumerKey = `${participantId}_${consumerId.split('_')[1]}_${consumerId.split('_')[2]}`;
    const consumer = this.consumers.get(consumerKey) ||
                     Array.from(this.consumers.values()).find(c => c.id === consumerId);

    if (!consumer) {
      throw new Error(`Consumer ${consumerId} not found`);
    }

    await consumer.setPriority(priority);
    console.log(`Set priority for consumer ${consumerId}: ${priority}`);
  }

  async getProducerById(producerId) {
    return Array.from(this.producers.values()).find(p => p.id === producerId);
  }

  async getConsumerById(consumerId) {
    return Array.from(this.consumers.values()).find(c => c.id === consumerId);
  }

  // Transport validation helper
  getTransportSafe(transportId) {
    const transport = this.transports.get(transportId);

    if (!transport) {
      throw new Error(`Transport ${transportId} not found. Call create-transport first.`);
    }

    if (transport.closed) {
      throw new Error(`Transport ${transportId} is closed. Cannot be used.`);
    }

    if (transport.dtlsState === 'failed') {
      throw new Error(`Transport ${transportId} has failed. Try creating a new transport.`);
    }

    return transport;
  }

  // Enhanced room statistics with quality metrics
  getRoomStatsDetailed(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return null;

    const participants = Array.from(room.participants.entries()).map(([participantId, participant]) => {
      return {
        id: participantId,
        userId: participant.userId,
        displayName: participant.displayName,
        joinedAt: participant.joinedAt,
        producers: Array.from(participant.producers.keys()).map(kind => {
          const producer = participant.producers.get(kind);
          return {
            kind,
            id: producer.id,
            type: producer.type,
            paused: producer.paused,
            score: producer.score
          };
        }),
        consumers: Array.from(participant.consumers.keys()).map(consumerId => {
          const consumer = participant.consumers.get(consumerId);
          return {
            id: consumer.id,
            kind: consumer.kind,
            type: consumer.type,
            paused: consumer.paused,
            spatialLayers: consumer.spatialLayers,
            temporalLayers: consumer.temporalLayers,
            score: consumer.score
          };
        })
      };
    });

    return {
      id: roomId,
      createdAt: room.createdAt,
      participants,
      totalProducers: this.producers.size,
      totalConsumers: this.consumers.size,
      totalTransports: this.transports.size
    };
  }

  // Bandwidth optimization methods
  async optimizeParticipantBandwidth(roomId, participantId, maxBitrate) {
    const room = this.rooms.get(roomId);
    if (!room) return;

    const participant = room.participants.get(participantId);
    if (!participant) return;

    // Set max bitrate for all video consumers of this participant
    for (const [consumerId, consumer] of participant.consumers) {
      if (consumer.kind === 'video') {
        try {
          await consumer.setPreferredLayers({
            spatialLayer: maxBitrate > 500000 ? 2 : maxBitrate > 200000 ? 1 : 0,
            temporalLayer: maxBitrate > 500000 ? 2 : maxBitrate > 200000 ? 1 : 0
          });
          console.log(`Optimized bandwidth for consumer ${consumerId}, bitrate: ${maxBitrate}`);
        } catch (error) {
          console.warn(`Error optimizing bandwidth for consumer ${consumerId}:`, error);
        }
      }
    }
  }

  // Get all participants consuming from a specific producer
  getConsumersForProducer(roomId, producerParticipantId, kind) {
    const room = this.rooms.get(roomId);
    if (!room) return [];

    const consumers = [];
    for (const [participantId, participant] of room.participants) {
      if (participantId !== producerParticipantId) {
        const consumerId = `${participantId}_${producerParticipantId}_${kind}`;
        const consumer = participant.consumers.get(consumerId);
        if (consumer) {
          consumers.push({
            participantId,
            consumerId,
            consumer
          });
        }
      }
    }
    return consumers;
  }

  // Enhanced health and diagnostics methods
  getDetailedStats() {
    const stats = {
      workers: this.worker ? 1 : 0,
      routers: this.routers.size,
      rooms: this.rooms.size,
      transports: {
        total: this.transports.size,
        connected: 0,
        failed: 0,
        connecting: 0,
        closed: 0
      },
      producers: this.producers.size,
      consumers: this.consumers.size,
      participants: this.getTotalParticipants()
    };

    // Count transport states
    for (const transport of this.transports.values()) {
      if (transport.closed) {
        stats.transports.closed++;
        continue;
      }

      switch (transport.dtlsState || transport.connectionState) {
        case 'connected':
          stats.transports.connected++;
          break;
        case 'failed':
          stats.transports.failed++;
          break;
        case 'connecting':
          stats.transports.connecting++;
          break;
        default:
          // Handle other states like 'new', 'closed'
          break;
      }
    }

    return stats;
  }

  getNetworkConfig() {
    return {
      announcedIp: process.env.MEDIASOUP_ANNOUNCED_IP || process.env.MEDIASOUP_FALLBACK_IP || 'not-configured',
      fallbackIp: process.env.MEDIASOUP_FALLBACK_IP || 'not-configured',
      listenIp: process.env.MEDIASOUP_LISTEN_IP || '0.0.0.0',
      rtcPorts: {
        min: parseInt(process.env.MEDIASOUP_MIN_PORT) || 10000,
        max: parseInt(process.env.MEDIASOUP_MAX_PORT) || 10100,
        range: (parseInt(process.env.MEDIASOUP_MAX_PORT) || 10100) - (parseInt(process.env.MEDIASOUP_MIN_PORT) || 10000) + 1
      },
      corsOrigins: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : ['*']
    };
  }

  getMediaCodecs() {
    // Extract the supported codecs from our router configuration
    const audioCodecs = [
      {
        kind: 'audio',
        mimeType: 'audio/opus',
        clockRate: 48000,
        channels: 2,
        features: ['useinbandfec', 'usedtx']
      }
    ];

    const videoCodecs = [
      {
        kind: 'video',
        mimeType: 'video/VP8',
        clockRate: 90000,
        features: ['simulcast']
      },
      {
        kind: 'video',
        mimeType: 'video/VP9',
        clockRate: 90000,
        features: ['simulcast', 'svc']
      },
      {
        kind: 'video',
        mimeType: 'video/h264',
        clockRate: 90000,
        profiles: ['4d0032', '42e01f'],
        features: ['simulcast']
      }
    ];

    return {
      audioCodecs,
      videoCodecs,
      totalCodecs: audioCodecs.length + videoCodecs.length
    };
  }

  getDiagnostics() {
    const diagnostics = {
      workerHealth: this.worker && !this.worker.closed ? 'healthy' : 'unhealthy',
      lastError: this.lastError || null,
      lastTransportFailure: this.lastTransportFailure || null,
      commonIssues: [],
      loadBalancerCheck: 'unknown',
      recommendations: [],
      uptime: this.startTime ? Date.now() - this.startTime : 0
    };

    // Check for common configuration issues
    const announcedIp = process.env.MEDIASOUP_ANNOUNCED_IP;
    const fallbackIp = process.env.MEDIASOUP_FALLBACK_IP;

    if (!announcedIp || announcedIp.includes('status.hostIP')) {
      diagnostics.commonIssues.push('MediaSoup announced IP not properly configured');
      diagnostics.recommendations.push('Set MEDIASOUP_ANNOUNCED_IP to LoadBalancer external IP');
    }

    // Check if announced IP matches expected LoadBalancer IP from environment
    const expectedLoadBalancerIp = process.env.MEDIASOUP_EXPECTED_IP || process.env.MEDIASOUP_ANNOUNCED_IP;
    if (expectedLoadBalancerIp && announcedIp === expectedLoadBalancerIp) {
      diagnostics.loadBalancerCheck = 'OK';
    } else if (expectedLoadBalancerIp && announcedIp && announcedIp !== expectedLoadBalancerIp) {
      diagnostics.loadBalancerCheck = 'IP_MISMATCH';
      diagnostics.recommendations.push(`Verify LoadBalancer IP: expected ${expectedLoadBalancerIp}, got ${announcedIp}`);
    }

    // Check transport health
    if (this.transports.size > 0) {
      const failedTransports = Array.from(this.transports.values())
        .filter(t => t.dtlsState === 'failed' || t.connectionState === 'failed').length;

      if (failedTransports > 0) {
        diagnostics.commonIssues.push(`${failedTransports} transport(s) in failed state`);
        diagnostics.recommendations.push('Check firewall rules for UDP ports 10000-10100');
      }
    }

    // Check port range configuration
    const minPort = parseInt(process.env.MEDIASOUP_MIN_PORT) || 10000;
    const maxPort = parseInt(process.env.MEDIASOUP_MAX_PORT) || 10100;
    const portRange = maxPort - minPort + 1;

    if (portRange < 10) {
      diagnostics.commonIssues.push('Port range may be too narrow for multiple connections');
      diagnostics.recommendations.push('Consider expanding UDP port range');
    }

    // Check SSL configuration
    const useSSL = process.env.USE_SSL === 'true' || process.env.HTTPS === 'true';
    if (!useSSL && process.env.NODE_ENV === 'production') {
      diagnostics.commonIssues.push('SSL not enabled in production environment');
      diagnostics.recommendations.push('Enable SSL for production deployment');
    }

    return diagnostics;
  }

  getTotalParticipants() {
    return Array.from(this.rooms.values())
      .reduce((total, room) => total + (room.participants ? room.participants.size : 0), 0);
  }

  // Track errors and failures for diagnostics
  recordError(error, context = 'unknown') {
    this.lastError = {
      message: error.message,
      context,
      timestamp: new Date().toISOString()
    };
    console.error(`[DIAGNOSTICS] Error recorded: ${context} - ${error.message}`);
  }

  recordTransportFailure(transportId, reason) {
    this.lastTransportFailure = {
      transportId,
      reason,
      timestamp: new Date().toISOString()
    };
    console.error(`[DIAGNOSTICS] Transport failure recorded: ${transportId} - ${reason}`);
  }

  // Initialize start time for uptime calculation
  initializeStartTime() {
    this.startTime = Date.now();
  }
}

module.exports = MediasoupService;
