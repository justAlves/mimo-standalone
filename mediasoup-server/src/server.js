require('dotenv').config();
const express = require('express');
const { createServer } = require('http');
const { createServer: createHttpsServer } = require('https');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const { WebSocket: WSClient, WebSocketServer } = require('ws');
const cors = require('cors');
const MediasoupService = require('./MediasoupService');
const deepl = require('deepl-node')

const app = express();

// Create server based on environment
let server;
const isProduction = process.env.NODE_ENV === 'production';
const useSSL = process.env.USE_SSL === 'true' || isProduction;

if (useSSL) {
  try {
    const options = {
      key: fs.readFileSync(process.env.SSL_KEY_FILE || path.join(__dirname, '../../ssl_local/mimo-local.key')),
      cert: fs.readFileSync(process.env.SSL_CERT_FILE || path.join(__dirname, '../../ssl_local/mimo-local.crt'))
    };
    server = createHttpsServer(options, app);
    console.log('Using HTTPS server with SSL certificates');
  } catch (error) {
    console.warn('SSL certificates not found, falling back to HTTP:', error.message);
    server = createServer(app);
  }
} else {
  server = createServer(app);
  console.log('Using HTTP server for development');
}

const io = new Server(server, {
  cors: {
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : ["*"],
    methods: ["GET", "POST"],
    credentials: true
  }
});

// Initialize mediasoup service
const mediasoupService = new MediasoupService();

// Initialize deepl
const translator = new deepl.Translator(process.env.DEEPL_API_KEY || "")

// Middleware
app.use(cors({
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : ["*"],
  credentials: true
}));
app.use(express.json());

// Enhanced health check endpoint
app.get('/health', (req, res) => {
  try {
    const detailed = req.query.detailed === 'true';

    // Basic health information
    const healthData = {
      status: 'healthy',
      service: 'mediasoup-service',
      timestamp: new Date().toISOString(),
      environment: {
        nodeEnv: process.env.NODE_ENV || 'development',
        ssl: process.env.USE_SSL === 'true' || process.env.HTTPS === 'true',
        port: process.env.PORT || 3001
      }
    };

    if (detailed) {
      // Get comprehensive information when requested
      const stats = mediasoupService.getDetailedStats();
      const networkConfig = mediasoupService.getNetworkConfig();
      const mediaCodecs = mediasoupService.getMediaCodecs();
      const diagnostics = mediasoupService.getDiagnostics();

      healthData.configuration = {
        network: networkConfig,
        mediaCodecs: mediaCodecs,
        workerSettings: {
          logLevel: 'debug',
          rtcMinPort: parseInt(process.env.MEDIASOUP_MIN_PORT) || 10000,
          rtcMaxPort: parseInt(process.env.MEDIASOUP_MAX_PORT) || 10100
        }
      };

      healthData.resources = {
        workers: stats.workers,
        routers: stats.routers,
        rooms: stats.rooms,
        participants: stats.participants,
        transports: stats.transports,
        producers: stats.producers,
        consumers: stats.consumers
      };

      healthData.diagnostics = diagnostics;

      // Adjust status based on diagnostics
      if (diagnostics.workerHealth !== 'healthy' || diagnostics.commonIssues.length > 0) {
        healthData.status = 'degraded';
      }

      if (stats.transports.failed > stats.transports.connected) {
        healthData.status = 'unhealthy';
      }
    } else {
      // Basic information for load balancer health checks
      healthData.resources = {
        rooms: mediasoupService.rooms.size,
        participants: mediasoupService.getTotalParticipants()
      };

      // Basic status check
      if (!mediasoupService.worker || mediasoupService.worker.closed) {
        healthData.status = 'unhealthy';
      }
    }

    // Set appropriate HTTP status code
    const httpStatus = healthData.status === 'unhealthy' ? 503 : 200;
    res.status(httpStatus).json(healthData);

  } catch (error) {
    console.error('Health check error:', error);
    res.status(500).json({
      status: 'error',
      service: 'mediasoup-service',
      timestamp: new Date().toISOString(),
      error: error.message
    });
  }
});

// ICE connectivity test endpoint
app.get('/health/ice-test', (req, res) => {
  try {
    const networkConfig = mediasoupService.getNetworkConfig();
    const diagnostics = mediasoupService.getDiagnostics();

    const iceTest = {
      status: 'testing',
      timestamp: new Date().toISOString(),
      announcedIp: networkConfig.announcedIp,
      loadBalancerIp: process.env.MEDIASOUP_ANNOUNCED_IP || networkConfig.announcedIp,
      iceServers: networkConfig.iceServers,
      portRange: networkConfig.rtcPorts,
      connectivity: {
        loadBalancerCheck: diagnostics.loadBalancerCheck,
        transportHealth: {
          total: mediasoupService.transports.size,
          healthy: Array.from(mediasoupService.transports.values())
            .filter(t => !t.closed && (t.dtlsState === 'connected' || t.connectionState === 'connected')).length,
          failed: Array.from(mediasoupService.transports.values())
            .filter(t => t.dtlsState === 'failed' || t.connectionState === 'failed').length
        }
      },
      recommendations: diagnostics.recommendations
    };

    // Simple connectivity status
    if (iceTest.connectivity.loadBalancerCheck === 'OK' && iceTest.connectivity.transportHealth.failed === 0) {
      iceTest.status = 'healthy';
    } else if (iceTest.connectivity.transportHealth.failed > iceTest.connectivity.transportHealth.healthy) {
      iceTest.status = 'unhealthy';
    } else {
      iceTest.status = 'degraded';
    }

    res.json(iceTest);
  } catch (error) {
    console.error('ICE test error:', error);
    res.status(500).json({
      status: 'error',
      timestamp: new Date().toISOString(),
      error: error.message
    });
  }
});

// Room stats endpoint
app.get('/rooms/:roomId/stats', (req, res) => {
  const { roomId } = req.params;
  const stats = mediasoupService.getRoomStats(roomId);

  if (!stats) {
    return res.status(404).json({ error: 'Room not found' });
  }

  res.json(stats);
});

// Detailed room stats endpoint
app.get('/rooms/:roomId/stats/detailed', (req, res) => {
  const { roomId } = req.params;
  const stats = mediasoupService.getRoomStatsDetailed(roomId);

  if (!stats) {
    return res.status(404).json({ error: 'Room not found' });
  }

  res.json(stats);
});

// Producer stats endpoint
app.get('/producers', async (req, res) => {
  try {
    const producers = Array.from(mediasoupService.producers.values()).map(p => ({
      id: p.id,
      kind: p.kind,
      closed: p.closed,
      paused: p.paused,
      transportId: p._transportId || null,
      appData: p.appData
    }));

    res.json(producers);
  } catch (error) {
    console.error('Error getting producers list:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/producers/:producerId/stats', async (req, res) => {
  try {
    const { producerId } = req.params;
    const stats = await mediasoupService.getProducerStats(producerId);

    if (!stats) {
      return res.status(404).json({ error: 'Producer not found' });
    }

    res.json(stats);
  } catch (error) {
    console.error('Error getting producer stats:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Consumer stats endpoint
app.get('/consumers/:consumerId/stats', async (req, res) => {
  try {
    const { consumerId } = req.params;
    const stats = await mediasoupService.getConsumerStats(consumerId);

    if (!stats) {
      return res.status(404).json({ error: 'Consumer not found' });
    }

    res.json(stats);
  } catch (error) {
    console.error('Error getting consumer stats:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Bandwidth optimization endpoint
app.put('/rooms/:roomId/participants/:participantId/bandwidth', async (req, res) => {
  try {
    const { roomId, participantId } = req.params;
    const { maxBitrate } = req.body;

    if (!maxBitrate || maxBitrate < 0) {
      return res.status(400).json({ error: 'Invalid maxBitrate' });
    }

    await mediasoupService.optimizeParticipantBandwidth(roomId, participantId, maxBitrate);
    res.json({ success: true, message: 'Bandwidth optimized' });
  } catch (error) {
    console.error('Error optimizing bandwidth:', error);
    res.status(500).json({ error: error.message });
  }
});

// Close room endpoint - called by backend when meeting ends
app.post('/api/rooms/:roomId/close', async (req, res) => {
  const { roomId } = req.params;
  console.log(`Received request to close room: ${roomId}`);

  try {
    const room = mediasoupService.rooms.get(roomId);
    if (!room) {
      console.log(`Room ${roomId} not found, may already be closed`);
      return res.json({ success: true, message: 'Room not found or already closed' });
    }

    // Broadcast meeting-ended event before closing
    io.to(roomId).emit('meeting-ended', {
      roomId,
      reason: 'meeting-ended-by-host',
      timestamp: new Date().toISOString()
    });

    // closeRoom stops recordings and kicks off transcription async
    await mediasoupService.closeRoom(roomId);

    console.log(`Room ${roomId} closed. Transcription processing in background.`);
    res.json({ success: true, message: 'Room closed. Transcription processing in background.' });
  } catch (error) {
    console.error(`Error closing room ${roomId}:`, error);
    res.status(500).json({ success: false, error: error.message });
  }
});

const fss = require('fs');
const pathh = require('path');

function readTranscriptionsDir() {
  const dir = pathh.join(process.cwd(), 'transcriptions');
  if (!fss.existsSync(dir)) return [];
  return fss.readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      try {
        return JSON.parse(fss.readFileSync(pathh.join(dir, f), 'utf8'));
      } catch { return null; }
    })
    .filter(Boolean);
}

function latestForRoom(roomId) {
  const all = readTranscriptionsDir().filter(d => d.roomId === roomId);
  if (!all.length) return null;
  return all.sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt))[0];
}

// List all saved transcriptions (one entry per session, newest first)
app.get('/api/transcriptions', (req, res) => {
  try {
    const list = readTranscriptionsDir()
      .map(data => ({
        roomId: data.roomId,
        recordedAt: data.recordedAt,
        finalizedAt: data.finalizedAt,
        participants: data.participants,
        durationSeconds: data.transcript?.audio_duration ?? null,
        textPreview: (data.transcript?.text ?? '').slice(0, 120),
      }))
      .sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt));
    res.json(list);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Fetch latest transcription for a room (poll after meeting ends)
app.get('/api/transcriptions/:roomId', (req, res) => {
  const { roomId } = req.params;

  // In-memory: only present for the current/most-recent session
  const inMemory = mediasoupService.getTranscription(roomId);
  if (inMemory) return res.json({ status: 'completed', ...inMemory });

  // Fall back to most recent saved file for this roomId
  const saved = latestForRoom(roomId);
  if (saved) return res.json({ status: 'completed', ...saved });

  res.json({ status: 'processing' });
});

// AssemblyAI WebSocket proxy
const wss = new WebSocketServer({ noServer: true });

server.prependListener('upgrade', (request, socket, head) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (pathname !== '/transcript/ws') return;

  const params = new URL(request.url, 'http://localhost').searchParams;
  const assemblyUrl = `wss://streaming.assemblyai.com/v3/ws?${params.toString()}`;

  console.log(`[Transcript] Proxying to AssemblyAI: ${assemblyUrl}`);

  const assemblyWs = new WSClient(assemblyUrl, {
    headers: { Authorization: process.env.ASSEMBLYAI_API_KEY },
  });

  assemblyWs.on('open', () => {
    wss.handleUpgrade(request, socket, head, (clientWs) => {
      clientWs.on('message', (data, isBinary) => {
        if (assemblyWs.readyState === WSClient.OPEN) assemblyWs.send(data, { binary: isBinary });
      });
      assemblyWs.on('message', (data, isBinary) => {
        if (clientWs.readyState === WSClient.OPEN) clientWs.send(data, { binary: isBinary });
      });
      clientWs.on('close', () => assemblyWs.close());
      assemblyWs.on('close', () => {
        if (clientWs.readyState === WSClient.OPEN) clientWs.close();
      });
    });
  });

  assemblyWs.on('error', (err) => {
    console.error('[Transcript] AssemblyAI WS error:', err.message);
    socket.destroy();
  });
});

// Socket.IO connection handling
io.on('connection', (socket) => {
  console.log(`Client connected: ${socket.id}`);

  let currentRoomId = null;
  let currentParticipantId = null;

  socket.on('join-room', async (data, callback) => {
    try {
      const { roomId, participantId, userId, displayName, meetingId } = data;

      // Validate required fields
      if (!roomId || !participantId) {
        console.error('❌ Missing required fields:', { roomId, participantId });
        callback({ success: false, error: 'roomId and participantId are required' });
        return;
      }

      // Validate user session data
      if (!userId || !displayName) {
        console.error('❌ Missing user session data:', {
          participantId,
          userId: userId ? 'present' : 'missing',
          displayName: displayName ? 'present' : 'missing'
        });
        callback({ success: false, error: 'userId and displayName are required for participant identification' });
        return;
      }

      console.log(`✅ join-room validation passed:`, {
        roomId,
        participantId,
        userId,
        displayName,
        meetingId: meetingId || 'none'
      });

      currentRoomId = roomId;
      currentParticipantId = participantId;
      socket.participantId = participantId; // Store participantId on the socket

      // Store user session information
      socket.userId = userId;
      socket.displayName = displayName;
      socket.meetingId = meetingId;

      // If a participant with the same ID already exists, it's a reconnection.
      // We must clean up the old participant's state completely before proceeding.
      const roomParticipants = mediasoupService.getRoomParticipants(roomId);
      if (roomParticipants.some(p => p.id === participantId)) {
        console.log(`Participant ${participantId} already exists in room ${roomId}. This is a reconnection. Cleaning up old state...`);

        // Notify others BEFORE cleanup to prevent consume attempts during cleanup
        socket.to(roomId).emit('participant-left', {
          participantId: participantId,
          reason: 'reconnection',
          timestamp: new Date().toISOString()
        });

        // Perform cleanup
        await mediasoupService.removeParticipant(roomId, participantId);

        // Small delay to ensure cleanup is complete
        await new Promise(resolve => setTimeout(resolve, 100));

        console.log(`Cleanup for ${participantId} complete.`);
      }

      // Join socket room
      socket.join(roomId);

      // Create mediasoup room if it doesn't exist
      await mediasoupService.createRoom(roomId);

      const room = mediasoupService.rooms.get(roomId)

      if(room.audioLevelObserver && !room._observerListening){
        room._observerListening = true;

        room.audioLevelObserver.on('volumes', (volumes) => {
          const speakers = volumes.map(({ producer, volume }) => {
            const participant = room.participants.get(producer.appData.participantId);
            return {
              participantId: producer.appData.participantId,
              displayName: participant?.displayName,
              volume,
            };
          });
          io.to(roomId).emit('speaking', { speakers })
        });

        room.audioLevelObserver.on('silence', () => {
          io.to(roomId).emit('speaking', { speakers: [] })
        });
      }

      // Create or update participant with user session binding
      mediasoupService.createOrUpdateParticipant(roomId, participantId, userId, displayName, meetingId);

      // Get RTP capabilities
      const rtpCapabilities = await mediasoupService.getRoomRtpCapabilities(roomId);

      console.log(`User ${userId} (${displayName}) joined room ${roomId} as participant ${participantId}`);

      // Notify other participants with user session info
      socket.to(roomId).emit('participant-joined', {
        participantId,
        userId,
        displayName,
        meetingId,
        timestamp: new Date().toISOString()
      });

      callback({
        success: true,
        rtpCapabilities,
        participants: mediasoupService.getRoomParticipants(roomId)
      });

    } catch (error) {
      console.error('Error joining room:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('create-transport', async (data, callback) => {
    try {
      console.log(`🚚 SERVER CREATE-TRANSPORT REQUEST:`, {
        socketId: socket.id,
        roomId: data.roomId,
        participantId: data.participantId,
        direction: data.direction
      });

      const { roomId, participantId, direction } = data;

      const transportOptions = await mediasoupService.createWebRtcTransport(
        roomId,
        participantId,
        direction
      );

      console.log(`🚚 SERVER Transport created successfully for ${participantId} (${direction}):`, {
        transportId: transportOptions.id,
        hasIceParams: !!transportOptions.iceParameters,
        hasIceCandidates: !!transportOptions.iceCandidates,
        hasDtlsParams: !!transportOptions.dtlsParameters
      });

      callback({ success: true, ...transportOptions });

    } catch (error) {
      console.error('Error creating transport:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('connect-transport', async (data, callback) => {
    try {
      const { roomId, participantId, direction, dtlsParameters } = data;

      await mediasoupService.connectTransport(
        roomId,
        participantId,
        direction,
        dtlsParameters
      );

      console.log(`Transport connected for ${participantId} (${direction})`);
      callback({ success: true });

    } catch (error) {
      console.error('Error connecting transport:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('create-producer', async (data, callback) => {
    try {
      const { roomId, participantId, kind, rtpParameters } = data;

      const producer = await mediasoupService.createProducer(
        roomId,
        participantId,
        { kind, rtpParameters }
      );

      console.log(`Producer created for ${participantId} (${kind})`);

      // Notify other participants about new producer
      socket.to(roomId).emit('new-producer', {
        participantId,
        producerId: producer.id,
        kind,
        timestamp: new Date().toISOString()
      });

      callback({ success: true, ...producer });

      if (kind === 'audio') {
        const room = mediasoupService.rooms.get(roomId);
        if (room?.audioLevelObserver) {
          const producerObj = mediasoupService.producers.get(producer.id);
          await room.audioLevelObserver.addProducer({ producerId: producer.id });
          console.log(`AudioLevelObserver: added producer ${producer.id}`);
        }
      }

    } catch (error) {
      console.error('Error creating producer:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('create-consumer', async (data, callback) => {
    try {
      console.log(`🚀 SERVER CREATE-CONSUMER REQUEST:`, {
        socketId: socket.id,
        data: {
          roomId: data.roomId,
          participantId: data.participantId,
          producerId: data.producerId,
          hasRtpCapabilities: !!data.rtpCapabilities,
          preferredLayers: data.preferredLayers
        }
      });

      const { roomId, participantId, producerId, rtpCapabilities, preferredLayers } = data;

      // Validate recv transport exists and is ready (early validation for better errors)
      const transportId = `${participantId}_recv`;
      try {
        mediasoupService.getTransportSafe(transportId);
        console.log(`✅ Recv transport ${transportId} validated successfully`);
      } catch (transportError) {
        console.error(`❌ Transport validation failed:`, transportError.message);
        callback({ success: false, error: transportError.message });
        return;
      }

      const consumer = await mediasoupService.createConsumer(
        roomId,
        participantId,
        { producerId },
        rtpCapabilities,
        preferredLayers
      );

      console.log(`🚀 SERVER Consumer created for ${participantId} consuming producer ${producerId} - SUCCESS`);
      console.log(`🚀 SERVER Returning consumer data:`, {
        id: consumer.id,
        producerId: consumer.producerId,
        kind: consumer.kind,
        type: consumer.type,
        hasAppData: 'appData' in consumer,
        appData: consumer.appData
      });

      const responseData = { success: true, ...consumer };
      console.log(`🚀 SERVER Final response being sent:`, {
        hasAppData: 'appData' in responseData,
        appData: responseData.appData,
        responseKeys: Object.keys(responseData)
      });

      callback(responseData);

    } catch (error) {
      console.error(`🚀 SERVER Error creating consumer:`, {
        error: error.message,
        stack: error.stack,
        requestData: {
          roomId: data?.roomId,
          participantId: data?.participantId,
          producerId: data?.producerId
        }
      });
      callback({ success: false, error: error.message });
    }
  });

  socket.on('pause-consumer', async (data, callback) => {
    try {
      const { roomId, participantId, consumerId } = data;

      await mediasoupService.pauseConsumer(roomId, participantId, consumerId);

      console.log(`Consumer paused: ${consumerId}`);
      callback({ success: true });

    } catch (error) {
      console.error('Error pausing consumer:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('resume-consumer', async (data, callback) => {
    try {
      const { roomId, participantId, consumerId } = data;

      await mediasoupService.resumeConsumer(roomId, participantId, consumerId);

      console.log(`Consumer resumed: ${consumerId}`);
      callback({ success: true });

    } catch (error) {
      console.error('Error resuming consumer:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('restart-ice', async (data, callback) => {
    try {
      const { roomId, participantId, direction } = data;
      const transportId = `${participantId}_${direction}`;
      const iceParameters = await mediasoupService.restartIce(transportId);

      // The server should send the new ICE parameters to the client
      callback({ success: true, iceParameters });

    } catch (error) {
      console.error('Error restarting ICE:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('set-producer-max-bitrate', async (data, callback) => {
    try {
      const { roomId, producerId, maxBitrate } = data;
      const producer = await mediasoupService.getProducerById(producerId);

      if (!producer) {
        return callback({ success: false, error: 'Producer not found' });
      }

      const participantId = producer.appData.participantId;

      // Find the socket of the participant who owns the producer
      const participantSocket = Array.from(io.sockets.sockets.values()).find(
        s => s.participantId === participantId && s.currentRoomId === roomId
      );

      if (participantSocket) {
        participantSocket.emit('producer-bitrate-limit', { producerId, maxBitrate });
        console.log(`Signaling client ${participantSocket.id} to limit producer ${producerId} bitrate to ${maxBitrate}`);
        callback({ success: true });
      } else {
        callback({ success: false, error: 'Participant socket not found' });
      }
    } catch (error) {
      console.error('Error setting producer max bitrate:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('get-room-participants', async (data, callback) => {
    try {
      const { roomId } = data;
      const participants = mediasoupService.getRoomParticipants(roomId);

      console.log(`🚀 SERVER GET-ROOM-PARTICIPANTS:`, {
        roomId,
        participantCount: participants.length,
        participants: participants.map(p => ({
          id: p.id,
          userId: p.userId,
          displayName: p.displayName,
          producers: p.producers,
          consumers: p.consumers
        }))
      });

      callback({ success: true, participants });

    } catch (error) {
      console.error('🚀 SERVER Error getting room participants:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('producer-stats', async (data, callback) => {
    try {
      const { producerId } = data;
      const stats = await mediasoupService.getProducerStats(producerId);

      callback({ success: true, stats });

    } catch (error) {
      console.error('Error getting producer stats:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('consumer-stats', async (data, callback) => {
    try {
      const { consumerId } = data;
      const stats = await mediasoupService.getConsumerStats(consumerId);

      callback({ success: true, stats });

    } catch (error) {
      console.error('Error getting consumer stats:', error);
      callback({ success: false, error: error.message });
    }
  });

  socket.on('disconnect', async () => {
    console.log(`Client disconnected: ${socket.id}`);

    if (currentRoomId && currentParticipantId) {
      try {
        await mediasoupService.removeParticipant(currentRoomId, currentParticipantId);

        // Notify other participants
        socket.to(currentRoomId).emit('participant-left', {
          participantId: currentParticipantId,
          timestamp: new Date().toISOString()
        });

        console.log(`Participant ${currentParticipantId} removed from room ${currentRoomId}`);

      } catch (error) {
        console.error('Error removing participant on disconnect:', error);
      }
    }
  });

  socket.on('leave-room', async (data, callback) => {
    try {
      const { roomId, participantId } = data;

      await mediasoupService.removeParticipant(roomId, participantId);
      socket.leave(roomId);

      // Notify other participants
      socket.to(roomId).emit('participant-left', {
        participantId,
        timestamp: new Date().toISOString()
      });

      console.log(`Participant ${participantId} left room ${roomId}`);
      callback({ success: true });

    } catch (error) {
      console.error('Error leaving room:', error);
      callback({ success: false, error: error.message });
    }
  });

// Set prefereed language
socket.on('set-language', ({ language }) => {
  socket.preferredLanguage = language || 'pt-BR';
  console.log(`[Translation] ${socket.participantId} → ${socket.preferredLanguage}`);
});


socket.on('transcript', async (data) => {
  const { roomId, participantId, displayName, text, isFinal, timestamp } = data;

  const roomSockets = await io.in(roomId).fetchSockets();
  const others = roomSockets.filter(s => s.id !== socket.id);

  if (!isFinal) {
    // Partials: repassa para outros sem tradução (muda rápido demais)
    for (const target of others) {
      target.emit('transcript', { participantId, displayName, text, isFinal, timestamp });
    }
    return;
  }

  // Finals: traduz para todos incluindo o próprio remetente
  const allTargets = [...others, socket];
  const deeplCodes = { 'pt-BR': 'PT-BR', 'en-US': 'EN-US', 'es': 'ES' };
  const uniqueLangs = new Set(allTargets.map(s => s.preferredLanguage || 'pt-BR'));
  const translations = {};

  for (const lang of uniqueLangs) {
    const code = deeplCodes[lang];
    if (!code) { translations[lang] = text; continue; }
    try {
      const result = await translator.translateText(text, null, code);
      translations[lang] = result.text;
      console.log(`[Translation] ${lang}: "${result.text}"`);
    } catch (err) {
      console.error(`[Translation] Erro ao traduzir para ${lang}:`, err.message);
      translations[lang] = text;
    }
  }

  for (const target of allTargets) {
    const lang = target.preferredLanguage || 'pt-BR';
    target.emit('transcript', { participantId, displayName, text: translations[lang] ?? text, isFinal, timestamp });
  }
});


  // Chat message handling (if needed)
  socket.on('chat-message', (data) => {
    const { roomId, message, participantId, participantName } = data;

    socket.to(roomId).emit('chat-message', {
      message,
      participantId,
      participantName,
      timestamp: new Date().toISOString()
    });
  });

  // Screen sharing events
  socket.on('screen-share-started', (data) => {
    const { roomId, participantId } = data;

    socket.to(roomId).emit('screen-share-started', {
      participantId,
      timestamp: new Date().toISOString()
    });
  });

  socket.on('screen-share-stopped', (data) => {
    const { roomId, participantId } = data;

    socket.to(roomId).emit('screen-share-stopped', {
      participantId,
      timestamp: new Date().toISOString()
    });
  });

  // Quality control events
  socket.on('set-consumer-preferred-layers', async (data, callback) => {
    try {
      const { roomId, participantId, consumerId, spatialLayer, temporalLayer } = data;

      await mediasoupService.setConsumerPreferredLayers(
        roomId,
        participantId,
        consumerId,
        spatialLayer,
        temporalLayer
      );

      console.log(`Set preferred layers for consumer ${consumerId}`);
      if (callback) callback({ success: true });

    } catch (error) {
      console.error('Error setting consumer preferred layers:', error);
      if (callback) callback({ success: false, error: error.message });
    }
  });

  socket.on('set-consumer-priority', async (data, callback) => {
    try {
      const { roomId, participantId, consumerId, priority } = data;

      await mediasoupService.setConsumerPriority(
        roomId,
        participantId,
        consumerId,
        priority
      );

      console.log(`Set priority for consumer ${consumerId}: ${priority}`);
      if (callback) callback({ success: true });

    } catch (error) {
      console.error('Error setting consumer priority:', error);
      if (callback) callback({ success: false, error: error.message });
    }
  });

  socket.on('get-detailed-stats', async (data, callback) => {
    try {
      const { roomId } = data;
      const stats = mediasoupService.getRoomStatsDetailed(roomId);

      if (callback) callback({ success: true, stats });

    } catch (error) {
      console.error('Error getting detailed stats:', error);
      if (callback) callback({ success: false, error: error.message });
    }
  });

  socket.on('optimize-bandwidth', async (data, callback) => {
    try {
      const { roomId, participantId, maxBitrate } = data;

      await mediasoupService.optimizeParticipantBandwidth(roomId, participantId, maxBitrate);

      console.log(`Optimized bandwidth for participant ${participantId}: ${maxBitrate}`);
      if (callback) callback({ success: true });

    } catch (error) {
      console.error('Error optimizing bandwidth:', error);
      if (callback) callback({ success: false, error: error.message });
    }
  });
});

// Initialize and start server
async function startServer() {
  try {
    await mediasoupService.init();

    const PORT = process.env.PORT || 3001;
    server.listen(PORT, () => {
      const protocol = useSSL ? 'https' : 'http';
      console.log(`mediasoup service running on ${protocol}://0.0.0.0:${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`SSL enabled: ${useSSL}`);
      console.log(`CORS origin: ${process.env.CORS_ORIGIN || '*'}`);
    });

  } catch (error) {
    console.error('Failed to start mediasoup service:', error);
    process.exit(1);
  }
}

startServer();
