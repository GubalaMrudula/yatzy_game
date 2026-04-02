/**
 * types/index.ts — Canonical type definitions for the Phaser game layer
 *
 * These types form the contract between all game systems (DiceSystem,
 * ScoreSystem, TurnSystem, AISystem) and the React bridge.
 *
 * Design rules:
 *  - All types are pure data — no class instances, no Phaser references
 *  - Safe to import in unit tests without loading Phaser
 *  - Exported from this single barrel so imports stay clean
 */

// ─── Game Config (passed from React into Phaser on game start) ──────────────

/** Configuration the React meta-layer provides when starting or resuming a game */
export type GameConfig = {
  /** DOM element ID the Phaser canvas will mount into */
  containerId: string;
  /** Active dice skin key — maps to a Phaser texture atlas name */
  skinId: string;
  /** AI difficulty — controls variance in the AI's expected-value decisions */
  difficulty: 'easy' | 'medium' | 'hard';
  /** Game mode */
  mode: 'solo' | 'vs-ai' | 'tutorial';
};

// ─── Dice ────────────────────────────────────────────────────────────────────

/** A single die within the current turn */
export type DieState = {
  /**
   * Stable index 0–4. Used to correlate die objects across rolls
   * so animations can track the same die through re-rolls.
   */
  id: number;
  /** Current face value — always an integer in [1, 6] */
  value: 1 | 2 | 3 | 4 | 5 | 6;
  /** Whether the player has held (locked) this die for the next roll */
  held: boolean;
};

// ─── Scoring ─────────────────────────────────────────────────────────────────

/**
 * All 13 Yatzy scoring categories.
 * Grouped here for readability; the actual scoring logic lives in ScoreSystem.
 */
export type ScoreCategory =
  // Upper section — score the sum of matching face values
  | 'ones'
  | 'twos'
  | 'threes'
  | 'fours'
  | 'fives'
  | 'sixes'
  // Combination categories
  | 'threeOfAKind'   // Sum of all dice if ≥3 match
  | 'fourOfAKind'    // Sum of all dice if ≥4 match
  | 'fullHouse'      // 25pts: three of one + two of another
  | 'smallStraight'  // 30pts: any four-value sequence
  | 'largeStraight'  // 40pts: five-value sequence
  | 'yatzy'          // 50pts: all five dice match (bonus 100pts if already scored)
  | 'chance';        // Sum of all dice, no conditions

/**
 * Score value for a single category:
 *  - null  = not yet scored (available to use)
 *  - number (including 0) = scored (cell is locked/used)
 */
export type ScoreEntry = number | null;

/** Complete scorecard for one player — one entry per category */
export type ScoreCard = Record<ScoreCategory, ScoreEntry>;

// ─── Turn State ───────────────────────────────────────────────────────────────

/** Identifies which player is currently acting */
export type PlayerSide = 'player' | 'ai';

/** Full snapshot of an in-progress turn — sufficient to restore from localStorage */
export type TurnState = {
  /** Who is making decisions this turn */
  currentPlayer: PlayerSide;
  /** Current round number, 1–13 */
  round: number;
  /**
   * How many rolls have been used this turn (0 = turn just started, 3 = must score).
   * Valid range: 0 | 1 | 2 | 3
   */
  rollsUsed: 0 | 1 | 2 | 3;
  /** Current state of all five dice */
  dice: DieState[];
};

// ─── Game Result (emitted to React on game end) ───────────────────────────────

/** Result payload sent through the bridge when a full 13-round game completes */
export type GameResult = {
  winner: PlayerSide | 'draw';
  playerScore: number;
  aiScore: number;
  /** Coins to credit to the player's wallet — calculated by the reward formula */
  coinsEarned: number;
  /** XP to add to the player's level progress */
  xpEarned: number;
};

// ─── Bridge Event Types ───────────────────────────────────────────────────────

/**
 * Discriminated union of every event React can dispatch INTO Phaser.
 * The bridge layer serialises these; Phaser scenes subscribe and handle them.
 */
export type ReactToGameEvent =
  | { type: 'GAME_START'; payload: Pick<GameConfig, 'mode' | 'difficulty' | 'skinId'> }
  | { type: 'GAME_PAUSE' }
  | { type: 'GAME_RESUME' }
  | { type: 'SKIN_CHANGED'; payload: { skinId: string } }
  | { type: 'SOUND_SETTING_CHANGED'; payload: { enabled: boolean } };

/**
 * Discriminated union of every event Phaser dispatches OUT to React.
 * React's GameCanvas component handles these and updates Zustand stores.
 */
export type GameToReactEvent =
  | { type: 'GAME_END'; payload: GameResult }
  | { type: 'COINS_EARNED'; payload: { amount: number; reason: string } }
  | { type: 'XP_EARNED'; payload: { amount: number } }
  /**
   * AD_REQUEST: Phaser cannot show ads directly — it delegates to React which
   * owns the ad SDK. onComplete is called once the ad is dismissed/rewarded.
   */
  | {
      type: 'AD_REQUEST';
      payload: { adType: 'rewarded' | 'interstitial'; onComplete: () => void };
    };
