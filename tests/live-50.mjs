import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const total = 50;
const durationMs = 20_000;

async function waitFor(condition, description, timeout = 5_000) {
  const deadline = Date.now() + timeout;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`等待超时 · ${description}`);
    }
    await sleep(15);
  }
}

test('50 位参与者同场加入、两轮计分、确认、排名与换房', { timeout: 75_000 }, async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'yuanbao-live-'));
  const analytics = path.join(directory, 'counts.jsonl');
  const server = spawn(process.execPath, ['server.js'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: {
      HOST: '127.0.0.1',
      PORT: '0',
      ANALYTICS_FILE: analytics,
      FEEDBACK_FILE: path.join(directory, 'feedback.jsonl'),
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const sockets = [];
  const failures = [];
  context.after(async () => {
    for (const socket of sockets) {
      socket.terminate();
    }
    if (server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
    }
    await rm(directory, { recursive: true, force: true });
  });
  const [output] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5_000) });
  const baseUrl = output.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(baseUrl);

  async function createRoom(replace) {
    const response = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ replace }),
    });
    assert.equal(response.status, 201);
    const { roomCode, hostToken } = await response.json();
    return { roomCode, hostToken };
  }

  async function connect(identification) {
    const socket = new WebSocket(`${baseUrl.replace('http:', 'ws:')}/ws`);
    sockets.push(socket);
    const client = { send: (message) => socket.send(JSON.stringify(message)) };
    socket.on('message', (data) => {
      const message = JSON.parse(data.toString());
      if (message.type === 'joined' || message.type === 'state') {
        client.state = message.data;
      } else if (message.type === 'finish_ack') {
        client.receipt = message;
      } else if (message.type === 'error') {
        failures.push(message.code);
      }
    });
    socket.on('error', (error) => failures.push(error.message));
    socket.on('close', (code) => { client.closeCode = code; });
    await once(socket, 'open');
    client.send(identification);
    return client;
  }

  const original = await createRoom();
  const host = await connect({ type: 'host_join', ...original });
  await waitFor(() => host.state, '主持人连接');
  const entryStart = Date.now();
  const players = await Promise.all(Array.from({ length: total }, (_, index) => connect({
    type: 'player_join',
    roomCode: original.roomCode,
    clientId: `test_client_${index}`,
    username: '开心锦鲤',
    autoNickname: true,
  })));
  await waitFor(() => host.state.connectedPlayerCount === total && players.every(
    (client) => client.state?.connectedPlayerCount === total,
  ), '50 人同步入场');
  const labels = players.map((client) => client.state.self.username);
  assert.equal(new Set(labels).size, total);
  context.diagnostic(`入场及全员同步用时 ${Date.now() - entryStart} 毫秒`);

  for (const roundId of [1, 2]) {
    const difficulty = roundId === 1 ? 'standard' : 'easy';
    host.send({ type: 'host_start', gameId: 'cash', difficulty, durationMs });
    await waitFor(() => host.state.roundId === roundId &&
      players.every((client) => client.state.roundId === roundId), '倒计时');
    assert.equal(host.state.roundPlayerCount, total);
    assert.ok(players.every((client) => client.state.difficulty === difficulty && client.state.self.score === 0));
    await sleep(Math.max(0, host.state.serverNow + host.state.startInMs - Date.now()));
    const endsAt = host.state.serverNow + host.state.endsInMs;
    const scores = players.map((client, index) => roundId === 1 ? index + 1 : Math.min(index + 1, 48));
    let step = 0;
    while (Date.now() < endsAt) {
      await sleep(Math.min(600, Math.max(0, endsAt - Date.now())));
      step += 1;
      players.forEach((client, index) => {
        const score = Math.floor(scores[index] * Math.min(1, step * 600 / durationMs));
        client.send({ type: 'player_progress', roundId, score, caught: score });
      });
    }
    assert.equal(host.state.rankings.length, total);
    assert.ok(host.state.rankings[0].score > 0);
    players.forEach((client, index) => {
      const score = scores[index];
      client.send({ type: 'player_finish', roundId, score, caught: score });
    });
    await waitFor(() => host.state.status === 'finished' && players.every(
      (client) => client.state.status === 'finished' && client.receipt?.roundId === roundId,
    ), '全员确认与出榜');
    assert.equal(host.state.rankings.length, total);
    const rows = new Map(host.state.rankings.map((entry) => [entry.username, entry]));
    players.forEach((client, index) => {
      const row = rows.get(labels[index]);
      const expectedRank = 1 + scores.filter((score) => score > scores[index]).length;
      assert.equal(client.receipt.accepted, true);
      assert.equal(client.receipt.score, scores[index]);
      assert.equal(row.score, scores[index]);
      assert.equal(row.rank, expectedRank);
      assert.equal(client.state.self.score, row.score);
      assert.equal(client.state.self.rank, row.rank);
    });
    context.diagnostic(`第 ${roundId} 轮，50/50 份确认，手机与大屏均相符，距结束 ${Date.now() - endsAt} 毫秒`);
    host.send({ type: 'host_reset' });
    await waitFor(() => host.state.status === 'lobby' &&
      players.every((client) => client.state.status === 'lobby' && client.state.self.score === 0), '保留参与者再开');
  }

  const replacement = await createRoom(original);
  assert.notEqual(replacement.roomCode, original.roomCode);
  const nextHost = await connect({ type: 'host_join', ...replacement });
  await waitFor(() => nextHost.state && host.closeCode === 4003 &&
    players.every((client) => client.closeCode === 4003), '换房通知');
  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.activeRooms, 1);
  const events = (await readFile(analytics, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(events.filter((event) => event.event === 'round_started')
    .map((event) => event.playerCount), [total, total]);
  assert.deepEqual(failures, []);
});
