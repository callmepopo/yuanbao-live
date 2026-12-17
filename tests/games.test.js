import assert from 'node:assert/strict';
import test from 'node:test';
import { createCatchGame } from '../public/assets/game-catch.js';
import { GAME_CATALOG, gameInstruction, seedFrom } from '../public/assets/game-core.js';
import { GAME_FACTORIES } from '../public/assets/games.js';
import { createMatchGame } from '../public/assets/game-match.js';
import { createMoleGame } from '../public/assets/game-mole.js';
import { createSliceGame } from '../public/assets/game-slice.js';
import {
  BGM_TRACKS,
  getAudioState,
  isBgmActive,
  setBgmUrgent,
  startGameBgm,
  stopGameBgm,
} from '../public/assets/sound.js';
import { RoomManager } from '../src/room-manager.js';

function cardCenters(width, height) {
  const columns = 4;
  const rows = 3;
  const paddingX = 15;
  const availableWidth = Math.min(width - paddingX * 2, 560);
  const gap = Math.max(7, Math.min(12, availableWidth * 0.024));
  const cardWidth = (availableWidth - gap * (columns - 1)) / columns;
  const maxCardHeight = (height - 195) / rows - gap;
  const cardHeight = Math.max(112, Math.min(cardWidth * 1.36, maxCardHeight));
  const boardWidth = cardWidth * columns + gap * (columns - 1);
  const boardHeight = cardHeight * rows + gap * (rows - 1);
  const startX = (width - boardWidth) / 2;
  const startY = Math.max(88, (height - boardHeight) / 2 + 20);
  const centers = [];

  for (let index = 0; index < 12; index += 1) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    centers.push({
      x: startX + column * (cardWidth + gap) + cardWidth / 2,
      y: startY + row * (cardHeight + gap) + cardHeight / 2,
    });
  }
  return centers;
}

test('match game deals a fresh deck after clearing 6 pairs so scores keep growing', () => {
  const width = 400;
  const height = 760;
  const game = createMatchGame({ width, height, seed: 12345 });
  const centers = cardCenters(width, height);
  let elapsed = 0;
  let totalScore = 0;

  function solveCurrentDeck() {
    const matched = new Set();
    for (let first = 0; first < 12; first += 1) {
      if (matched.has(first)) {
        continue;
      }
      for (let second = first + 1; second < 12; second += 1) {
        if (matched.has(second)) {
          continue;
        }
        elapsed += 0.7;
        game.update({ dt: 0.016, elapsed });
        game.pointerDown(centers[first].x, centers[first].y);
        assert.equal(game.consumeSound(), 'flip');
        const gained = game.pointerDown(centers[second].x, centers[second].y);
        if (gained > 0) {
          totalScore += gained;
          matched.add(first);
          matched.add(second);
          break;
        }
        assert.equal(game.consumeSound(), 'miss');
      }
    }
  }

  solveCurrentDeck();
  assert.equal(totalScore, 60);
  assert.equal(game.isComplete(), false);
  assert.match(game.consumeNotice() || '', /配齐第 1 副/);

  elapsed += 0.5;
  game.update({ dt: 0.016, elapsed });
  solveCurrentDeck();
  assert.equal(totalScore, 120);
});

test('mole game aligns hit detection with risen mole and survives resize', () => {
  const game = createMoleGame({ width: 390, height: 740, seed: 2026 });
  game.update({ dt: 0.016, elapsed: 0.5 });
  game.update({ dt: 0.016, elapsed: 0.7 });

  let hits = 0;
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const availableWidth = Math.min(390 - 24, 540);
      const cellWidth = availableWidth / 3;
      const availableHeight = Math.min(740 - 190, availableWidth * 1.12);
      const cellHeight = Math.max(116, availableHeight / 3);
      const startX = (390 - availableWidth) / 2;
      const startY = Math.max(88, (740 - cellHeight * 3) / 2 + 12);
      const x = startX + cellWidth * (col + 0.5);
      const y = startY + cellHeight * (row + 0.52) - 15 - 18;
      hits += game.pointerDown(x, y);
    }
  }

  assert.ok(hits >= 1, 'clicking the risen mole head should register a hit');
  game.resize(430, 820);
  game.update({ dt: 0.016, elapsed: 1.2 });
});

test('slice game awards points on direct tap as well as swipe', () => {
  const game = createSliceGame({ width: 390, height: 740, seed: 777 });
  for (let step = 1; step <= 40; step += 1) {
    game.update({ dt: 0.05, elapsed: step * 0.05 });
  }

  let tapScore = 0;
  for (let y = 40; y < 320; y += 22) {
    for (let x = 24; x < 370; x += 22) {
      tapScore += game.pointerDown(x, y);
      game.pointerUp();
    }
  }

  assert.ok(tapScore > 0, 'tapping directly on falling fruits should score');
});

test('catch game drops items briskly, scores reliably, and stays under server score cap', () => {
  const width = 390;
  const height = 844;
  const game = createCatchGame({ width, height, seed: 2026 });
  const manager = new RoomManager();
  let earlyScore = 0;
  let totalScore = 0;
  const dt = 0.04;

  for (let step = 1; step <= 750; step += 1) {
    const elapsed = step * dt;
    const sweepX = ((Math.sin(elapsed * 4.5) + 1) / 2) * (width - 60) + 30;
    game.pointerMove(sweepX, height - 160);
    const gained = game.update({ dt, elapsed, direction: 0 });
    totalScore += gained;
    if (elapsed <= 2.4) {
      earlyScore += gained;
    }
  }

  assert.ok(
    earlyScore > 0,
    'fast falling coins/ingots should reach the basket within the first 2.4 seconds',
  );
  assert.ok(totalScore >= 20, 'active basket movement should score briskly over 30s');
  assert.ok(
    totalScore <= manager.maxScoreFor(30_000, 'catch'),
    'catch score must stay well within server cap so phone and screen scores always match',
  );

  game.resize(430, 880);
  game.update({ dt: 0.016, elapsed: 30.1, direction: 1 });
});

test('all five games have distinct festive BGM tracks and safe lifecycle controls', () => {
  const seenMelodies = new Set();
  for (const game of GAME_CATALOG) {
    const track = BGM_TRACKS[game.id];
    assert.ok(track, `missing BGM track for ${game.id}`);
    assert.ok(track.title && track.title.length >= 2);
    assert.ok(track.bpm >= 120 && track.bpm <= 165, `unexpected BPM for ${game.id}`);
    assert.equal(track.melody.length, 32);
    assert.equal(track.bass.length, 32);
    assert.ok(track.melody.filter(Boolean).length >= 20);
    seenMelodies.add(track.melody.join(','));
  }
  assert.equal(seenMelodies.size, GAME_CATALOG.length, 'each game should have a distinct melody');

  startGameBgm('catch', { intensity: 'host' });
  assert.equal(isBgmActive(), true);
  assert.equal(getAudioState().bgmGameId, 'catch');
  setBgmUrgent(true);
  stopGameBgm();
  assert.equal(isBgmActive(), false);
  assert.equal(getAudioState().bgmGameId, null);
});

test('both difficulty levels can demonstrate every game and score within ten seconds', () => {
  for (const catalog of GAME_CATALOG) {
    assert.notEqual(gameInstruction(catalog, 'easy'), gameInstruction(catalog, 'standard'));
    for (const easy of [false, true]) {
      const game = GAME_FACTORIES[catalog.id]({
        width: 390,
        height: 680,
        seed: seedFrom(catalog.id, 'demo'),
        easy,
        demo: true,
      });
      let totalScore = 0;
      for (let step = 1; step <= 500; step += 1) {
        totalScore += game.update({ dt: 0.02, elapsed: step * 0.02, direction: 0 }) || 0;
        if (step % 35 !== 0) {
          continue;
        }
        const point = game.demoTarget();
        if (point) {
          totalScore += game.pointerDown(point.x, point.y) || 0;
          game.pointerUp();
        }
      }
      assert.ok(totalScore > 0, `demo ${catalog.id}, easy=${easy}`);
    }
  }
});

test('easy cash responds to shorter swipes but keeps the 80 ms scoring limit', () => {
  for (const easy of [false, true]) {
    const game = GAME_FACTORIES.cash({ width: 390, height: 680, seed: 5, easy });
    game.pointerDown(120, 200);
    assert.equal(game.update({ dt: 0.01, elapsed: 0.1 }), 1);
    game.pointerMove(125, 200);
    assert.equal(game.update({ dt: 0.01, elapsed: 0.14 }), 0);
    assert.equal(game.update({ dt: 0.01, elapsed: 0.2 }), easy ? 1 : 0);
  }
});
