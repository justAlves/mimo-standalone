# MIMO Standalone

A self-contained reference implementation of the two core real-time media services used in MIMO: **MediaMTX** for camera/stream ingestion and **Mediasoup** for multi-party video conferencing. The React frontend demonstrates both capabilities without any dependency on the full MIMO backend (no Firebase, no FastAPI, no authentication).

Use this project to prototype features, test stream integrations, or understand the media layer in isolation.

---

## Architecture Overview

```
                        ┌─────────────────────────┐
                        │    React Frontend :3000   │
                        │                           │
                        │  /         Home           │
                        │  /feeds    CameraFeeds    │
                        │  /conference VideoConf.   │
                        └────────┬────────┬─────────┘
                                 │        │
               ┌─────────────────┘        └──────────────────┐
               │                                             │
               ▼                                             ▼
  ┌────────────────────────┐               ┌────────────────────────────┐
  │   MediaMTX :8888/8889  │               │   Mediasoup Server :3001   │
  │                        │               │                            │
  │  Ingests:              │               │  SFU (Selective Forwarding │
  │    RTMP  :1935         │               │  Unit) - routes WebRTC     │
  │    RTSP  :8554         │               │  media between peers       │
  │                        │               │                            │
  │  Serves:               │               │  Signaling via Socket.IO   │
  │    HLS   :8888         │               │  RTP ports 10000-10100/UDP │
  │    WebRTC:8889 (WHEP)  │               │                            │
  │    API   :9997         │               │  REST: /health             │
  └────────────────────────┘               └────────────────────────────┘
```

### MediaMTX - Camera Feed Ingestion

MediaMTX is a general-purpose media server. In this project it receives camera feeds pushed via RTMP or RTSP and re-serves them to the browser over HLS (via `hls.js`) or WebRTC using the WHEP protocol. It requires no code changes to support a new stream - just push to a new path and the API reflects it automatically.

### Mediasoup - Video Conferencing

Mediasoup is a WebRTC SFU (Selective Forwarding Unit). Rather than participants sending media directly to each other (mesh topology), each participant sends one uplink to the SFU which then selectively forwards streams to all other participants. This scales to many participants without increasing each client's upload bandwidth. The signaling layer uses Socket.IO running on the same Express server.

### How the Frontend Connects to Both

The frontend reads all service URLs from environment variables at build time (see [Environment Variables](#environment-variables)). It uses two separate protocols:

- **Camera feeds page** calls the MediaMTX HTTP API (`/api/v3/paths/list`) to discover active streams, then plays each stream either via HLS (`hls.js`) or via a WHEP HTTP request to the WebRTC endpoint.
- **Conference page** connects to the Mediasoup server via Socket.IO, exchanges mediasoup `RtpCapabilities`, creates send/receive WebRTC transports, and produces/consumes media tracks through the SFU.

---

## Folder Structure

```
mimo-standalone/
├── docker-compose.yml          # Starts MediaMTX and Mediasoup
├── README.md
│
├── mediamtx/
│   └── mediamtx.yml            # MediaMTX configuration (protocols, auth, HLS tuning)
│
├── mediasoup-server/
│   ├── Dockerfile
│   ├── package.json
│   └── src/
│       ├── server.js           # Express + Socket.IO signaling server
│       └── MediasoupService.js # Worker, router, transport, producer/consumer logic
│
└── frontend/
    ├── package.json
    ├── tailwind.config.js
    ├── tsconfig.json
    └── src/
        ├── App.tsx             # Router with 3 lazy-loaded routes
        ├── config/
        │   └── environment.ts  # All service URLs (reads REACT_APP_* env vars)
        ├── pages/
        │   ├── Home.tsx        # Landing page with links to both features
        │   ├── CameraFeeds.tsx # Stream discovery and playback
        │   └── VideoConference.tsx  # Conference entry point
        ├── components/
        │   ├── layout/
        │   │   └── AppShell.tsx
        │   ├── feed/
        │   │   ├── FeedGrid.tsx          # Responsive grid of active streams
        │   │   ├── HLSVideoPlayer.tsx    # hls.js player component
        │   │   ├── WebRTCVideoPlayer.tsx # WHEP-based WebRTC player
        │   │   ├── ConnectionStatus.tsx  # Stream health indicator
        │   │   ├── QualitySelector.tsx   # HLS quality level picker
        │   │   └── VideoControls.tsx     # Mute/fullscreen controls
        │   └── conference/
        │       ├── JoinForm.tsx          # Room and display name entry
        │       ├── ConferenceRoom.tsx    # Main room layout
        │       ├── VideoGrid.tsx         # Participant tile grid
        │       ├── ParticipantCard.tsx   # Single participant tile
        │       └── ControlBar.tsx        # Mic/camera/leave controls
        ├── hooks/              # useMediasoup, useHLS, useFeedList, etc.
        ├── services/           # API wrappers for MediaMTX and Mediasoup
        ├── types/              # TypeScript interfaces
        └── utils/
            └── WHEPClient.ts   # WHEP negotiation helper
```

---

## Quick Start

### Prerequisites

- Docker and Docker Compose
- Node.js 16+ and npm

### 1. Start the media services

```bash
cd mimo-standalone
docker compose up
```

This starts MediaMTX (stream server) and the Mediasoup SFU. Both are ready when you see:

```
mediamtx   | INF MediaMTX v1.x.x
mediasoup  | mediasoup service running on http://0.0.0.0:3001
```

### 2. Start the frontend

In a separate terminal:

```bash
cd mimo-standalone/frontend
npm install
npm start
```

The app opens at `http://localhost:3000`.

### WhatsApp notifications

The standalone now includes a minimal authenticated WhatsApp notifications flow on top of `mediasoup-server`:

- `http://localhost:3000/login`: Google sign-in entrypoint backed by Better Auth.
- `http://localhost:3000/notifications/preferences`: protected page for WhatsApp notification preferences.
- `http://localhost:3000/notifications/sandbox`: protected manual dispatch sandbox for the four contract events plus simple meeting history.

The backend exposes the Better Auth routes under `/api/auth/*`, the contract endpoints under `/api/v1/*`, and keeps the existing mediasoup/socket routes intact.

Google-only auth is still the primary browser flow. For local operator demos, you can map your Google account e-mail to a sender role with `ROLE_OVERRIDES_BY_EMAIL` in `mediasoup-server/.env` so the sandbox can call the manual dispatch endpoints without editing seed data.

Operational setup details for Google OAuth, Evolution, local webhook replay, seeds, and test commands are in [docs/whatsapp-notifications-runbook.md](docs/whatsapp-notifications-runbook.md).

---

## Testing Camera Feeds

### Push a test stream with ffmpeg

Open a terminal and run the following command to simulate a camera publishing an RTMP stream:

```bash
# Push a test pattern with audio tone to the path "camera-1"
ffmpeg \
  -re \
  -f lavfi -i "testsrc2=size=1280x720:rate=30" \
  -f lavfi -i "sine=frequency=440:sample_rate=44100" \
  -c:v libx264 -preset veryfast -tune zerolatency -b:v 1500k \
  -c:a aac -b:a 128k \
  -f flv rtmp://localhost:1935/camera-1
```

You can push multiple streams simultaneously using different path names (`camera-1`, `camera-2`, `or-feed`, etc.). MediaMTX creates paths on-demand.

### View the streams

Open `http://localhost:3000/feeds`. The page polls the MediaMTX API at `http://localhost:9997/api/v3/paths/list` and renders a player card for every active path. Each card can switch between:

- **HLS** - low latency LL-HLS via `hls.js` (2-4 second latency, most compatible)
- **WebRTC** - sub-second latency via WHEP (see [Protocol Details](#protocol-details))

### Push a real camera (optional)

```bash
# Push from a webcam on macOS
ffmpeg \
  -f avfoundation -framerate 30 -video_size 1280x720 -i "0:0" \
  -c:v libx264 -preset veryfast -tune zerolatency \
  -c:a aac \
  -f flv rtmp://localhost:1935/my-camera

# Push from a webcam on Linux
ffmpeg \
  -f v4l2 -i /dev/video0 \
  -f alsa -i default \
  -c:v libx264 -preset veryfast -tune zerolatency \
  -c:a aac \
  -f flv rtmp://localhost:1935/my-camera
```

---

## Testing Video Conference

### Basic multi-participant test

1. Open `http://localhost:3000/conference` in one browser tab.
2. Enter a room name (e.g. `room-1`) and a display name (e.g. `Alice`).
3. Click **Join**.
4. Open a second tab at `http://localhost:3000/conference`.
5. Enter the same room name (`room-1`) and a different display name (e.g. `Bob`).
6. Click **Join**.

Both participants should see each other's video and hear each other's audio. The Mediasoup server logs each `join-room`, `create-transport`, `create-producer`, and `create-consumer` event as participants connect.

### Testing from different devices on the same network

Replace `localhost` with your machine's local IP address on both devices. You may also need to update `MEDIASOUP_ANNOUNCED_IP` in `docker-compose.yml` to match that IP so ICE candidates are reachable.

```yaml
# docker-compose.yml
mediasoup:
  environment:
    - MEDIASOUP_ANNOUNCED_IP=192.168.1.42  # your local IP
```

---

## Environment Variables

All frontend configuration is in `/Users/lucassilva/Desktop/UTIL/PROJECTS/mimo/mimo-standalone/frontend/src/config/environment.ts`. Each variable has a sensible default for local development.

| Variable | Default | Description |
|---|---|---|
| `REACT_APP_API_BASE_URL` | `http://localhost:3001` | Base URL for `/api/v1/*` notification and session endpoints. |
| `REACT_APP_AUTH_BASE_URL` | `http://localhost:3001` | Base URL used by the Better Auth client for `/api/auth/*`. |
| `REACT_APP_MEDIAMTX_HLS_URL` | `http://localhost:8888` | Base URL for HLS stream playback. Playlist paths are appended as `/{stream-name}/index.m3u8`. |
| `REACT_APP_MEDIAMTX_WEBRTC_URL` | `http://localhost:8889` | Base URL for WHEP WebRTC stream consumption. |
| `REACT_APP_MEDIAMTX_API_URL` | `http://localhost:9997` | MediaMTX HTTP API for listing active streams and path metadata. |
| `REACT_APP_MEDIASOUP_URL` | `http://localhost:3001` | Mediasoup signaling server (Socket.IO + REST). |

To override for a specific environment, create a `.env.local` file in `frontend/`:

```bash
# frontend/.env.local
REACT_APP_MEDIAMTX_HLS_URL=http://192.168.1.42:8888
REACT_APP_MEDIAMTX_WEBRTC_URL=http://192.168.1.42:8889
REACT_APP_MEDIAMTX_API_URL=http://192.168.1.42:9997
REACT_APP_MEDIASOUP_URL=http://192.168.1.42:3001
```

The Mediasoup server also reads environment variables at startup (set via `docker-compose.yml`):

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | HTTP port for the signaling server. |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed origin(s) for Socket.IO and Express CORS. |
| `FRONTEND_URL` | `http://localhost:3000` | Frontend origin registered in `trustedOrigins` for Better Auth. |
| `BETTER_AUTH_URL` | `http://localhost:3001` | Backend base URL used by Better Auth to build OAuth redirects. |
| `BETTER_AUTH_SECRET` | `mimo-standalone-dev-secret` | Local auth secret. Replace outside dev. |
| `GOOGLE_CLIENT_ID` | empty | Enables the Google-only Better Auth provider when set with the secret. |
| `GOOGLE_CLIENT_SECRET` | empty | Google OAuth secret paired with the client ID. |
| `ROLE_OVERRIDES_BY_EMAIL` | empty | Optional local mapping like `[REDACTED]@example.com:superuser` for sandbox/operator demos. |
| `EVOLUTION_API_URL` | `http://localhost:8080` | Evolution API base URL for WhatsApp delivery. |
| `EVOLUTION_API_KEY` | empty | Evolution API key. |
| `EVOLUTION_INSTANCE` | `default` | Evolution instance used by the provider adapter. |
| `WHATSAPP_WEBHOOK_SECRET` | `dev-webhook-secret` | HMAC secret for `/webhooks/whatsapp`. |
| `USE_SSL` | `false` | Set to `true` to enable HTTPS with SSL certificates. |
| `MEDIASOUP_LISTEN_IP` | `0.0.0.0` | IP that mediasoup workers bind to. |
| `MEDIASOUP_ANNOUNCED_IP` | `127.0.0.1` | IP advertised in ICE candidates. Must be reachable by clients. |
| `MEDIASOUP_MIN_PORT` | `10000` | Start of UDP port range for RTP. |
| `MEDIASOUP_MAX_PORT` | `10100` | End of UDP port range for RTP. |

---

## Protocol Details

### WHEP - WebRTC-HTTP Egress Protocol

WHEP (RFC draft) is a simple HTTP-based protocol for consuming a WebRTC stream from a media server. Instead of a full peer-to-peer ICE negotiation dance via a separate signaling channel, the entire handshake happens in two HTTP requests:

1. **POST** to `/{stream-path}/whep` with an SDP offer in the body.
2. The server responds with `201 Created` and an SDP answer.
3. The browser extracts ICE candidates from the answer and establishes the WebRTC connection directly.

MediaMTX exposes a WHEP endpoint for every active path at `http://localhost:8889/{path}/whep`. The `WHEPClient.ts` utility in `frontend/src/utils/` handles the offer/answer exchange and returns a `MediaStream` ready to attach to a `<video>` element.

WHEP gives sub-second latency, which is the main advantage over HLS. The tradeoff is that it requires the browser to support WebRTC (all modern browsers do) and that the WHEP server IP must be directly reachable from the client.

### Mediasoup Signaling Flow (Socket.IO SFU)

The conference follows the standard mediasoup client-server signaling pattern over Socket.IO:

```
Client                                    Server
  |                                          |
  |-- join-room { roomId, participantId } -->|  Server creates room + participant,
  |<-- { rtpCapabilities, participants } ----|  returns router RTP capabilities
  |                                          |
  |-- create-transport { direction: send } ->|  Server creates WebRtcTransport,
  |<-- { id, iceParams, iceCandidates, ... }--|  returns ICE/DTLS parameters
  |                                          |
  |-- connect-transport { dtlsParameters } ->|  Client provides its DTLS fingerprint
  |                                          |
  |-- create-producer { kind, rtpParams } -->|  Client is now sending media
  |<-- new-producer (broadcast to room) -----|  Other peers are notified
  |                                          |
  |-- create-transport { direction: recv } ->|  Server creates a recv transport
  |-- connect-transport { dtlsParameters } ->|
  |-- create-consumer { producerId } ------->|  Server creates consumer on its side
  |<-- { id, producerId, rtpParams, ... } ---|  Client receives consumer params
  |                                          |
  |  [WebRTC media flows via UDP 10000-10100]|
```

Each participant creates two transports: one for sending (`send`) and one for receiving (`recv`). Producers are created on the send transport (one per media track). Consumers are created on the recv transport for each remote producer the participant wants to receive.

The server broadcasts `participant-joined`, `participant-left`, and `new-producer` events to all sockets in the same room so clients can react to topology changes in real time.

---

## Ports Reference

| Port | Protocol | Service | Purpose |
|---|---|---|---|
| `1935` | TCP | MediaMTX | RTMP stream ingestion (cameras push here) |
| `8554` | TCP/UDP | MediaMTX | RTSP stream ingestion and playback |
| `8888` | TCP | MediaMTX | HLS stream playback (LL-HLS) |
| `8889` | TCP | MediaMTX | WebRTC stream consumption (WHEP) |
| `9997` | TCP | MediaMTX | HTTP management API |
| `3001` | TCP | Mediasoup | Socket.IO signaling + REST health/stats |
| `10000-10100` | UDP | Mediasoup | RTP media transport (ICE/DTLS/SRTP) |
| `3000` | TCP | Frontend | React development server |

---

## Extending the Project

### Adding a new page or feature

1. Create a new page component in `frontend/src/pages/`.
2. Add a lazy-loaded `<Route>` in `frontend/src/App.tsx`.
3. Add a link in `frontend/src/components/layout/AppShell.tsx`.

### Adding a new Socket.IO event (Mediasoup server)

1. Add the event handler inside the `io.on('connection', ...)` block in `mediasoup-server/src/server.js`.
2. Add the corresponding method to `mediasoup-server/src/MediasoupService.js` for business logic.
3. Emit the event from the frontend using the Socket.IO client in your hook or service.

### Connecting to production services

Point the environment variables to your production MediaMTX instance and Mediasoup server instead of `localhost`. No code changes are required - everything is driven by the config in `environment.ts`.

```bash
# frontend/.env.production
REACT_APP_MEDIAMTX_HLS_URL=https://media.yourserver.com:8888
REACT_APP_MEDIAMTX_WEBRTC_URL=https://media.yourserver.com:8889
REACT_APP_MEDIAMTX_API_URL=https://media.yourserver.com:9997
REACT_APP_MEDIASOUP_URL=https://sfu.yourserver.com:3001
```

For production Mediasoup deployments, set `MEDIASOUP_ANNOUNCED_IP` to the public IP of your server and `USE_SSL=true` with valid certificates. The `MEDIASOUP_ANNOUNCED_IP` is critical - ICE will fail silently if it points to an IP the browser cannot reach.

### Recording streams

MediaMTX supports per-path recording. To enable recording for a specific path, add it to `mediamtx/mediamtx.yml`:

```yaml
paths:
  camera-1:
    record: yes
    recordPath: /recordings/%path/%Y-%m-%d_%H-%M-%S-%f
    recordFormat: fmp4
  all_others:
```

Then mount a local directory into the MediaMTX container:

```yaml
# docker-compose.yml
mediamtx:
  volumes:
    - ./mediamtx/mediamtx.yml:/mediamtx.yml
    - ./recordings:/recordings
```

### Enabling authentication on MediaMTX

The default `mediamtx.yml` allows any publisher and any reader. To restrict publishing to known credentials, update the `authInternalUsers` section:

```yaml
authInternalUsers:
  - user: camera-user
    pass: secret
    permissions:
      - action: publish
        path:
  - user: any
    pass:
    permissions:
      - action: read
        path:
```

---

## Troubleshooting

**No streams appear on the feeds page.**
Confirm the ffmpeg RTMP push is running and check `http://localhost:9997/api/v3/paths/list` directly. If the API returns an empty `items` array, the stream has not been received.

**WebRTC player fails to connect.**
The WHEP handshake requires the browser to reach the WebRTC ICE candidates advertised by MediaMTX. On macOS, `webrtcIPsFromInterfaces: yes` in `mediamtx.yml` should work out of the box. On Linux servers, you may need to add the server's public IP to `webrtcAdditionalHosts`.

**Conference participants cannot hear or see each other.**
Check that `MEDIASOUP_ANNOUNCED_IP` matches an IP address the browser can route to. When both clients are on the same machine, `127.0.0.1` works. For different machines on a LAN, use the host machine's LAN IP. For internet access, use the public IP.

**Mediasoup container fails to start.**
Mediasoup requires native build tools (Python, make, gcc) to compile its C++ binary. The provided `Dockerfile` handles this, but building locally with `npm install` requires these tools to be present on the host.
