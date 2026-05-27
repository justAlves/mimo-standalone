require('dotenv').config();
const express = require('express');
const { createServer } = require('http');
const { createServer: createHttpsServer } = require('https');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const cors = require('cors');
const MediasoupService = require('./MediasoupService');
const { mountStandaloneApi } = require('./createStandaloneApi');

const { loadEnv } = require('./config/env');

function createHttpServer(app) {
  const isProduction = process.env.NODE_ENV === 'production';
  const useSSL = process.env.USE_SSL === 'true' || isProduction;

  if (useSSL) {
    try {
      const options = {
        key: fs.readFileSync(process.env.SSL_KEY_FILE || path.join(__dirname, '../../ssl_local/mimo-local.key')),
        cert: fs.readFileSync(process.env.SSL_CERT_FILE || path.join(__dirname, '../../ssl_local/mimo-local.crt')),
      };

      console.log('Using HTTPS server with SSL certificates');
      return {
        server: createHttpsServer(options, app),
        useSSL: true,
      };
    } catch (error) {
      console.warn('SSL certificates not found, falling back to HTTP:', error.message);
    }
  } else {
    console.log('Using HTTP server for development');
  }

  return {
    server: createServer(app),
    useSSL: false,
  };
}

function createRuntime(options = {}) {
  const env = loadEnv(options.envOverrides);
  const app = express();
  const { server, useSSL } = createHttpServer(app);
  const io = new Server(server, {
    cors: {
      origin: env.corsOrigins.length > 0 ? env.corsOrigins : ['*'],
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });
  const mediasoupService = options.mediasoupService || new MediasoupService();

  app.use(cors({
    origin: env.corsOrigins.length > 0 ? env.corsOrigins : ['*'],
    credentials: true,
  }));

  const apiContextPromise = mountStandaloneApi(app, {
    env: options.envOverrides,
    filePath: options.filePath,
    seedData: options.seedData,
    store: options.store,
    auth: options.auth,
    authContext: options.authContext,
    usersRepository: options.usersRepository,
    meetingsRepository: options.meetingsRepository,
    notificationsRepository: options.notificationsRepository,
    webhookEventsRepository: options.webhookEventsRepository,
    whatsAppProvider: options.whatsAppProvider,
    clock: options.clock,
  });


  app.get('/health', (req, res) => {
    try {
      const detailed = req.query.detailed === 'true';

      const healthData = {
        status: 'healthy',
        service: 'mediasoup-service',
        timestamp: new Date().toISOString(),
        environment: {
          nodeEnv: process.env.NODE_ENV || 'development',
          ssl: process.env.USE_SSL === 'true' || process.env.HTTPS === 'true',
          port: process.env.PORT || 3001,
        },
      };

      if (detailed) {
        const stats = mediasoupService.getDetailedStats();
        const networkConfig = mediasoupService.getNetworkConfig();
        const mediaCodecs = mediasoupService.getMediaCodecs();
        const diagnostics = mediasoupService.getDiagnostics();

        healthData.configuration = {
          network: networkConfig,
          mediaCodecs,
          workerSettings: {
            logLevel: 'debug',
            rtcMinPort: parseInt(process.env.MEDIASOUP_MIN_PORT, 10) || 10000,
            rtcMaxPort: parseInt(process.env.MEDIASOUP_MAX_PORT, 10) || 10100,
          },
        };

        healthData.resources = {
          workers: stats.workers,
          routers: stats.routers,
          rooms: stats.rooms,
          participants: stats.participants,
          transports: stats.transports,
          producers: stats.producers,
          consumers: stats.consumers,
        };

        healthData.diagnostics = diagnostics;

        if (diagnostics.workerHealth !== 'healthy' || diagnostics.commonIssues.length > 0) {
          healthData.status = 'degraded';
        }

        if (stats.transports.failed > stats.transports.connected) {
          healthData.status = 'unhealthy';
        }
      } else {
        healthData.resources = {
          rooms: mediasoupService.rooms.size,
          participants: mediasoupService.getTotalParticipants(),
        };

        if (!mediasoupService.worker || mediasoupService.worker.closed) {
          healthData.status = 'unhealthy';
        }
      }

      const httpStatus = healthData.status === 'unhealthy' ? 503 : 200;
      res.status(httpStatus).json(healthData);
    } catch (error) {
      console.error('Health check error:', error);
      res.status(500).json({
        status: 'error',
        service: 'mediasoup-service',
        timestamp: new Date().toISOString(),
        error: error.message,
      });
    }
  });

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
              .filter((transport) => !transport.closed && (transport.dtlsState === 'connected' || transport.connectionState === 'connected')).length,
            failed: Array.from(mediasoupService.transports.values())
              .filter((transport) => transport.dtlsState === 'failed' || transport.connectionState === 'failed').length,
          },
        },
        recommendations: diagnostics.recommendations,
      };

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
        error: error.message,
      });
    }
  });

  app.get('/rooms/:roomId/stats', (req, res) => {
    const { roomId } = req.params;
    const stats = mediasoupService.getRoomStats(roomId);

    if (!stats) {
      return res.status(404).json({ error: 'Room not found' });
    }

    return res.json(stats);
  });

  app.get('/rooms/:roomId/stats/detailed', (req, res) => {
    const { roomId } = req.params;
    const stats = mediasoupService.getRoomStatsDetailed(roomId);

    if (!stats) {
      return res.status(404).json({ error: 'Room not found' });
    }

    return res.json(stats);
  });

  app.get('/producers', async (req, res) => {
    try {
      const producers = Array.from(mediasoupService.producers.values()).map((producer) => ({
        id: producer.id,
        kind: producer.kind,
        closed: producer.closed,
        paused: producer.paused,
        transportId: producer._transportId || null,
        appData: producer.appData,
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

      return res.json(stats);
    } catch (error) {
      console.error('Error getting producer stats:', error);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/consumers/:consumerId/stats', async (req, res) => {
    try {
      const { consumerId } = req.params;
      const stats = await mediasoupService.getConsumerStats(consumerId);

      if (!stats) {
        return res.status(404).json({ error: 'Consumer not found' });
      }

      return res.json(stats);
    } catch (error) {
      console.error('Error getting consumer stats:', error);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.put('/rooms/:roomId/participants/:participantId/bandwidth', async (req, res) => {
    try {
      const { roomId, participantId } = req.params;
      const { maxBitrate } = req.body;

      if (!maxBitrate || maxBitrate < 0) {
        return res.status(400).json({ error: 'Invalid maxBitrate' });
      }

      await mediasoupService.optimizeParticipantBandwidth(roomId, participantId, maxBitrate);
      return res.json({ success: true, message: 'Bandwidth optimized' });
    } catch (error) {
      console.error('Error optimizing bandwidth:', error);
      return res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/rooms/:roomId/close', async (req, res) => {
    const { roomId } = req.params;
    console.log(`Received request to close room: ${roomId}`);

    try {
      const room = mediasoupService.rooms.get(roomId);
      if (!room) {
        console.log(`Room ${roomId} not found, may already be closed`);
        return res.json({ success: true, message: 'Room not found or already closed' });
      }

      io.to(roomId).emit('meeting-ended', {
        roomId,
        reason: 'meeting-ended-by-host',
        timestamp: new Date().toISOString(),
      });

      console.log(`Broadcasted meeting-ended event to room ${roomId}`);
      await mediasoupService.closeRoom(roomId);

      console.log(`Room ${roomId} closed successfully`);
      return res.json({ success: true, message: 'Room closed and all participants notified' });
    } catch (error) {
      console.error(`Error closing room ${roomId}:`, error);
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  io.on('connection', (socket) => {
    console.log(`Client connected: ${socket.id}`);

    let currentRoomId = null;
    let currentParticipantId = null;

    socket.on('join-room', async (data, callback) => {
      try {
        const { roomId, participantId, userId, displayName, meetingId } = data;

        if (!roomId || !participantId) {
          console.error('❌ Missing required fields:', { roomId, participantId });
          callback({ success: false, error: 'roomId and participantId are required' });
          return;
        }

        if (!userId || !displayName) {
          console.error('❌ Missing user session data:', {
            participantId,
            userId: userId ? 'present' : 'missing',
            displayName: displayName ? 'present' : 'missing',
          });
          callback({ success: false, error: 'userId and displayName are required for participant identification' });
          return;
        }

        console.log('✅ join-room validation passed:', {
          roomId,
          participantId,
          userId,
          displayName,
          meetingId: meetingId || 'none',
        });

        currentRoomId = roomId;
        currentParticipantId = participantId;
        socket.participantId = participantId;
        socket.currentRoomId = roomId;
        socket.userId = userId;
        socket.displayName = displayName;
        socket.meetingId = meetingId;

        const roomParticipants = mediasoupService.getRoomParticipants(roomId);
        if (roomParticipants.some((participant) => participant.id === participantId)) {
          console.log(`Participant ${participantId} already exists in room ${roomId}. This is a reconnection. Cleaning up old state...`);

          socket.to(roomId).emit('participant-left', {
            participantId,
            reason: 'reconnection',
            timestamp: new Date().toISOString(),
          });

          await mediasoupService.removeParticipant(roomId, participantId);
          await new Promise((resolve) => setTimeout(resolve, 100));
          console.log(`Cleanup for ${participantId} complete.`);
        }

        socket.join(roomId);
        await mediasoupService.createRoom(roomId);
        mediasoupService.createOrUpdateParticipant(roomId, participantId, userId, displayName, meetingId);

        const rtpCapabilities = await mediasoupService.getRoomRtpCapabilities(roomId);

        console.log(`User ${userId} (${displayName}) joined room ${roomId} as participant ${participantId}`);

        socket.to(roomId).emit('participant-joined', {
          participantId,
          userId,
          displayName,
          meetingId,
          timestamp: new Date().toISOString(),
        });

        callback({
          success: true,
          rtpCapabilities,
          participants: mediasoupService.getRoomParticipants(roomId),
        });
      } catch (error) {
        console.error('Error joining room:', error);
        callback({ success: false, error: error.message });
      }
    });

    socket.on('create-transport', async (data, callback) => {
      try {
        console.log('🚚 SERVER CREATE-TRANSPORT REQUEST:', {
          socketId: socket.id,
          roomId: data.roomId,
          participantId: data.participantId,
          direction: data.direction,
        });

        const { roomId, participantId, direction } = data;
        const transportOptions = await mediasoupService.createWebRtcTransport(
          roomId,
          participantId,
          direction
        );

        console.log(`🚚 SERVER Transport created successfully for ${participantId} (${direction}):`, {
          transportId: transportOptions.id,
          hasIceParams: Boolean(transportOptions.iceParameters),
          hasIceCandidates: Boolean(transportOptions.iceCandidates),
          hasDtlsParams: Boolean(transportOptions.dtlsParameters),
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

        socket.to(roomId).emit('new-producer', {
          participantId,
          producerId: producer.id,
          kind,
          timestamp: new Date().toISOString(),
        });

        callback({ success: true, ...producer });
      } catch (error) {
        console.error('Error creating producer:', error);
        callback({ success: false, error: error.message });
      }
    });

    socket.on('create-consumer', async (data, callback) => {
      try {
        console.log('🚀 SERVER CREATE-CONSUMER REQUEST:', {
          socketId: socket.id,
          data: {
            roomId: data.roomId,
            participantId: data.participantId,
            producerId: data.producerId,
            hasRtpCapabilities: Boolean(data.rtpCapabilities),
            preferredLayers: data.preferredLayers,
          },
        });

        const { roomId, participantId, producerId, rtpCapabilities, preferredLayers } = data;
        const transportId = `${participantId}_recv`;

        try {
          mediasoupService.getTransportSafe(transportId);
          console.log(`✅ Recv transport ${transportId} validated successfully`);
        } catch (transportError) {
          console.error('❌ Transport validation failed:', transportError.message);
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
        console.log('🚀 SERVER Returning consumer data:', {
          id: consumer.id,
          producerId: consumer.producerId,
          kind: consumer.kind,
          type: consumer.type,
          hasAppData: 'appData' in consumer,
          appData: consumer.appData,
        });

        const responseData = { success: true, ...consumer };
        console.log('🚀 SERVER Final response being sent:', {
          hasAppData: 'appData' in responseData,
          appData: responseData.appData,
          responseKeys: Object.keys(responseData),
        });

        callback(responseData);
      } catch (error) {
        console.error('🚀 SERVER Error creating consumer:', {
          error: error.message,
          stack: error.stack,
          requestData: {
            roomId: data?.roomId,
            participantId: data?.participantId,
            producerId: data?.producerId,
          },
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
        const participantSocket = Array.from(io.sockets.sockets.values()).find(
          (candidate) => candidate.participantId === participantId && candidate.currentRoomId === roomId
        );

        if (participantSocket) {
          participantSocket.emit('producer-bitrate-limit', { producerId, maxBitrate });
          console.log(`Signaling client ${participantSocket.id} to limit producer ${producerId} bitrate to ${maxBitrate}`);
          return callback({ success: true });
        }

        return callback({ success: false, error: 'Participant socket not found' });
      } catch (error) {
        console.error('Error setting producer max bitrate:', error);
        return callback({ success: false, error: error.message });
      }
    });

    socket.on('get-room-participants', async (data, callback) => {
      try {
        const { roomId } = data;
        const participants = mediasoupService.getRoomParticipants(roomId);

        console.log('🚀 SERVER GET-ROOM-PARTICIPANTS:', {
          roomId,
          participantCount: participants.length,
          participants: participants.map((participant) => ({
            id: participant.id,
            userId: participant.userId,
            displayName: participant.displayName,
            producers: participant.producers,
            consumers: participant.consumers,
          })),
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
          socket.to(currentRoomId).emit('participant-left', {
            participantId: currentParticipantId,
            timestamp: new Date().toISOString(),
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

        socket.to(roomId).emit('participant-left', {
          participantId,
          timestamp: new Date().toISOString(),
        });

        console.log(`Participant ${participantId} left room ${roomId}`);
        callback({ success: true });
      } catch (error) {
        console.error('Error leaving room:', error);
        callback({ success: false, error: error.message });
      }
    });

    socket.on('chat-message', (data) => {
      const { roomId, message, participantId, participantName } = data;

      socket.to(roomId).emit('chat-message', {
        message,
        participantId,
        participantName,
        timestamp: new Date().toISOString(),
      });
    });

    socket.on('screen-share-started', (data) => {
      const { roomId, participantId } = data;

      socket.to(roomId).emit('screen-share-started', {
        participantId,
        timestamp: new Date().toISOString(),
      });
    });

    socket.on('screen-share-stopped', (data) => {
      const { roomId, participantId } = data;

      socket.to(roomId).emit('screen-share-stopped', {
        participantId,
        timestamp: new Date().toISOString(),
      });
    });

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
        if (callback) {
          callback({ success: true });
        }
      } catch (error) {
        console.error('Error setting consumer preferred layers:', error);
        if (callback) {
          callback({ success: false, error: error.message });
        }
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
        if (callback) {
          callback({ success: true });
        }
      } catch (error) {
        console.error('Error setting consumer priority:', error);
        if (callback) {
          callback({ success: false, error: error.message });
        }
      }
    });

    socket.on('get-detailed-stats', async (data, callback) => {
      try {
        const { roomId } = data;
        const stats = mediasoupService.getRoomStatsDetailed(roomId);

        if (callback) {
          callback({ success: true, stats });
        }
      } catch (error) {
        console.error('Error getting detailed stats:', error);
        if (callback) {
          callback({ success: false, error: error.message });
        }
      }
    });

    socket.on('optimize-bandwidth', async (data, callback) => {
      try {
        const { roomId, participantId, maxBitrate } = data;
        await mediasoupService.optimizeParticipantBandwidth(roomId, participantId, maxBitrate);
        console.log(`Optimized bandwidth for participant ${participantId}: ${maxBitrate}`);
        if (callback) {
          callback({ success: true });
        }
      } catch (error) {
        console.error('Error optimizing bandwidth:', error);
        if (callback) {
          callback({ success: false, error: error.message });
        }
      }
    });
  });

  app.use((error, req, res, next) => {
    console.error('Unhandled application error:', error);
    if (res.headersSent) {
      return next(error);
    }

    return res.status(500).json({
      detail: 'internal_server_error',
      message: error.message,
    });
  });

  async function startServer() {
    try {
      const apiContext = await apiContextPromise;
      runtime.apiContext = apiContext;

      if (options.initializeMediasoup !== false) {
        await mediasoupService.init();
      }

      server.listen(env.port, () => {
        const protocol = useSSL ? 'https' : 'http';
        console.log(`mediasoup service running on ${protocol}://0.0.0.0:${env.port}`);
        console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
        console.log(`SSL enabled: ${useSSL}`);
        console.log(`CORS origin: ${env.corsOrigins.join(',') || '*'}`);
      });
    } catch (error) {
      console.error('Failed to start mediasoup service:', error);
      process.exit(1);
    }
  }

  const runtime = {
    app,
    server,
    io,
    env,
    mediasoupService,
    startServer,
    getApiContext() {
      return apiContextPromise;
    },
    async close() {
      io.close();
      if (server.listening) {
        server.close();
      }

      try {
        const context = await apiContextPromise;
        if (context?.database?.close) {
          await context.database.close();
        }
      } catch (_error) {
      }
    },
  };

  return runtime;
}

if (require.main === module) {
  createRuntime().startServer();
}

module.exports = {
  createRuntime,
};
