import { GAME_BY_ID, difficultyName, gameInstruction, seedFrom } from './game-core.js';
import { GAME_FACTORIES } from './games.js';

function drawTouch(context, point, pulse) {
  context.save();
  context.translate(point.x, point.y);
  context.lineWidth = 4;
  context.strokeStyle = '#fff';
  context.fillStyle = 'rgba(119, 20, 7, .42)';
  context.beginPath();
  context.arc(0, 0, 15 + pulse * 12, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.translate(0, 6 + pulse * 8);
  context.rotate(-0.3);
  context.beginPath();
  context.moveTo(-6, 35);
  context.lineTo(-6, 0);
  context.bezierCurveTo(-6, -9, 6, -9, 6, 0);
  context.lineTo(6, 17);
  context.quadraticCurveTo(32, 16, 32, 29);
  context.quadraticCurveTo(32, 44, 26, 54);
  context.lineTo(2, 54);
  context.lineTo(-18, 32);
  context.quadraticCurveTo(-22, 20, -6, 35);
  context.fillStyle = '#fff6d7';
  context.strokeStyle = '#60200e';
  context.fill();
  context.stroke();
  context.restore();
}

export function initDemo() {
  const panel = document.querySelector('#demoPanel');
  const lobby = panel.closest('.lobby-panel');
  const canvas = document.querySelector('#demoCanvas');
  const context = canvas.getContext('2d');
  const status = document.querySelector('#demoStatus');
  const progress = document.querySelector('#demoProgress');
  const replay = document.querySelector('#demoReplay');
  let frameId;
  let selected;

  function play() {
    cancelAnimationFrame(frameId);
    const { gameId, difficulty } = selected;
    const game = GAME_FACTORIES[gameId]({
      width: 390,
      height: 680,
      seed: seedFrom(gameId, 'demo'),
      easy: difficulty === 'easy',
      demo: true,
    });
    context.setTransform(2, 0, 0, 2, 0, 0);
    const started = performance.now();
    const hand = { x: 195, y: 420 };
    let previous = started;
    let lastTap = 0;
    let score = 0;
    const interval = gameId === 'match' ? 820 : gameId === 'cash' ? 330 : 620;
    const drag = gameId === 'catch';
    replay.disabled = true;

    function animate(now) {
      const elapsed = Math.max(0, (now - started) / 1000);
      const dt = Math.min(0.055, Math.max(0, (now - previous) / 1000));
      previous = now;
      score += game.update({ dt, elapsed, direction: 0 }) || 0;
      const target = game.demoTarget();
      const millis = elapsed * 1000;
      if (target) {
        const follow = 1 - Math.exp(-dt * 15);
        hand.x += (target.x - hand.x) * follow;
        hand.y += (target.y - hand.y) * follow;
        if (drag) {
          game.pointerMove(hand.x, hand.y);
        } else if (millis - lastTap >= interval && Math.hypot(target.x - hand.x, target.y - hand.y) < 22) {
          score += game.pointerDown(target.x, target.y) || 0;
          game.pointerUp();
          lastTap = millis;
        }
      }
      game.render(context);
      drawTouch(context, hand, drag ? 0.3 : Math.max(0, 1 - (millis - lastTap) / 280));
      progress.style.width = `${Math.min(100, elapsed * 10)}%`;
      const label = elapsed < 10 ? '演示得分' : '演示结束';
      status.textContent = `${label} ${score} 分 · 不计入排名`;
      if (elapsed < 10) {
        frameId = requestAnimationFrame(animate);
      } else {
        replay.disabled = false;
      }
    }
    frameId = requestAnimationFrame(animate);
  }

  replay.addEventListener('click', play);
  function close() {
    cancelAnimationFrame(frameId);
    panel.classList.add('hidden');
    lobby.classList.remove('showing-demo');
  }
  panel.querySelector('#demoClose').addEventListener('click', close);
  return {
    show(gameId, difficulty) {
      const catalog = GAME_BY_ID[gameId];
      selected = { gameId, difficulty };
      panel.querySelector('#demoMode').textContent = `演示 · ${difficultyName(difficulty)}模式`;
      panel.querySelector('#demoTitle').textContent = catalog.name;
      panel.querySelector('#demoInstruction').textContent = gameInstruction(catalog, difficulty);
      panel.querySelector('#demoScoring').textContent = catalog.hostHint;
      panel.classList.remove('hidden');
      lobby.classList.add('showing-demo');
      panel.querySelector('#demoClose').focus({ preventScroll: true });
      play();
    },
    close,
  };
}
