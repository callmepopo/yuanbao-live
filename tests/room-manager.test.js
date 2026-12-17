import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GAME_IDS,
  RoomError,
  RoomManager,
  normalizeRoomCode,
  normalizeUsername,
} from '../src/room-manager.js';

function createTestManager(overrides = {}) {
  let now = 1_000_000;
  let playerSequence = 0;
  const manager = new RoomManager({
    now: () => now,
    randomCode: () => 4826,
    randomToken: () => 'a'.repeat(48),
    randomPlayerId: () => `player-${++playerSequence}`,
    countdownMs: 3_000,
    finishGraceMs: 1_600,
    allowedDurationsMs: [10_000, 20_000, 30_000, 45_000],
    ...overrides,
  });

  return {
    manager,
    advance(milliseconds) {
      now += milliseconds;
    },
  };
}

test('creates a four-digit room with default game and duration', () => {
  const { manager } = createTestManager();
  const room = manager.createRoom();

  assert.equal(room.code, '4826');
  assert.equal(room.status, 'lobby');
  assert.equal(room.gameId, 'catch');
  assert.equal(room.durationMs, 30_000);
  assert.equal(room.hostToken.length, 48);
});

test('normalizes room code and temporary username', () => {
  assert.equal(normalizeRoomCode('４８２６'), '4826');
  assert.equal(normalizeUsername('  player-a  '), 'player-a');
  assert.throws(() => normalizeRoomCode('123'), /4 位房间号/);
  assert.throws(() => normalizeUsername('   '), /请输入昵称/);
  assert.throws(
    () => normalizeUsername('一二三四五六七八九十十一十二十三'),
    /最多 12/,
  );
});

test('rejects duplicate nicknames but allows the same client to reconnect', () => {
  const { manager } = createTestManager();
  const room = manager.createRoom();
  const first = manager.joinPlayer(room.code, 'player-a', 'client_0001');

  assert.throws(
    () => manager.joinPlayer(room.code, 'player-a', 'client_0002'),
    (error) => error instanceof RoomError && error.code === 'USERNAME_TAKEN',
  );

  const reconnected = manager.joinPlayer(
    room.code,
    'player-a',
    'client_0001',
  );
  assert.equal(reconnected.reconnected, true);
  assert.equal(reconnected.player.playerId, first.player.playerId);
  assert.equal(room.players.size, 1);
});

test('host chooses any of the five games and invalid game ids are rejected', () => {
  const { manager } = createTestManager();
  const room = manager.createRoom();

  for (const gameId of GAME_IDS) {
    manager.selectGame(room.code, room.hostToken, gameId);
    assert.equal(room.gameId, gameId);
  }

  assert.throws(
    () => manager.selectGame(room.code, room.hostToken, 'unknown'),
    (error) => error instanceof RoomError && error.code === 'INVALID_GAME',
  );
  assert.throws(
    () => manager.selectGame(room.code, 'wrong-token', 'mole'),
    (error) => error instanceof RoomError && error.code === 'FORBIDDEN',
  );
});

test('round progresses, caps implausible scores, finishes, and ranks ties together', () => {
  const { manager, advance } = createTestManager();
  const room = manager.createRoom();
  manager.joinPlayer(room.code, 'player-a', 'client_0001');
  manager.joinPlayer(room.code, 'player-b', 'client_0002');
  manager.joinPlayer(room.code, 'player-c', 'client_0003');
  manager.startRound(room.code, room.hostToken, 10_000, 'slice');

  assert.equal(room.status, 'countdown');
  assert.equal(room.gameId, 'slice');

  advance(8_000);
  const players = Array.from(room.players.values());
  manager.recordProgress(room, players[0].playerId, { score: 12, caught: 8 });
  manager.recordProgress(room, players[1].playerId, { score: 12, caught: 8 });
  manager.recordProgress(room, players[2].playerId, {
    score: 9_999,
    caught: 9_999,
  });

  assert.equal(players[0].score, 12);
  assert.equal(players[1].score, 12);
  assert.equal(players[2].score, manager.maxScoreFor(5_000));

  advance(6_600);
  assert.equal(manager.finishRound(room), true);
  const context = manager.createSnapshotContext(room);
  const firstRank = context.rankings.find(
    (entry) => entry.playerId === players[0].playerId,
  );
  const secondRank = context.rankings.find(
    (entry) => entry.playerId === players[1].playerId,
  );

  assert.equal(room.status, 'finished');
  assert.equal(firstRank.rank, 2);
  assert.equal(secondRank.rank, 2);
  assert.equal(manager.finishRound(room), false);
});

test('player snapshot contains only top ten plus self and resets cleanly', () => {
  const { manager, advance } = createTestManager();
  const room = manager.createRoom();
  const players = [];

  for (let index = 0; index < 12; index += 1) {
    const { player } = manager.joinPlayer(
      room.code,
      `user-${index + 1}`,
      `client_${String(index + 1).padStart(4, '0')}`,
    );
    players.push(player);
  }

  manager.startRound(room.code, room.hostToken, 10_000, 'mole');
  advance(5_000);
  players.forEach((player, index) => {
    manager.recordProgress(room, player.playerId, {
      score: index + 1,
      caught: index + 1,
    });
  });
  manager.finishRound(room);

  const playerSnapshot = manager.createPlayerSnapshot(
    room,
    players[0].playerId,
  );
  assert.equal(playerSnapshot.rankings.length, 10);
  assert.ok(playerSnapshot.self);
  assert.equal(playerSnapshot.self.rank, 12);

  manager.resetRoom(room.code, room.hostToken);
  assert.equal(room.status, 'lobby');
  assert.ok(
    Array.from(room.players.values()).every((player) => player.score === 0),
  );
  assert.equal(room.players.size, 12);
});

test('other players cannot join after a round starts and expired rooms disappear', () => {
  const { manager, advance } = createTestManager({ roomTtlMs: 1_000 });
  const room = manager.createRoom();
  manager.joinPlayer(room.code, '已入场', 'client_ready');
  manager.startRound(room.code, room.hostToken, 10_000, 'cash');

  assert.throws(
    () => manager.joinPlayer(room.code, 'late-user', 'client_later'),
    (error) => error instanceof RoomError && error.code === 'ROUND_IN_PROGRESS',
  );

  advance(1_001);
  assert.deepEqual(manager.cleanupExpired(), [room.code]);
  assert.equal(manager.rooms.size, 0);
});

test('a room nobody joined is released about 30 minutes after its host page went away', () => {
  let code = 1000;
  const { manager, advance } = createTestManager({
    emptyRoomTtlMs: 30 * 60_000,
    randomCode: () => (code += 1),
  });
  const neverOpened = manager.createRoom();
  const hostWatching = manager.createRoom();
  const hostLeft = manager.createRoom();
  const withPlayer = manager.createRoom();
  manager.hostConnected(hostWatching);
  manager.hostConnected(hostLeft);
  manager.hostConnected(withPlayer);
  manager.joinPlayer(withPlayer.code, '已入场', 'client_waiting');

  advance(10 * 60_000);
  manager.hostDisconnected(hostLeft);
  manager.hostDisconnected(withPlayer);

  advance(20 * 60_000 + 1);
  assert.deepEqual(manager.cleanupExpired(), [neverOpened.code]);

  advance(10 * 60_000);
  assert.deepEqual(manager.cleanupExpired(), [hostLeft.code]);
  assert.ok(manager.rooms.has(hostWatching.code), 'an open host page keeps its empty room');
  assert.ok(manager.rooms.has(withPlayer.code), 'rooms with participants keep the 6-hour rule');

  manager.hostConnected(hostWatching);
  manager.hostDisconnected(hostWatching);
  advance(29 * 60_000);
  assert.ok(manager.rooms.has(hostWatching.code), 'one of two host pages closing does not start the clock');
});

test('cash game uses the same 80ms scoring ceiling as the phone game', () => {
  const { manager, advance } = createTestManager();
  const room = manager.createRoom();
  const { player } = manager.joinPlayer(
    room.code,
    'cash-user',
    'client_cash_01',
  );
  manager.startRound(room.code, room.hostToken, 30_000, 'cash');
  advance(3_000 + 12_000);

  manager.recordProgress(room, player.playerId, {
    score: 9_999,
    caught: 9_999,
  });

  assert.equal(player.score, Math.floor(12_000 / 80) + 8);
  assert.equal(manager.maxScoreFor(30_000, 'cash'), 383);
});

test('host can kick a player in lobby and free the nickname', () => {
  const { manager } = createTestManager();
  const room = manager.createRoom();
  const { player } = manager.joinPlayer(room.code, '李阿姨', 'client_kick_1');

  assert.throws(
    () => manager.kickPlayer(room.code, 'wrong-token', player.playerId),
    (error) => error instanceof RoomError && error.code === 'FORBIDDEN',
  );

  const kicked = manager.kickPlayer(room.code, room.hostToken, player.playerId);
  assert.equal(kicked.player.username, '李阿姨');
  assert.equal(room.players.size, 0);

  const rejoined = manager.joinPlayer(room.code, '李阿姨', 'client_kick_2');
  assert.equal(rejoined.player.username, '李阿姨');
  assert.equal(room.players.size, 1);

  manager.startRound(room.code, room.hostToken, 10_000, 'catch');
  assert.throws(
    () => manager.kickPlayer(room.code, room.hostToken, rejoined.player.playerId),
    (error) => error instanceof RoomError && error.code === 'ROUND_IN_PROGRESS',
  );
});

test('player leaving frees nickname in lobby but keeps finished ranking intact', () => {
  const { manager, advance } = createTestManager();
  const room = manager.createRoom();
  const first = manager.joinPlayer(room.code, '王叔叔', 'client_leave_1');

  assert.equal(manager.leavePlayer(room, first.player.playerId), true);
  assert.equal(room.players.size, 0);

  const second = manager.joinPlayer(room.code, '王叔叔', 'client_leave_2');
  manager.setPlayerConnected(room, second.player.playerId, true);
  manager.startRound(room.code, room.hostToken, 10_000, 'mole');
  advance(5_000);
  manager.recordProgress(room, second.player.playerId, { score: 15, caught: 15 });
  manager.finishRound(room);

  assert.equal(manager.leavePlayer(room, second.player.playerId), true);
  assert.equal(room.players.size, 1);
  assert.equal(second.player.connected, false);
  const context = manager.createSnapshotContext(room);
  assert.equal(context.rankByPlayerId.get(second.player.playerId).rank, 1);
  assert.equal(manager.createPlayerSelf(room, second.player.playerId, context).score, 15);
  manager.resetRoom(room.code, room.hostToken);
  assert.equal(room.players.size, 0);
  assert.equal(room.playersByClient.size, 0);
  assert.throws(() => manager.startRound(room.code, room.hostToken), /没有在线参与者/);
  manager.joinPlayer(room.code, '王叔叔', 'client_leave_3');
});

test('only online players enter each round and mid-round reconnects retain their scores', () => {
  const { manager, advance } = createTestManager();
  const room = manager.createRoom();
  const { player } = manager.joinPlayer(room.code, '甲', 'client_first');
  manager.setPlayerConnected(room, player.playerId, false);
  assert.throws(() => manager.startRound(room.code, room.hostToken), /没有在线参与者/);
  assert.equal(room.roundId, 0);
  const second = manager.joinPlayer(room.code, '乙', 'client_second').player;
  manager.selectGame(room.code, room.hostToken, 'mole', 'easy');
  assert.equal(manager.createHostSnapshot(room).difficulty, 'easy');
  assert.throws(() => manager.selectGame(room.code, room.hostToken, 'cash', 'bad'), /模式/);
  manager.startRound(room.code, room.hostToken);
  assert.throws(() => manager.selectGame(room.code, room.hostToken, 'mole', 'standard'), /进行中/);
  advance(4_000);
  manager.joinPlayer(room.code, '甲', 'client_first');
  assert.equal(manager.finishPlayer(room, player.playerId, { score: 9, caught: 9 }), false);
  assert.equal(manager.recordProgress(room, player.playerId, { score: 9, caught: 9 }), false);
  manager.recordProgress(room, second.playerId, { score: 5, caught: 5 });
  manager.setPlayerConnected(room, second.playerId, false);
  const state = manager.createHostSnapshot(room);
  assert.equal(state.playerCount, 2);
  assert.equal(state.connectedPlayerCount, 1);
  assert.equal(state.roundPlayerCount, 1);
  assert.deepEqual(state.rankings.map((entry) => entry.username), ['乙']);
  assert.equal(manager.joinPlayer(room.code, '乙', 'client_second').player.score, 5);
  manager.finishRound(room);
  manager.resetRoom(room.code, room.hostToken);
  manager.startRound(room.code, room.hostToken);
  assert.equal(manager.createHostSnapshot(room).roundPlayerCount, 2);
});

test('finish confirmation is idempotent, counts zero scores and does not invent late submissions', () => {
  const { manager, advance } = createTestManager();
  const room = manager.createRoom();
  const player = manager.joinPlayer(room.code, '小福', 'player_one').player;
  const late = manager.joinPlayer(room.code, '小喜', 'player_two').player;
  const payload = { score: 0, caught: 0 };
  manager.startRound(room.code, room.hostToken, 10_000);
  assert.equal(manager.finishPlayer(room, player.playerId, payload), false);
  advance(13_100);
  assert.equal(manager.finishPlayer(room, player.playerId, {}), false);
  assert.equal(manager.finishPlayer(room, player.playerId, payload), true);
  assert.equal(manager.finishPlayer(room, player.playerId, { score: 9, caught: 9 }), false);
  assert.equal(room.acceptedCount, 1);
  assert.equal(player.score, 0);
  advance(1_600);
  assert.equal(manager.finishPlayer(room, late.playerId, payload), false);
  manager.finishRound(room);
  assert.equal(manager.createPlayerSnapshot(room, late.playerId).self.finishAccepted, false);
  assert.equal(manager.createPlayerSnapshot(room, player.playerId).self.finishAccepted, true);
});

test('suggestions skip occupied names and handle a race without changing manual nickname rules', () => {
  const { manager } = createTestManager();
  const room = manager.createRoom();
  const first = manager.suggestNickname(room);
  manager.joinPlayer(room.code, first, 'client_001');
  assert.notEqual(manager.suggestNickname(room), first);
  assert.throws(() => manager.joinPlayer(room.code, first, 'client_002'), /已经有人/);
  const second = manager.joinPlayer(room.code, first, 'client_002', true).player;
  assert.notEqual(second.username, first);
  assert.notEqual(manager.suggestNickname(room, second.username), second.username);
});

test('all tied players remain eligible for the podium', () => {
  const { manager, advance } = createTestManager();
  const room = manager.createRoom();
  const players = [0, 1, 2, 3].map((index) =>
    manager.joinPlayer(room.code, `选手${index}`, `tie_player_${index}`).player);
  manager.startRound(room.code, room.hostToken);
  advance(5_000);
  [20, 15, 10, 10].forEach((score, index) => {
    manager.finishPlayer(room, players[index].playerId, { score, caught: score });
  });
  manager.finishRound(room);
  assert.deepEqual(manager.createHostSnapshot(room).rankings.map((entry) => entry.rank), [1, 2, 3, 3]);
});
