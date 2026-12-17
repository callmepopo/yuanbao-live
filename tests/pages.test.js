import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { GAME_CATALOG } from '../public/assets/game-core.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, '../public');

const indexHtml = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
const hostHtml = fs.readFileSync(path.join(publicDir, 'host.html'), 'utf8');
const playHtml = fs.readFileSync(path.join(publicDir, 'play.html'), 'utf8');
const readAsset = (name) => fs.readFileSync(path.join(publicDir, 'assets', name), 'utf8');
const serverJs = fs.readFileSync(path.resolve(__dirname, '../server.js'), 'utf8');

test('home page stays minimal, hides five games and three-step guide, and puts privacy inside modal', () => {
  assert.doesNotMatch(indexHtml, /现场三步开始/);
  assert.doesNotMatch(indexHtml, /game-showcase/);
  assert.doesNotMatch(indexHtml, /点钞大赛|福鼠出洞|切福果|福牌配对/);

  assert.match(indexHtml, /id="openRulesButton"[\s\S]*?>[\s\n]*使用前请阅读[\s\n]*<\/button>/);
  assert.match(indexHtml, /id="rulesOverlay"[^>]*class="modal-overlay hidden"/);

  const modalStart = indexHtml.indexOf('id="rulesOverlay"');
  assert.ok(modalStart > -1, 'rules modal should exist');
  const modalHtml = indexHtml.slice(modalStart);
  assert.match(modalHtml, /隐私说明/);
  assert.match(modalHtml, /不保存手机号，也不接微信资料授权/);
  assert.match(modalHtml, /游戏平台使用规则/);
  assert.match(indexHtml, /<script type="module" src="\/assets\/home\.js"><\/script>/);
  assert.doesNotMatch(indexHtml, /<script(?![^>]*\bsrc=)[^>]*>/i, 'must not use inline script under CSP');
});

test('host topbar exposes recreate room and feedback buttons and all five games ship preview images', () => {
  assert.match(hostHtml, /id="recreateRoomButton"[^>]*>重新创建房间<\/button>/);
  assert.match(hostHtml, /id="hostFeedbackButton"[\s\S]*?>[\s\n]*提建议[\s\n]*<\/button>/);
  assert.doesNotMatch(hostHtml, /id="roomChip"/);

  for (const game of GAME_CATALOG) {
    assert.ok(game.preview && game.preview.startsWith('/assets/previews/'), `missing preview path for ${game.id}`);
    const relativePath = game.preview.replace(/^\/+/, '');
    const fullPath = path.join(publicDir, relativePath);
    assert.ok(fs.existsSync(fullPath), `preview file should exist: ${fullPath}`);
    assert.ok(fs.statSync(fullPath).size > 1000, `preview file should not be empty: ${fullPath}`);
  }
});

test('solo practice is available from the home page and room entry uses manual nicknames', () => {
  assert.match(indexHtml, /href="\/play\?practice=1">先试玩/);
  assert.match(playHtml, /id="practicePicker"/);
  assert.match(playHtml, /id="username"/);
  assert.doesNotMatch(playHtml, /id="(?:practiceButton|practiceNote|randomNameButton)"|试玩 10 秒|随机昵称/);
  assert.match(hostHtml, /id="qrImage"[\s\S]*?class="card lobby-panel"[\s\S]*?id="demoCanvas"/);
  assert.doesNotMatch(hostHtml, /试玩|领奖标记|已领奖/);
  assert.match(hostHtml, /id="startRoundButton"[^>]*disabled/);
});

test('suggestions are submitted privately and never listed back', () => {
  const modal = readAsset('feedback-modal.js');
  assert.match(modal, /提交成功，感谢反馈/);
  assert.doesNotMatch(modal, /feedbackList|大家提过的建议|renderList|loadList/);
  assert.doesNotMatch(serverJs, /app\.get\(\s*['"]\/api\/feedback/);
  assert.match(serverJs, /app\.post\(\s*['"]\/api\/feedback/);
});

test('a phone remembers its random id and last nickname, the host page keeps one room per tab', () => {
  const play = readAsset('play.js');
  assert.doesNotMatch(play, /sessionStorage/);
  assert.match(play, /localStorage\.setItem\(CLIENT_STORAGE_KEY/);
  assert.match(play, /PLAYER_IDENTITY_TTL_MS = 6 \* 60 \* 60 \* 1000/);
  assert.match(readAsset('host.js'), /sessionStorage\.setItem\(HOST_STORAGE_KEY/);
});
