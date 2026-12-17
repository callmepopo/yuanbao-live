import {
  clamp,
  drawBasket,
  drawCoin,
  drawIngot,
  mulberry32,
} from './game-core.js';

export function createCatchGame({
  width,
  height,
  seed,
  easy = false,
  initialElapsedMs = 0,
}) {
  let currentWidth = width;
  let currentHeight = height;
  const random = mulberry32(seed);
  const speed = easy ? 0.66 : 1;
  const basketWidth = (size) => easy ? clamp(size * 0.39, 112, 165) : clamp(size * 0.27, 88, 118);
  const basket = {
    x: width / 2,
    targetX: width / 2,
    y: Math.max(180, height - 166),
    width: basketWidth(width),
    height: 54,
  };
  let nextSpawnAt = initialElapsedMs + 80;
  let elapsedMs = initialElapsedMs;
  const items = [];
  const effects = [];

  function spawnItem(rush, preferredHalf = null) {
    const isIngot = random() < 0.28;
    const itemRadius = (isIngot ? 25 : 19) * (easy ? 1.2 : 1);
    const minX = itemRadius + 6;
    const maxX = Math.max(minX + 10, currentWidth - itemRadius - 6);
    const midX = (minX + maxX) / 2;
    let x;
    if (preferredHalf === 0) {
      x = minX + random() * Math.max(10, midX - minX - 8);
    } else if (preferredHalf === 1) {
      x = midX + 8 + random() * Math.max(10, maxX - midX - 8);
    } else {
      x = minX + random() * (maxX - minX);
    }

    items.push({
      x,
      y: -40 - random() * 28,
      radius: itemRadius,
      type: isIngot ? 'ingot' : 'coin',
      value: isIngot ? 2 : 1,
      velocityY: speed * (
        currentHeight * (0.4 + rush * 0.13) +
        random() * (currentHeight * 0.12) +
        (isIngot ? 35 : 0)),
      gravity: currentHeight * 0.24 * speed ** 2,
      rotation: (random() - 0.5) * 1.2,
      spin: (random() - 0.5) * 4.2,
      caught: false,
    });
  }

  function moveTarget(x) {
    basket.targetX = clamp(
      x,
      basket.width / 2 + 8,
      currentWidth - basket.width / 2 - 8,
    );
  }

  return {
    id: 'catch',
    supportsDirection: true,
    resize(nextWidth, nextHeight) {
      currentWidth = nextWidth;
      currentHeight = nextHeight;
      basket.width = basketWidth(nextWidth);
      basket.height = 54;
      basket.y = Math.max(180, nextHeight - 166);
      basket.x = clamp(
        basket.x,
        basket.width / 2 + 8,
        nextWidth - basket.width / 2 - 8,
      );
      moveTarget(basket.targetX);
    },
    pointerDown(x) {
      moveTarget(x);
    },
    pointerMove(x) {
      moveTarget(x);
    },
    pointerUp() {},
    demoTarget() {
      const next = items.find((item) => item.y <= basket.y);
      return { x: next?.x ?? currentWidth / 2, y: basket.y + 24 };
    },
    update({ dt, elapsed, direction }) {
      elapsedMs = elapsed * 1000;
      const rush = clamp(elapsed / 25, 0, 1);

      if (direction !== 0) {
        moveTarget(basket.targetX + direction * 820 * dt);
      }

      basket.x += (basket.targetX - basket.x) * Math.min(1, dt * 20);

      while (nextSpawnAt <= elapsedMs) {
        if (random() < 0.22 + rush * 0.1) {
          spawnItem(rush, 0);
          spawnItem(rush, 1);
        } else {
          spawnItem(rush);
        }
        nextSpawnAt += (240 - rush * 70 + random() * 80) / speed;
      }

      let gainedScore = 0;

      for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index];
        const prevY = item.y;
        item.velocityY += item.gravity * dt;
        item.y += item.velocityY * dt;
        item.rotation += item.spin * dt;
        const basketTop = basket.y - 13;
        const basketBottom = basket.y + 34;
        const withinCatchBand =
          Math.max(prevY, item.y) + item.radius >= basketTop &&
          Math.min(prevY, item.y) - item.radius <= basketBottom;
        const withinBasket =
          Math.abs(item.x - basket.x) <=
          basket.width / 2 + item.radius * 0.25;

        if (!item.caught && withinCatchBand && withinBasket) {
          item.caught = true;
          gainedScore += item.value;
          effects.push({
            x: item.x,
            y: item.y,
            value: item.value,
            life: 0.75,
          });
        }

        if (item.y - item.radius > currentHeight + 24 || item.caught) {
          items.splice(index, 1);
        }
      }

      for (let index = effects.length - 1; index >= 0; index -= 1) {
        effects[index].life -= dt;
        effects[index].y -= 52 * dt;
        if (effects[index].life <= 0) {
          effects.splice(index, 1);
        }
      }

      return gainedScore;
    },
    render(context) {
      const background = context.createLinearGradient(
        0,
        0,
        0,
        currentHeight,
      );
      background.addColorStop(0, '#73170e');
      background.addColorStop(0.55, '#b73019');
      background.addColorStop(1, '#d75123');
      context.fillStyle = background;
      context.fillRect(0, 0, currentWidth, currentHeight);

      context.save();
      context.globalAlpha = 0.09;
      context.strokeStyle = '#ffe394';
      context.lineWidth = 12;
      for (let index = 0; index < 5; index += 1) {
        const radius = 80 + index * 34;
        context.beginPath();
        context.arc(currentWidth * 0.5, currentHeight * 0.04, radius, 0, Math.PI * 2);
        context.stroke();
      }
      context.restore();

      for (const item of items) {
        const streakLength = clamp((item.velocityY - 220) * 0.09, 14, 54);
        context.save();
        const streak = context.createLinearGradient(
          item.x,
          item.y - streakLength,
          item.x,
          item.y,
        );
        streak.addColorStop(0, 'rgba(255, 240, 165, 0)');
        streak.addColorStop(
          1,
          item.type === 'ingot'
            ? 'rgba(255, 224, 118, 0.36)'
            : 'rgba(255, 236, 158, 0.24)',
        );
        context.fillStyle = streak;
        context.beginPath();
        context.moveTo(item.x - item.radius * 0.55, item.y);
        context.lineTo(item.x + item.radius * 0.55, item.y);
        context.lineTo(item.x, item.y - streakLength);
        context.closePath();
        context.fill();
        context.restore();

        context.save();
        context.translate(item.x, item.y);
        context.rotate(item.rotation);
        if (item.type === 'ingot') {
          drawIngot(context, 0, 0, item.radius / 25);
        } else {
          drawCoin(context, 0, 0, item.radius);
        }
        context.restore();
      }

      drawBasket(
        context,
        basket.x,
        basket.y,
        basket.width,
        basket.height,
      );

      context.save();
      context.textAlign = 'center';
      context.font =
        '900 25px "PingFang SC", "Microsoft YaHei", sans-serif';
      for (const effect of effects) {
        context.globalAlpha = clamp(effect.life / 0.75, 0, 1);
        context.fillStyle = '#fff3a8';
        context.strokeStyle = '#7b1b0e';
        context.lineWidth = 5;
        context.strokeText(`+${effect.value}`, effect.x, effect.y);
        context.fillText(`+${effect.value}`, effect.x, effect.y);
      }
      context.restore();
    },
  };
}
