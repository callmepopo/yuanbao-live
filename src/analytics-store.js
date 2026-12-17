import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const GAME_NAMES = {
  catch: '接元宝',
  cash: '点钞大赛',
  mole: '福鼠出洞',
  slice: '切福果',
  match: '福牌配对',
};

export function formatShanghaiDateTime(timestamp) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(timestamp));
    const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const date = `${map.year}-${map.month}-${map.day}`;
    const hour = map.hour === '24' ? '00' : map.hour;
    const time = `${date} ${hour}:${map.minute}:${map.second}`;
    return { date, time };
  } catch {
    const iso = new Date(timestamp).toISOString();
    return {
      date: iso.slice(0, 10),
      time: `${iso.slice(0, 10)} ${iso.slice(11, 19)}`,
    };
  }
}

export class AnalyticsStore {
  constructor({ filePath, now = () => Date.now() }) {
    this.filePath = filePath;
    this.now = now;
  }

  append(record) {
    if (!this.filePath) {
      return record;
    }

    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.appendFileSync(this.filePath, `${JSON.stringify(record)}\n`, 'utf8');
    } catch (error) {
      console.error('Analytics write failed:', error?.message || error);
    }
    return record;
  }

  recordRoomCreated({ roomCode }) {
    const createdAt = this.now();
    const { date, time } = formatShanghaiDateTime(createdAt);
    return this.append({
      event: 'room_created',
      roomCode: String(roomCode || ''),
      date,
      time,
      createdAt,
    });
  }

  recordRoundStarted({ roomCode, roundId, gameId, playerCount, durationMs }) {
    const createdAt = this.now();
    const { date, time } = formatShanghaiDateTime(createdAt);
    const safeGameId = String(gameId || '');
    return this.append({
      event: 'round_started',
      roomCode: String(roomCode || ''),
      roundId: Number(roundId) || 1,
      gameId: safeGameId,
      gameName: GAME_NAMES[safeGameId] || safeGameId,
      playerCount: Math.max(0, Math.round(Number(playerCount) || 0)),
      durationMs: Math.max(0, Math.round(Number(durationMs) || 0)),
      date,
      time,
      createdAt,
    });
  }
}

export function summarizeAnalyticsFile(filePath) {
  const summary = {
    totalRoomsCreated: 0,
    totalRoundsStarted: 0,
    totalParticipants: 0,
    maxPlayersInRound: 0,
    avgPlayersPerRound: 0,
    byGame: {},
    byDate: {},
    recentRounds: [],
  };

  if (!filePath || !fs.existsSync(filePath)) {
    return summary;
  }

  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  const rounds = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    let record;
    try {
      record = JSON.parse(trimmed);
    } catch {
      continue;
    }

    const day = record.date || formatShanghaiDateTime(record.createdAt || Date.now()).date;
    if (!summary.byDate[day]) {
      summary.byDate[day] = {
        roomsCreated: 0,
        roundsStarted: 0,
        totalParticipants: 0,
      };
    }

    if (record.event === 'room_created') {
      summary.totalRoomsCreated += 1;
      summary.byDate[day].roomsCreated += 1;
      continue;
    }

    if (record.event === 'round_started') {
      const players = Math.max(0, Number(record.playerCount) || 0);
      const gameId = String(record.gameId || 'unknown');
      const gameName = record.gameName || GAME_NAMES[gameId] || gameId;

      summary.totalRoundsStarted += 1;
      summary.totalParticipants += players;
      if (players > summary.maxPlayersInRound) {
        summary.maxPlayersInRound = players;
      }

      summary.byDate[day].roundsStarted += 1;
      summary.byDate[day].totalParticipants += players;

      if (!summary.byGame[gameId]) {
        summary.byGame[gameId] = {
          gameId,
          gameName,
          rounds: 0,
          totalParticipants: 0,
          avgPlayers: 0,
        };
      }
      summary.byGame[gameId].rounds += 1;
      summary.byGame[gameId].totalParticipants += players;

      rounds.push({
        time: record.time || day,
        roomCode: record.roomCode || '----',
        roundId: record.roundId || 1,
        gameName,
        playerCount: players,
        durationSec: Math.round((Number(record.durationMs) || 0) / 1000),
      });
    }
  }

  if (summary.totalRoundsStarted > 0) {
    summary.avgPlayersPerRound = Number(
      (summary.totalParticipants / summary.totalRoundsStarted).toFixed(1),
    );
  }

  for (const stat of Object.values(summary.byGame)) {
    stat.avgPlayers =
      stat.rounds > 0
        ? Number((stat.totalParticipants / stat.rounds).toFixed(1))
        : 0;
  }

  summary.recentRounds = rounds.slice(-20).reverse();
  return summary;
}

export function formatAnalyticsReport(summary) {
  const lines = [
    '=== 现场小游戏使用量统计 ===',
    `累计创建房间：${summary.totalRoomsCreated} 次`,
    `累计正式开局：${summary.totalRoundsStarted} 场`,
    `累计参与人次：${summary.totalParticipants} 人次（场均 ${summary.avgPlayersPerRound} 人，单场最高 ${summary.maxPlayersInRound} 人）`,
  ];

  const games = Object.values(summary.byGame).sort((a, b) => b.rounds - a.rounds);
  if (games.length > 0) {
    lines.push('', '【按游戏统计】');
    for (const game of games) {
      lines.push(
        `- ${game.gameName}：${game.rounds} 场，累计 ${game.totalParticipants} 人次（场均 ${game.avgPlayers} 人）`,
      );
    }
  }

  const dates = Object.keys(summary.byDate).sort().reverse();
  if (dates.length > 0) {
    lines.push('', '【按日期统计】');
    for (const day of dates) {
      const d = summary.byDate[day];
      lines.push(
        `- ${day}：建房 ${d.roomsCreated} 次，开局 ${d.roundsStarted} 场，参与 ${d.totalParticipants} 人次`,
      );
    }
  }

  if (summary.recentRounds.length > 0) {
    lines.push('', '【最近开局明细（最多 20 场）】');
    for (const r of summary.recentRounds) {
      lines.push(
        `- ${r.time} | 房间 ${r.roomCode} 第 ${r.roundId} 轮 | ${r.gameName} | ${r.playerCount} 人 | ${r.durationSec}秒`,
      );
    }
  }

  return lines.join('\n');
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const defaultPath =
    (process.env.ANALYTICS_FILE || '').trim() ||
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/analytics.jsonl');
  const targetPath = process.argv[2] || defaultPath;
  const summary = summarizeAnalyticsFile(targetPath);
  console.log(formatAnalyticsReport(summary));
}
