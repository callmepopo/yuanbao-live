import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocketServer, WebSocket } from 'ws';
import {
  DEFAULT_DURATIONS_MS,
  RoomError,
  RoomManager,
  normalizeRoomCode,
} from './src/room-manager.js';
import { AnalyticsStore } from './src/analytics-store.js';
import { FeedbackStore } from './src/feedback-store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDirectory = path.join(__dirname, 'public');

const port = Number(process.env.PORT || 3210);
const host = process.env.HOST || '127.0.0.1';
const configuredPublicUrl = (process.env.PUBLIC_URL || '').trim();
const tlsCertificatePath = process.env.TLS_CERT || '';
const tlsKeyPath = process.env.TLS_KEY || '';
const useDirectTls = Boolean(tlsCertificatePath && tlsKeyPath);
const allowedDurationOverride = (process.env.GAME_DURATIONS_MS || '')
  .split(',')
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isFinite(value) && value >= 3000);
const allowedDurationSet = new Set(
  allowedDurationOverride.length
    ? allowedDurationOverride
    : DEFAULT_DURATIONS_MS,
);
const allowedDurationsMs = Array.from(allowedDurationSet).sort(
  (first, second) => first - second,
);

const manager = new RoomManager({ allowedDurationsMs, onRoomRemoved: disconnectRoom });
const feedbackFilePath =
  (process.env.FEEDBACK_FILE || '').trim() ||
  path.join(__dirname, 'data', 'feedback.jsonl');
const feedbackStore = new FeedbackStore({ filePath: feedbackFilePath });
const analyticsFilePath =
  (process.env.ANALYTICS_FILE || '').trim() ||
  path.join(__dirname, 'data', 'analytics.jsonl');
const analyticsStore = new AnalyticsStore({ filePath: analyticsFilePath });
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((request, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  );
  response.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data:",
      "media-src 'self' data: blob:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "connect-src 'self' ws: wss:",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
  );
  next();
});

app.use(express.json({ limit: '16kb' }));

function normalizePublicBaseUrl(value) {
  const trimmed = String(value || '').trim().replace(/\/+$/, '');

  if (!trimmed) {
    return '';
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new RoomError('PUBLIC_URL 配置无效', 'INVALID_PUBLIC_URL', 500);
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new RoomError('PUBLIC_URL 必须使用 HTTP 或 HTTPS', 'INVALID_PUBLIC_URL', 500);
  }

  return parsed.toString().replace(/\/+$/, '');
}

const publicBaseUrl = normalizePublicBaseUrl(configuredPublicUrl);

function requestBaseUrl(request) {
  return publicBaseUrl || `${request.protocol}://${request.get('host')}`;
}

const roomCreateBuckets = new Map();
const feedbackBuckets = new Map();

function allowRoomCreation(ipAddress) {
  const now = Date.now();
  const bucket = roomCreateBuckets.get(ipAddress);

  if (!bucket || now - bucket.startedAt > 60_000) {
    roomCreateBuckets.set(ipAddress, { startedAt: now, count: 1 });
    return true;
  }

  if (bucket.count >= 20) {
    return false;
  }

  bucket.count += 1;
  return true;
}

function allowFeedbackSubmission(ipAddress) {
  const now = Date.now();
  const bucket = feedbackBuckets.get(ipAddress);

  if (!bucket || now - bucket.startedAt > 60_000) {
    feedbackBuckets.set(ipAddress, { startedAt: now, count: 1 });
    return true;
  }

  if (bucket.count >= 3) {
    return false;
  }

  bucket.count += 1;
  return true;
}

app.get('/api/health', (request, response) => {
  response.json({
    ok: true,
    now: Date.now(),
    activeRooms: manager.rooms.size,
  });
});

app.get('/favicon.ico', (request, response) => {
  response.status(204).end();
});

app.get('/api/feedback', (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.json(feedbackStore.listPublic(50));
});

app.post('/api/feedback', (request, response, next) => {
  try {
    if (!allowFeedbackSubmission(request.ip)) {
      throw new RoomError(
        '提交过于频繁，请 1 分钟后再试',
        'RATE_LIMITED',
        429,
      );
    }

    const item = feedbackStore.add({
      content: request.body?.content,
      contact: request.body?.contact,
    });
    const list = feedbackStore.listPublic(50);
    response.status(201).json({
      item,
      total: list.total,
      items: list.items,
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/nickname', (request, response, next) => {
  try {
    const room = manager.getRoom(request.body?.roomCode);
    if (room.status !== 'lobby') {
      throw new RoomError('本轮已经开始，请等待下一轮', 'ROUND_IN_PROGRESS', 409);
    }
    response.setHeader('Cache-Control', 'no-store');
    response.json({ username: manager.suggestNickname(room, request.body?.previous) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms', async (request, response, next) => {
  let room;
  try {
    if (!allowRoomCreation(request.ip)) {
      throw new RoomError(
        '创建房间过于频繁，请稍后再试',
        'RATE_LIMITED',
        429,
      );
    }

    const previous = request.body?.replace;
    const original = previous && manager.assertHost(previous.roomCode, previous.hostToken);
    room = manager.createRoom({
      durationMs: request.body?.durationMs,
    });
    if (original) {
      room.replaces = { code: original.code, token: original.hostToken };
    }
    const playUrl = `${requestBaseUrl(request)}/play?room=${room.code}`;
    const qrDataUrl = await QRCode.toDataURL(playUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 1080,
      color: {
        dark: '#5b160b',
        light: '#fff8df',
      },
    });

    analyticsStore.recordRoomCreated({ roomCode: room.code });
    response.setHeader('Cache-Control', 'no-store');
    response.status(201).json({
      roomCode: room.code,
      hostToken: room.hostToken,
      durationMs: room.durationMs,
      allowedDurationsMs,
      playUrl,
      qrDataUrl,
    });
  } catch (error) {
    if (room) {
      manager.removeRoom(room, 'expired');
    }
    next(error);
  }
});

app.use(
  '/assets',
  express.static(path.join(publicDirectory, 'assets'), {
    etag: true,
    lastModified: true,
    maxAge: 0,
    setHeaders(response) {
      response.setHeader('Cache-Control', 'no-cache');
    },
  }),
);

app.get(['/', '/index.html'], (request, response) => {
  response.sendFile(path.join(publicDirectory, 'index.html'));
});

app.get(['/host', '/host.html'], (request, response) => {
  response.sendFile(path.join(publicDirectory, 'host.html'));
});

app.get(['/play', '/play.html'], (request, response) => {
  response.sendFile(path.join(publicDirectory, 'play.html'));
});

app.use((request, response) => {
  if (request.path.startsWith('/api/')) {
    response.status(404).json({ error: '接口不存在', code: 'NOT_FOUND' });
    return;
  }

  response.status(404).sendFile(path.join(publicDirectory, '404.html'));
});

app.use((error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof SyntaxError && error.status === 400) {
    response.status(400).json({ error: '请求内容格式无效', code: 'BAD_JSON' });
    return;
  }

  if (error instanceof RoomError) {
    response.status(error.status).json({
      error: error.message,
      code: error.code,
    });
    return;
  }

  console.error('HTTP request failed:', error?.message || error);
  response.status(500).json({
    error: '服务暂时不可用，请稍后再试',
    code: 'INTERNAL_ERROR',
  });
});

let server;

if (useDirectTls) {
  server = https.createServer(
    {
      cert: fs.readFileSync(tlsCertificatePath),
      key: fs.readFileSync(tlsKeyPath),
    },
    app,
  );
} else {
  server = http.createServer(app);
}

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 16 * 1024,
});
const maxWsConnections = Math.max(
  100,
  Number(process.env.MAX_WS_CONNECTIONS || 2000),
);
const runtimes = new Map();

function runtimeFor(roomCode) {
  let runtime = runtimes.get(roomCode);

  if (!runtime) {
    runtime = {
      finishTimer: null,
      broadcastTimer: null,
      lastBroadcastAt: 0,
      scheduledEndAt: null,
    };
    runtimes.set(roomCode, runtime);
  }

  return runtime;
}

function clearRuntimeTimers(roomCode) {
  const runtime = runtimes.get(roomCode);
  if (!runtime) {
    return;
  }

  if (runtime.finishTimer) {
    clearTimeout(runtime.finishTimer);
  }
  if (runtime.broadcastTimer) {
    clearTimeout(runtime.broadcastTimer);
  }
  runtimes.delete(roomCode);
}

function disconnectRoom(roomCode, reason) {
  clearRuntimeTimers(roomCode);
  for (const socket of wss.clients) {
    if (socket.roomCode === roomCode) {
      socket.roomCode = null;
      socket.role = null;
      socket.playerId = null;
      socket.close(reason === 'replaced' ? 4003 : 4004, reason);
    }
  }
}

function sendJson(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function sendError(socket, error) {
  if (error instanceof RoomError) {
    sendJson(socket, {
      type: 'error',
      code: error.code,
      message: error.message,
    });
    return;
  }

  console.error('WebSocket operation failed:', error?.message || error);
  sendJson(socket, {
    type: 'error',
    code: 'INTERNAL_ERROR',
    message: '操作失败，请稍后再试',
  });
}

function broadcastRoomNow(roomCode) {
  const room = manager.rooms.get(roomCode);
  if (!room) {
    return;
  }

  const runtime = runtimeFor(roomCode);
  clearTimeout(runtime.broadcastTimer);
  runtime.broadcastTimer = null;
  runtime.lastBroadcastAt = Date.now();
  const context = manager.createSnapshotContext(room);
  const hostMessage = JSON.stringify({
    type: 'state',
    data: manager.createHostSnapshot(room, context),
  });
  const playerBase = manager.createPlayerBaseSnapshot(room, context);

  for (const socket of wss.clients) {
    if (
      socket.roomCode !== roomCode ||
      socket.readyState !== WebSocket.OPEN
    ) {
      continue;
    }

    if (socket.role === 'host') {
      socket.send(hostMessage);
      continue;
    }

    if (socket.role === 'player') {
      const self = manager.createPlayerSelf(room, socket.playerId, context);
      sendJson(socket, {
        type: 'state',
        data: { ...playerBase, self },
      });
    }
  }
}

function scheduleBroadcast(roomCode, requestedDelay = 0) {
  const runtime = runtimeFor(roomCode);

  if (runtime.broadcastTimer) {
    return;
  }

  const elapsedSinceBroadcast = Date.now() - runtime.lastBroadcastAt;
  const minimumSpacingWait = Math.max(0, 200 - elapsedSinceBroadcast);
  const delay = Math.max(requestedDelay, minimumSpacingWait);
  runtime.broadcastTimer = setTimeout(() => {
    broadcastRoomNow(roomCode);
  }, delay);
}

function scheduleRoundFinish(roomCode, expectedEndsAt) {
  const runtime = runtimeFor(roomCode);
  const room = manager.rooms.get(roomCode);
  if (!room) {
    return;
  }

  if (runtime.finishTimer) {
    clearTimeout(runtime.finishTimer);
  }

  runtime.scheduledEndAt = expectedEndsAt;
  const delay = Math.max(
    0,
    expectedEndsAt + manager.finishGraceMs - manager.now(),
  );
  runtime.finishTimer = setTimeout(() => {
    const currentRoom = manager.rooms.get(roomCode);
    if (
      currentRoom &&
      currentRoom.endsAt === expectedEndsAt &&
      manager.finishRound(currentRoom)
    ) {
      broadcastRoomNow(roomCode);
    }
  }, delay);
}

function detachSocket(socket) {
  const roomCode = socket.roomCode;
  const role = socket.role;
  const playerId = socket.playerId;
  socket.roomCode = null;
  socket.role = null;
  socket.playerId = null;

  if (!roomCode) {
    return;
  }

  if (role === 'player') {
    const replacementSocket = Array.from(wss.clients).find(
      (candidate) =>
        candidate !== socket &&
        candidate.readyState === WebSocket.OPEN &&
        candidate.roomCode === roomCode &&
        candidate.playerId === playerId,
    );

    if (!replacementSocket) {
      const room = manager.rooms.get(roomCode);
      if (room) {
        manager.setPlayerConnected(room, playerId, false);
      }
    }
  }

  if (manager.rooms.has(roomCode)) {
    scheduleBroadcast(roomCode);
  }
}

function requirePlayerSocket(socket) {
  if (socket.role !== 'player' || !socket.roomCode || !socket.playerId) {
    throw new RoomError('请先加入房间', 'NOT_JOINED', 400);
  }

  return manager.rooms.get(socket.roomCode);
}

function requireHostSocket(socket) {
  if (socket.role !== 'host' || !socket.roomCode) {
    throw new RoomError('没有主持人权限', 'FORBIDDEN', 403);
  }

  return manager.rooms.get(socket.roomCode);
}

wss.on('connection', (socket) => {
  if (wss.clients.size > maxWsConnections) {
    sendError(
      socket,
      new RoomError('当前在线人数较多，请稍后再试', 'SERVER_BUSY', 503),
    );
    socket.close(1013, 'server busy');
    return;
  }

  socket.isAlive = true;
  socket.roomCode = null;
  socket.role = null;
  socket.playerId = null;
  socket.on('pong', () => {
    socket.isAlive = true;
  });

  socket.on('message', (rawData) => {
    let message;

    try {
      message = JSON.parse(rawData.toString('utf8'));
    } catch {
      sendError(
        socket,
        new RoomError('消息格式无效', 'INVALID_MESSAGE', 400),
      );
      return;
    }

    if (!message || typeof message.type !== 'string') {
      sendError(
        socket,
        new RoomError('消息类型无效', 'INVALID_MESSAGE', 400),
      );
      return;
    }

    try {
      switch (message.type) {
        case 'host_join': {
          const roomCode = normalizeRoomCode(message.roomCode);
          const room = manager.assertHost(roomCode, message.hostToken);
          detachSocket(socket);
          socket.roomCode = room.code;
          socket.role = 'host';
          if (room.replaces) {
            const previous = manager.rooms.get(room.replaces.code);
            if (previous?.hostToken === room.replaces.token) {
              manager.removeRoom(previous, 'replaced');
            }
            delete room.replaces;
          }
          sendJson(socket, {
            type: 'joined',
            data: manager.createHostSnapshot(room),
          });
          broadcastRoomNow(room.code);
          break;
        }

        case 'player_join': {
          const { room, player } = manager.joinPlayer(
            message.roomCode,
            message.username,
            message.clientId,
            message.autoNickname === true,
          );
          detachSocket(socket);

          for (const otherSocket of wss.clients) {
            if (
              otherSocket !== socket &&
              otherSocket.roomCode === room.code &&
              otherSocket.role === 'player' &&
              otherSocket.playerId === player.playerId
            ) {
              otherSocket.close(4001, 'replaced');
            }
          }

          socket.roomCode = room.code;
          socket.role = 'player';
          socket.playerId = player.playerId;
          manager.setPlayerConnected(room, player.playerId, true);
          sendJson(socket, {
            type: 'joined',
            data: manager.createPlayerSnapshot(room, player.playerId),
          });
          scheduleBroadcast(room.code);
          break;
        }

        case 'player_progress': {
          const room = requirePlayerSocket(socket);
          if (
            message.roundId === room.roundId &&
            manager.recordProgress(room, socket.playerId, {
              score: message.score,
              caught: message.caught,
            })
          ) {
            scheduleBroadcast(room.code, 80);
          }
          break;
        }

        case 'player_finish': {
          const room = requirePlayerSocket(socket);
          const player = room.players.get(socket.playerId);
          if (message.roundId !== room.roundId || !player?.inRound) {
            break;
          }
          const accepted = manager.finishPlayer(room, socket.playerId, message);
          sendJson(socket, {
            type: 'finish_ack',
            roundId: room.roundId,
            accepted: player.finishAccepted,
            score: player.score,
          });
          if (accepted && room.acceptedCount === room.roundPlayerCount && manager.now() >= room.endsAt) {
            clearRuntimeTimers(room.code);
            manager.finishRound(room);
            broadcastRoomNow(room.code);
          } else if (accepted) {
            scheduleBroadcast(room.code, 80);
          }
          break;
        }

        case 'player_leave': {
          const room = requirePlayerSocket(socket);
          const roomCode = socket.roomCode;
          const playerId = socket.playerId;
          socket.roomCode = null;
          socket.role = null;
          socket.playerId = null;
          if (room && manager.leavePlayer(room, playerId)) {
            broadcastRoomNow(roomCode);
          }
          break;
        }

        case 'host_kick_player': {
          const room = requireHostSocket(socket);
          const { player } = manager.kickPlayer(
            room.code,
            room.hostToken,
            message.playerId,
          );
          for (const candidate of wss.clients) {
            if (
              candidate.roomCode === room.code &&
              candidate.role === 'player' &&
              candidate.playerId === player.playerId
            ) {
              candidate.roomCode = null;
              candidate.role = null;
              candidate.playerId = null;
              candidate.close(4002, 'kicked');
            }
          }
          broadcastRoomNow(room.code);
          break;
        }

        case 'host_start': {
          const room = requireHostSocket(socket);
          manager.startRound(
            room.code,
            room.hostToken,
            message.durationMs,
            message.gameId,
            message.difficulty,
          );
          analyticsStore.recordRoundStarted({
            roomCode: room.code,
            roundId: room.roundId,
            gameId: room.gameId,
            playerCount: room.roundPlayerCount,
            durationMs: room.durationMs,
          });
          scheduleRoundFinish(room.code, room.endsAt);
          broadcastRoomNow(room.code);
          break;
        }

        case 'host_select_game': {
          const room = requireHostSocket(socket);
          manager.selectGame(room.code, room.hostToken, message.gameId, message.difficulty);
          broadcastRoomNow(room.code);
          break;
        }

        case 'host_finish': {
          const room = requireHostSocket(socket);
          const runtime = runtimeFor(room.code);
          if (runtime.finishTimer) {
            clearTimeout(runtime.finishTimer);
            runtime.finishTimer = null;
          }
          if (manager.finishRound(room)) {
            broadcastRoomNow(room.code);
          }
          break;
        }

        case 'host_reset': {
          const room = requireHostSocket(socket);
          clearRuntimeTimers(room.code);
          manager.resetRoom(room.code, room.hostToken);
          broadcastRoomNow(room.code);
          break;
        }

        default:
          throw new RoomError('不支持的消息类型', 'INVALID_MESSAGE', 400);
      }
    } catch (error) {
      sendError(socket, error);
    }
  });

  socket.on('close', () => {
    detachSocket(socket);
  });

  socket.on('error', () => {
    detachSocket(socket);
  });
});

const heartbeatTimer = setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.isAlive) {
      socket.terminate();
      continue;
    }

    socket.isAlive = false;
    socket.ping();
  }
}, 25_000);
heartbeatTimer.unref();

const cleanupTimer = setInterval(
  () => {
    manager.cleanupExpired();

    const now = Date.now();
    for (const [ipAddress, bucket] of roomCreateBuckets) {
      if (now - bucket.startedAt > 60_000) {
        roomCreateBuckets.delete(ipAddress);
      }
    }
    for (const [ipAddress, bucket] of feedbackBuckets) {
      if (now - bucket.startedAt > 60_000) {
        feedbackBuckets.delete(ipAddress);
      }
    }
  },
  10 * 60_000,
);
cleanupTimer.unref();

function shutdown() {
  clearInterval(heartbeatTimer);
  clearInterval(cleanupTimer);
  for (const roomCode of runtimes.keys()) {
    clearRuntimeTimers(roomCode);
  }
  for (const socket of wss.clients) {
    socket.close(1001, 'server shutdown');
  }
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(port, host, () => {
  const protocol = useDirectTls ? 'https' : 'http';
  console.log(`yuanbao-live listening on ${protocol}://${host}:${server.address().port}`);
});
