/**
 * AISystem — Expected-value Yatzy AI agent with three difficulty levels.
 *
 * Strategy:
 *   For each decision point the AI uses a 1-step expected-value lookahead:
 *
 *   Hold decision (when rolls remain):
 *     For each of the 32 possible hold subsets (bitmask over 5 dice),
 *     enumerate ALL possible re-roll outcomes (exact, not sampled) and compute
 *     E[best_score | hold_subset] = mean(max(score(cat, outcome)) for every outcome).
 *     Pick the subset with highest EV.
 *
 *   Category selection (when scoring):
 *     Pick the available category with the highest calculated score for the
 *     current dice. Greedy selection is optimal at scoring time because there
 *     are no more rolls to optimize.
 *
 * Difficulty:
 *   Hard   — pure EV; random chance = 0.
 *   Medium — 10% random_chance (occasionally makes a suboptimal decision).
 *   Easy   — 30% random_chance (frequently makes a suboptimal decision).
 *
 *   When a random action fires, holds are chosen randomly and category is
 *   chosen uniformly from available options.
 *
 * Testability:
 *   An injectable RNG is accepted in the constructor so that tests can produce
 *   fully deterministic AI behaviour.
 *
 * Complexity:
 *   Hold decision: O(32 × 6^k) where k = dice not held (max 7776 per mask).
 *   Full run: O(32 × 7776 × 13) ≈ 3.2M cheap arithmetic ops — < 1ms in JS.
 */

import type { DieState, ScoreCategory, GameConfig } from '../types';
import type { AvailableScores } from './ScoreSystem';
import { ScoreSystem } from './ScoreSystem';
import {
  DICE_COUNT,
  AI_EASY_RANDOM_CHANCE,
  AI_MEDIUM_RANDOM_CHANCE,
  AI_HARD_RANDOM_CHANCE,
} from '../constants';

type RandomFn = () => number;
type DieFace = DieState['value'];

/** Bitmask helpers — bit position `i` corresponds to `dice[i]`. */
const FULL_HOLD_MASK = (1 << DICE_COUNT) - 1; // 0b11111 = 31

export class AISystem {
  constructor(
    private readonly difficulty: GameConfig['difficulty'],
    private readonly rng: RandomFn = Math.random,
  ) {}

  // ─── Public API ───────────────────────────────────────────────────────────

  /**
   * Returns the set of die IDs to hold before the next roll.
   *
   * Call after each roll (when `rollsRemaining > 0`).
   * Returns a Set of die IDs (0-4) that the AI wants to keep held.
   *
   * An empty set means "re-roll all dice".
   * A set of all five IDs means "don't re-roll at all" (very rare with good dice).
   *
   * @param dice           - Current dice state from DiceSystem.
   * @param available      - Available (unfilled) categories from ScoreSystem.
   * @param rollsRemaining - Number of rolls left this turn (1 or 2).
   */
  selectHolds(
    dice: ReadonlyArray<DieState>,
    available: AvailableScores,
    rollsRemaining: number,
  ): Set<number> {
    if (rollsRemaining <= 0 || Object.keys(available).length === 0) {
      // Nothing to decide — hold everything.
      return new Set(dice.map((d) => d.id));
    }

    if (this.shouldActRandom()) {
      return this.randomHolds(dice);
    }

    return this.optimalHolds(dice, available);
  }

  /**
   * Returns the best category to score given the final dice state.
   *
   * Call when the AI must score (rollsUsed === 3 or explicitly scoring early).
   *
   * @param dice      - Current (final) dice state.
   * @param available - Available (unfilled) categories from ScoreSystem.
   */
  selectCategory(dice: ReadonlyArray<DieState>, available: AvailableScores): ScoreCategory {
    if (Object.keys(available).length === 0) {
      throw new Error('AISystem.selectCategory(): no available categories remain');
    }

    if (this.shouldActRandom()) {
      return this.randomCategory(available);
    }

    return this.optimalCategory(dice, available);
  }

  // ─── EV-optimal decisions ─────────────────────────────────────────────────

  /**
   * Iterates all 32 hold bitmasks, computes 1-step EV for each, returns the
   * set of die IDs corresponding to the mask with the highest EV.
   */
  private optimalHolds(
    dice: ReadonlyArray<DieState>,
    available: AvailableScores,
  ): Set<number> {
    let bestMask = FULL_HOLD_MASK; // default: hold everything
    let bestEv = -Infinity;

    for (let mask = 0; mask <= FULL_HOLD_MASK; mask++) {
      const ev = this.computeHoldEV(dice, mask, available);
      if (ev > bestEv) {
        bestEv = ev;
        bestMask = mask;
      }
    }

    return this.maskToIds(bestMask, dice);
  }

  /**
   * 1-step exact EV for a given hold bitmask.
   *
   * EV = mean( max( calculateScore(cat, outcome) | cat ∈ available ) )
   *      over all 6^k re-roll outcomes, where k = number of dice not held.
   */
  private computeHoldEV(
    dice: ReadonlyArray<DieState>,
    holdMask: number,
    available: AvailableScores,
  ): number {
    const categories = Object.keys(available) as ScoreCategory[];
    if (categories.length === 0) return 0;

    // Which positions are re-rolled.
    const rerollPositions: number[] = [];
    for (let i = 0; i < DICE_COUNT; i++) {
      if (!(holdMask & (1 << i))) {
        rerollPositions.push(i);
      }
    }

    let totalScore = 0;
    let outcomeCount = 0;

    // Build a mutable result buffer to avoid re-creating arrays per outcome.
    const resultBuffer = dice.map((d) => ({ ...d, held: false }));

    // Iterate every 6^k combination of face values for the re-rolled positions.
    for (const newFaces of this.rollOutcomes(rerollPositions.length)) {
      // Update only the re-rolled positions.
      for (let j = 0; j < rerollPositions.length; j++) {
        resultBuffer[rerollPositions[j]] = {
          ...resultBuffer[rerollPositions[j]],
          value: newFaces[j],
        };
      }

      // Best immediate score across all available categories.
      let best = 0;
      for (const cat of categories) {
        const s = ScoreSystem.calculateScore(cat, resultBuffer);
        if (s > best) best = s;
      }

      totalScore += best;
      outcomeCount++;
    }

    return outcomeCount > 0 ? totalScore / outcomeCount : 0;
  }

  /**
   * Greedy: picks the available category that yields the highest immediate
   * score for the given dice. Exact (no EV needed — no rolls remain).
   */
  private optimalCategory(
    dice: ReadonlyArray<DieState>,
    available: AvailableScores,
  ): ScoreCategory {
    let best: ScoreCategory | null = null;
    let bestScore = -1;

    for (const cat of Object.keys(available) as ScoreCategory[]) {
      const score = ScoreSystem.calculateScore(cat, dice);
      // Stable tie-breaker: lower-valued categories come first (consistent
      // with how a human would pick when scores are equal).
      if (score > bestScore) {
        bestScore = score;
        best = cat;
      }
    }

    return best!;
  }

  // ─── Random decisions (Easy / Medium noise) ───────────────────────────────

  /**
   * Returns true when the AI should make a random choice this action.
   * Probability is controlled by the difficulty constant.
   */
  private shouldActRandom(): boolean {
    switch (this.difficulty) {
      case 'easy':
        return this.rng() < AI_EASY_RANDOM_CHANCE;
      case 'medium':
        return this.rng() < AI_MEDIUM_RANDOM_CHANCE;
      case 'hard':
        return this.rng() < AI_HARD_RANDOM_CHANCE; // always 0
    }
  }

  /** Random hold: flip a coin per die. */
  private randomHolds(dice: ReadonlyArray<DieState>): Set<number> {
    const heldIds = new Set<number>();
    for (const die of dice) {
      if (this.rng() >= 0.5) {
        heldIds.add(die.id);
      }
    }
    return heldIds;
  }

  /** Random category: uniform over available options. */
  private randomCategory(available: AvailableScores): ScoreCategory {
    const cats = Object.keys(available) as ScoreCategory[];
    return cats[Math.floor(this.rng() * cats.length)];
  }

  // ─── Utilities ────────────────────────────────────────────────────────────

  /**
   * Generates all tuples of `count` face values [1..6].
   * Exact enumeration: 6^count total tuples (max 7776 for 5 dice).
   *
   * Using a generator avoids materialising the full list in memory.
   */
  private *rollOutcomes(count: number): Generator<DieFace[]> {
    if (count === 0) {
      yield [];
      return;
    }
    for (let face = 1; face <= 6; face++) {
      for (const rest of this.rollOutcomes(count - 1)) {
        yield [face as DieFace, ...rest];
      }
    }
  }

  /** Converts a hold bitmask to the set of die IDs at those positions. */
  private maskToIds(mask: number, dice: ReadonlyArray<DieState>): Set<number> {
    const ids = new Set<number>();
    for (let i = 0; i < DICE_COUNT; i++) {
      if (mask & (1 << i)) {
        ids.add(dice[i].id);
      }
    }
    return ids;
  }
}
