const { PassThrough, Readable, Writable } = require('stream');

function normalizeHeaders(headers = {}) {
  const normalized = {};
  Object.entries(headers).forEach(([key, value]) => {
    normalized[key.toLowerCase()] = value;
  });
  return normalized;
}

function buildBodyBuffer(body, headers) {
  if (body === undefined || body === null) {
    return Buffer.alloc(0);
  }

  const headerMap = normalizeHeaders(headers);
  if (Buffer.isBuffer(body)) {
    return body;
  }

  if (typeof body === 'string') {
    return Buffer.from(body);
  }

  if (headerMap['content-type'] && !String(headerMap['content-type']).includes('application/json')) {
    return Buffer.from(String(body));
  }

  return Buffer.from(JSON.stringify(body));
}

async function performRequest(app, options = {}) {
  const bodyBuffer = buildBodyBuffer(options.body, options.headers);
  const headers = normalizeHeaders(options.headers);

  if (!headers['content-type'] && bodyBuffer.length > 0 && !Buffer.isBuffer(options.body) && typeof options.body !== 'string') {
    headers['content-type'] = 'application/json';
  }

  if (!headers['content-length']) {
    headers['content-length'] = String(bodyBuffer.length);
  }

  const req = new Readable({
    read() {
      this.push(bodyBuffer);
      this.push(null);
    },
  });

  req.method = String(options.method || 'GET').toUpperCase();
  req.url = options.path || '/';
  req.originalUrl = req.url;
  req.headers = headers;
  const socket = new PassThrough();
  socket.remoteAddress = '127.0.0.1';
  socket.encrypted = false;
  req.connection = req.socket = socket;

  const chunks = [];
  const res = new Writable({
    write(chunk, encoding, callback) {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }
      callback();
    },
  });
  const responseHeaders = {};

  res.locals = {};
  res.statusCode = 200;
  res.headersSent = false;
  res.setHeader = (name, value) => {
    responseHeaders[String(name).toLowerCase()] = value;
  };
  res.getHeader = (name) => responseHeaders[String(name).toLowerCase()];
  res.getHeaders = () => ({ ...responseHeaders });
  res.removeHeader = (name) => {
    delete responseHeaders[String(name).toLowerCase()];
  };
  res.writeHead = (statusCode, maybeHeaders, maybeExtraHeaders) => {
    res.statusCode = statusCode;
    const nextHeaders = typeof maybeHeaders === 'object' ? maybeHeaders : maybeExtraHeaders;
    if (nextHeaders) {
      Object.entries(nextHeaders).forEach(([key, value]) => {
        res.setHeader(key, value);
      });
    }
    res.headersSent = true;
    return res;
  };
  res.write = (chunk) => {
    if (chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    res.headersSent = true;
    return true;
  };
  res.end = (chunk) => {
    if (chunk) {
      res.write(chunk);
    }
    res.headersSent = true;
    res.emit('finish');
    return res;
  };

  await new Promise((resolve, reject) => {
    res.on('finish', resolve);
    req.on('error', reject);
    try {
      app.handle(req, res, reject);
    } catch (error) {
      reject(error);
    }
  });

  const text = Buffer.concat(chunks).toString('utf8');
  let parsedBody = text;
  const contentType = String(res.getHeader('content-type') || '');
  if (contentType.includes('application/json') && text) {
    parsedBody = JSON.parse(text);
  }

  return {
    status: res.statusCode,
    headers: res.getHeaders(),
    text,
    body: parsedBody,
  };
}

module.exports = {
  performRequest,
};
