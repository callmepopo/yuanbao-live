import {
  GAME_BY_ID,
  GAME_CATALOG,
  difficultyName,
  fitCanvas,
  gameInstruction,
  seedFrom,
} from './game-core.js';
import { GAME_FACTORIES } from './games.js';
import {
  isSoundEnabled,
  playCardFlip,
  playCountdownBeep,
  playDeckClear,
  playGameScore,
  playMatchMiss,
  playRoundEnd,
  playUrgentTick,
  setBgmUrgent,
  startGameBgm,
  stopGameBgm,
  toggleSound,
  unlockSound,
} from './sound.js';

const PLAYER_STORAGE_KEY = 'yuanbao_player_identity';
const CLIENT_STORAGE_KEY = 'yuanbao_client_id';
// The phone keeps a random id plus the last room and nickname, so a participant
// who closes the page and rescans the same QR code returns as the same player.
// After this long the room is no longer rejoined automatically; only the
// nickname is offered again.
const PLAYER_IDENTITY_TTL_MS = 6 * 60 * 60 * 1000;

const elements = {
  connectionBanner: document.querySelector('#connectionBanner'),
  normalLayer: document.querySelector('#normalLayer'),
  phoneRoomTag: document.querySelector('#phoneRoomTag'),
  soundButton: document.querySelector('#soundButton'),
  joinView: document.querySelector('#joinView'),
  practicePicker: document.querySelector('#practicePicker'),
  practiceGames: document.querySelector('#practiceGames'),
  practiceButton: document.querySelector('#practiceButton'),
  practiceNote: document.querySelector('#practiceNote'),
  stopPracticeButton: document.querySelector('#stopPracticeButton'),
  lobbyView: document.querySelector('#lobbyView'),
  submittingView: document.querySelector('#submittingView'),
  resultView: document.querySelector('#resultView'),
  joinError: document.querySelector('#joinError'),
  joinForm: document.querySelector('#joinForm'),
  roomCode: document.querySelector('#roomCode'),
  username: document.querySelector('#username'),
  randomNameButton: document.querySelector('#randomNameButton'),
  joinButton: document.querySelector('#joinButton'),
  playerAvatar: document.querySelector('#playerAvatar'),
  lobbyUsername: document.querySelector('#lobbyUsername'),
  lobbyStatus: document.querySelector('#lobbyStatus'),
  lobbyDifficulty: document.querySelector('#lobbyDifficulty'),
  lobbyRoomCode: document.querySelector('#lobbyRoomCode'),
  lobbyPlayerCount: document.querySelector('#lobbyPlayerCount'),
  lobbyGameName: document.querySelector('#lobbyGameName'),
  lobbyGameInstruction: document.querySelector('#lobbyGameInstruction'),
  lobbyLeaveButton: document.querySelector('#lobbyLeaveButton'),
  submittedEmoji: document.querySelector('#submittedEmoji'),
  submittedTitle: document.querySelector('#submittedTitle'),
  submittedMessage: document.querySelector('#submittedMessage'),
  submittedScore: document.querySelector('#submittedScore'),
  resultUsername: document.querySelector('#resultUsername'),
  resultRoundMeta: document.querySelector('#resultRoundMeta'),
  resultRank: document.querySelector('#resultRank'),
  resultScore: document.querySelector('#resultScore'),
  resultSyncNotice: document.querySelector('#resultSyncNotice'),
  miniBoard: document.querySelector('#miniBoard'),
  resultLeaveButton: document.querySelector('#resultLeaveButton'),
  gameView: document.querySelector('#gameView'),
  canvas: document.querySelector('#gameCanvas'),
  hudScore: document.querySelector('#hudScore'),
  hudScoreLabel: document.querySelector('#hudScoreLabel'),
  hudTime: document.querySelector('#hudTime'),
  gameCountdown: document.querySelector('#gameCountdown'),
  gameAnnounce: document.querySelector('#gameAnnounce'),
  gameHint: document.querySelector('#gameHint'),
  directionControls: document.querySelector('#directionControls'),
  moveLeft: document.querySelector('#moveLeft'),
  moveRight: document.querySelector('#moveRight'),
};

let socket = null;
let socketVersion = 0;
let reconnectTimer = null;
let desiredJoin = null;
let hasJoined = false;
let currentState = null;
let activeGame = null;
let animationFrame = null;
let finishRetryTimer = null;
let suggestedName = '';
let activePointerId = null;
let directionValue = 0;
let announceTimer = null;
let wakeLockSentinel = null;
let playedFinishRoundKey = '';

function getClientId() {
  let clientId = localStorage.getItem(CLIENT_STORAGE_KEY);

  if (!clientId) {
    clientId =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `client_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;
    localStorage.setItem(CLIENT_STORAGE_KEY, clientId);
  }

  return clientId;
}

function savePlayerIdentity(identity) {
  if (!identity) {
    localStorage.removeItem(PLAYER_STORAGE_KEY);
    return;
  }

  localStorage.setItem(
    PLAYER_STORAGE_KEY,
    JSON.stringify({
      roomCode: identity.roomCode,
      username: identity.username,
      savedAt: Date.now(),
    }),
  );
}

function readStoredPlayer() {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(PLAYER_STORAGE_KEY) || 'null',
    );

    if (
      parsed &&
      /^\d{4}$/.test(parsed.roomCode || '') &&
      typeof parsed.username === 'string' &&
      parsed.username.trim()
    ) {
      const savedAt = Number(parsed.savedAt) || 0;
      return {
        roomCode: parsed.roomCode,
        username: parsed.username,
        expired: Date.now() - savedAt > PLAYER_IDENTITY_TTL_MS,
      };
    }
  } catch {
    // Broken storage should not block a new join.
  }

  return null;
}

function syncSoundButton() {
  const enabled = isSoundEnabled();
  elements.soundButton.textContent = enabled ? '音效开' : '已静音';
  elements.soundButton.setAttribute('aria-pressed', String(enabled));
}

async function acquireWakeLock() {
  if (
    !navigator.wakeLock ||
    typeof navigator.wakeLock.request !== 'function' ||
    document.visibilityState !== 'visible' ||
    wakeLockSentinel
  ) {
    return;
  }

  try {
    const sentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel = sentinel;
    sentinel.addEventListener('release', () => {
      if (wakeLockSentinel === sentinel) {
        wakeLockSentinel = null;
      }
    });
  } catch {
    // Wake Lock is optional and silently degrades on unsupported browsers.
  }
}

async function releaseWakeLock() {
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  if (!sentinel) {
    return;
  }

  try {
    await sentinel.release();
  } catch {
    // Ignore release errors when browser already dropped the lock.
  }
}

function formatFinishClock(timestamp) {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleTimeString();
  }
}

function setBanner(message, isError = false) {
  if (!message) {
    elements.connectionBanner.classList.add('hidden');
    return;
  }

  elements.connectionBanner.textContent = message;
  elements.connectionBanner.style.background = isError
    ? '#8b2617'
    : '#176a56';
  elements.connectionBanner.classList.remove('hidden');
}

function showJoinError(message) {
  elements.joinError.textContent = message;
  elements.joinError.classList.remove('hidden');
}

function clearJoinError() {
  elements.joinError.textContent = '';
  elements.joinError.classList.add('hidden');
}

function showNormalView(viewId) {
  elements.gameView.classList.add('hidden');
  elements.normalLayer.classList.remove('hidden');
  for (const candidate of [
    'joinView',
    'practicePicker',
    'lobbyView',
    'submittingView',
    'resultView',
  ]) {
    elements[candidate].classList.toggle('hidden', candidate !== viewId);
  }
}

function showGameLayer() {
  elements.normalLayer.classList.add('hidden');
  elements.gameView.classList.remove('hidden');
}

function setHud(score, timeSeconds) {
  elements.hudScore.textContent = String(score);
  elements.hudTime.textContent = String(Math.max(0, timeSeconds));
}

function pulseScore() {
  if (typeof elements.hudScore.animate === 'function') {
    elements.hudScore.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.28)' },
        { transform: 'scale(1)' },
      ],
      { duration: 180, easing: 'ease-out' },
    );
  }
}

function announce(message, duration = 850) {
  clearTimeout(announceTimer);
  elements.gameAnnounce.textContent = message;
  elements.gameAnnounce.classList.add('show');
  announceTimer = setTimeout(() => {
    elements.gameAnnounce.classList.remove('show');
  }, duration);
}

function totalScoreFor(game) {
  return game.baseScore + game.localScore;
}

function sendSocket(message) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
    return true;
  }

  return false;
}

function sendFinishMessage(game) {
  if (activeGame !== game || game.practice || game.confirmed) {
    return;
  }
  clearTimeout(finishRetryTimer);
  const totalScore = totalScoreFor(game);
  if (performance.now() >= game.endLocal + game.finishGraceMs) {
    elements.submittedTitle.textContent = '尚未收到确认';
    elements.submittedMessage.textContent = '等待恢复连接，将以最后同步的分数结算。';
    return;
  }
  const sent = sendSocket({
    type: 'player_finish',
    roundId: game.roundId,
    score: totalScore,
    caught: game.baseCaught + game.localCaught,
  });
  elements.submittedTitle.textContent = sent ? '正在确认成绩' : '网络中断，正在重试';
  elements.submittedMessage.textContent = '请勿关闭页面，最终分数以服务器确认为准。';
  finishRetryTimer = setTimeout(() => sendFinishMessage(game), 400);
}

function confirmFinish(roundId, score) {
  const game = activeGame;
  if (!game?.finished || game.practice || game.roundId !== roundId || game.confirmed) {
    return;
  }
  clearTimeout(finishRetryTimer);
  game.confirmed = true;
  elements.submittedEmoji.textContent = '🎉';
  elements.submittedTitle.textContent = '成绩已提交';
  elements.submittedScore.textContent = `${score} 分`;
  elements.submittedMessage.textContent = '成绩已确认，马上公布排名。';
}

function cleanupActiveGame() {
  cancelAnimationFrame(animationFrame);
  clearTimeout(finishRetryTimer);
  stopGameBgm();
  activeGame = null;
  activePointerId = null;
  directionValue = 0;
  elements.gameView.classList.add('hidden');
  elements.directionControls.classList.add('hidden');
  elements.stopPracticeButton.classList.add('hidden');
  elements.gameCountdown.classList.add('hidden');
  elements.gameAnnounce.classList.remove('show');
  clearTimeout(announceTimer);
}

function eventCoordinates(event) {
  const rectangle = elements.canvas.getBoundingClientRect();
  return {
    x: event.clientX - rectangle.left,
    y: event.clientY - rectangle.top,
  };
}

function triggerScoreFeedback(game, gained) {
  const now = performance.now();
  if (now - game.lastComboAt <= 2200) {
    game.combo += 1;
  } else {
    game.combo = 1;
  }
  game.lastComboAt = now;
  pulseScore();
  playGameScore(game.gameId, gained, game.combo, totalScoreFor(game));
}

function flushGameAuxSound(game) {
  const cue = game.game.consumeSound?.();
  if (cue === 'flip') {
    playCardFlip();
  } else if (cue === 'miss') {
    game.combo = 0;
    playMatchMiss();
  }
}

function addGainedScore(gained) {
  const game = activeGame;
  if (!game || game.finished) {
    return;
  }

  flushGameAuxSound(game);

  if (!Number.isFinite(gained) || gained <= 0) {
    return;
  }

  game.localScore += gained;
  game.localCaught += 1;
  setHud(totalScoreFor(game), elements.hudTime.textContent);
  triggerScoreFeedback(game, gained);

  const notice = game.game.consumeNotice?.();
  if (notice) {
    announce(notice, 950);
    playDeckClear();
  }

  if (game.game.isComplete?.()) {
    finishActiveGame();
  }
}

function handlePointerDown(event) {
  unlockSound();
  const game = activeGame;
  if (
    !game ||
    game.finished ||
    activePointerId !== null ||
    performance.now() < game.startLocal ||
    performance.now() >= game.endLocal
  ) {
    return;
  }

  event.preventDefault();
  activePointerId = event.pointerId;
  elements.canvas.setPointerCapture?.(event.pointerId);
  const point = eventCoordinates(event);
  addGainedScore(game.game.pointerDown(point.x, point.y, event));
}

function handlePointerMove(event) {
  const game = activeGame;
  if (
    !game ||
    game.finished ||
    event.pointerId !== activePointerId ||
    performance.now() < game.startLocal ||
    performance.now() >= game.endLocal
  ) {
    return;
  }

  event.preventDefault();
  const point = eventCoordinates(event);
  addGainedScore(game.game.pointerMove(point.x, point.y, event));
}

function handlePointerEnd(event) {
  if (event.pointerId !== activePointerId) {
    return;
  }

  activePointerId = null;
  activeGame?.game.pointerUp(event);
}

function frame(now) {
  const game = activeGame;
  if (!game || game.finished) {
    return;
  }

  if (!game.practice && now < game.startLocal) {
    game.game.render(game.context, {
      now,
      countdown: true,
      elapsed: 0,
      width: game.width,
      height: game.height,
    });
    const countdownSecond = Math.max(1, Math.ceil((game.startLocal - now) / 1000));
    if (game.lastCountdownSecond !== countdownSecond) {
      game.lastCountdownSecond = countdownSecond;
      playCountdownBeep(false, countdownSecond);
    }
    elements.gameCountdown.classList.remove('hidden');
    elements.gameCountdown.textContent = String(countdownSecond);
    animationFrame = requestAnimationFrame(frame);
    return;
  }

  if (!game.started) {
    game.started = true;
    game.lastFrameAt = now;
    elements.gameCountdown.classList.add('hidden');
    announce(game.practice ? '试玩开始 · 不计入排名' : '开始！', 650);
    playCountdownBeep(true);
    startGameBgm(game.gameId, { intensity: 'player' });
  }

  const elapsedMs = now - game.startLocal;
  if (elapsedMs >= game.durationMs) {
    finishActiveGame();
    return;
  }

  const deltaSeconds = Math.min(
    0.055,
    Math.max(0.001, (now - game.lastFrameAt) / 1000),
  );
  game.lastFrameAt = now;
  const elapsedSeconds = elapsedMs / 1000;
  const gained = game.game.update({
    dt: deltaSeconds,
    elapsed: elapsedSeconds,
    elapsedMs,
    direction: directionValue,
  });

  if (gained > 0) {
    game.localScore += gained;
    game.localCaught += 1;
    triggerScoreFeedback(game, gained);
  }

  game.game.render(game.context, {
    now,
    elapsed: elapsedSeconds,
    width: game.width,
    height: game.height,
  });
  const remainingSeconds = Math.ceil((game.durationMs - elapsedMs) / 1000);
  setBgmUrgent(remainingSeconds >= 1 && remainingSeconds <= 5);
  if (
    remainingSeconds >= 1 &&
    remainingSeconds <= 5 &&
    game.lastUrgentSecond !== remainingSeconds
  ) {
    game.lastUrgentSecond = remainingSeconds;
    playUrgentTick(remainingSeconds);
  }
  setHud(totalScoreFor(game), remainingSeconds);

  const totalScore = totalScoreFor(game);
  const totalCaught = game.baseCaught + game.localCaught;
  if (
    !game.practice && now - game.lastProgressAt >= 600 &&
    (totalScore !== game.lastSentScore || totalCaught !== game.lastSentCaught)
  ) {
    const sent = sendSocket({
      type: 'player_progress',
      roundId: game.roundId,
      score: totalScore,
      caught: totalCaught,
    });
    game.lastProgressAt = now;
    if (sent) {
      game.lastSentScore = totalScore;
      game.lastSentCaught = totalCaught;
    }
  }

  if (game.game.isComplete?.()) {
    finishActiveGame();
    return;
  }

  animationFrame = requestAnimationFrame(frame);
}

function startGame(state, practice = false) {
  cleanupActiveGame();
  const catalog = GAME_BY_ID[state.gameId] || GAME_BY_ID.catch;
  const factory = GAME_FACTORIES[catalog.id] || GAME_FACTORIES.catch;
  showGameLayer();
  const easy = state.difficulty === 'easy';
  elements.gameHint.textContent = easy ? catalog.easyInstruction : catalog.playerHint;
  elements.stopPracticeButton.classList.toggle('hidden', !practice);
  elements.hudScoreLabel.textContent = practice ? '试玩得分' : '当前得分';
  elements.directionControls.classList.add('hidden');
  elements.gameCountdown.classList.toggle('hidden', practice);
  elements.gameCountdown.textContent = '3';
  const fitted = fitCanvas(elements.canvas);
  const initialElapsedMs = Math.max(0, -state.startInMs);
  const gameInstance = factory({
    width: fitted.width,
    height: fitted.height,
    seed: seedFrom(catalog.id, practice ? `practice-${performance.now()}` : state.roundId),
    easy,
    initialElapsedMs,
  });

  if (gameInstance.supportsDirection) {
    elements.directionControls.classList.remove('hidden');
  }

  const now = performance.now();
  const game = {
    practice,
    difficulty: state.difficulty,
    roundId: state.roundId,
    gameId: catalog.id,
    game: gameInstance,
    context: fitted.context,
    width: fitted.width,
    height: fitted.height,
    startLocal: now + state.startInMs,
    endLocal: now + state.startInMs + state.durationMs,
    durationMs: state.durationMs,
    finishGraceMs: state.finishGraceMs,
    baseScore: state.self?.score || 0,
    baseCaught: state.self?.caught || 0,
    localScore: 0,
    localCaught: 0,
    lastFrameAt: now,
    lastProgressAt: 0,
    lastSentScore: state.self?.score || 0,
    lastSentCaught: state.self?.caught || 0,
    started: false,
    finished: false,
    confirmed: false,
    lastCountdownSecond: null,
    lastUrgentSecond: null,
    combo: 0,
    lastComboAt: 0,
  };
  activeGame = game;
  acquireWakeLock();
  setHud(totalScoreFor(game), Math.ceil(state.durationMs / 1000));
  animationFrame = requestAnimationFrame(frame);
}

function startPractice(gameId, difficulty) {
  unlockSound();
  startGame({ gameId, difficulty, startInMs: 0, durationMs: 10_000 }, true);
}

function stopPractice() {
  if (!activeGame?.practice) {
    return;
  }
  cleanupActiveGame();
  if (currentState) {
    renderLobby(currentState);
  } else {
    showNormalView('practicePicker');
    releaseWakeLock();
  }
}

function finishActiveGame() {
  const game = activeGame;
  if (!game || game.finished) {
    return;
  }

  if (game.practice) {
    stopPractice();
    return;
  }
  game.finished = true;
  stopGameBgm();
  elements.submittedEmoji.textContent = '⏳';
  elements.submittedScore.textContent = `本机 ${totalScoreFor(game)} 分`;
  showNormalView('submittingView');
  sendFinishMessage(game);
}

function renderLobby(state) {
  const catalog = GAME_BY_ID[state.gameId] || GAME_BY_ID.catch;
  const username = state.self?.username || desiredJoin?.username || '参与者';
  elements.playerAvatar.textContent = Array.from(username)[0] || '福';
  elements.lobbyUsername.textContent = username;
  elements.lobbyRoomCode.textContent = state.roomCode;
  const waiting = state.status === 'lobby';
  elements.lobbyStatus.textContent = waiting ? '已进入房间，等待主持人开始' : '本轮开局时您已离线，请等待下一轮';
  elements.practiceButton.classList.toggle('hidden', !waiting);
  elements.practiceNote.classList.toggle('hidden', !waiting);
  elements.lobbyPlayerCount.textContent = `${state.connectedPlayerCount} 人`;
  elements.lobbyGameName.textContent = catalog.name;
  elements.lobbyDifficulty.textContent = `${difficultyName(state.difficulty)}模式`;
  elements.lobbyGameInstruction.textContent = gameInstruction(catalog, state.difficulty);
  elements.phoneRoomTag.textContent = `房间 ${state.roomCode}`;
  elements.phoneRoomTag.classList.remove('hidden');
  showNormalView('lobbyView');
}

function renderResult(state) {
  const self = state.self;
  if (!self) {
    return;
  }

  const catalog = GAME_BY_ID[state.gameId] || GAME_BY_ID.catch;
  const finishedAt = state.finishedAt || state.serverNow || Date.now();
  const roundKey = `${state.roomCode}-${state.roundId}-${finishedAt}`;
  if (playedFinishRoundKey !== roundKey) {
    playedFinishRoundKey = roundKey;
    playRoundEnd();
  }
  elements.resultUsername.textContent = self.username;
  elements.resultRoundMeta.textContent = `${catalog.name} · ${difficultyName(state.difficulty)}模式 · 第 ${state.roundId} 轮 · 房间 ${state.roomCode} · ${formatFinishClock(finishedAt)} 完成`;
  elements.resultRank.textContent = String(self.rank);
  elements.resultScore.textContent = `${self.score} 分 · 第 ${self.rank} 名，共 ${state.roundPlayerCount} 人`;
  elements.resultSyncNotice.classList.toggle('hidden', self.finishAccepted);
  elements.resultSyncNotice.textContent = state.finishedAt < state.serverNow + state.endsInMs
    ? '主持人提前结束，本轮按已同步的分数结算。'
    : '结束时未收到最终提交，本轮按最后同步的分数结算。';
  elements.miniBoard.replaceChildren();

  for (const entry of state.rankings.slice(0, 6)) {
    const row = document.createElement('div');
    row.className = 'mini-board-row';
    if (entry.username === self.username && entry.rank === self.rank) {
      row.classList.add('self');
    }
    const rank = document.createElement('strong');
    rank.textContent = `第${entry.rank}`;
    const name = document.createElement('span');
    name.textContent = entry.username;
    const score = document.createElement('strong');
    score.textContent = `${entry.score} 分`;
    row.append(rank, name, score);
    elements.miniBoard.append(row);
  }

  elements.phoneRoomTag.textContent = `房间 ${state.roomCode}`;
  elements.phoneRoomTag.classList.remove('hidden');
  showNormalView('resultView');
}

function handleState(state) {
  if (!state) {
    return;
  }

  currentState = state;

  if (state.status === 'lobby' || !state.self?.inRound) {
    if (activeGame?.practice && state.status === 'lobby' &&
        activeGame.gameId === state.gameId && activeGame.difficulty === state.difficulty) {
      return;
    }
    cleanupActiveGame();
    renderLobby(state);
    return;
  }

  if (state.status === 'countdown' || state.status === 'playing') {
    if (!activeGame || activeGame.practice || activeGame.roundId !== state.roundId) {
      startGame(state);
    }
    if (state.self.finishAccepted) {
      activeGame.finished = true;
      stopGameBgm();
      showNormalView('submittingView');
      confirmFinish(state.roundId, state.self.score);
    }
    return;
  }

  if (state.status === 'finished') {
    cleanupActiveGame();
    renderResult(state);
  }
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    if (desiredJoin && hasJoined) {
      openSocket();
    }
  }, activeGame && !activeGame.practice ? 400 : 1400);
}

function returnToJoin(message, { keepStoredIdentity = false } = {}) {
  desiredJoin = null;
  hasJoined = false;
  currentState = null;
  if (!keepStoredIdentity) {
    savePlayerIdentity(null);
  }
  cleanupActiveGame();
  releaseWakeLock();
  elements.phoneRoomTag.classList.add('hidden');
  setBanner('');
  showNormalView('joinView');
  showJoinError(message);
}

function openSocket() {
  clearTimeout(reconnectTimer);
  if (!desiredJoin) {
    return;
  }

  const version = ++socketVersion;
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const nextSocket = new WebSocket(`${protocol}//${location.host}/ws`);
  socket = nextSocket;

  nextSocket.addEventListener('open', () => {
    if (version !== socketVersion || socket !== nextSocket) {
      return;
    }

    setBanner('');
    nextSocket.send(
      JSON.stringify({
        type: 'player_join',
        roomCode: desiredJoin.roomCode,
        username: desiredJoin.username,
        autoNickname: desiredJoin.autoNickname,
        clientId: getClientId(),
      }),
    );
  });

  nextSocket.addEventListener('message', (event) => {
    if (version !== socketVersion || socket !== nextSocket) {
      return;
    }

    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }

    if (message.type === 'joined') {
      hasJoined = true;
      clearJoinError();
      desiredJoin.username = message.data.self.username;
      desiredJoin.autoNickname = false;
      elements.username.value = desiredJoin.username;
      savePlayerIdentity(desiredJoin);
      setBanner('');
      acquireWakeLock();
      handleState(message.data);
      if (
        activeGame?.finished && !activeGame.confirmed &&
        ['countdown', 'playing'].includes(message.data?.status)
      ) {
        sendFinishMessage(activeGame);
      }
      return;
    }

    if (message.type === 'finish_ack') {
      if (message.accepted) {
        confirmFinish(message.roundId, message.score);
      }
      return;
    }

    if (message.type === 'state') {
      handleState(message.data);
      return;
    }

    if (message.type === 'error') {
      if (!hasJoined || ['ROOM_NOT_FOUND', 'ROUND_IN_PROGRESS', 'USERNAME_TAKEN'].includes(message.code)) {
        returnToJoin(message.message || '无法加入房间，请重试');
        nextSocket.close();
      } else {
        setBanner(message.message || '操作失败，请重试', true);
        setTimeout(() => {
          if (socket === nextSocket && nextSocket.readyState === WebSocket.OPEN) {
            setBanner('');
          }
        }, 2200);
      }
    }
  });

  nextSocket.addEventListener('close', (event) => {
    if (version !== socketVersion || socket !== nextSocket) {
      return;
    }

    socket = null;
    if (event.code === 4001) {
      // The newer page now owns the identity this phone remembers; leave it.
      returnToJoin('已在新打开的页面继续，请回到新页面参加', { keepStoredIdentity: true });
      return;
    }

    if (event.code === 4002) {
      returnToJoin('主持人已将您移出当前房间，如需参加可重新输入昵称加入');
      return;
    }
    if (event.code === 4003 || event.code === 4004) {
      elements.roomCode.value = '';
      returnToJoin(event.code === 4003
        ? '主持人已更换房间，请重新扫大屏二维码或填写新房间号'
        : '房间已过期，请重新扫大屏二维码');
      return;
    }

    if (desiredJoin && hasJoined) {
      setBanner('网络重连中，请稍候…');
      scheduleReconnect();
    } else if (desiredJoin && !hasJoined) {
      desiredJoin = null;
      savePlayerIdentity(null);
      setBanner('');
      showNormalView('joinView');
      showJoinError('连接中断，请检查网络后重试');
    }
  });

  nextSocket.addEventListener('error', () => {
    nextSocket.close();
  });
}

function leaveCurrentRoom() {
  if (!window.confirm('确定退出当前房间，去输入新的房间号吗？')) {
    return;
  }

  const lastUsername = currentState?.self?.username || desiredJoin?.username || '';
  if (socket && socket.readyState === WebSocket.OPEN) {
    sendSocket({ type: 'player_leave' });
  }
  socketVersion += 1;
  clearTimeout(reconnectTimer);
  if (socket) {
    socket.close();
    socket = null;
  }

  desiredJoin = null;
  hasJoined = false;
  currentState = null;
  savePlayerIdentity(null);
  cleanupActiveGame();
  releaseWakeLock();
  elements.phoneRoomTag.classList.add('hidden');
  elements.roomCode.value = '';
  if (lastUsername) {
    elements.username.value = lastUsername;
  }
  clearJoinError();
  setBanner('');
  showNormalView('joinView');
  elements.roomCode.focus();
}

function beginJoin(identity) {
  desiredJoin = {
    roomCode: identity.roomCode,
    username: identity.username,
    autoNickname: identity.autoNickname === true,
  };
  hasJoined = false;
  clearJoinError();
  setBanner('');
  openSocket();
}

elements.username.addEventListener('input', () => {
  suggestedName = '';
});

elements.randomNameButton.addEventListener('click', async () => {
  const roomCode = elements.roomCode.value;
  if (!/^\d{4}$/.test(roomCode)) {
    showJoinError('请先填写大屏上的 4 位房间号');
    elements.roomCode.focus();
    return;
  }
  clearJoinError();
  const previousValue = elements.username.value;
  elements.randomNameButton.disabled = true;
  try {
    const response = await fetch('/api/nickname', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomCode, previous: suggestedName }),
    });
    const payload = await response.json();
    if (roomCode !== elements.roomCode.value || previousValue !== elements.username.value || desiredJoin) {
      return;
    }
    if (!response.ok) {
      showJoinError(payload.error || '暂时无法生成昵称');
      return;
    }
    suggestedName = payload.username;
    elements.username.value = suggestedName;
    elements.randomNameButton.textContent = '换一个';
  } catch {
    showJoinError('暂时无法生成昵称，请重试或自己填写');
  } finally {
    elements.randomNameButton.disabled = false;
  }
});

elements.roomCode.addEventListener('input', () => {
  elements.roomCode.value = elements.roomCode.value
    .normalize('NFKC')
    .replace(/\D/g, '')
    .slice(0, 4);
});

elements.joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  unlockSound();
  const roomCode = elements.roomCode.value
    .normalize('NFKC')
    .replace(/\D/g, '')
    .slice(0, 4);
  const username = elements.username.value
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();

  if (!/^\d{4}$/.test(roomCode)) {
    showJoinError('请输入大屏上的 4 位房间号');
    elements.roomCode.focus();
    return;
  }

  if (!username) {
    showJoinError('请输入一个临时昵称');
    elements.username.focus();
    return;
  }

  if (Array.from(username).length > 12) {
    showJoinError('昵称最多 12 个字');
    elements.username.focus();
    return;
  }

  elements.roomCode.value = roomCode;
  elements.username.value = username;
  elements.joinButton.disabled = true;
  elements.joinButton.textContent = '正在进入…';
  beginJoin({ roomCode, username, autoNickname: username === suggestedName });
  setTimeout(() => {
    elements.joinButton.disabled = false;
    elements.joinButton.textContent = '进入房间';
  }, 900);
});

elements.canvas.addEventListener('pointerdown', handlePointerDown);
elements.canvas.addEventListener('pointermove', handlePointerMove);
elements.canvas.addEventListener('pointerup', handlePointerEnd);
elements.canvas.addEventListener('pointercancel', handlePointerEnd);
elements.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

function bindDirectionButton(button, value) {
  const stop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    directionValue = 0;
  };
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    unlockSound();
    button.setPointerCapture?.(event.pointerId);
    directionValue = value;
  });
  button.addEventListener('pointerup', stop);
  button.addEventListener('pointercancel', stop);
  button.addEventListener('lostpointercapture', () => {
    directionValue = 0;
  });
}

bindDirectionButton(elements.moveLeft, -1);
bindDirectionButton(elements.moveRight, 1);

elements.soundButton.addEventListener('click', () => {
  toggleSound();
  syncSoundButton();
});

elements.lobbyLeaveButton.addEventListener('click', leaveCurrentRoom);
elements.resultLeaveButton.addEventListener('click', leaveCurrentRoom);
elements.practiceButton.addEventListener('click', () => {
  if (currentState?.status === 'lobby' && !activeGame) {
    startPractice(currentState.gameId, currentState.difficulty);
  }
});
elements.stopPracticeButton.addEventListener('click', stopPractice);

function showPracticePicker() {
  let difficulty = 'standard';
  const buttons = elements.practicePicker.querySelectorAll('[data-mode]');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      difficulty = button.dataset.mode;
      for (const option of buttons) {
        option.setAttribute('aria-pressed', String(option === button));
      }
      for (const item of elements.practiceGames.children) {
        const catalog = GAME_BY_ID[item.dataset.gameId];
        item.querySelector('small').textContent = gameInstruction(catalog, difficulty);
      }
    });
  }
  for (const game of GAME_CATALOG) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.gameId = game.id;
    const image = document.createElement('img');
    image.src = game.preview;
    image.alt = '';
    const copy = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = game.name;
    const hint = document.createElement('small');
    hint.textContent = game.instruction;
    copy.append(title, hint);
    button.append(image, copy);
    button.addEventListener('click', () => startPractice(game.id, difficulty));
    elements.practiceGames.append(button);
  }
  showNormalView('practicePicker');
}

window.addEventListener('resize', () => {
  if (!activeGame || activeGame.finished) {
    return;
  }

  const fitted = fitCanvas(elements.canvas);
  activeGame.context = fitted.context;
  activeGame.width = fitted.width;
  activeGame.height = fitted.height;
  activeGame.game.resize(fitted.width, fitted.height);
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (hasJoined || activeGame)) {
    acquireWakeLock();
  }
});

window.addEventListener('beforeunload', () => {
  stopGameBgm();
  desiredJoin = null;
  socketVersion += 1;
  socket?.close();
  releaseWakeLock();
});

syncSoundButton();

const queryRoom = new URLSearchParams(location.search)
  .get('room')
  ?.replace(/\D/g, '')
  .slice(0, 4);

const storedPlayer = readStoredPlayer();
const resumable = storedPlayer && !storedPlayer.expired;
if (!queryRoom && new URLSearchParams(location.search).get('practice') === '1') {
  showPracticePicker();
} else if (queryRoom?.length === 4 && (!resumable || storedPlayer.roomCode !== queryRoom)) {
  if (storedPlayer) {
    elements.username.value = storedPlayer.username;
    if (storedPlayer.roomCode !== queryRoom) {
      savePlayerIdentity(null);
    }
  }
  elements.roomCode.value = queryRoom;
  showNormalView('joinView');
} else if (resumable) {
  elements.roomCode.value = storedPlayer.roomCode;
  elements.username.value = storedPlayer.username;
  beginJoin(storedPlayer);
} else {
  if (storedPlayer) {
    elements.username.value = storedPlayer.username;
  }
  if (queryRoom?.length === 4) {
    elements.roomCode.value = queryRoom;
  }
  showNormalView('joinView');
}
