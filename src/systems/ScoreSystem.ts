/**
 * ScoreSystem — Pure Yatzy scoring logic with no Phaser dependency.
 *
 * Manages two scorecards (player + AI), calculates valid scores for all 13
 * categories, and tracks totals including the upper-section bonus.
 *
 * Architecture:
 *   GameScene owns one ScoreSystem instance per game.
 *   TurnSystem (Phase 4) calls scoreSystem.applyScore(side, category, dice)
 *     after the player or AI chooses a category.
 *   UIScene displays available categories by calling
 *     scoreSystem.getAvailableScores(dice) and rendering the list.
 *
 * Scoring rules:
 *   Upper section (ones–sixes): sum of matching dice.
 *   Upper bonus: +35 if upper section total ≥ 63.
 *   Three/Four of a kind: sum of ALL dice if condition met, else 0.
 *   Full House: 25 if three-of-one + two-of-another, else 0.
 *   Small Straight: 30 if any 4-in-sequence exists, else 0.
 *   Large Straight: 40 if all 5 dice form a sequence, else 0.
 *   Yatzy: 50 if all 5 dice match, else 0.
 *   Yatzy bonus: +100 if player already scored Yatzy and rolls another.
 *   Chance: sum of all dice, no conditions.
 */

import type { DieState, ScoreCard, ScoreCategory, PlayerSide } from '../types';
import {
  UPPER_SECTION_BONUS_THRESHOLD,
  UPPER_SECTION_BONUS,
  FULL_HOUSE_SCORE,
  SMALL_STRAIGHT_SCORE,
  LARGE_STRAIGHT_SCORE,
  YATZY_SCORE,
  YATZY_BONUS_SCORE,
} from '../constants';

// ─── Types ────────────────────────────────────────────────────────────────────

/** Result of getAvailableScores() — maps category → potential score. */
export type AvailableScores = Partial<Record<ScoreCategory, number>>;

/** Totals breakdown for one player. */
export type ScoreTotals = {
  upperSection: number;
  upperBonus: number;
  lowerSection: number;
  grandTotal: number;
};

// ─── ScoreSystem ──────────────────────────────────────────────────────────────

export class ScoreSystem {
  private playerCard: ScoreCard;
  private aiCard: ScoreCard;

  /** Tracks whether each player has already scored a Yatzy (for bonus tracking). */
  private playerHasYatzy = false;
  private aiHasYatzy = false;

  constructor() {
    this.playerCard = ScoreSystem.emptyCard();
    this.aiCard = ScoreSystem.emptyCard();
  }

  // ─── Read-only accessors ──────────────────────────────────────────────────

  getCard(side: PlayerSide): Readonly<ScoreCard> {
    return side === 'player' ? this.playerCard : this.aiCard;
  }

  /**
   * Returns all categories that are still available (not yet scored) for the
   * given side, along with the potential score each would yield for `dice`.
   *
   * Used by UIScene to render the category picker, and by AISystem (Phase 5)
   * to compute expected values for decision-making.
   */
  getAvailableScores(side: PlayerSide, dice: ReadonlyArray<DieState>): AvailableScores {
    const card = this.getCard(side);
    const available: AvailableScores = {};

    for (const cat of ScoreSystem.ALL_CATEGORIES) {
      if (card[cat] === null) {
        available[cat] = ScoreSystem.calculateScore(cat, dice);
      }
    }

    return available;
  }

  /**
   * Calculates the scorecard totals including bonuses.
   * Called after every scoring action to refresh the HUD.
   */
  getTotals(side: PlayerSide): ScoreTotals {
    const card = this.getCard(side);

    const upperSection = ScoreSystem.sumUpper(card);
    const upperBonus = upperSection >= UPPER_SECTION_BONUS_THRESHOLD ? UPPER_SECTION_BONUS : 0;
    const lowerSection = ScoreSystem.sumLower(card);
    const grandTotal = upperSection + upperBonus + lowerSection;

    return { upperSection, upperBonus, lowerSection, grandTotal };
  }

  /**
   * Checks if all 13 categories have been filled for the given side.
   * When both sides return true, the game ends (Phase 4 TurnSystem handles this).
   */
  isComplete(side: PlayerSide): boolean {
    const card = this.getCard(side);
    return ScoreSystem.ALL_CATEGORIES.every((cat) => card[cat] !== null);
  }

  // ─── Mutations ────────────────────────────────────────────────────────────

  /**
   * Applies a score to the given category for the specified side.
   * Throws if the category is already filled (caller must check availability first).
   *
   * @param side     - 'player' or 'ai'
   * @param category - One of the 13 categories
   * @param dice     - Current dice state (used to calculate the actual score)
   */
  applyScore(side: PlayerSide, category: ScoreCategory, dice: ReadonlyArray<DieState>): void {
    const card = side === 'player' ? this.playerCard : this.aiCard;

    if (card[category] !== null) {
      throw new Error(
        `ScoreSystem.applyScore(): category "${category}" is already filled for ${side}`,
      );
    }

    let score = ScoreSystem.calculateScore(category, dice);

    // Yatzy bonus logic: if player already has a Yatzy and rolls another, +100
    const hasYatzy = side === 'player' ? this.playerHasYatzy : this.aiHasYatzy;
    if (hasYatzy && ScoreSystem.isYatzy(dice)) {
      score += YATZY_BONUS_SCORE;
    }

    card[category] = score;

    // Track Yatzy state for future bonus checks
    if (category === 'yatzy' && score === YATZY_SCORE) {
      if (side === 'player') this.playerHasYatzy = true;
      else this.aiHasYatzy = true;
    }
  }

  // ─── Static scoring calculators ───────────────────────────────────────────

  /**
   * Calculates the score for a given category and dice roll.
   * Pure function — no side effects, safe to call speculatively.
   */
  static calculateScore(category: ScoreCategory, dice: ReadonlyArray<DieState>): number {
    const values = dice.map((d) => d.value);

    switch (category) {
      case 'ones':
        return ScoreSystem.sumMatchingFace(values, 1);
      case 'twos':
        return ScoreSystem.sumMatchingFace(values, 2);
      case 'threes':
        return ScoreSystem.sumMatchingFace(values, 3);
      case 'fours':
        return ScoreSystem.sumMatchingFace(values, 4);
      case 'fives':
        return ScoreSystem.sumMatchingFace(values, 5);
      case 'sixes':
        return ScoreSystem.sumMatchingFace(values, 6);
      case 'threeOfAKind':
        return ScoreSystem.nOfAKind(values, 3);
      case 'fourOfAKind':
        return ScoreSystem.nOfAKind(values, 4);
      case 'fullHouse':
        return ScoreSystem.isFullHouse(values) ? FULL_HOUSE_SCORE : 0;
      case 'smallStraight':
        return ScoreSystem.isSmallStraight(values) ? SMALL_STRAIGHT_SCORE : 0;
      case 'largeStraight':
        return ScoreSystem.isLargeStraight(values) ? LARGE_STRAIGHT_SCORE : 0;
      case 'yatzy':
        return ScoreSystem.isYatzy(dice) ? YATZY_SCORE : 0;
      case 'chance':
        return values.reduce((sum, v) => sum + v, 0);
    }
  }

  // ─── Scoring rule helpers ─────────────────────────────────────────────────

  /** Returns the sum of all dice that match the specified face value. */
  private static sumMatchingFace(values: number[], face: number): number {
    return values.filter((v) => v === face).reduce((sum, v) => sum + v, 0);
  }

  /** Returns sum of all dice if at least `n` dice match, else 0. */
  private static nOfAKind(values: number[], n: number): number {
    const counts = ScoreSystem.faceCounts(values);
    const hasMatch = Object.values(counts).some((count) => count >= n);
    return hasMatch ? values.reduce((sum, v) => sum + v, 0) : 0;
  }

  /** Returns true if three dice match one value and two match another. */
  private static isFullHouse(values: number[]): boolean {
    const counts = Object.values(ScoreSystem.faceCounts(values)).sort((a, b) => b - a);
    return counts.length === 2 && counts[0] === 3 && counts[1] === 2;
  }

  /** Returns true if any 4-value sequence exists (1-2-3-4, 2-3-4-5, or 3-4-5-6). */
  private static isSmallStraight(values: number[]): boolean {
    const unique = [...new Set(values)].sort((a, b) => a - b);
    // Check all possible 4-sequences
    const sequences = [
      [1, 2, 3, 4],
      [2, 3, 4, 5],
      [3, 4, 5, 6],
    ];
    return sequences.some((seq) => seq.every((v) => unique.includes(v)));
  }

  /** Returns true if all 5 dice form a sequence (1-2-3-4-5 or 2-3-4-5-6). */
  private static isLargeStraight(values: number[]): boolean {
    const sorted = [...values].sort((a, b) => a - b);
    const s = sorted.join('');
    return s === '12345' || s === '23456';
  }

  /** Returns true if all 5 dice show the same face. */
  private static isYatzy(dice: ReadonlyArray<DieState>): boolean {
    const first = dice[0].value;
    return dice.every((d) => d.value === first);
  }

  // ─── Totals helpers ───────────────────────────────────────────────────────

  private static sumUpper(card: ScoreCard): number {
    return (
      (card.ones ?? 0) +
      (card.twos ?? 0) +
      (card.threes ?? 0) +
      (card.fours ?? 0) +
      (card.fives ?? 0) +
      (card.sixes ?? 0)
    );
  }

  private static sumLower(card: ScoreCard): number {
    return (
      (card.threeOfAKind ?? 0) +
      (card.fourOfAKind ?? 0) +
      (card.fullHouse ?? 0) +
      (card.smallStraight ?? 0) +
      (card.largeStraight ?? 0) +
      (card.yatzy ?? 0) +
      (card.chance ?? 0)
    );
  }

  // ─── Utilities ────────────────────────────────────────────────────────────

  /** Returns a histogram of face counts: { 1: count, 2: count, … }. */
  private static faceCounts(values: number[]): Record<number, number> {
    const counts: Record<number, number> = {};
    for (const v of values) {
      counts[v] = (counts[v] ?? 0) + 1;
    }
    return counts;
  }

  private static emptyCard(): ScoreCard {
    return {
      ones: null,
      twos: null,
      threes: null,
      fours: null,
      fives: null,
      sixes: null,
      threeOfAKind: null,
      fourOfAKind: null,
      fullHouse: null,
      smallStraight: null,
      largeStraight: null,
      yatzy: null,
      chance: null,
    };
  }

  private static readonly ALL_CATEGORIES: ScoreCategory[] = [
    'ones',
    'twos',
    'threes',
    'fours',
    'fives',
    'sixes',
    'threeOfAKind',
    'fourOfAKind',
    'fullHouse',
    'smallStraight',
    'largeStraight',
    'yatzy',
    'chance',
  ];
}
