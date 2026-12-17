import {
  clamp,
  distanceToSegment,
  drawIngot,
  mulberry32,
} from './game-core.js';

function drawOrange(context, x, y, radius) {
  context.save();
  context.translate(x, y);
  context.shadowColor = 'rgba(31, 7, 4, 0.26)';
  context.shadowBlur = 12;
  context.shadowOffsetY = 6;
  context.fillStyle = '#f28a22';
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.fill();
  context.shadowColor = 'transparent';
  context.strokeStyle = '#bd5810';
  context.lineWidth = 4;
  context.stroke();
  context.fillStyle = '#3d8b43';
  context.beginPath();
  context.ellipse(radius * 0.2, -radius * 0.88, radius * 0.34, radius * 0.15, -0.5, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = 'rgba(255,255,255,0.32)';
  context.beginPath();
  context.ellipse(-radius * 0.33, -radius * 0.34, radius * 0.22, radius * 0.11, -0.5, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function drawPeach(context, x, y, radius) {
  context.save();
  context.translate(x, y);
  context.shadowColor = 'rgba(31, 7, 4, 0.24)';
  context.shadowBlur = 12;
  context.shadowOffsetY = 6;
  const gradient = context.createRadialGradient(-radius * 0.35, -radius * 0.35, 3, 0, 0, radius * 1.2);
  gradient.addColorStop(0, '#ffe4da');
  gradient.addColorStop(0.45, '#ff9b9a');
  gradient.addColorStop(1, '#d95a68');
  context.fillStyle = gradient;
  context.beginPath();
  context.moveTo(0, -radius * 0.9);
  context.bezierCurveTo(radius * 0.25, -radius * 0.62, radius * 0.95, -radius * 0.3, radius * 0.7, radius * 0.46);
  context.bezierCurveTo(radius * 0.45, radius * 1.04, -radius * 0.45, radius * 1.04, -radius * 0.7, radius * 0.46);
  context.bezierCurveTo(-radius * 0.95, -radius * 0.3, -radius * 0.25, -radius * 0.62, 0, -radius * 0.9);
  context.fill();
  context.shadowColor = 'transparent';
  context.strokeStyle = '#c34e5e';
  context.lineWidth = 3;
  context.stroke();
  context.fillStyle = '#4a954d';
  context.beginPath();
  context.ellipse(radius * 0.28, -radius * 0.84, radius * 0.38, radius * 0.14, 0.45, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

export function createSliceGame({
  width,
  height,
  seed,
  easy = false,
  initialElapsedMs = 0,
}) {
  let currentWidth = width;
  let currentHeight = height;
  const random = mulberry32(seed);
  const speed = easy ? 0.68 : 1;
  let elapsedMs = initialElapsedMs;
  let nextSpawnAt = initialElapsedMs + 120;
  let pointerActive = false;
  let lastPointer = null;
  const items = [];
  const bursts = [];
  const trail = [];

  function spawnItem(preferredHalf = null) {
    const roll = random();
    const type = roll < 0.22 ? 'ingot' : roll < 0.62 ? 'peach' : 'orange';
    const radius = (type === 'ingot' ? 29 : type === 'peach' ? 27 : 24) * (easy ? 1.3 : 1);
    const minX = radius + 18;
    const maxX = Math.max(minX + 10, currentWidth - radius - 18);
    const midX = (minX + maxX) / 2;
    let x;
    if (preferredHalf === 0) {
      x = minX + random() * Math.max(10, midX - minX - 10);
    } else if (preferredHalf === 1) {
      x = midX + 10 + random() * Math.max(10, maxX - midX - 10);
    } else {
      x = minX + random() * (maxX - minX);
    }
    items.push({
      x,
      y: -radius - 10 - random() * 26,
      radius,
      type,
      value: type === 'ingot' ? 2 : 1,
      velocityY: (clamp(currentHeight * 0.165, 150, 240) + random() * 68) * speed,
      velocityX: (random() - 0.5) * 92 * speed,
      rotation: (random() - 0.5) * 0.7,
      spin: (random() - 0.5) * 2.2,
      sliced: false,
    });
  }

  function markSliced(item) {
    item.sliced = true;
    bursts.push({
      x: item.x,
      y: item.y,
      color:
        item.type === 'ingot'
          ? '#ffd655'
          : item.type === 'peach'
            ? '#ff9da1'
            : '#f69a2f',
      value: item.value,
      life: 0.48,
      particles: Array.from({ length: 8 }, () => ({
        angle: random() * Math.PI * 2,
        speed: 75 + random() * 120,
      })),
    });
    return item.value;
  }

  function tapAt(x, y) {
    let gainedScore = 0;
    for (const item of items) {
      if (item.sliced) {
        continue;
      }

      if (Math.hypot(item.x - x, item.y - y) <= item.radius + 14) {
        gainedScore += markSliced(item);
      }
    }
    return gainedScore;
  }

  function sliceAlong(startX, startY, endX, endY) {
    if (Math.hypot(endX - startX, endY - startY) < 3) {
      return 0;
    }

    let gainedScore = 0;
    for (const item of items) {
      if (item.sliced) {
        continue;
      }

      const distance = distanceToSegment(
        item.x,
        item.y,
        startX,
        startY,
        endX,
        endY,
      );
      if (distance <= item.radius + 12) {
        gainedScore += markSliced(item);
      }
    }
    return gainedScore;
  }

  return {
    id: 'slice',
    supportsDirection: false,
    resize(nextWidth, nextHeight) {
      currentWidth = nextWidth;
      currentHeight = nextHeight;
    },
    pointerDown(x, y) {
      pointerActive = true;
      lastPointer = { x, y };
      const now = performance.now();
      trail.push({ x, y, at: now });
      const gained = tapAt(x, y);
      if (gained > 0) {
        trail.push({ x: x + 16, y: y - 10, at: now });
      }
      return gained;
    },
    pointerMove(x, y) {
      if (!pointerActive) {
        return 0;
      }

      const now = performance.now();
      trail.push({ x, y, at: now });
      if (trail.length > 22) {
        trail.shift();
      }

      const gained = lastPointer
        ? sliceAlong(lastPointer.x, lastPointer.y, x, y)
        : 0;
      lastPointer = { x, y };
      return gained;
    },
    pointerUp() {
      pointerActive = false;
      lastPointer = null;
    },
    demoTarget() {
      const fruit = items.find((item) => !item.sliced && item.y > 100 && item.y < currentHeight - 50);
      return fruit && { x: fruit.x, y: fruit.y };
    },
    update({ dt, elapsed }) {
      elapsedMs = elapsed * 1000;
      while (nextSpawnAt <= elapsedMs) {
        if (random() < 0.42) {
          spawnItem(0);
          spawnItem(1);
        } else {
          spawnItem();
        }
        nextSpawnAt += (245 + random() * 115) / speed;
      }

      for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index];
        item.x += item.velocityX * dt;
        item.y += item.velocityY * dt;
        item.rotation += item.spin * dt;

        if (item.x < item.radius) {
          item.x = item.radius;
          item.velocityX *= -1;
        } else if (item.x > currentWidth - item.radius) {
          item.x = currentWidth - item.radius;
          item.velocityX *= -1;
        }

        if (item.sliced || item.y - item.radius > currentHeight + 24) {
          items.splice(index, 1);
        }
      }

      for (let index = bursts.length - 1; index >= 0; index -= 1) {
        const burst = bursts[index];
        burst.life -= dt;
        for (const particle of burst.particles) {
          particle.distance =
            (particle.distance || 0) + particle.speed * dt;
        }
        if (burst.life <= 0) {
          bursts.splice(index, 1);
        }
      }

      const cutoff = performance.now() - 230;
      while (trail.length > 0 && trail[0].at < cutoff) {
        trail.shift();
      }

      return 0;
    },
    render(context) {
      const background = context.createLinearGradient(
        0,
        0,
        currentWidth,
        currentHeight,
      );
      background.addColorStop(0, '#6c180e');
      background.addColorStop(0.5, '#a92b18');
      background.addColorStop(1, '#da6326');
      context.fillStyle = background;
      context.fillRect(0, 0, currentWidth, currentHeight);

      context.save();
      context.globalAlpha = 0.1;
      context.strokeStyle = '#ffe393';
      context.lineWidth = 8;
      for (let index = 0; index < 6; index += 1) {
        context.beginPath();
        context.arc(
          currentWidth * 0.5,
          currentHeight * 0.12,
          65 + index * 45,
          0.15,
          Math.PI - 0.15,
        );
        context.stroke();
      }
      context.restore();

      for (const item of items) {
        context.save();
        context.translate(item.x, item.y);
        context.rotate(item.rotation);
        if (item.type === 'ingot') {
          drawIngot(context, 0, 0, item.radius / 25);
        } else if (item.type === 'peach') {
          drawPeach(context, 0, 0, item.radius);
        } else {
          drawOrange(context, 0, 0, item.radius);
        }
        context.restore();
      }

      if (trail.length > 1) {
        context.save();
        context.lineCap = 'round';
        context.lineJoin = 'round';
        for (let index = 1; index < trail.length; index += 1) {
          const current = trail[index];
          const previous = trail[index - 1];
          const age = clamp((performance.now() - current.at) / 230, 0, 1);
          context.globalAlpha = 1 - age;
          context.strokeStyle = '#fff6bd';
          context.lineWidth = Math.max(3, 14 * (1 - age));
          context.shadowColor = '#f6ba38';
          context.shadowBlur = 14;
          context.beginPath();
          context.moveTo(previous.x, previous.y);
          context.lineTo(current.x, current.y);
          context.stroke();
        }
        context.restore();
      }

      for (const burst of bursts) {
        const opacity = clamp(burst.life / 0.48, 0, 1);
        context.save();
        context.globalAlpha = opacity;
        context.fillStyle = burst.color;
        for (const particle of burst.particles) {
          const distance = particle.distance || 0;
          context.beginPath();
          context.arc(
            burst.x + Math.cos(particle.angle) * distance,
            burst.y + Math.sin(particle.angle) * distance,
            7 * opacity + 2,
            0,
            Math.PI * 2,
          );
          context.fill();
        }
        context.fillStyle = '#fff2a6';
        context.font = '900 27px "PingFang SC", "Microsoft YaHei", sans-serif';
        context.textAlign = 'center';
        context.fillText(
          `+${burst.value}`,
          burst.x,
          burst.y - (1 - opacity) * 52,
        );
        context.restore();
      }
    },
  };
}
