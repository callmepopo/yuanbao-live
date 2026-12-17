import {
  clamp,
  mulberry32,
  roundRectPath,
} from './game-core.js';

const SYMBOLS = ['福', '禄', '寿', '喜', '财', '安'];

export function createMatchGame({ width, height, seed, easy = false, initialElapsedMs = 0, demo = false }) {
  let currentWidth = width;
  let currentHeight = height;
  const random = mulberry32(seed);
  function createShuffledCards() {
    const deck = [];
    for (let pairId = 0; pairId < SYMBOLS.length; pairId += 1) {
      deck.push({ pairId, symbol: SYMBOLS[pairId] });
      deck.push({ pairId, symbol: SYMBOLS[pairId] });
    }
    for (let index = deck.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(random() * (index + 1));
      [deck[index], deck[swapIndex]] = [deck[swapIndex], deck[index]];
    }
    return deck.map((card) => ({
      ...card,
      revealed: false,
      matched: false,
      matchedAt: null,
    }));
  }

  let cards = createShuffledCards();
  let firstIndex = null;
  let pendingPair = null;
  let lockUntilMs = 0;
  let resetDeckAt = null;
  let deckNumber = 1;
  let pendingNotice = null;
  let pendingSound = null;
  let elapsedMs = initialElapsedMs;
  let previewUntil = easy ? 2_000 : 0;
  let matches = 0;
  let layout = [];

  function layoutCards() {
    const columns = 4;
    const rows = 3;
    const paddingX = easy ? 6 : 15;
    const availableWidth = Math.min(currentWidth - paddingX * 2, 560);
    const gap = easy ? 5 : clamp(availableWidth * 0.024, 7, 12);
    const cardWidth = (availableWidth - gap * (columns - 1)) / columns;
    const maxCardHeight = (currentHeight - 195) / rows - gap;
    const cardHeight = easy
      ? clamp(maxCardHeight, 56, cardWidth * 1.55)
      : clamp(maxCardHeight, 112, cardWidth * 1.36);
    const boardWidth = cardWidth * columns + gap * (columns - 1);
    const boardHeight = cardHeight * rows + gap * (rows - 1);
    const startX = (currentWidth - boardWidth) / 2;
    const startY = Math.max(88, (currentHeight - boardHeight) / 2 + 20);
    layout = [];

    for (let index = 0; index < cards.length; index += 1) {
      const column = index % columns;
      const row = Math.floor(index / columns);
      layout.push({
        x: startX + column * (cardWidth + gap),
        y: startY + row * (cardHeight + gap),
        width: cardWidth,
        height: cardHeight,
      });
    }
  }

  layoutCards();

  return {
    id: 'match',
    supportsDirection: false,
    resize(nextWidth, nextHeight) {
      currentWidth = nextWidth;
      currentHeight = nextHeight;
      layoutCards();
    },
    pointerDown(x, y) {
      if (elapsedMs < lockUntilMs || resetDeckAt !== null) {
        return 0;
      }

      const cardIndex = layout.findIndex(
        (rectangle) =>
          x >= rectangle.x &&
          x <= rectangle.x + rectangle.width &&
          y >= rectangle.y &&
          y <= rectangle.y + rectangle.height,
      );
      if (cardIndex < 0) {
        return 0;
      }

      const card = cards[cardIndex];
      if (card.revealed || card.matched) {
        return 0;
      }

      card.revealed = true;
      if (firstIndex === null) {
        firstIndex = cardIndex;
        pendingSound = 'flip';
        return 0;
      }

      const firstCard = cards[firstIndex];
      if (firstCard.pairId === card.pairId) {
        firstCard.matched = true;
        card.matched = true;
        firstCard.matchedAt = elapsedMs;
        card.matchedAt = elapsedMs;
        firstIndex = null;
        matches += 1;
        if (matches === SYMBOLS.length) {
          resetDeckAt = elapsedMs + 420;
          pendingNotice = `配齐第 ${deckNumber} 副！换新牌继续`;
        }
        return 10;
      }

      pendingPair = [firstIndex, cardIndex];
      lockUntilMs = elapsedMs + (easy ? 950 : 650);
      firstIndex = null;
      pendingSound = 'miss';
      return 0;
    },
    pointerMove() {},
    pointerUp() {},
    demoTarget() {
      if (!demo || resetDeckAt !== null) {
        return null;
      }
      const index = cards.findIndex((card) => !card.revealed && !card.matched &&
        (firstIndex === null || card.pairId === cards[firstIndex].pairId));
      const chosen = layout[index];
      return chosen && { x: chosen.x + chosen.width / 2, y: chosen.y + chosen.height / 2 };
    },
    consumeNotice() {
      const notice = pendingNotice;
      pendingNotice = null;
      return notice;
    },
    consumeSound() {
      const cue = pendingSound;
      pendingSound = null;
      return cue;
    },
    update({ elapsed }) {
      elapsedMs = elapsed * 1000;
      if (pendingPair && elapsedMs >= lockUntilMs) {
        for (const cardIndex of pendingPair) {
          cards[cardIndex].revealed = false;
        }
        pendingPair = null;
      }
      if (resetDeckAt !== null && elapsedMs >= resetDeckAt) {
        cards = createShuffledCards();
        firstIndex = null;
        pendingPair = null;
        lockUntilMs = 0;
        resetDeckAt = null;
        previewUntil = easy ? elapsedMs + 2_000 : 0;
        matches = 0;
        deckNumber += 1;
      }
    },
    isComplete() {
      return false;
    },
    render(context, { countdown = false } = {}) {
      const background = context.createLinearGradient(
        0,
        0,
        0,
        currentHeight,
      );
      background.addColorStop(0, '#75180f');
      background.addColorStop(0.55, '#aa2d18');
      background.addColorStop(1, '#d56728');
      context.fillStyle = background;
      context.fillRect(0, 0, currentWidth, currentHeight);

      context.save();
      context.globalAlpha = 0.1;
      context.fillStyle = '#ffe39a';
      for (let index = 0; index < 18; index += 1) {
        const x = ((index * 71) % 101) / 100 * currentWidth;
        const y = ((index * 43) % 97) / 100 * currentHeight;
        context.beginPath();
        context.arc(x, y, 5 + (index % 3) * 3, 0, Math.PI * 2);
        context.fill();
      }
      context.restore();

      for (let index = 0; index < cards.length; index += 1) {
        const card = cards[index];
        const rectangle = layout[index];
        const pop = card.matchedAt
          ? 1 + clamp(1 - (elapsedMs - card.matchedAt) / 260, 0, 1) * 0.07
          : 1;

        context.save();
        context.translate(
          rectangle.x + rectangle.width / 2,
          rectangle.y + rectangle.height / 2,
        );
        context.scale(pop, pop);
        context.translate(-rectangle.width / 2, -rectangle.height / 2);

        context.shadowColor = 'rgba(31, 7, 4, 0.28)';
        context.shadowBlur = 16;
        context.shadowOffsetY = 8;

        if (card.revealed || card.matched || (!countdown && elapsedMs < previewUntil)) {
          context.fillStyle = card.matched ? '#ffe17c' : '#fff8df';
          roundRectPath(
            context,
            0,
            0,
            rectangle.width,
            rectangle.height,
            17,
          );
          context.fill();
          context.shadowColor = 'transparent';
          context.strokeStyle = card.matched ? '#c97a0e' : '#d4a04b';
          context.lineWidth = card.matched ? 4 : 2.5;
          context.stroke();

          context.fillStyle = '#9e2415';
          context.font = `900 ${easy ? Math.min(rectangle.width * 0.66, 64) : Math.min(rectangle.width * 0.53, 52)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
          context.textAlign = 'center';
          context.textBaseline = 'middle';
          context.fillText(
            card.symbol,
            rectangle.width / 2,
            rectangle.height / 2 + 2,
          );
        } else {
          const backGradient = context.createLinearGradient(
            0,
            0,
            rectangle.width,
            rectangle.height,
          );
          backGradient.addColorStop(0, '#c8371d');
          backGradient.addColorStop(1, '#861d0f');
          context.fillStyle = backGradient;
          roundRectPath(
            context,
            0,
            0,
            rectangle.width,
            rectangle.height,
            17,
          );
          context.fill();
          context.shadowColor = 'transparent';
          context.strokeStyle = '#f3c85b';
          context.lineWidth = 3;
          context.stroke();

          context.strokeStyle = 'rgba(255, 226, 142, 0.54)';
          context.lineWidth = 2;
          roundRectPath(
            context,
            8,
            8,
            rectangle.width - 16,
            rectangle.height - 16,
            11,
          );
          context.stroke();

          context.fillStyle = '#ffd65d';
          context.font = `900 ${Math.min(rectangle.width * 0.46, 42)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
          context.textAlign = 'center';
          context.textBaseline = 'middle';
          context.fillText(
            '吉',
            rectangle.width / 2,
            rectangle.height / 2 + 2,
          );
        }
        context.restore();
      }
    },
  };
}
