import {
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';

export const DEFAULT_DURATION_MS = 30_000;
export const DEFAULT_DURATIONS_MS = [20_000, 30_000, 45_000];
export const DEFAULT_GAME_ID = 'catch';
export const GAME_IDS = ['catch', 'cash', 'mole', 'slice', 'match'];

const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
// A room nobody joined is released this long after its last host page went away.
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000;
const COUNTDOWN_MS = 3_000;
const FINISH_GRACE_MS = 3_000;
const MAX_PLAYERS_PER_ROOM = 500;
const MAX_ROOMS = 100;
const NICKNAME_PREFIXES = [
  '开心', '如意', '幸运', '平安', '吉祥', '欢喜', '快乐', '金色',
  '幸福', '阳光', '招财', '甜甜', '好梦', '元气', '笑脸', '团圆',
];
const NICKNAME_SUFFIXES = [
  '锦鲤', '福星', '元宝', '花朵', '金鱼', '喜鹊', '橘子', '松树',
  '竹子', '彩虹', '祥云', '灯笼', '福娃', '桃花', '白兔', '熊猫',
];
const NICKNAMES = [
  '福气满满', '花开富贵', '心想事成', '春风得意',
  ...NICKNAME_PREFIXES.flatMap((prefix) => NICKNAME_SUFFIXES.map((suffix) => prefix + suffix)),
];

export class RoomError extends Error {
  constructor(message, code = 'ROOM_ERROR', status = 400) {
    super(message);
    this.name = 'RoomError';
    this.code = code;
    this.status = status;
  }
}

export function normalizeRoomCode(value) {
  const normalized = String(value ?? '')
    .normalize('NFKC')
    .trim();

  if (!/^\d{4}$/.test(normalized)) {
    throw new RoomError('请输入大屏上的 4 位房间号', 'INVALID_ROOM_CODE', 400);
  }

  return normalized;
}

export function normalizeUsername(value) {
  if (typeof value !== 'string') {
    throw new RoomError('请输入昵称', 'INVALID_USERNAME', 400);
  }

  const cleaned = value
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const characters = Array.from(cleaned);

  if (characters.length === 0) {
    throw new RoomError('请输入昵称', 'INVALID_USERNAME', 400);
  }

  if (characters.length > 12) {
    throw new RoomError('昵称最多 12 个字', 'INVALID_USERNAME', 400);
  }

  return characters.join('');
}

export function normalizeClientId(value) {
  const normalized = String(value ?? '').trim();

  if (!/^[A-Za-z0-9_-]{8,80}$/.test(normalized)) {
    throw new RoomError('会话标识无效，请刷新页面重试', 'INVALID_CLIENT_ID', 400);
  }

  return normalized;
}

function usernameKey(username) {
  return username.toLocaleLowerCase('zh-CN');
}

function tokenMatches(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') {
    return false;
  }

  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

export class RoomManager {
  constructor(options = {}) {
    this.now = options.now ?? (() => Date.now());
    this.randomCode = options.randomCode ?? (() => randomInt(1000, 10000));
    this.randomToken =
      options.randomToken ?? (() => randomBytes(24).toString('hex'));
    this.randomPlayerId = options.randomPlayerId ?? (() => randomUUID());
    this.allowedDurationsMs = options.allowedDurationsMs ?? DEFAULT_DURATIONS_MS;
    this.defaultDurationMs = options.defaultDurationMs ?? DEFAULT_DURATION_MS;
    this.gameIds = options.gameIds ?? GAME_IDS;
    this.defaultGameId = options.defaultGameId ?? DEFAULT_GAME_ID;
    this.roomTtlMs = options.roomTtlMs ?? ROOM_TTL_MS;
    this.emptyRoomTtlMs = options.emptyRoomTtlMs ?? EMPTY_ROOM_TTL_MS;
    this.countdownMs = options.countdownMs ?? COUNTDOWN_MS;
    this.finishGraceMs = options.finishGraceMs ?? FINISH_GRACE_MS;
    this.maxPlayersPerRoom =
      options.maxPlayersPerRoom ?? MAX_PLAYERS_PER_ROOM;
    this.maxRooms = options.maxRooms ?? MAX_ROOMS;
    this.onRoomRemoved = options.onRoomRemoved;
    this.rooms = new Map();
  }

  removeRoom(room, reason) {
    if (this.rooms.get(room.code) !== room) {
      return;
    }
    this.rooms.delete(room.code);
    this.onRoomRemoved?.(room.code, reason);
  }

  cleanupExpired(now = this.now()) {
    const removedCodes = [];

    for (const [code, room] of this.rooms) {
      const idle = now - room.updatedAt > this.roomTtlMs;
      const abandoned =
        room.players.size === 0 &&
        room.hostConnections === 0 &&
        now - room.hostAbsentSince > this.emptyRoomTtlMs;
      if (idle || abandoned) {
        this.removeRoom(room, 'expired');
        removedCodes.push(code);
      }
    }

    return removedCodes;
  }

  createRoom({ durationMs = this.defaultDurationMs } = {}) {
    this.cleanupExpired();

    if (this.rooms.size >= this.maxRooms) {
      throw new RoomError(
        '当前活动房间较多，请稍后再试',
        'SERVER_BUSY',
        503,
      );
    }

    const normalizedDuration = this.validateDuration(durationMs);
    let code = null;

    for (let attempt = 0; attempt < 100; attempt += 1) {
      const candidate = String(this.randomCode()).padStart(4, '0');
      if (/^\d{4}$/.test(candidate) && !this.rooms.has(candidate)) {
        code = candidate;
        break;
      }
    }

    if (code === null) {
      throw new RoomError('暂时无法生成房间号，请稍后重试', 'SERVER_BUSY', 503);
    }

    const now = this.now();
    const room = {
      code,
      hostToken: this.randomToken(),
      createdAt: now,
      updatedAt: now,
      durationMs: normalizedDuration,
      gameId: this.defaultGameId,
      difficulty: 'standard',
      status: 'lobby',
      roundId: 0,
      roundPlayerCount: 0,
      acceptedCount: 0,
      startAt: null,
      endsAt: null,
      finishedAt: null,
      hostConnections: 0,
      hostAbsentSince: now,
      players: new Map(),
      playersByClient: new Map(),
    };

    this.rooms.set(code, room);
    return room;
  }

  hostConnected(room) {
    room.hostConnections += 1;
    room.hostAbsentSince = null;
  }

  hostDisconnected(room) {
    room.hostConnections = Math.max(0, room.hostConnections - 1);
    if (room.hostConnections === 0) {
      room.hostAbsentSince = this.now();
    }
  }

  validateDuration(value) {
    const durationMs = Number(value);

    if (!this.allowedDurationsMs.includes(durationMs)) {
      throw new RoomError('请选择有效的游戏时长', 'INVALID_DURATION', 400);
    }

    return durationMs;
  }

  validateGameId(value) {
    if (!this.gameIds.includes(value)) {
      throw new RoomError('请选择有效的游戏', 'INVALID_GAME', 400);
    }

    return value;
  }

  validateDifficulty(value) {
    if (!['standard', 'easy'].includes(value)) {
      throw new RoomError('请选择标准或轻松模式', 'INVALID_DIFFICULTY');
    }
    return value;
  }

  selectGame(code, hostToken, gameId, difficulty) {
    const room = this.assertHost(code, hostToken);

    if (room.status !== 'lobby') {
      throw new RoomError(
        '游戏进行中不能切换玩法，请等待本轮结束',
        'ROUND_IN_PROGRESS',
        409,
      );
    }

    const nextGame = this.validateGameId(gameId);
    room.difficulty = this.validateDifficulty(difficulty ?? room.difficulty);
    room.gameId = nextGame;
    room.updatedAt = this.now();
    return room;
  }

  getRoom(code) {
    this.cleanupExpired();
    const normalizedCode = normalizeRoomCode(code);
    const room = this.rooms.get(normalizedCode);

    if (!room) {
      throw new RoomError(
        '没有找到这个房间，请核对大屏上的房间号',
        'ROOM_NOT_FOUND',
        404,
      );
    }

    return room;
  }

  authenticateHost(room, hostToken) {
    if (!tokenMatches(hostToken, room.hostToken)) {
      throw new RoomError('主持人凭证无效，请重新创建房间', 'FORBIDDEN', 403);
    }
  }

  assertHost(code, hostToken) {
    const room = this.getRoom(code);
    this.authenticateHost(room, hostToken);
    return room;
  }

  suggestNickname(room, previous = '') {
    const occupied = new Set(Array.from(room.players.values(), (player) => usernameKey(player.username)));
    occupied.add(usernameKey(String(previous)));
    const offset = randomInt(NICKNAMES.length);
    for (let index = 0; index <= occupied.size; index += 1) {
      const suffix = Math.floor(index / NICKNAMES.length);
      const name = NICKNAMES[(offset + index) % NICKNAMES.length] + (suffix || '');
      if (!occupied.has(usernameKey(name))) {
        return name;
      }
    }
  }

  joinPlayer(code, rawUsername, rawClientId, autoNickname = false) {
    const room = this.getRoom(code);
    const clientId = normalizeClientId(rawClientId);
    let username = normalizeUsername(rawUsername);
    const existingPlayer = room.playersByClient.get(clientId);
    if (
      autoNickname && room.status === 'lobby' &&
      this.usernameTaken(room, username, existingPlayer?.playerId)
    ) {
      username = this.suggestNickname(room);
    }

    if (existingPlayer) {
      if (
        room.status === 'lobby' &&
        usernameKey(existingPlayer.username) !== usernameKey(username)
      ) {
        this.assertUsernameAvailable(room, username, existingPlayer.playerId);
        existingPlayer.username = username;
      }

      existingPlayer.connected = true;
      existingPlayer.left = false;
      room.updatedAt = this.now();
      return { room, player: existingPlayer, reconnected: true };
    }

    if (room.status !== 'lobby') {
      throw new RoomError(
        '本轮游戏已经开始，请等待主持人重新开放加入',
        'ROUND_IN_PROGRESS',
        409,
      );
    }

    if (room.players.size >= this.maxPlayersPerRoom) {
      throw new RoomError('本房间人数已满', 'ROOM_FULL', 409);
    }

    this.assertUsernameAvailable(room, username);
    const now = this.now();
    const player = {
      playerId: this.randomPlayerId(),
      clientId,
      username,
      score: 0,
      caught: 0,
      finished: false,
      finishAccepted: false,
      connected: true,
      inRound: false,
      left: false,
      joinedAt: now,
      lastProgressAt: null,
    };

    room.players.set(player.playerId, player);
    room.playersByClient.set(clientId, player);
    room.updatedAt = now;
    return { room, player, reconnected: false };
  }

  usernameTaken(room, username, ignoredPlayerId) {
    const wantedKey = usernameKey(username);
    for (const player of room.players.values()) {
      if (player.playerId !== ignoredPlayerId && usernameKey(player.username) === wantedKey) {
        return true;
      }
    }
    return false;
  }

  assertUsernameAvailable(room, username, ignoredPlayerId) {
    if (this.usernameTaken(room, username, ignoredPlayerId)) {
      throw new RoomError('这个昵称已经有人用了，请换一个', 'USERNAME_TAKEN', 409);
    }
  }

  setPlayerConnected(room, playerId, connected) {
    const player = room.players.get(playerId);

    if (!player || player.connected === connected) {
      return false;
    }

    player.connected = connected;
    return true;
  }

  kickPlayer(code, hostToken, playerId) {
    const room = this.assertHost(code, hostToken);

    if (room.status !== 'lobby') {
      throw new RoomError(
        '游戏进行中不能移出参与者，请等本轮结束或返回等待页后再操作',
        'ROUND_IN_PROGRESS',
        409,
      );
    }

    const player = room.players.get(playerId);
    if (!player) {
      throw new RoomError('未找到该参与者', 'PLAYER_NOT_FOUND', 404);
    }

    room.players.delete(player.playerId);
    room.playersByClient.delete(player.clientId);
    room.updatedAt = this.now();
    return { room, player };
  }

  leavePlayer(room, playerId) {
    if (!room) {
      return false;
    }

    const player = room.players.get(playerId);
    if (!player) {
      return false;
    }

    if (room.status === 'lobby') {
      room.players.delete(player.playerId);
      room.playersByClient.delete(player.clientId);
      room.updatedAt = this.now();
      return true;
    }

    player.connected = false;
    player.left = true;
    return true;
  }

  startRound(code, hostToken, durationMs, gameId, difficulty) {
    const room = this.assertHost(code, hostToken);

    if (room.status !== 'lobby') {
      throw new RoomError(
        '当前轮次尚未结束，请先结束或重置本轮',
        'ROUND_ALREADY_STARTED',
        409,
      );
    }

    const eligible = Array.from(room.players.values()).filter((player) => player.connected);
    if (!eligible.length) {
      throw new RoomError('当前没有在线参与者，请等大家扫码加入', 'NO_ONLINE_PLAYERS', 409);
    }

    const nextDuration = this.validateDuration(durationMs ?? room.durationMs);
    const nextGame = this.validateGameId(gameId ?? room.gameId);
    room.difficulty = this.validateDifficulty(difficulty ?? room.difficulty);
    room.durationMs = nextDuration;
    room.gameId = nextGame;

    const now = this.now();
    room.roundId += 1;
    room.roundPlayerCount = eligible.length;
    room.acceptedCount = 0;
    room.status = 'countdown';
    room.startAt = now + this.countdownMs;
    room.endsAt = room.startAt + room.durationMs;
    room.finishedAt = null;
    room.updatedAt = now;

    for (const player of room.players.values()) {
      player.inRound = player.connected;
      player.finishAccepted = false;
      player.score = 0;
      player.caught = 0;
      player.finished = false;
      player.lastProgressAt = null;
    }

    return room;
  }

  maxScoreFor(elapsedMs, gameId = 'catch') {
    if (elapsedMs <= 0) {
      return 0;
    }

    if (gameId === 'cash') {
      return Math.floor(elapsedMs / 80) + 8;
    }

    return Math.ceil(elapsedMs / 120) * 3 + 12;
  }

  recordProgress(room, playerId, payload = {}) {
    if (!['countdown', 'playing'].includes(room.status)) {
      return false;
    }

    const player = room.players.get(playerId);
    if (!player?.inRound || player.finished) {
      return false;
    }

    const now = this.now();
    if (now < room.startAt || now > room.endsAt + this.finishGraceMs) {
      return false;
    }

    const rawScore = Number(payload.score);
    const rawCaught = Number(payload.caught);
    if (!Number.isFinite(rawScore) || !Number.isFinite(rawCaught)) {
      return false;
    }

    const elapsedMs = Math.max(
      0,
      Math.min(now, room.endsAt) - room.startAt,
    );
    const maximum = this.maxScoreFor(elapsedMs, room.gameId);
    const nextScore = Math.max(
      player.score,
      Math.min(Math.max(0, Math.floor(rawScore)), maximum),
    );
    const nextCaught = Math.max(
      player.caught,
      Math.min(Math.max(0, Math.floor(rawCaught)), maximum),
    );

    if (nextScore === player.score && nextCaught === player.caught) {
      return false;
    }

    player.score = nextScore;
    player.caught = nextCaught;
    player.lastProgressAt = now;
    room.updatedAt = now;
    return true;
  }

  finishPlayer(room, playerId, payload = {}) {
    const player = room.players.get(playerId);
    const now = this.now();
    if (
      !player?.inRound || player.finished ||
      !['countdown', 'playing'].includes(room.status) ||
      now < room.startAt || now > room.endsAt + this.finishGraceMs ||
      !Number.isFinite(payload.score) || !Number.isFinite(payload.caught)
    ) {
      return false;
    }

    this.recordProgress(room, playerId, payload);
    player.finished = true;
    player.finishAccepted = true;
    room.acceptedCount += 1;
    room.updatedAt = this.now();
    return true;
  }

  finishRound(room) {
    if (!['countdown', 'playing'].includes(room.status)) {
      return false;
    }

    const now = this.now();
    room.status = 'finished';
    room.finishedAt = now;
    room.updatedAt = now;

    for (const player of room.players.values()) {
      player.finished = player.inRound;
    }

    return true;
  }

  resetRoom(code, hostToken) {
    const room = this.assertHost(code, hostToken);
    const now = this.now();

    room.status = 'lobby';
    room.roundPlayerCount = 0;
    room.acceptedCount = 0;
    room.startAt = null;
    room.endsAt = null;
    room.finishedAt = null;
    room.updatedAt = now;

    for (const player of room.players.values()) {
      if (player.left) {
        room.players.delete(player.playerId);
        room.playersByClient.delete(player.clientId);
        continue;
      }
      player.inRound = false;
      player.finishAccepted = false;
      player.score = 0;
      player.caught = 0;
      player.finished = false;
      player.lastProgressAt = null;
    }

    return room;
  }

  createSnapshotContext(room, now = this.now()) {
    const sortedPlayers = Array.from(room.players.values()).filter((player) => player.inRound);
    sortedPlayers.sort(
      (first, second) =>
        second.score - first.score ||
        first.joinedAt - second.joinedAt ||
        first.username.localeCompare(second.username, 'zh-CN'),
    );
    let previousScore = null;
    let previousRank = 0;
    const rankByPlayerId = new Map();
    const rankings = sortedPlayers.map((player, index) => {
      const rank =
        previousScore !== null && player.score === previousScore
          ? previousRank
          : index + 1;
      previousScore = player.score;
      previousRank = rank;

      const entry = {
        playerId: player.playerId,
        username: player.username,
        score: player.score,
        caught: player.caught,
        rank,
        finished: player.finished,
      };
      rankByPlayerId.set(player.playerId, entry);
      return entry;
    });

    return { now, rankings, rankByPlayerId };
  }

  baseState(room, context) {
    const activeRound = room.startAt !== null && room.endsAt !== null;

    return {
      roomCode: room.code,
      status: room.status,
      durationMs: room.durationMs,
      gameId: room.gameId,
      difficulty: room.difficulty,
      roundId: room.roundId,
      startInMs: activeRound ? room.startAt - context.now : null,
      endsInMs: activeRound ? room.endsAt - context.now : null,
      finishedAt: room.finishedAt,
      serverNow: context.now,
      countdownMs: this.countdownMs,
      finishGraceMs: this.finishGraceMs,
      maxPlayers: this.maxPlayersPerRoom,
      playerCount: room.players.size,
      roundPlayerCount: room.roundPlayerCount,
      connectedPlayerCount: Array.from(room.players.values()).filter(
        (player) => player.connected,
      ).length,
    };
  }

  createHostSnapshot(room, context = this.createSnapshotContext(room)) {
    const state = this.baseState(room, context);
    state.rankings = context.rankings;
    state.players = Array.from(room.players.values())
      .sort((first, second) => first.joinedAt - second.joinedAt)
      .map((player) => ({
        playerId: player.playerId,
        username: player.username,
        connected: player.connected,
        score: player.score,
      }));
    return state;
  }

  createPlayerBaseSnapshot(room, context = this.createSnapshotContext(room)) {
    const state = this.baseState(room, context);
    state.rankings = context.rankings.slice(0, 10);
    state.self = null;
    return state;
  }

  createPlayerSelf(room, playerId, context) {
    const player = room.players.get(playerId);
    if (!player) {
      return null;
    }

    const ranking =
      context.rankByPlayerId?.get(playerId) ??
      context.rankings.find((entry) => entry.playerId === playerId);
    return {
      username: player.username,
      score: player.score,
      caught: player.caught,
      rank: ranking?.rank ?? null,
      inRound: player.inRound,
      finishAccepted: player.finishAccepted,
      finished: player.finished,
    };
  }

  createPlayerSnapshot(
    room,
    playerId,
    context = this.createSnapshotContext(room),
  ) {
    const state = this.createPlayerBaseSnapshot(room, context);
    state.self = this.createPlayerSelf(room, playerId, context);
    return state;
  }
}
