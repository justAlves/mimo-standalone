FROM node:20-bullseye-slim

RUN apt-get update && apt-get install -y \
    python3 \
    python3-pip \
    build-essential \
    gcc \
    g++ \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

RUN groupadd -r mediasoup && useradd -r -g mediasoup mediasoup

COPY package*.json ./

RUN npm install && npm cache clean --force

COPY src/ ./src/

RUN mkdir -p /app/recordings /app/transcriptions && chown -R mediasoup:mediasoup /app

USER mediasoup

EXPOSE 3001

ENV NODE_ENV=development
ENV PORT=3001
ENV USE_SSL=false

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "const http = require('http'); const options = { hostname: 'localhost', port: process.env.PORT || 3001, path: '/health', timeout: 3000 }; const req = http.request(options, (res) => { if (res.statusCode === 200) { process.exit(0); } else { process.exit(1); } }); req.on('error', () => process.exit(1)); req.end();"

CMD ["npm", "run", "dev"]
