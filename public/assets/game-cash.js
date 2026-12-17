import {
  clamp,
  mulberry32,
  roundRectPath,
} from './game-core.js';

export function createCashGame({ width, height, seed, easy = false }) {
  let currentWidth = width;
  let currentHeight = height;
  const random = mulberry32(seed);
  let pendingHits = 0;
  let pointerActive = false;
  let lastX = 0;
  let lastY = 0;
  let pulse = 0;
  let elapsedMs = 0;
  let nextAllowedHitAt = 0;
  const flyingBills = [];
  const sparkles = [];

  function scrubTo(x, y) {
    const distance = Math.hypot(x - lastX, y - lastY);
    if (distance >= (easy ? 4 : 8)) {
      pendingHits = 1;
      lastX = x;
      lastY = y;
    }
  }

  return {
    id: 'cash',
    supportsDirection: false,
    resize(nextWidth, nextHeight) {
      currentWidth = nextWidth;
      currentHeight = nextHeight;
    },
    pointerDown(x, y) {
      pointerActive = true;
      lastX = x;
      lastY = y;
      pendingHits = 1;
      pulse = 1;
    },
    pointerMove(x, y) {
      if (pointerActive) {
        scrubTo(x, y);
      }
    },
    pointerUp() {
      pointerActive = false;
    },
    demoTarget() {
      return { x: currentWidth / 2, y: currentHeight * 0.57 };
    },
    update({ dt, elapsed }) {
      elapsedMs = elapsed * 1000;
      pulse = Math.max(0, pulse - dt * (easy ? 2.8 : 4.5));
      let gainedScore = 0;

      if (pendingHits > 0 && elapsedMs >= nextAllowedHitAt) {
        pendingHits -= 1;
        gainedScore = 1;
        pulse = 1;
        nextAllowedHitAt = elapsedMs + 80;

        flyingBills.push({
          x: currentWidth * (0.38 + random() * 0.24),
          y: currentHeight * (0.62 + random() * 0.1),
          vx: (random() - 0.5) * 150,
          vy: -240 - random() * 110,
          rotation: (random() - 0.5) * 0.8,
          spin: (random() - 0.5) * 4.5,
          life: 0.8,
        });

        sparkles.push({
          x: currentWidth / 2,
          y: currentHeight * 0.54,
          life: 0.42,
        });
      }

      for (let index = flyingBills.length - 1; index >= 0; index -= 1) {
        const bill = flyingBills[index];
        const motion = dt * (easy ? 0.72 : 1);
        bill.x += bill.vx * motion;
        bill.y += bill.vy * motion;
        bill.vy += 290 * motion;
        bill.rotation += bill.spin * motion;
        bill.life -= motion;
        if (bill.life <= 0) {
          flyingBills.splice(index, 1);
        }
      }

      for (let index = sparkles.length - 1; index >= 0; index -= 1) {
        sparkles[index].life -= dt;
        if (sparkles[index].life <= 0) {
          sparkles.splice(index, 1);
        }
      }

      return gainedScore;
    },
    render(context) {
      const background = context.createLinearGradient(
        0,
        0,
        currentWidth,
        currentHeight,
      );
      background.addColorStop(0, '#8c1e0f');
      background.addColorStop(0.52, '#b72f18');
      background.addColorStop(1, '#6e160d');
      context.fillStyle = background;
      context.fillRect(0, 0, currentWidth, currentHeight);

      context.save();
      context.globalAlpha = 0.1;
      context.strokeStyle = '#ffe19a';
      context.lineWidth = 2;
      const spacing = 34;
      for (let x = -currentHeight; x < currentWidth + currentHeight; x += spacing) {
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x + currentHeight, currentHeight);
        context.stroke();
      }
      context.restore();

      const centerX = currentWidth / 2;
      const tableY = currentHeight * 0.57;
      const scale = clamp(currentWidth / 390, 0.82, 1.25) * (easy ? 1.18 : 1);
      const stackWidth = 176 * scale;
      const stackHeight = 112 * scale;

      context.save();
      context.translate(centerX, tableY);
      context.shadowColor = 'rgba(31, 7, 4, 0.35)';
      context.shadowBlur = 28;
      context.shadowOffsetY = 16;

      for (let layer = 5; layer >= 0; layer -= 1) {
        const layerY = layer * 11 * scale;
        const layerWidth = stackWidth - layer * 3 * scale;
        context.fillStyle = layer % 2 === 0 ? '#f6cf77' : '#e9b755';
        roundRectPath(
          context,
          -layerWidth / 2,
          -stackHeight / 2 + layerY,
          layerWidth,
          stackHeight,
          15 * scale,
        );
        context.fill();
        context.strokeStyle = '#a76217';
        context.lineWidth = 2;
        context.stroke();
      }

      context.shadowColor = 'transparent';
      const topGradient = context.createLinearGradient(
        -stackWidth / 2,
        0,
        stackWidth / 2,
        0,
      );
      topGradient.addColorStop(0, '#ffe99a');
      topGradient.addColorStop(0.52, '#ffd05c');
      topGradient.addColorStop(1, '#e7a22c');
      context.fillStyle = topGradient;
      roundRectPath(
        context,
        -stackWidth / 2,
        -stackHeight / 2,
        stackWidth,
        stackHeight,
        15 * scale,
      );
      context.fill();
      context.strokeStyle = '#a76217';
      context.lineWidth = 3;
      context.stroke();

      context.fillStyle = '#9d2816';
      context.font = `900 ${42 * scale}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText('100', 0, -1 * scale);
      context.restore();

      context.save();
      context.translate(centerX, currentHeight * 0.78);
      context.scale(1 + pulse * 0.1, 1 - pulse * 0.08);
      context.fillStyle = 'rgba(255, 246, 207, 0.95)';
      roundRectPath(
        context,
        -112 * scale,
        -34 * scale,
        224 * scale,
        68 * scale,
        34 * scale,
      );
      context.fill();
      context.fillStyle = '#8e2010';
      context.font = `900 ${23 * scale}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(easy ? '轻点或小幅滑动' : '快点这里 · 快速滑动', 0, 1);
      context.restore();

      for (const bill of flyingBills) {
        context.save();
        context.translate(bill.x, bill.y);
        context.rotate(bill.rotation);
        context.globalAlpha = clamp(bill.life / 0.8, 0, 1);
        context.fillStyle = '#d43e20';
        roundRectPath(context, -37, -21, 74, 42, 8);
        context.fill();
        context.strokeStyle = '#ffe292';
        context.lineWidth = 3;
        context.stroke();
        context.fillStyle = '#ffe292';
        context.font = '900 17px "PingFang SC", "Microsoft YaHei", sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText('100', 0, 1);
        context.restore();
      }

      for (const sparkle of sparkles) {
        context.save();
        context.globalAlpha = clamp(sparkle.life / 0.42, 0, 1);
        context.strokeStyle = '#fff2a3';
        context.lineWidth = 5;
        context.beginPath();
        context.arc(
          sparkle.x,
          sparkle.y,
          70 - sparkle.life * 90,
          0,
          Math.PI * 2,
        );
        context.stroke();
        context.restore();
      }
    },
  };
}
