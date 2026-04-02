/**
 * constants/index.ts — All game-wide magic numbers in one place
 *
 * Centralising constants here means:
 *  - Rebalancing (e.g. XP values) requires changes in one file only
 *  - Unit tests can import game rules without pulling in any Phaser code
 *  - Prevents silent bugs from duplicated literals with a typo
 */

// ─── Game Rules ───────────────────────────────────────────────────────────────

/** Total rounds in one complete game (standard Yatzy) */
export const TOTAL_ROUNDS = 13;

/** Maximum rolls a player is allowed per turn */
export const MAX_ROLLS_PER_TURN = 3;

/** Number of dice on the table */
export const DICE_COUNT = 5;

// ─── Scoring ──────────────────────────────────────────────────────────────────

/**
 * Upper section bonus: awarded when the sum of Ones through Sixes is ≥ 63.
 * 63 = average of 3× each number (1+1+1 … 6+6+6), so it requires no exceptional luck.
 */
export const UPPER_SECTION_BONUS_THRESHOLD = 63;
export const UPPER_SECTION_BONUS = 35;

/** Full House: fixed value regardless of which three/two appear */
export const FULL_HOUSE_SCORE = 25;

/** Small Straight: any 4-in-sequence (e.g. 1-2-3-4 or 3-4-5-6) */
export const SMALL_STRAIGHT_SCORE = 30;

/** Large Straight: all 5 dice form a sequence (1-2-3-4-5 or 2-3-4-5-6) */
export const LARGE_STRAIGHT_SCORE = 40;

/** Yatzy: all five dice show the same face */
export const YATZY_SCORE = 50;

/**
 * Yatzy bonus: if a player already scored Yatzy (50pts) and rolls another,
 * they receive +100 on top of whichever other category they choose (joker rule).
 */
export const YATZY_BONUS_SCORE = 100;

// ─── Rewards ──────────────────────────────────────────────────────────────────

/** XP awarded for winning a game */
export const XP_WIN = 100;

/** XP awarded even when losing — keeps progression feel for all players */
export const XP_LOSE = 30;

/** Bonus XP for rolling a Yatzy at any point during a game */
export const XP_YATZY_BONUS = 50;

/** Coins awarded for winning */
export const COINS_WIN = 50;

/** Coins awarded for losing */
export const COINS_LOSE = 10;

/** Bonus coins for rolling a Yatzy */
export const COINS_YATZY_BONUS = 25;

// ─── Canvas / Layout ──────────────────────────────────────────────────────────

/**
 * Logical canvas dimensions (portrait 9:16).
 * Phaser Scale.FIT scales this to fit the device; all positions
 * in scene code should use these values, not real pixel dimensions.
 */
export const CANVAS_WIDTH = 480;
export const CANVAS_HEIGHT = 854;

/** Target frame rate — ties into Phaser's timeStep and animation durations */
export const TARGET_FPS = 60;

// ─── AI Behaviour ─────────────────────────────────────────────────────────────

/**
 * Probability [0–1] that the AI picks a random move instead of the optimal one.
 * This simulates mistakes, making Easy AI beatable by new players.
 */
export const AI_EASY_RANDOM_CHANCE = 0.3;
export const AI_MEDIUM_RANDOM_CHANCE = 0.1;
/** Hard: pure expected-value agent, never deviates */
export const AI_HARD_RANDOM_CHANCE = 0;

/**
 * Simulated thinking delay range (ms) shown before the AI acts.
 * Without this, instant AI moves break the illusion of a real opponent.
 */
export const AI_THINK_DELAY_MIN_MS = 800;
export const AI_THINK_DELAY_MAX_MS = 1500;

// ─── Animation Durations (ms) ─────────────────────────────────────────────────

/** Total duration of one dice roll animation */
export const DICE_ROLL_DURATION_MS = 600;

/** How long each die holds its "tumbling" state mid-animation */
export const DICE_TUMBLE_FRAME_MS = 80;

/** Duration of the score pop-up (+N) that floats to the score column */
export const SCORE_POPUP_DURATION_MS = 800;

/** Duration of the Yatzy celebration screen flash */
export const YATZY_FLASH_DURATION_MS = 1200;
