import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { WebSocket, WebSocketServer } from 'ws';

const DEFAULT_PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.webp': 'image/webp',
};

function lanAddresses() {
  const addresses = [];

  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }

  return [...new Set(addresses)];
}

function setSecurityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "connect-src 'self' ws: wss:",
      "img-src 'self' data:",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join('; '),
  );
}

function sendText(response, statusCode, text) {
  response.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(text);
}

function createRequestHandler({ publicDir, getInfo }) {
  return async function handleRequest(request, response) {
    setSecurityHeaders(response);

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      sendText(response, 405, 'Method not allowed');
      return;
    }

    let url;
    try {
      url = new URL(request.url ?? '/', 'http://localhost');
    } catch {
      sendText(response, 400, 'Invalid URL');
      return;
    }

    if (url.pathname === '/api/info') {
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      response.end(JSON.stringify(getInfo()));
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      sendText(response, 400, 'Invalid URL');
      return;
    }

    const route =
      pathname === '/'
        ? '/index.html'
        : pathname === '/controller' || pathname === '/controller/'
          ? '/controller.html'
          : pathname;

    const filePath = path.resolve(publicDir, `.${route}`);
    const insidePublicDir =
      filePath === publicDir || filePath.startsWith(`${publicDir}${path.sep}`);
    const contentType = MIME_TYPES[path.extname(filePath)];

    if (!insidePublicDir || !contentType) {
      sendText(response, 404, 'No encontrado');
      return;
    }

    try {
      const fileStat = await stat(filePath);
      if (!fileStat.isFile()) {
        sendText(response, 404, 'No encontrado');
        return;
      }

      response.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': fileStat.size,
        'Cache-Control': 'no-cache',
      });

      if (request.method === 'HEAD') {
        response.end();
        return;
      }

      createReadStream(filePath)
        .on('error', () => {
          if (!response.headersSent) {
            sendText(response, 500, 'Could not read file');
          } else {
            response.destroy();
          }
        })
        .pipe(response);
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
        sendText(response, 404, 'No encontrado');
      } else {
        sendText(response, 500, 'Error interno');
      }
    }
  };
}

function isValidCalibration(calibration) {
  return (
    calibration !== null &&
    typeof calibration === 'object' &&
    Number.isFinite(calibration.minX) &&
    Number.isFinite(calibration.maxX) &&
    Number.isFinite(calibration.minY) &&
    Number.isFinite(calibration.maxY) &&
    calibration.maxX > calibration.minX &&
    calibration.maxY > calibration.minY &&
    (calibration.invertX === undefined ||
      typeof calibration.invertX === 'boolean') &&
    (calibration.invertY === undefined ||
      typeof calibration.invertY === 'boolean')
  );
}

function isValidMotion(data) {
  return (
    data !== null &&
    typeof data === 'object' &&
    data.type === 'devicemotion' &&
    typeof data.deviceId === 'string' &&
    data.deviceId.length > 0 &&
    data.deviceId.length <= 100 &&
    Number.isFinite(data.x) &&
    Number.isFinite(data.y) &&
    (data.z === undefined || Number.isFinite(data.z)) &&
    (data.calibration === undefined || isValidCalibration(data.calibration))
  );
}

function send(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
  }
}

export function createArtServer({
  tls = null,
  publicDir = DEFAULT_PUBLIC_DIR,
  protocol = tls ? 'https' : 'http',
  wsPath = '/ws',
  redisUrl = null,
  redisChannel = 'art-generative',
} = {}) {
  const resolvedPublicDir = path.resolve(publicDir);
  const clients = new Set();
  let server;

  const getInfo = () => {
    const address = server.address();
    const port =
      address !== null && typeof address === 'object' ? address.port : null;

    return {
      protocol,
      port,
      addresses: lanAddresses(),
      visualPath: '/',
      controllerPath: '/controller',
    };
  };

  const requestHandler = createRequestHandler({
    publicDir: resolvedPublicDir,
    getInfo,
  });

  server = tls
    ? createHttpsServer(tls, requestHandler)
    : createHttpServer(requestHandler);

  const wss = new WebSocketServer({
    server,
    ...(wsPath ? { path: wsPath } : {}),
    maxPayload: 4096,
  });

  const instanceId = randomUUID();
  let redisPublisher = null;
  let redisSubscriber = null;
  let redisReady = false;

  const broadcastMotion = (payload) => {
    const message = JSON.stringify(payload);
    for (const client of clients) {
      if (client.role === 'visual') {
        send(client.socket, message);
      }
    }
  };

  const publishMotion = async (payload) => {
    if (!redisPublisher || !redisReady) return false;

    try {
      await redisPublisher.publish(
        redisChannel,
        JSON.stringify({ instanceId, payload }),
      );
      return true;
    } catch {
      return false;
    }
  };

  const setupRedis = async () => {
    try {
      const { default: Redis } = await import('ioredis');
      redisPublisher = new Redis(redisUrl);
      redisSubscriber = redisPublisher.duplicate();

      redisPublisher.on('error', () => {});
      redisSubscriber.on('error', () => {});
      redisSubscriber.on('message', (channel, raw) => {
        if (channel !== redisChannel) return;

        let envelope;
        try {
          envelope = JSON.parse(raw);
        } catch {
          return;
        }

        if (envelope?.instanceId === instanceId) return;
        if (isValidMotion(envelope?.payload)) {
          broadcastMotion(envelope.payload);
        }
      });

      await redisSubscriber.subscribe(redisChannel);
      redisReady = true;
    } catch (error) {
      console.error(`Redis relay disabled: ${error.message}`);
    }
  };

  if (redisUrl) {
    void setupRedis();
  }

  const statusMessage = () => {
    let controllers = 0;
    let visuals = 0;

    for (const client of clients) {
      if (client.role === 'visual') visuals += 1;
      else controllers += 1;
    }

    return { type: 'status', controllers, visuals };
  };

  const broadcastStatus = () => {
    const message = statusMessage();
    for (const client of clients) {
      send(client.socket, message);
    }
  };

  wss.on('connection', (socket, request) => {
    let role = 'controller';

    try {
      const url = new URL(request.url ?? '/ws', 'http://localhost');
      role = url.searchParams.get('role') === 'visual' ? 'visual' : 'controller';
    } catch {
      // Keep the controller role as the default.
    }

    const client = {
      id: randomUUID(),
      role,
      socket,
      isAlive: true,
    };

    clients.add(client);
    broadcastStatus();

    socket.on('pong', () => {
      client.isAlive = true;
    });

    socket.on('message', (raw) => {
      if (client.role !== 'controller') return;

      let data;
      try {
        data = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (!isValidMotion(data)) return;

      const messageData = {
        type: 'devicemotion',
        deviceId: data.deviceId,
        x: data.x,
        y: data.y,
        z: data.z ?? 0,
        timestamp:
          typeof data.timestamp === 'number' && Number.isFinite(data.timestamp)
            ? data.timestamp
            : Date.now(),
      };

      if (data.calibration) {
        messageData.calibration = {
          minX: data.calibration.minX,
          maxX: data.calibration.maxX,
          minY: data.calibration.minY,
          maxY: data.calibration.maxY,
          invertX: data.calibration.invertX ?? false,
          invertY: data.calibration.invertY ?? false,
        };
      }

      broadcastMotion(messageData);
      if (redisReady) {
        void publishMotion(messageData);
      }
    });

    socket.on('close', () => {
      clients.delete(client);
      broadcastStatus();
    });

    // Socket errors close on their own; the close event clears the registry.
    socket.on('error', () => {});
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (
        !client.isAlive ||
        client.socket.readyState !== WebSocket.OPEN
      ) {
        client.socket.terminate();
        continue;
      }

      client.isAlive = false;
      client.socket.ping();
    }
  }, 30_000);
  heartbeat.unref();

  const close = async () => {
    clearInterval(heartbeat);

    for (const client of clients) {
      client.socket.terminate();
    }
    clients.clear();

    redisReady = false;
    redisSubscriber?.disconnect();
    redisPublisher?.disconnect();

    wss.close();

    if (!server.listening) return;
    await new Promise((resolve) => server.close(resolve));
  };

  return { server, wss, close };
}