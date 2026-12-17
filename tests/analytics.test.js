import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  AnalyticsStore,
  GAME_NAMES,
  formatAnalyticsReport,
  summarizeAnalyticsFile,
} from '../src/analytics-store.js';
import { GAME_IDS } from '../src/room-manager.js';

test('GAME_NAMES maps all five game IDs to Chinese display names', () => {
  for (const id of GAME_IDS) {
    assert.ok(GAME_NAMES[id] && GAME_NAMES[id].length >= 2, `missing Chinese name for ${id}`);
  }
});

test('AnalyticsStore records anonymous room/round events and summarizes usage accurately', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuanbao-analytics-'));
  const filePath = path.join(tempDir, 'analytics.jsonl');

  try {
    let clock = Date.parse('2026-12-17T07:30:00Z'); // 15:30:00 CST
    const store = new AnalyticsStore({ filePath, now: () => clock });

    store.recordRoomCreated({ roomCode: '4826' });
    clock += 60_000;
    store.recordRoundStarted({
      roomCode: '4826',
      roundId: 1,
      gameId: 'cash',
      playerCount: 28,
      durationMs: 30_000,
    });
    clock += 90_000;
    store.recordRoundStarted({
      roomCode: '4826',
      roundId: 2,
      gameId: 'slice',
      playerCount: 32,
      durationMs: 45_000,
    });
    clock += 120_000;
    store.recordRoomCreated({ roomCode: '5190' });

    const summary = summarizeAnalyticsFile(filePath);
    assert.equal(summary.totalRoomsCreated, 2);
    assert.equal(summary.totalRoundsStarted, 2);
    assert.equal(summary.totalParticipants, 60);
    assert.equal(summary.maxPlayersInRound, 32);
    assert.equal(summary.avgPlayersPerRound, 30);
    assert.equal(summary.byGame.cash.gameName, '点钞大赛');
    assert.equal(summary.byGame.cash.rounds, 1);
    assert.equal(summary.byGame.slice.gameName, '切福果');
    assert.equal(summary.byGame.slice.totalParticipants, 32);
    assert.equal(summary.byDate['2026-12-17'].roomsCreated, 2);
    assert.equal(summary.byDate['2026-12-17'].roundsStarted, 2);
    assert.equal(summary.recentRounds.length, 2);
    assert.equal(summary.recentRounds[0].gameName, '切福果');

    const report = formatAnalyticsReport(summary);
    assert.match(report, /累计创建房间：2 次/);
    assert.match(report, /累计正式开局：2 场/);
    assert.match(report, /切福果：1 场/);
    assert.match(report, /点钞大赛：1 场/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
