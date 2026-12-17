export const GAME_CATALOG = [
  {
    id: 'catch',
    icon: '金',
    name: '接元宝',
    preview: '/assets/previews/catch.webp',
    instruction: '左右拖动篮子，接住掉下来的金币和元宝',
    easyInstruction: '拖动加宽的篮子，慢慢接住掉落的金币和元宝',
    hostHint: '金币 1 分，元宝 2 分，接得越多排名越靠前。',
    playerHint: '拖动屏幕或按底角箭头',
  },
  {
    id: 'cash',
    icon: '钞',
    name: '点钞大赛',
    preview: '/assets/previews/cash.webp',
    instruction: '快速点击或滑动屏幕，比谁数得快',
    easyInstruction: '轻点屏幕或小幅来回滑动，每张得 1 分',
    hostHint: '每点一次或滑动一段距离计 1 张，操作最简单。',
    playerHint: '在屏幕上快速点击或来回滑动',
  },
  {
    id: 'mole',
    icon: '鼠',
    name: '福鼠出洞',
    preview: '/assets/previews/mole.webp',
    instruction: '福鼠冒头时，快速点中它',
    easyInstruction: '福鼠变大、停留更久，看准后轻点它',
    hostHint: '点中一只得 1 分，没有扣分，节奏轻快。',
    playerHint: '看到福鼠冒头，立刻点它',
  },
  {
    id: 'slice',
    icon: '果',
    name: '切福果',
    preview: '/assets/previews/slice.webp',
    instruction: '手指划过或轻点橘子、寿桃和金元宝',
    easyInstruction: '果子更大、落得更慢，轻点或划过都能得分',
    hostHint: '划中或点中一个得 1 分，金元宝得 2 分。',
    playerHint: '手指划过或轻点掉下来的福果',
  },
  {
    id: 'match',
    icon: '牌',
    name: '福牌配对',
    preview: '/assets/previews/match.webp',
    instruction: '翻开卡片，找出两个相同的福字',
    easyInstruction: '每副牌先亮 2 秒，记住位置，点两个相同的字',
    hostHint: '每配成一对得 10 分，配齐一副自动发新牌继续。',
    playerHint: '每次翻两张牌，配齐一副自动换新牌',
  },
];

export const GAME_BY_ID = Object.fromEntries(
  GAME_CATALOG.map((game) => [game.id, game]),
);

export function difficultyName(difficulty) {
  return difficulty === 'easy' ? '轻松' : '标准';
}

export function gameInstruction(catalog, difficulty) {
  return difficulty === 'easy' ? catalog.easyInstruction : catalog.instruction;
}

export function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

export function mulberry32(seed) {
  let state = seed >>> 0;

  return function nextRandom() {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFrom(gameId, roundId) {
  let hash = 2166136261;

  for (const character of `${gameId}:${roundId}`) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

export function fitCanvas(canvas) {
  const rectangle = canvas.getBoundingClientRect();
  const width = Math.max(1, rectangle.width);
  const height = Math.max(1, rectangle.height);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * pixelRatio);
  const pixelHeight = Math.round(height * pixelRatio);

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  const context = canvas.getContext('2d');
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  return { context, width, height, pixelRatio };
}

export function roundRectPath(context, x, y, width, height, radius) {
  const safeRadius = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + safeRadius, y);
  context.arcTo(x + width, y, x + width, y + height, safeRadius);
  context.arcTo(x + width, y + height, x, y + height, safeRadius);
  context.arcTo(x, y + height, x, y, safeRadius);
  context.arcTo(x, y, x + width, y, safeRadius);
  context.closePath();
}

export function drawIngot(context, x, y, scale = 1) {
  context.save();
  context.translate(x, y);
  context.scale(scale, scale);
  context.shadowColor = 'rgba(63, 14, 9, 0.3)';
  context.shadowBlur = 14;
  context.shadowOffsetY = 7;

  const bodyGradient = context.createLinearGradient(0, -18, 0, 26);
  bodyGradient.addColorStop(0, '#fff2a6');
  bodyGradient.addColorStop(0.45, '#ffd151');
  bodyGradient.addColorStop(1, '#d98713');

  context.fillStyle = bodyGradient;
  context.beginPath();
  context.moveTo(-31, -5);
  context.quadraticCurveTo(-27, 25, -9, 27);
  context.lineTo(9, 27);
  context.quadraticCurveTo(27, 25, 31, -5);
  context.quadraticCurveTo(27, -15, 15, -10);
  context.lineTo(-15, -10);
  context.quadraticCurveTo(-27, -15, -31, -5);
  context.closePath();
  context.fill();
  context.shadowColor = 'transparent';
  context.lineWidth = 3;
  context.strokeStyle = '#b96e0c';
  context.stroke();

  context.fillStyle = '#fff3a6';
  context.beginPath();
  context.ellipse(0, -10, 17, 7, 0, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = '#c37b11';
  context.lineWidth = 2;
  context.stroke();

  context.fillStyle = 'rgba(255,255,255,0.72)';
  context.beginPath();
  context.ellipse(-13, 5, 7, 3, -0.3, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

export function drawCoin(context, x, y, radius = 22) {
  context.save();
  context.translate(x, y);
  context.shadowColor = 'rgba(63, 14, 9, 0.25)';
  context.shadowBlur = 10;
  context.shadowOffsetY = 5;

  const gradient = context.createRadialGradient(
    -radius * 0.35,
    -radius * 0.4,
    radius * 0.12,
    0,
    0,
    radius,
  );
  gradient.addColorStop(0, '#fff7b8');
  gradient.addColorStop(0.45, '#ffd354');
  gradient.addColorStop(1, '#cc7b0b');
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.fill();
  context.shadowColor = 'transparent';
  context.lineWidth = Math.max(2, radius * 0.12);
  context.strokeStyle = '#b76909';
  context.stroke();

  const hole = radius * 0.32;
  context.fillStyle = '#a62a15';
  context.fillRect(-hole, -hole, hole * 2, hole * 2);
  context.strokeStyle = '#ffe38b';
  context.lineWidth = Math.max(1.5, radius * 0.07);
  context.strokeRect(-hole, -hole, hole * 2, hole * 2);
  context.restore();
}

export function drawBasket(context, x, y, width, height) {
  context.save();
  context.translate(x, y);

  context.shadowColor = 'rgba(31, 7, 4, 0.32)';
  context.shadowBlur = 18;
  context.shadowOffsetY = 9;
  const bodyGradient = context.createLinearGradient(0, 0, 0, height);
  bodyGradient.addColorStop(0, '#cc4b26');
  bodyGradient.addColorStop(1, '#7e2112');
  context.fillStyle = bodyGradient;
  context.beginPath();
  context.moveTo(-width / 2, 0);
  context.lineTo(width / 2, 0);
  context.lineTo(width * 0.39, height);
  context.quadraticCurveTo(0, height + 10, -width * 0.39, height);
  context.closePath();
  context.fill();
  context.shadowColor = 'transparent';

  context.strokeStyle = 'rgba(255, 224, 137, 0.55)';
  context.lineWidth = 2;
  for (let row = 1; row <= 2; row += 1) {
    const rowY = (height / 3) * row;
    context.beginPath();
    context.moveTo(-width * (0.5 - row * 0.035), rowY);
    context.lineTo(width * (0.5 - row * 0.035), rowY);
    context.stroke();
  }

  context.fillStyle = 'rgba(35, 8, 5, 0.22)';
  context.beginPath();
  context.ellipse(0, 0, width / 2, height * 0.13, 0, 0, Math.PI * 2);
  context.fill();

  const rimGradient = context.createLinearGradient(
    -width / 2,
    0,
    width / 2,
    0,
  );
  rimGradient.addColorStop(0, '#ffd765');
  rimGradient.addColorStop(0.5, '#fff0a7');
  rimGradient.addColorStop(1, '#e39920');
  context.strokeStyle = rimGradient;
  context.lineWidth = Math.max(8, height * 0.17);
  context.lineCap = 'round';
  context.beginPath();
  context.moveTo(-width / 2, 0);
  context.lineTo(width / 2, 0);
  context.stroke();
  context.restore();
}

export function distanceToSegment(pointX, pointY, startX, startY, endX, endY) {
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY;

  if (lengthSquared === 0) {
    return Math.hypot(pointX - startX, pointY - startY);
  }

  const projection = clamp(
    ((pointX - startX) * deltaX + (pointY - startY) * deltaY) /
      lengthSquared,
    0,
    1,
  );
  const closestX = startX + projection * deltaX;
  const closestY = startY + projection * deltaY;
  return Math.hypot(pointX - closestX, pointY - closestY);
}
