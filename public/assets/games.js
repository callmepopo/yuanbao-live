import { createCatchGame } from './game-catch.js';
import { createCashGame } from './game-cash.js';
import { createMoleGame } from './game-mole.js';
import { createSliceGame } from './game-slice.js';
import { createMatchGame } from './game-match.js';

export const GAME_FACTORIES = {
  catch: createCatchGame,
  cash: createCashGame,
  mole: createMoleGame,
  slice: createSliceGame,
  match: createMatchGame,
};
