import { initFeedbackModal } from './feedback-modal.js';
import { GAME_BY_ID, GAME_CATALOG, clamp, difficultyName, gameInstruction } from './game-core.js';
import { initDemo } from './game-demo.js';
import {
  isSoundEnabled,
  playCountdownBeep,
  playRoundEnd,
  playUiPop,
  playUrgentTick,
  setBgmUrgent,
  startGameBgm,
  stopGameBgm,
  toggleSound,
  unlockSound,
} from './sound.js';

const HOST_STORAGE_KEY = 'yuanbao_host_identity';
const HOST_HISTORY_STORAGE = 'wg.host.history.v1';

const elements = {
  connectionPill: document.querySelector('#connectionPill'),
  connectionLabel: document.querySelector('#connectionLabel'),
  recreateRoomButton: document.querySelector('#recreateRoomButton'),
  fullscreenButton: document.querySelector('#fullscreenButton'),
  hostSoundButton: document.querySelector('#hostSoundButton'),
  hostHistoryButton: document.querySelector('#hostHistoryButton'),
  hostFeedbackButton: document.querySelector('#hostFeedbackButton'),
  hostNotice: document.querySelector('#hostNotice'),
  welcomeView: document.querySelector('#welcomeView'),
  welcomeHeading: document.querySelector('#welcomeHeading'),
  welcomeDescription: document.querySelector('#welcomeDescription'),
  welcomeError: document.querySelector('#welcomeError'),
  createRoomButton: document.querySelector('#createRoomButton'),
  lobbyView: document.querySelector('#lobbyView'),
  qrImage: document.querySelector('#qrImage'),
  zoomQrButton: document.querySelector('#zoomQrButton'),
  qrZoomOverlay: document.querySelector('#qrZoomOverlay'),
  qrZoomImage: document.querySelector('#qrZoomImage'),
  qrZoomCode: document.querySelector('#qrZoomCode'),
  qrZoomCloseButton: document.querySelector('#qrZoomCloseButton'),
  roomCodeLarge: document.querySelector('#roomCodeLarge'),
  participantCount: document.querySelector('#participantCount'),
  onlineCount: document.querySelector('#onlineCount'),
  modeButtons: document.querySelectorAll('.mode-switch button'),
  demoButton: document.querySelector('#demoButton'),
  maxPlayers: document.querySelector('#maxPlayers'),
  chipList: document.querySelector('#chipList'),
  gameOptions: document.querySelector('#gameOptions'),
  selectedGameDescription: document.querySelector('#selectedGameDescription'),
  durationSelect: document.querySelector('#durationSelect'),
  startRoundButton: document.querySelector('#startRoundButton'),
  liveView: document.querySelector('#liveView'),
  liveGameHeading: document.querySelector('#liveGameHeading'),
  roundTimer: document.querySelector('#roundTimer'),
  stageEmblem: document.querySelector('#stageEmblem'),
  stageStatusTitle: document.querySelector('#stageStatusTitle'),
  stageStatusMessage: document.querySelector('#stageStatusMessage'),
  finishRoundButton: document.querySelector('#finishRoundButton'),
  progressStatus: document.querySelector('#progressStatus'),
  progressPercent: document.querySelector('#progressPercent'),
  progressFill: document.querySelector('#progressFill'),
  livePlayerCount: document.querySelector('#livePlayerCount'),
  liveLeaderboard: document.querySelector('#liveLeaderboard'),
  resultView: document.querySelector('#resultView'),
  resetRoundButton: document.querySelector('#resetRoundButton'),
  newRoomButton: document.querySelector('#newRoomButton'),
  podium: document.querySelector('#podium'),
  fullLeaderboard: document.querySelector('#fullLeaderboard'),
  resultSummaryText: document.querySelector('#resultSummaryText'),
  summaryStats: document.querySelector('#summaryStats'),
  hostHistoryOverlay: document.querySelector('#hostHistoryOverlay'),
  hostHistoryList: document.querySelector('#hostHistoryList'),
  hostHistoryDetail: document.querySelector('#hostHistoryDetail'),
  clearHostHistoryButton: document.querySelector('#clearHostHistoryButton'),
  hostHistoryCloseButton: document.querySelector('#hostHistoryCloseButton'),
};

let socket = null;
let socketVersion = 0;
let reconnectTimer = null;
let roomIdentity = null;
let currentState = null;
let selectedGameId = 'catch';
let selectedDifficulty = 'standard';
const demo = initDemo();
let selectedDurationMs = 30_000;
let clockOffset = 0;
let clockTimer = null;
let noticeTimer = null;
let hasConnectedOnce = false;
let initialDurationSynced = false;
let isCreatingRoom = false;
let autoRecoveredExpiredRoom = false;
let selectedHistoryRecordId = null;
let lastCountdownCueKey = '';
let lastUrgentCueKey = '';
let playedGoRoundId = null;
let playedFinishRoundId = null;
let feedbackModal = null;

function readStoredIdentity() {
  try {
    const parsed = JSON.parse(
      sessionStorage.getItem(HOST_STORAGE_KEY) || 'null',
    );
    if (
      parsed &&
      /^\d{4}$/.test(parsed.roomCode || '') &&
      typeof parsed.hostToken === 'string' &&
      parsed.hostToken.length >= 20 &&
      typeof parsed.qrDataUrl === 'string'
    ) {
      return parsed;
    }
  } catch {
    // Ignore broken session storage and show the welcome page.
  }
  return null;
}

function saveIdentity(identity) {
  if (identity) {
    sessionStorage.setItem(HOST_STORAGE_KEY, JSON.stringify(identity));
  } else {
    sessionStorage.removeItem(HOST_STORAGE_KEY);
  }
}

function showView(viewId) {
  for (const view of ['welcomeView', 'lobbyView', 'liveView', 'resultView']) {
    elements[view].classList.toggle('hidden', view !== viewId);
  }
}

function setConnectionStatus(connected, label) {
  elements.connectionPill.classList.toggle('disconnected', !connected);
  elements.connectionLabel.textContent =
    label || (connected ? '已连接' : '重连中');
  if (!connected) {
    elements.startRoundButton.disabled = true;
  }
}

function showNotice(message, isError = false) {
  clearTimeout(noticeTimer);
  elements.hostNotice.textContent = message;
  elements.hostNotice.style.background = isError ? '#8b2617' : '#176a56';
  elements.hostNotice.classList.remove('hidden');
  noticeTimer = setTimeout(() => {
    elements.hostNotice.classList.add('hidden');
  }, 2400);
}

function showWelcomeLoading() {
  clearWelcomeError();
  elements.welcomeHeading.textContent = '正在创建活动房间…';
  elements.welcomeDescription.textContent =
    '马上为您生成 4 位房间号与现场扫码二维码。';
  elements.createRoomButton.classList.add('hidden');
}

function showWelcomeError(message) {
  elements.welcomeHeading.textContent = '暂时无法创建房间';
  elements.welcomeDescription.textContent =
    '请检查网络连接后点击下方按钮重试。';
  elements.welcomeError.textContent = message;
  elements.welcomeError.classList.remove('hidden');
  elements.createRoomButton.classList.remove('hidden');
}

function clearWelcomeError() {
  elements.welcomeError.textContent = '';
  elements.welcomeError.classList.add('hidden');
}

function setRoomTopActionsVisible(visible) {
  elements.recreateRoomButton.classList.toggle('hidden', !visible);
  elements.hostFeedbackButton?.classList.toggle('hidden', !visible);
}

function updateModalBodyClass() {
  const anyOpen =
    !elements.hostHistoryOverlay.classList.contains('hidden') ||
    !elements.qrZoomOverlay.classList.contains('hidden') ||
    Boolean(feedbackModal?.isOpen());
  document.body.classList.toggle('modal-open', anyOpen);
}

function openHostHistory() {
  elements.hostHistoryOverlay.classList.remove('hidden');
  updateModalBodyClass();
}

function closeHostHistory() {
  elements.hostHistoryOverlay.classList.add('hidden');
  updateModalBodyClass();
}

function openQrZoom() {
  if (!roomIdentity?.qrDataUrl) {
    return;
  }
  elements.qrZoomImage.src = roomIdentity.qrDataUrl;
  elements.qrZoomCode.textContent = currentState?.roomCode || roomIdentity.roomCode || '----';
  elements.qrZoomOverlay.classList.remove('hidden');
  updateModalBodyClass();
}

function closeQrZoom() {
  elements.qrZoomOverlay.classList.add('hidden');
  updateModalBodyClass();
}

function syncSoundButton() {
  const enabled = isSoundEnabled();
  elements.hostSoundButton.textContent = enabled ? '音效开' : '已静音';
  elements.hostSoundButton.setAttribute('aria-pressed', String(enabled));
}

function readHostHistory() {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(HOST_HISTORY_STORAGE) || '[]',
    );
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHostHistory(records) {
  try {
    localStorage.setItem(
      HOST_HISTORY_STORAGE,
      JSON.stringify(records.slice(0, 20)),
    );
  } catch {
    // Storage can be unavailable; live hosting continues normally.
  }
}

function formatHistoryTime(timestamp) {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString();
  }
}

function saveHostHistory(state) {
  if (!state?.rankings) {
    return;
  }

  const finishedAt = state.finishedAt || state.serverNow || Date.now();
  const recordId = `${state.roomCode}-${state.roundId}-${finishedAt}`;
  const records = readHostHistory();
  if (records.some((record) => record.recordId === recordId)) {
    return;
  }

  const catalog = GAME_BY_ID[state.gameId] || GAME_CATALOG[0];
  records.unshift({
    recordId,
    roomCode: state.roomCode,
    roundId: state.roundId,
    gameId: catalog.id,
    gameName: catalog.name,
    difficulty: state.difficulty,
    durationMs: state.durationMs,
    finishedAt,
    playerCount: state.roundPlayerCount,
    rankings: state.rankings.map((entry) => ({
      username: entry.username,
      score: entry.score,
      rank: entry.rank,
    })),
  });
  writeHostHistory(records);
}

function renderHostHistory() {
  const records = readHostHistory();
  elements.clearHostHistoryButton.disabled = records.length === 0;
  elements.hostHistoryList.replaceChildren();
  elements.hostHistoryDetail.replaceChildren();

  if (records.length === 0) {
    const listEmpty = document.createElement('div');
    listEmpty.className = 'history-empty';
    listEmpty.textContent = '还没有历史记录。每完成一轮并产生最终排名后，会自动保存在这台电脑的浏览器缓存里。';
    elements.hostHistoryList.append(listEmpty);

    const detailEmpty = document.createElement('div');
    detailEmpty.className = 'history-detail-empty';
    detailEmpty.textContent = '完成一轮游戏后，可在这里查看当时的完整排名。';
    elements.hostHistoryDetail.append(detailEmpty);
    return;
  }

  if (!records.some((record) => record.recordId === selectedHistoryRecordId)) {
    selectedHistoryRecordId = records[0].recordId;
  }

  for (const record of records) {
    const catalog = GAME_BY_ID[record.gameId] || GAME_CATALOG[0];
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'history-item';
    item.classList.toggle('active', record.recordId === selectedHistoryRecordId);

    const icon = document.createElement('span');
    icon.className = 'history-item-icon';
    icon.textContent = catalog.icon;

    const copy = document.createElement('span');
    const title = document.createElement('span');
    title.className = 'history-item-title';
    title.textContent = `${catalog.name} · 房间 ${record.roomCode}`;
    const meta = document.createElement('span');
    meta.className = 'history-item-meta';
    meta.textContent = `${formatHistoryTime(record.finishedAt)} · ${record.playerCount} 人`;
    copy.append(title, meta);

    const highestScore = record.rankings?.[0]?.score ?? 0;
    const score = document.createElement('span');
    score.className = 'history-item-score';
    score.textContent = `${highestScore} 分`;
    const label = document.createElement('small');
    label.textContent = '最高分';
    score.append(label);
    item.append(icon, copy, score);
    item.addEventListener('click', () => {
      selectedHistoryRecordId = record.recordId;
      renderHostHistory();
    });
    elements.hostHistoryList.append(item);
  }

  const selected = records.find(
    (record) => record.recordId === selectedHistoryRecordId,
  );
  if (!selected) {
    return;
  }

  const catalog = GAME_BY_ID[selected.gameId] || GAME_CATALOG[0];
  const heading = document.createElement('h3');
  heading.textContent = `${catalog.name} · 房间 ${selected.roomCode}`;
  const meta = document.createElement('p');
  meta.className = 'history-detail-meta';
  meta.textContent = `${formatHistoryTime(selected.finishedAt)} · 第 ${selected.roundId} 轮 · ${difficultyName(selected.difficulty)}模式 · 时长 ${Math.round(selected.durationMs / 1000)} 秒`;

  const stats = document.createElement('div');
  stats.className = 'history-detail-stats';
  const statItems = [
    ['参与人数', `${selected.playerCount} 人`],
    ['最高得分', `${selected.rankings?.[0]?.score ?? 0} 分`],
    ['上榜人数', `${selected.rankings?.length ?? 0} 人`],
  ];
  for (const [label, value] of statItems) {
    const stat = document.createElement('div');
    stat.className = 'history-detail-stat';
    const strong = document.createElement('strong');
    strong.textContent = value;
    const text = document.createElement('span');
    text.textContent = label;
    stat.append(strong, text);
    stats.append(stat);
  }

  const ranking = document.createElement('div');
  ranking.className = 'history-ranking';
  for (const entry of selected.rankings || []) {
    ranking.append(createRankRow(entry, 0));
  }

  elements.hostHistoryDetail.append(heading, meta, stats, ranking);
}

function populateDurationOptions(durations, selected) {
  const options = Array.from(new Set(durations || [20_000, 30_000, 45_000]))
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((first, second) => first - second);
  elements.durationSelect.replaceChildren();

  for (const duration of options) {
    const option = document.createElement('option');
    option.value = String(duration);
    option.textContent = `${duration / 1000} 秒`;
    elements.durationSelect.append(option);
  }

  const available = options.includes(selected) ? selected : options[0];
  selectedDurationMs = available;
  elements.durationSelect.value = String(available);
  initialDurationSynced = true;
}

function buildGameOptions() {
  elements.gameOptions.replaceChildren();
  for (const catalog of GAME_CATALOG) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'game-option';
    button.dataset.gameId = catalog.id;
    button.setAttribute('aria-pressed', 'false');

    const thumb = document.createElement('span');
    thumb.className = 'game-thumb';
    const image = document.createElement('img');
    image.src = catalog.preview;
    image.alt = `${catalog.name}游戏画面`;
    image.loading = 'eager';
    image.decoding = 'async';
    thumb.append(image);

    const name = document.createElement('span');
    name.className = 'game-name';
    name.textContent = catalog.name;
    button.append(thumb, name);

    button.addEventListener('click', () => {
      unlockSound();
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        showNotice('正在重连，请稍候再选择', true);
        return;
      }
      if (currentState?.status !== 'lobby') {
        return;
      }
      selectSettings(catalog.id, selectedDifficulty);
    });
    elements.gameOptions.append(button);
  }
}

function selectSettings(gameId, difficulty) {
  if (currentState?.status !== 'lobby') {
    return;
  }
  if (sendSocket({ type: 'host_select_game', gameId, difficulty })) {
    selectedGameId = gameId;
    selectedDifficulty = difficulty;
    updateGameSelection();
    playUiPop();
  }
}

function updateGameSelection() {
  for (const button of elements.gameOptions.querySelectorAll('.game-option')) {
    const isSelected = button.dataset.gameId === selectedGameId;
    button.classList.toggle('selected', isSelected);
    button.setAttribute('aria-pressed', String(isSelected));
  }
  for (const button of elements.modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === selectedDifficulty));
  }
  const catalog = GAME_BY_ID[selectedGameId] || GAME_CATALOG[0];
  elements.selectedGameDescription.textContent = `${gameInstruction(catalog, selectedDifficulty)}。${catalog.hostHint}`;
}

function sendSocket(message) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    showNotice('当前连接已断开，正在自动重连', true);
    return false;
  }

  socket.send(JSON.stringify(message));
  return true;
}

function renderChips(state) {
  elements.participantCount.textContent = String(state.playerCount);
  elements.onlineCount.textContent = String(state.connectedPlayerCount);
  elements.startRoundButton.disabled = !state.connectedPlayerCount || isCreatingRoom;
  elements.chipList.replaceChildren();

  if (!state.players || state.players.length === 0) {
    elements.chipList.classList.add('empty-state');
    elements.chipList.textContent = '还没有人加入，请让参与者扫码';
    return;
  }

  elements.chipList.classList.remove('empty-state');
  for (const player of state.players) {
    const chip = document.createElement('span');
    chip.className = 'player-chip';
    if (!player.connected) {
      chip.classList.add('offline');
      chip.title = '暂时离线';
    }
    const name = document.createElement('span');
    name.className = 'player-chip-name';
    name.textContent = player.username;

    const kickButton = document.createElement('button');
    kickButton.type = 'button';
    kickButton.className = 'chip-kick-btn';
    kickButton.textContent = '×';
    kickButton.setAttribute('aria-label', `请出 ${player.username}`);
    kickButton.title = `将「${player.username}」移出房间`;
    kickButton.addEventListener('click', () => {
      if (
        window.confirm(
          `确定将「${player.username}」移出当前房间吗？移出后对方可重新扫码加入。`,
        )
      ) {
        sendSocket({
          type: 'host_kick_player',
          playerId: player.playerId,
        });
      }
    });

    chip.append(name, kickButton);
    elements.chipList.append(chip);
  }
}

function renderLobby(state) {
  elements.qrImage.src = roomIdentity.qrDataUrl;
  elements.roomCodeLarge.textContent = state.roomCode;
  setRoomTopActionsVisible(true);
  elements.maxPlayers.textContent = String(state.maxPlayers || 500);
  selectedGameId = state.gameId || 'catch';
  selectedDifficulty = state.difficulty;
  updateGameSelection();
  if (state.durationMs && !initialDurationSynced) {
    selectedDurationMs = state.durationMs;
    elements.durationSelect.value = String(state.durationMs);
    initialDurationSynced = true;
  }
  renderChips(state);
  showView('lobbyView');
}

function createRankRow(entry, index) {
  const row = document.createElement('div');
  row.className = 'rank-row';
  if (entry.rank === 1) {
    row.classList.add('top-one');
  } else if (entry.rank === 2) {
    row.classList.add('top-two');
  } else if (entry.rank === 3) {
    row.classList.add('top-three');
  }
  const badge = document.createElement('span');
  badge.className = 'rank-badge';
  badge.textContent = String(entry.rank);
  const name = document.createElement('span');
  name.className = 'rank-name';
  name.textContent = entry.username;
  const score = document.createElement('strong');
  score.className = 'rank-score';
  score.textContent = String(entry.score);
  const unit = document.createElement('small');
  unit.textContent = '分';
  score.append(unit);
  row.append(badge, name, score);
  row.dataset.index = String(index);
  return row;
}

function renderLeaderboard(container, rankings, emptyMessage) {
  container.replaceChildren();
  if (!rankings || rankings.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-board';
    empty.textContent = emptyMessage;
    container.append(empty);
    return;
  }

  rankings.forEach((entry, index) => {
    container.append(createRankRow(entry, index));
  });
}

function renderLive(state) {
  closeQrZoom();
  const catalog = GAME_BY_ID[state.gameId] || GAME_CATALOG[0];
  setRoomTopActionsVisible(true);
  elements.liveGameHeading.textContent = `${catalog.name} · ${difficultyName(state.difficulty)}模式`;
  elements.stageEmblem.textContent = catalog.icon;
  elements.livePlayerCount.textContent = `${state.roundPlayerCount} 人参赛 · ${state.connectedPlayerCount} 人在线`;
  renderLeaderboard(
    elements.liveLeaderboard,
    state.rankings.slice(0, 10),
    '等待第一名出现',
  );
  showView('liveView');
  updateClockDisplay();
  startClockTicker();
}

function renderPodium(rankings) {
  elements.podium.replaceChildren();
  for (const place of [1, 2, 3]) {
    const entries = rankings.filter((entry) => entry.rank === place);
    if (!entries.length) {
      continue;
    }
    const card = document.createElement('div');
    card.className = `podium-card place-${place}`;
    const rank = document.createElement('div');
    rank.className = 'podium-rank';
    rank.textContent = entries.length > 1 ? `并列第 ${place} 名 · ${entries.length} 人` : `第 ${place} 名`;
    const names = document.createElement('div');
    names.className = 'podium-names';
    for (const entry of entries) {
      const name = document.createElement('span');
      name.className = 'podium-name';
      name.textContent = entry.username;
      names.append(name);
    }
    const score = document.createElement('div');
    score.className = 'podium-score';
    score.textContent = `${entries[0].score} 分`;
    card.append(rank, names, score);
    elements.podium.append(card);
  }
}

function renderResult(state) {
  closeQrZoom();
  saveHostHistory(state);
  if (playedFinishRoundId !== state.roundId) {
    playedFinishRoundId = state.roundId;
    playRoundEnd();
  }
  const catalog = GAME_BY_ID[state.gameId] || GAME_CATALOG[0];
  renderPodium(state.rankings);
  renderLeaderboard(
    elements.fullLeaderboard,
    state.rankings,
    '本轮暂时没有参与者成绩',
  );
  elements.resultSummaryText.textContent = `共 ${state.roundPlayerCount} 人 · 同分并列`;

  const highestScore = state.rankings[0]?.score ?? 0;
  const stats = [
    ['参赛人数', `${state.roundPlayerCount} 人`],
    ['本轮游戏', `${catalog.name} · ${difficultyName(state.difficulty)}`],
    ['最高得分', `${highestScore} 分`],
    ['游戏时长', `${state.durationMs / 1000} 秒`],
  ];
  elements.summaryStats.replaceChildren();
  for (const [label, value] of stats) {
    const card = document.createElement('div');
    card.className = 'summary-stat';
    const strong = document.createElement('strong');
    strong.textContent = value;
    const text = document.createElement('span');
    text.textContent = label;
    card.append(strong, text);
    elements.summaryStats.append(card);
  }

  showView('resultView');
}

function handleState(state) {
  if (state.status !== 'lobby' || state.gameId !== selectedGameId || state.difficulty !== selectedDifficulty) {
    demo.close();
  }
  currentState = state;
  clockOffset = state.serverNow - Date.now();
  setRoomTopActionsVisible(true);

  if (state.status === 'lobby') {
    stopClockTicker();
    stopGameBgm();
    renderLobby(state);
    return;
  }

  if (state.status === 'countdown' || state.status === 'playing') {
    renderLive(state);
    return;
  }

  if (state.status === 'finished') {
    stopClockTicker();
    stopGameBgm();
    renderResult(state);
  }
}

function updateClockDisplay() {
  const state = currentState;
  if (!state || !['countdown', 'playing'].includes(state.status)) {
    return;
  }

  const catalog = GAME_BY_ID[state.gameId] || GAME_CATALOG[0];
  const startAt = state.serverNow + state.startInMs;
  const endsAt = state.serverNow + state.endsInMs;
  const now = Date.now() + clockOffset;

  if (now < startAt) {
    const seconds = Math.max(1, Math.ceil((startAt - now) / 1000));
    const cueKey = `${state.roundId}:${seconds}`;
    if (lastCountdownCueKey !== cueKey) {
      lastCountdownCueKey = cueKey;
      playCountdownBeep(false, seconds);
    }
    elements.roundTimer.replaceChildren(
      document.createTextNode(String(seconds)),
      Object.assign(document.createElement('small'), { textContent: '秒' }),
    );
    elements.stageStatusTitle.textContent = `准备开始 · ${seconds}`;
    elements.stageStatusMessage.textContent =
      '请参与者拿好手机，倒计时结束后一起开始。';
    elements.progressStatus.textContent = '即将开始';
    elements.progressPercent.textContent = '0%';
    elements.progressFill.style.width = '0%';
    return;
  }

  if (playedGoRoundId !== state.roundId) {
    playedGoRoundId = state.roundId;
    playCountdownBeep(true);
  }

  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000));
  if (remaining > 0) {
    startGameBgm(state.gameId, { intensity: 'host' });
    setBgmUrgent(remaining <= 5);
  } else {
    stopGameBgm();
  }
  if (remaining >= 1 && remaining <= 5) {
    const urgentKey = `${state.roundId}:u:${remaining}`;
    if (lastUrgentCueKey !== urgentKey) {
      lastUrgentCueKey = urgentKey;
      playUrgentTick(remaining);
    }
  }
  const progress = clamp((now - startAt) / (endsAt - startAt), 0, 1);
  elements.roundTimer.replaceChildren(
    document.createTextNode(String(remaining)),
    Object.assign(document.createElement('small'), { textContent: '秒' }),
  );
  elements.stageStatusTitle.textContent = remaining ? `${catalog.name}进行中` : '正在确认成绩';
  elements.stageStatusMessage.textContent = remaining ? catalog.hostHint : '请稍候，马上公布最终排名。';
  elements.progressStatus.textContent = remaining ? '游戏进行中' : '正在结算';
  elements.progressPercent.textContent = `${Math.round(progress * 100)}%`;
  elements.progressFill.style.width = `${progress * 100}%`;
}

function startClockTicker() {
  if (clockTimer) {
    return;
  }
  updateClockDisplay();
  clockTimer = setInterval(updateClockDisplay, 100);
}

function stopClockTicker() {
  clearInterval(clockTimer);
  clockTimer = null;
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => {
    if (roomIdentity) {
      openSocket();
    }
  }, 1400);
}

function openSocket() {
  clearTimeout(reconnectTimer);
  if (!roomIdentity) {
    return;
  }

  const version = ++socketVersion;
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const nextSocket = new WebSocket(`${protocol}//${location.host}/ws`);
  socket = nextSocket;
  setConnectionStatus(false, hasConnectedOnce ? '重连中' : '连接中');

  nextSocket.addEventListener('open', () => {
    if (version !== socketVersion || socket !== nextSocket) {
      return;
    }
    nextSocket.send(
      JSON.stringify({
        type: 'host_join',
        roomCode: roomIdentity.roomCode,
        hostToken: roomIdentity.hostToken,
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
      hasConnectedOnce = true;
      setConnectionStatus(true, '已连接');
      clearWelcomeError();
      handleState(message.data);
      return;
    }

    if (message.type === 'state') {
      handleState(message.data);
      return;
    }

    if (message.type === 'error') {
      if (
        !hasConnectedOnce ||
        ['ROOM_NOT_FOUND', 'FORBIDDEN'].includes(message.code)
      ) {
        // An empty room is released ~30 minutes after the host page went away
        // (for example, the laptop slept). Nobody needs to rescan, so open a
        // fresh room instead of showing an error on the big screen.
        const roomWasEmpty = (currentState?.playerCount ?? 0) === 0;
        const shouldAutoRecreate =
          (!hasConnectedOnce || roomWasEmpty) &&
          ['ROOM_NOT_FOUND', 'FORBIDDEN'].includes(message.code) &&
          !autoRecoveredExpiredRoom;
        roomIdentity = null;
        currentState = null;
        saveIdentity(null);
        stopClockTicker();
        setConnectionStatus(false, '未连接');
        nextSocket.close();
        if (shouldAutoRecreate) {
          autoRecoveredExpiredRoom = true;
          showView('welcomeView');
          createRoom();
        } else {
          setRoomTopActionsVisible(false);
          showView('welcomeView');
          showWelcomeError(message.message || '房间已失效，请重新创建');
        }
      } else {
        showNotice(message.message || '操作失败，请重试', true);
      }
    }
  });

  nextSocket.addEventListener('close', (event) => {
    if (version !== socketVersion || socket !== nextSocket) {
      return;
    }
    socket = null;
    if (event.code === 4003 || event.code === 4004) {
      resetCurrentRoom();
      setRoomTopActionsVisible(false);
      showView('welcomeView');
      showWelcomeError(event.code === 4003 ? '此房间已被另一主持页面重新创建' : '房间已过期，请重新建房');
      return;
    }

    if (roomIdentity) {
      setConnectionStatus(false, '重连中');
      scheduleReconnect();
    } else {
      setConnectionStatus(false, '未连接');
    }
  });

  nextSocket.addEventListener('error', () => {
    nextSocket.close();
  });
}

async function createRoom({ announce = false } = {}) {
  if (isCreatingRoom) {
    return;
  }
  isCreatingRoom = true;
  elements.startRoundButton.disabled = true;
  if (!roomIdentity) {
    showWelcomeLoading();
  }
  elements.createRoomButton.disabled = true;
  elements.createRoomButton.textContent = '正在创建…';
  elements.recreateRoomButton.disabled = true;
  elements.recreateRoomButton.textContent = '创建中…';

  try {
    const response = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        durationMs: selectedDurationMs,
        replace: roomIdentity && {
          roomCode: roomIdentity.roomCode,
          hostToken: roomIdentity.hostToken,
        },
      }),
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(payload.error || '创建房间失败，请稍后重试');
    }

    if (roomIdentity) {
      resetCurrentRoom();
    }
    roomIdentity = {
      roomCode: payload.roomCode,
      hostToken: payload.hostToken,
      qrDataUrl: payload.qrDataUrl,
      playUrl: payload.playUrl,
    };
    saveIdentity(roomIdentity);
    populateDurationOptions(
      payload.allowedDurationsMs,
      payload.durationMs || 30_000,
    );
    elements.qrImage.src = roomIdentity.qrDataUrl;
    elements.roomCodeLarge.textContent = roomIdentity.roomCode;
    setRoomTopActionsVisible(true);
    hasConnectedOnce = false;
    autoRecoveredExpiredRoom = false;
    showView('lobbyView');
    openSocket();
    if (announce) {
      showNotice(`已重新创建房间 ${roomIdentity.roomCode}，请让大家重新扫码`);
    }
  } catch (error) {
    if (currentState) {
      showNotice(error.message || '重新创建房间失败，请稍后重试', true);
    } else {
      setRoomTopActionsVisible(false);
      showView('welcomeView');
      showWelcomeError(error.message || '创建房间失败，请稍后重试');
    }
  } finally {
    isCreatingRoom = false;
    elements.startRoundButton.disabled = !currentState?.connectedPlayerCount;
    elements.createRoomButton.disabled = false;
    elements.createRoomButton.textContent = '重新尝试创建';
    elements.recreateRoomButton.disabled = false;
    elements.recreateRoomButton.textContent = '重新创建房间';
  }
}

function resetCurrentRoom() {
  demo.close();
  elements.chipList.replaceChildren();
  elements.participantCount.textContent = '0';
  elements.onlineCount.textContent = '0';
  elements.startRoundButton.disabled = true;
  socketVersion += 1;
  if (socket) {
    socket.close();
    socket = null;
  }
  clearTimeout(reconnectTimer);
  stopClockTicker();
  stopGameBgm();
  roomIdentity = null;
  currentState = null;
  hasConnectedOnce = false;
  lastCountdownCueKey = '';
  lastUrgentCueKey = '';
  playedGoRoundId = null;
  playedFinishRoundId = null;
  saveIdentity(null);
  closeHostHistory();
  closeQrZoom();
  feedbackModal?.close();
  setConnectionStatus(false, '未连接');
}

function handleRecreateRoom() {
  if (isCreatingRoom) {
    return;
  }
  unlockSound();

  const status = currentState?.status;
  const playerCount = currentState?.playerCount ?? 0;

  if (status === 'countdown' || status === 'playing') {
    if (
      !window.confirm(
        '当前游戏正在进行中，确定放弃本轮并重新创建房间吗？新房间需要大家重新扫码加入。',
      )
    ) {
      return;
    }
  } else if (playerCount > 0) {
    const promptText =
      status === 'finished'
        ? `当前房间已有 ${playerCount} 位参与者，确定重新创建房间吗？新房间会生成新的二维码和房间号，大家需要重新扫码加入。`
        : `当前房间已有 ${playerCount} 人加入，确定重新创建房间吗？重新创建后会生成新房间号，大家需要重新扫码加入。`;
    if (!window.confirm(promptText)) {
      return;
    }
  }

  createRoom({ announce: true });
}

elements.createRoomButton.addEventListener('click', () => {
  unlockSound();
  createRoom();
});

elements.recreateRoomButton.addEventListener('click', handleRecreateRoom);

for (const button of elements.modeButtons) {
  button.addEventListener('click', () => {
    unlockSound();
    selectSettings(selectedGameId, button.dataset.mode);
  });
}
elements.demoButton.addEventListener('click', () => {
  if (currentState?.status === 'lobby') {
    demo.show(selectedGameId, selectedDifficulty);
  }
});

elements.hostSoundButton.addEventListener('click', () => {
  toggleSound();
  syncSoundButton();
});

elements.zoomQrButton.addEventListener('click', openQrZoom);
elements.qrImage.addEventListener('click', openQrZoom);
elements.qrZoomCloseButton.addEventListener('click', closeQrZoom);
elements.qrZoomOverlay.addEventListener('click', (event) => {
  if (event.target === elements.qrZoomOverlay) {
    closeQrZoom();
  }
});

elements.hostHistoryButton.addEventListener('click', () => {
  renderHostHistory();
  openHostHistory();
});

elements.hostHistoryCloseButton.addEventListener('click', closeHostHistory);

elements.hostHistoryOverlay.addEventListener('click', (event) => {
  if (event.target === elements.hostHistoryOverlay) {
    closeHostHistory();
  }
});

elements.clearHostHistoryButton.addEventListener('click', () => {
  if (
    readHostHistory().length > 0 &&
    window.confirm('确定清空这台电脑浏览器里保存的历史游戏记录吗？')
  ) {
    writeHostHistory([]);
    selectedHistoryRecordId = null;
    renderHostHistory();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') {
    return;
  }
  if (feedbackModal?.isOpen()) {
    feedbackModal.close();
  } else if (!elements.qrZoomOverlay.classList.contains('hidden')) {
    closeQrZoom();
  } else if (!elements.hostHistoryOverlay.classList.contains('hidden')) {
    closeHostHistory();
  } else {
    demo.close();
  }
});

elements.durationSelect.addEventListener('change', () => {
  selectedDurationMs = Number(elements.durationSelect.value);
});

elements.startRoundButton.addEventListener('click', () => {
  unlockSound();
  if (!currentState?.connectedPlayerCount || currentState.status !== 'lobby' || isCreatingRoom) {
    showNotice('当前没有在线参与者，请先让大家扫码加入', true);
    return;
  }
  if (!sendSocket({
    type: 'host_start',
    durationMs: selectedDurationMs,
    gameId: selectedGameId,
    difficulty: selectedDifficulty,
  })) {
    return;
  }
  elements.startRoundButton.disabled = true;
  setTimeout(() => {
    elements.startRoundButton.disabled = !currentState?.connectedPlayerCount || socket?.readyState !== WebSocket.OPEN;
  }, 900);
});

elements.finishRoundButton.addEventListener('click', () => {
  if (window.confirm('确定提前结束本轮并立即按当前分数排名吗？')) {
    sendSocket({ type: 'host_finish' });
  }
});

elements.resetRoundButton.addEventListener('click', () => {
  sendSocket({ type: 'host_reset' });
});

elements.newRoomButton.addEventListener('click', handleRecreateRoom);

elements.fullscreenButton.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  } catch {
    showNotice('当前浏览器不允许进入全屏', true);
  }
});

window.addEventListener('beforeunload', (event) => {
  if (roomIdentity && currentState) {
    event.preventDefault();
    event.returnValue = '';
  }
});

window.addEventListener('pagehide', () => {
  stopGameBgm();
  socketVersion += 1;
  socket?.close();
});

buildGameOptions();
updateGameSelection();
syncSoundButton();
feedbackModal = initFeedbackModal({
  triggerButton: elements.hostFeedbackButton,
  onStateChange: updateModalBodyClass,
});

const storedIdentity = readStoredIdentity();
if (storedIdentity) {
  roomIdentity = storedIdentity;
  elements.qrImage.src = storedIdentity.qrDataUrl;
  elements.roomCodeLarge.textContent = storedIdentity.roomCode;
  setRoomTopActionsVisible(true);
  showView('lobbyView');
  openSocket();
} else {
  showView('welcomeView');
  createRoom();
}
