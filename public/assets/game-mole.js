import {
  clamp,
  mulberry32,
  roundRectPath,
} from './game-core.js';

function drawMiniStar(context, x, y, outerRadius, color) {
  const innerRadius = outerRadius * 0.45;
  context.save();
  context.translate(x, y);
  context.fillStyle = color;
  context.beginPath();
  for (let index = 0; index < 10; index += 1) {
    const angle = (index * Math.PI) / 5 - Math.PI / 2;
    const radius = index % 2 === 0 ? outerRadius : innerRadius;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (index === 0) {
      context.moveTo(px, py);
    } else {
      context.lineTo(px, py);
    }
  }
  context.closePath();
  context.fill();
  context.restore();
}

function drawMoleCharacter(context, target, hole, elapsedMs) {
  const age = elapsedMs - target.spawnAt;
  const remaining = target.expiresAt - elapsedMs;
  const riseProgress = clamp(age / 150, 0, 1);
  const hideProgress = clamp(remaining / 150, 0, 1);
  const popEase =
    riseProgress < 1
      ? 1 - Math.pow(1 - riseProgress, 3)
      : hideProgress < 1
        ? hideProgress
        : 1;

  const hitElapsed = target.hit ? elapsedMs - target.hitAt : 0;
  const hitBounce = target.hit
    ? 1 + Math.sin(clamp(hitElapsed / 140, 0, 1) * Math.PI) * 0.14
    : 1;
  const opacity = target.hit
    ? clamp(1 - hitElapsed / 270, 0, 1)
    : clamp(Math.min(riseProgress * 1.4, hideProgress * 1.4), 0.15, 1);

  const radius = target.radius * 0.88;
  const moleCenterY = hole.y + 8 - popEase * (radius * 0.88 + 10);
  const wobble = target.hit
    ? 0
    : Math.sin(age / 145 + target.slot * 1.3) * 0.05;

  // Clip along the curved lower rim of the hole pit so the mole blends seamlessly into the hole.
  context.save();
  context.beginPath();
  const holeRx = hole.cellWidth * 0.38;
  const holeRy = hole.radius * 0.48;
  context.moveTo(hole.x - holeRx, hole.y + 8);
  context.lineTo(hole.x - hole.cellWidth * 0.56, hole.y - radius * 2.5);
  context.lineTo(hole.x + hole.cellWidth * 0.56, hole.y - radius * 2.5);
  context.lineTo(hole.x + holeRx, hole.y + 8);
  context.ellipse(hole.x, hole.y + 8, holeRx, holeRy, 0, 0, Math.PI, false);
  context.closePath();
  context.clip();

  context.save();
  context.globalAlpha = opacity;
  context.translate(hole.x, moleCenterY);
  context.rotate(wobble);
  context.scale(
    hitBounce,
    target.hit ? 1 - (hitBounce - 1) * 0.45 : 1,
  );

  // Cute round ears (outer + pink inner)
  const earOffsetX = radius * 0.66;
  const earOffsetY = -radius * 0.56;
  const earRadius = radius * 0.31;
  for (const side of [-1, 1]) {
    context.save();
    context.translate(side * earOffsetX, earOffsetY);
    context.fillStyle = target.hit ? '#f8cf6e' : '#a95b27';
    context.beginPath();
    context.arc(0, 0, earRadius, 0, Math.PI * 2);
    context.fill();
    context.lineWidth = 3.5;
    context.strokeStyle = '#5c2a12';
    context.stroke();

    context.fillStyle = '#f8b4a6';
    context.beginPath();
    context.arc(0, earRadius * 0.08, earRadius * 0.56, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  // Plump rounded head + pear-shaped body extending smoothly deep into the hole
  const bodyGradient = context.createRadialGradient(
    -radius * 0.24,
    -radius * 0.34,
    radius * 0.14,
    0,
    radius * 0.12,
    radius * 1.38,
  );
  if (target.hit) {
    bodyGradient.addColorStop(0, '#fff7c4');
    bodyGradient.addColorStop(0.55, '#ffd773');
    bodyGradient.addColorStop(1, '#d8882c');
  } else {
    bodyGradient.addColorStop(0, '#e8a25d');
    bodyGradient.addColorStop(0.55, '#c67536');
    bodyGradient.addColorStop(1, '#8c451c');
  }

  context.fillStyle = bodyGradient;
  context.beginPath();
  context.moveTo(-radius * 1.0, radius * 1.55);
  context.bezierCurveTo(
    -radius * 1.06,
    radius * 0.42,
    -radius * 0.96,
    -radius * 0.92,
    0,
    -radius * 0.94,
  );
  context.bezierCurveTo(
    radius * 0.96,
    -radius * 0.92,
    radius * 1.06,
    radius * 0.42,
    radius * 1.0,
    radius * 1.55,
  );
  context.closePath();
  context.fill();
  context.lineWidth = 4;
  context.strokeStyle = '#5c2a12';
  context.stroke();

  // Soft cream belly patch
  context.fillStyle = '#fff0d1';
  context.beginPath();
  context.ellipse(0, radius * 0.56, radius * 0.58, radius * 0.52, 0, 0, Math.PI * 2);
  context.fill();

  // Cheek muzzle pillow
  context.fillStyle = '#fde6c2';
  context.beginPath();
  context.ellipse(0, radius * 0.07, radius * 0.48, radius * 0.3, 0, 0, Math.PI * 2);
  context.fill();

  // Rosy blush cheeks
  context.fillStyle = 'rgba(243, 114, 108, 0.52)';
  context.beginPath();
  context.ellipse(-radius * 0.46, radius * 0.04, radius * 0.16, radius * 0.1, 0, 0, Math.PI * 2);
  context.ellipse(radius * 0.46, radius * 0.04, radius * 0.16, radius * 0.1, 0, 0, Math.PI * 2);
  context.fill();

  // Cute whiskers
  context.strokeStyle = '#6e3418';
  context.lineWidth = 2;
  context.lineCap = 'round';
  for (const side of [-1, 1]) {
    context.beginPath();
    context.moveTo(side * radius * 0.38, radius * 0.02);
    context.lineTo(side * radius * 0.72, -radius * 0.04);
    context.moveTo(side * radius * 0.38, radius * 0.12);
    context.lineTo(side * radius * 0.7, radius * 0.17);
    context.stroke();
  }

  // Expressive eyes
  if (target.hit) {
    // Happy laughing ^ ^ eyes when tapped
    context.strokeStyle = '#471b0d';
    context.lineWidth = 3.5;
    context.lineCap = 'round';
    for (const side of [-1, 1]) {
      context.beginPath();
      context.arc(side * radius * 0.3, -radius * 0.16, radius * 0.13, Math.PI * 1.12, Math.PI * 1.88);
      context.stroke();
    }
    drawMiniStar(context, -radius * 0.55, -radius * 0.85, radius * 0.18, '#fff29c');
    drawMiniStar(context, radius * 0.58, -radius * 0.78, radius * 0.15, '#ffd452');
  } else {
    // Bright glossy eyes + playful brows
    for (const side of [-1, 1]) {
      const eyeX = side * radius * 0.3;
      const eyeY = -radius * 0.22;
      const eyeR = radius * 0.14;

      context.fillStyle = '#33140b';
      context.beginPath();
      context.arc(eyeX, eyeY, eyeR, 0, Math.PI * 2);
      context.fill();

      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(eyeX - eyeR * 0.32, eyeY - eyeR * 0.34, eyeR * 0.38, 0, Math.PI * 2);
      context.arc(eyeX + eyeR * 0.28, eyeY + eyeR * 0.28, eyeR * 0.16, 0, Math.PI * 2);
      context.fill();

      context.strokeStyle = '#5c2a12';
      context.lineWidth = 2.4;
      context.beginPath();
      context.arc(eyeX, eyeY - eyeR * 0.9, eyeR * 0.9, Math.PI * 1.15, Math.PI * 1.85);
      context.stroke();
    }
  }

  // Glossy pink nose
  context.fillStyle = '#e75b6d';
  context.beginPath();
  context.ellipse(0, -radius * 0.02, radius * 0.14, radius * 0.1, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = 'rgba(255, 255, 255, 0.72)';
  context.beginPath();
  context.ellipse(-radius * 0.04, -radius * 0.05, radius * 0.045, radius * 0.028, -0.3, 0, Math.PI * 2);
  context.fill();

  // Cute buck teeth + cheerful smile
  const toothW = radius * 0.13;
  const toothH = radius * 0.15;
  context.fillStyle = '#ffffff';
  context.strokeStyle = '#6e3418';
  context.lineWidth = 1.8;
  roundRectPath(context, -toothW - 0.5, radius * 0.13, toothW, toothH, 3);
  context.fill();
  context.stroke();
  roundRectPath(context, 0.5, radius * 0.13, toothW, toothH, 3);
  context.fill();
  context.stroke();

  context.strokeStyle = '#5c2a12';
  context.lineWidth = 2.6;
  context.beginPath();
  context.moveTo(0, radius * 0.08);
  context.lineTo(0, radius * 0.14);
  context.moveTo(-radius * 0.18, radius * 0.11);
  context.quadraticCurveTo(-radius * 0.08, radius * 0.19, 0, radius * 0.13);
  context.quadraticCurveTo(radius * 0.08, radius * 0.19, radius * 0.18, radius * 0.11);
  context.stroke();

  // Festive red-and-gold fortune cap on top of head
  context.save();
  context.translate(0, -radius * 0.78);
  const capW = radius * 0.58;
  const capH = radius * 0.34;
  const capGradient = context.createLinearGradient(0, -capH, 0, capH * 0.4);
  capGradient.addColorStop(0, '#e0391f');
  capGradient.addColorStop(1, '#9b1c0e');
  context.fillStyle = capGradient;
  context.beginPath();
  context.ellipse(0, 0, capW, capH, 0, Math.PI, Math.PI * 2);
  context.closePath();
  context.fill();
  context.lineWidth = 2.6;
  context.strokeStyle = '#f8cf63';
  context.stroke();

  // Golden cap brim band
  context.fillStyle = '#f8cf63';
  roundRectPath(context, -capW * 1.03, -capH * 0.12, capW * 2.06, capH * 0.34, 6);
  context.fill();
  context.strokeStyle = '#a86011';
  context.lineWidth = 1.6;
  context.stroke();

  // Top cap ornament (gold bead or tiny coin emblem by flavor)
  if (target.flavor === 1) {
    context.fillStyle = '#ffe586';
    context.beginPath();
    context.arc(0, -capH * 1.08, radius * 0.13, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#b4690e';
    context.lineWidth = 2;
    context.stroke();
    context.fillStyle = '#a62a15';
    context.fillRect(-radius * 0.04, -capH * 1.08 - radius * 0.04, radius * 0.08, radius * 0.08);
  } else {
    context.fillStyle = '#ffe586';
    context.beginPath();
    context.arc(0, -capH * 1.02, radius * 0.1, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#a86011';
    context.lineWidth = 1.8;
    context.stroke();
  }
  context.restore();

  // Small fortune medallion on belly (keeps face completely unobstructed)
  const charmY = radius * 0.56;
  const charmR = radius * 0.25;
  context.fillStyle = '#c42b17';
  context.beginPath();
  context.arc(0, charmY, charmR, 0, Math.PI * 2);
  context.fill();
  context.lineWidth = 2.5;
  context.strokeStyle = '#ffe082';
  context.stroke();

  context.fillStyle = '#ffec9e';
  context.font = `900 ${Math.round(charmR * 1.25)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText('福', 0, charmY + 1);

  context.restore();
  context.restore();
  return { popEase, opacity, radius };
}

function drawMolePaws(context, target, hole, metrics) {
  const { popEase, opacity, radius } = metrics;
  if (popEase <= 0.35) {
    return;
  }

  context.save();
  context.globalAlpha = opacity * clamp((popEase - 0.35) / 0.4, 0, 1);
  for (const side of [-1, 1]) {
    const pawX = hole.x + side * radius * 0.64;
    const pawY = hole.y + 8 + hole.radius * 0.44;
    context.fillStyle = target.hit ? '#ffd773' : '#d88a48';
    context.beginPath();
    context.ellipse(pawX, pawY, radius * 0.22, radius * 0.14, side * 0.16, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#5c2a12';
    context.lineWidth = 2.4;
    context.stroke();
    context.lineWidth = 1.6;
    context.beginPath();
    context.moveTo(pawX - radius * 0.06, pawY - radius * 0.04);
    context.lineTo(pawX - radius * 0.06, pawY + radius * 0.08);
    context.moveTo(pawX + radius * 0.06, pawY - radius * 0.04);
    context.lineTo(pawX + radius * 0.06, pawY + radius * 0.08);
    context.stroke();
  }
  context.restore();
}

export function createMoleGame({
  width,
  height,
  seed,
  easy = false,
  initialElapsedMs = 0,
}) {
  let currentWidth = width;
  let currentHeight = height;
  const random = mulberry32(seed);
  let elapsedMs = initialElapsedMs;
  let nextSpawnAt = initialElapsedMs + 240;
  let previousSlot = -1;
  let holes = [];
  const targets = [];
  const bursts = [];

  function layoutHoles() {
    const availableWidth = Math.min(currentWidth - 24, 540);
    const cellWidth = availableWidth / 3;
    const availableHeight = Math.min(currentHeight - 190, availableWidth * 1.12);
    const cellHeight = Math.max(116, availableHeight / 3);
    const boardHeight = cellHeight * 3;
    const startX = (currentWidth - availableWidth) / 2;
    const startY = Math.max(
      88,
      (currentHeight - boardHeight) / 2 + 12,
    );
    holes = [];

    for (let slot = 0; slot < 9; slot += 1) {
      const column = slot % 3;
      const row = Math.floor(slot / 3);
      holes.push({
        slot,
        x: startX + cellWidth * (column + 0.5),
        y: startY + cellHeight * (row + 0.52),
        radius: Math.min(cellWidth * 0.31, cellHeight * 0.3, 68) * (easy ? 1.2 : 1),
        cellWidth,
        cellHeight,
      });
    }
  }

  layoutHoles();

  function targetCenterY(target) {
    const hole = holes[target.slot];
    const age = elapsedMs - target.spawnAt;
    const remaining = target.expiresAt - elapsedMs;
    const riseProgress = clamp(age / 150, 0, 1);
    const hideProgress = clamp(remaining / 150, 0, 1);
    const popEase =
      riseProgress < 1
        ? 1 - Math.pow(1 - riseProgress, 3)
        : hideProgress < 1
          ? hideProgress
          : 1;
    const radius = target.radius * 0.86;
    const baseHoleY = hole ? hole.y : target.y + 15;
    return baseHoleY + 8 - popEase * (radius * 0.92 + 12);
  }

  function targetAt(x, y) {
    for (let index = targets.length - 1; index >= 0; index -= 1) {
      const target = targets[index];
      if (target.hit) {
        continue;
      }

      const centerY = targetCenterY(target);
      const distance = Math.hypot(x - target.x, y - centerY);
      if (distance <= target.radius * 1.18) {
        return target;
      }
    }

    return null;
  }

  return {
    id: 'mole',
    supportsDirection: false,
    resize(nextWidth, nextHeight) {
      currentWidth = nextWidth;
      currentHeight = nextHeight;
      layoutHoles();
      for (const target of targets) {
        const hole = holes[target.slot];
        if (hole) {
          target.x = hole.x;
          target.y = hole.y - 15;
          target.radius = hole.radius;
        }
      }
    },
    pointerDown(x, y) {
      const target = targetAt(x, y);
      if (!target) {
        return 0;
      }

      target.hit = true;
      target.hitAt = elapsedMs;
      bursts.push({
        x: target.x,
        y: targetCenterY(target) - 6,
        life: 0.48,
      });
      return 1;
    },
    pointerMove() {},
    pointerUp() {},
    demoTarget() {
      const target = targets.find((item) => !item.hit && elapsedMs - item.spawnAt > 240 && elapsedMs < item.expiresAt);
      return target && { x: target.x, y: targetCenterY(target) };
    },
    update({ dt, elapsed }) {
      elapsedMs = elapsed * 1000;

      while (nextSpawnAt <= elapsedMs) {
        const occupied = new Set(targets.map((target) => target.slot));
        const available = holes
          .map((hole) => hole.slot)
          .filter((slot) => !occupied.has(slot));

        if (available.length > 0 && targets.length < 3) {
          let slot = available[Math.floor(random() * available.length)];
          if (available.length > 1 && slot === previousSlot) {
            slot = available.find((candidate) => candidate !== previousSlot);
          }
          previousSlot = slot;
          const hole = holes[slot];
          const lifetime = (easy ? 1_850 : 1_050) + random() * 360;
          targets.push({
            slot,
            x: hole.x,
            y: hole.y - 15,
            radius: hole.radius,
            spawnAt: elapsedMs,
            expiresAt: elapsedMs + lifetime,
            hit: false,
            hitAt: null,
            flavor: Math.floor(random() * 3),
          });
        }

        nextSpawnAt += (easy ? 650 : 360) + random() * 125;
      }

      for (let index = targets.length - 1; index >= 0; index -= 1) {
        const target = targets[index];
        if (
          (target.hit && elapsedMs - target.hitAt > 270) ||
          elapsedMs > target.expiresAt + 180
        ) {
          targets.splice(index, 1);
        }
      }

      for (let index = bursts.length - 1; index >= 0; index -= 1) {
        bursts[index].life -= dt;
        if (bursts[index].life <= 0) {
          bursts.splice(index, 1);
        }
      }
    },
    render(context) {
      const background = context.createLinearGradient(
        0,
        0,
        0,
        currentHeight,
      );
      background.addColorStop(0, '#7d1a0e');
      background.addColorStop(0.58, '#b7371b');
      background.addColorStop(1, '#dc6d2c');
      context.fillStyle = background;
      context.fillRect(0, 0, currentWidth, currentHeight);

      context.save();
      context.globalAlpha = 0.14;
      context.fillStyle = '#ffe394';
      context.beginPath();
      context.arc(currentWidth * 0.16, currentHeight * 0.16, 120, 0, Math.PI * 2);
      context.arc(currentWidth * 0.85, currentHeight * 0.28, 95, 0, Math.PI * 2);
      context.fill();
      context.restore();

      const targetBySlot = new Map(targets.map((target) => [target.slot, target]));

      for (const hole of holes) {
        // 1. Hole shadow and deep pit
        context.save();
        context.translate(hole.x, hole.y + 8);
        context.fillStyle = 'rgba(55, 18, 10, 0.24)';
        context.beginPath();
        context.ellipse(
          0,
          hole.radius * 0.48,
          hole.cellWidth * 0.43,
          hole.radius * 0.5,
          0,
          0,
          Math.PI * 2,
        );
        context.fill();

        context.fillStyle = '#4a170d';
        context.beginPath();
        context.ellipse(
          0,
          0,
          hole.cellWidth * 0.39,
          hole.radius * 0.5,
          0,
          0,
          Math.PI * 2,
        );
        context.fill();
        context.strokeStyle = '#e8a52f';
        context.lineWidth = 5;
        context.stroke();

        context.fillStyle = '#280a06';
        context.beginPath();
        context.ellipse(
          0,
          -1,
          hole.cellWidth * 0.33,
          hole.radius * 0.36,
          0,
          0,
          Math.PI * 2,
        );
        context.fill();
        context.restore();

        // 2. Mole emerging from this hole
        const target = targetBySlot.get(hole.slot);
        const moleMetrics = target
          ? drawMoleCharacter(context, target, hole, elapsedMs)
          : null;

        // 3. Front golden rim arc to give natural depth
        context.save();
        context.translate(hole.x, hole.y + 8);
        context.strokeStyle = '#f2b844';
        context.lineWidth = 5.5;
        context.lineCap = 'round';
        context.beginPath();
        context.ellipse(
          0,
          0,
          hole.cellWidth * 0.39,
          hole.radius * 0.5,
          0,
          0.12,
          Math.PI - 0.12,
        );
        context.stroke();
        context.restore();

        // 4. Little paws resting on the front golden rim
        if (target && moleMetrics) {
          drawMolePaws(context, target, hole, moleMetrics);
        }
      }

      for (const burst of bursts) {
        const progress = 1 - burst.life / 0.48;
        context.save();
        context.globalAlpha = clamp(burst.life / 0.48, 0, 1);
        context.strokeStyle = '#fff2a4';
        context.lineWidth = 5;
        context.beginPath();
        context.arc(
          burst.x,
          burst.y,
          20 + progress * 50,
          0,
          Math.PI * 2,
        );
        context.stroke();
        drawMiniStar(
          context,
          burst.x - 24 - progress * 22,
          burst.y - 14 - progress * 24,
          9 * (1 - progress * 0.4),
          '#fff099',
        );
        drawMiniStar(
          context,
          burst.x + 26 + progress * 20,
          burst.y - 10 - progress * 26,
          8 * (1 - progress * 0.4),
          '#ffd24d',
        );
        context.fillStyle = '#fff2a4';
        context.strokeStyle = '#7b1b0e';
        context.lineWidth = 4;
        context.font = '900 28px "PingFang SC", "Microsoft YaHei", sans-serif';
        context.textAlign = 'center';
        context.strokeText('+1', burst.x, burst.y - progress * 42);
        context.fillText('+1', burst.x, burst.y - progress * 42);
        context.restore();
      }
    },
  };
}
