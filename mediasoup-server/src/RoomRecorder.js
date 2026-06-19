const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

let portCounter = 20000;
const allocatePort = () => (portCounter += 2) - 2;

class RoomRecorder {
  constructor(roomId, router) {
    this.roomId = roomId;
    this.router = router;
    this.participants = new Map(); // participantId -> recording state
    this.startTime = Date.now();
    this.finalized = false;

    this.roomDir = path.join(process.cwd(), 'recordings', roomId);
    fs.mkdirSync(this.roomDir, { recursive: true });

    this.transcriptionsDir = path.join(process.cwd(), 'transcriptions');
    fs.mkdirSync(this.transcriptionsDir, { recursive: true });
  }

  async addParticipant(participantId, displayName, producer) {
    if (this.participants.has(participantId) || this.finalized) return;

    console.log(`[Recorder] Starting recording for ${participantId} (${displayName})`);

    const rtpPort = allocatePort();
    const rec = { participantId, displayName, rtpPort, outputFile: null, ffmpegProcess: null, plainTransport: null, consumer: null };
    this.participants.set(participantId, rec);

    try {
      rec.plainTransport = await this.router.createPlainTransport({
        listenIp: { ip: '127.0.0.1', announcedIp: null },
        rtcpMux: true,
        comedia: false,
      });

      rec.consumer = await rec.plainTransport.consume({
        producerId: producer.id,
        rtpCapabilities: this.router.rtpCapabilities,
        paused: false,
      });

      const { codecs } = rec.consumer.rtpParameters;
      const codec = codecs[0];
      const sdpFile = path.join(this.roomDir, `${participantId}.sdp`);
      const sdpContent = buildSdp(rtpPort, codec);
      fs.writeFileSync(sdpFile, sdpContent);

      rec.outputFile = path.join(this.roomDir, `${participantId}.wav`);
      rec.ffmpegProcess = await spawnFfmpeg(sdpFile, rec.outputFile);

      // Give FFmpeg time to bind the UDP socket before transport connects
      await sleep(500);

      await rec.plainTransport.connect({ ip: '127.0.0.1', port: rtpPort });

      console.log(`[Recorder] Recording started for ${participantId} on port ${rtpPort}`);
    } catch (err) {
      console.error(`[Recorder] Failed to start recording for ${participantId}:`, err.message);
      this._cleanupParticipant(rec);
      this.participants.delete(participantId);
    }
  }

  removeParticipant(participantId) {
    const rec = this.participants.get(participantId);
    if (!rec) return;
    console.log(`[Recorder] Stopping recording for ${participantId}`);
    this._cleanupParticipant(rec);
    // Keep entry in map so outputFile is available for finalize()
  }

  async finalize(apiKey) {
    if (this.finalized) return null;
    this.finalized = true;

    console.log(`[Recorder] Finalizing room ${this.roomId}`);

    // Stop all active recordings
    for (const [id, rec] of this.participants) {
      this._cleanupParticipant(rec);
    }

    // Wait for FFmpeg to flush buffers
    await sleep(1500);

    const audioFiles = [];
    const participantMeta = [];

    for (const [id, rec] of this.participants) {
      if (rec.outputFile && fs.existsSync(rec.outputFile)) {
        const size = fs.statSync(rec.outputFile).size;
        if (size > 2000) {
          audioFiles.push(rec.outputFile);
          participantMeta.push({ participantId: id, displayName: rec.displayName });
        }
      }
    }

    if (audioFiles.length === 0) {
      console.log(`[Recorder] No valid audio files for room ${this.roomId}`);
      return null;
    }

    let finalAudio;
    if (audioFiles.length === 1) {
      finalAudio = audioFiles[0];
    } else {
      finalAudio = path.join(this.roomDir, 'merged.wav');
      await mergeAudio(audioFiles, finalAudio);
    }

    console.log(`[Recorder] Submitting ${finalAudio} to AssemblyAI`);
    const transcript = await transcribeAsync(finalAudio, apiKey, participantMeta.length > 1);

    const result = {
      roomId: this.roomId,
      recordedAt: new Date(this.startTime).toISOString(),
      finalizedAt: new Date().toISOString(),
      participants: participantMeta,
      transcript,
    };

    const outFile = path.join(this.transcriptionsDir, `${this.roomId}-${this.startTime}.json`);
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
    console.log(`[Recorder] Transcription saved: ${outFile}`);

    return result;
  }

  _cleanupParticipant(rec) {
    try { if (rec.ffmpegProcess) rec.ffmpegProcess.kill('SIGTERM'); } catch (_) {}
    try { if (rec.consumer && !rec.consumer.closed) rec.consumer.close(); } catch (_) {}
    try { if (rec.plainTransport && !rec.plainTransport.closed) rec.plainTransport.close(); } catch (_) {}
    rec.ffmpegProcess = null;
  }
}

function buildSdp(port, codec) {
  const mime = codec.mimeType.split('/')[1]; // opus
  const channels = codec.channels || 2;
  return [
    'v=0',
    'o=- 0 0 IN IP4 127.0.0.1',
    's=mediasoup-recording',
    'c=IN IP4 127.0.0.1',
    't=0 0',
    `m=audio ${port} RTP/AVP ${codec.payloadType}`,
    `a=rtpmap:${codec.payloadType} ${mime}/${codec.clockRate}/${channels}`,
    'a=recvonly',
    '',
  ].join('\r\n');
}

function spawnFfmpeg(sdpFile, outputFile) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-loglevel', 'warning',
      '-protocol_whitelist', 'file,crypto,data,rtp,udp',
      '-i', sdpFile,
      '-acodec', 'pcm_s16le',
      '-ar', '48000',
      '-ac', '2',
      '-y', outputFile,
    ]);
    proc.stderr.on('data', d => {
      const msg = d.toString().trim();
      if (msg) console.log(`[FFmpeg:${path.basename(outputFile)}] ${msg}`);
    });
    proc.on('error', reject);
    // Resolve after short delay so FFmpeg binds the port
    setTimeout(() => resolve(proc), 100);
  });
}

function mergeAudio(files, outputFile) {
  return new Promise((resolve, reject) => {
    const inputs = files.flatMap(f => ['-i', f]);
    const proc = spawn('ffmpeg', [
      ...inputs,
      '-filter_complex', `amix=inputs=${files.length}:duration=longest`,
      '-acodec', 'pcm_s16le', '-ar', '48000', '-ac', '2',
      '-y', outputFile,
    ]);
    proc.on('close', code => (code === 0 ? resolve() : reject(new Error(`ffmpeg merge exit ${code}`))));
    proc.on('error', reject);
  });
}

function httpRequest(url, options, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.request(parsed, options, res => {
      const chunks = [];
      res.on('data', d => chunks.push(d));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function assemblyPost(path, apiKey, body, contentType) {
  const res = await httpRequest(`https://api.assemblyai.com/v2${path}`, {
    method: 'POST',
    headers: {
      Authorization: apiKey,
      'Content-Type': contentType || 'application/json',
      ...(contentType === 'application/octet-stream' ? { 'Content-Length': body.length } : {}),
    },
  }, body instanceof Buffer ? body : Buffer.from(JSON.stringify(body)));

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`AssemblyAI POST ${path} failed: ${res.status} ${res.body.toString()}`);
  }
  return JSON.parse(res.body.toString());
}

async function assemblyGet(path, apiKey) {
  const res = await httpRequest(`https://api.assemblyai.com/v2${path}`, {
    method: 'GET',
    headers: { Authorization: apiKey },
  });
  return JSON.parse(res.body.toString());
}

async function transcribeAsync(audioFile, apiKey, speakerLabels) {
  const audioData = fs.readFileSync(audioFile);

  // 1. Upload file
  const { upload_url } = await assemblyPost('/upload', apiKey, audioData, 'application/octet-stream');
  console.log(`[Recorder] AssemblyAI upload_url: ${upload_url}`);

  // 2. Create transcript job
  const { id } = await assemblyPost('/transcript', apiKey, {
    audio_url: upload_url,
    speaker_labels: speakerLabels,
    speech_models: ['universal-3-pro'],
    language_code: 'pt',
    punctuate: true,
    format_text: true,
  });
  console.log(`[Recorder] AssemblyAI transcript id: ${id}`);

  // 3. Poll until done
  while (true) {
    await sleep(5000);
    const data = await assemblyGet(`/transcript/${id}`, apiKey);
    console.log(`[Recorder] AssemblyAI status: ${data.status}`);
    if (data.status === 'completed') return data;
    if (data.status === 'error') throw new Error(`AssemblyAI error: ${data.error}`);
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = RoomRecorder;
