/**
 * ScoreSystem unit tests.
 *
 * These tests focus on correctness for all 13 categories, upper-section bonus,
 * Yatzy bonus, scorecard locking, and completion detection.
 */

import { describe, it, expect } from 'vitest';
import { ScoreSystem } from '../ScoreSystem';
import type { DieState, ScoreCategory } from '../../types';
import {
  FULL_HOUSE_SCORE,
  SMALL_STRAIGHT_SCORE,
  LARGE_STRAIGHT_SCORE,
  YATZY_SCORE,
  YATZY_BONUS_SCORE,
  UPPER_SECTION_BONUS,
} from '../../constants';

function dice(values: Array<1 | 2 | 3 | 4 | 5 | 6>): DieState[] {
  return values.map((value, id) => ({ id, value, held: false }));
}

describe('ScoreSystem.calculateScore()', () => {
  // ── Upper section ─────────────────────────────────────────────────────────

  it('scores ones–sixes as sum of matching faces', () => {
    const d = dice([1, 2, 1, 6, 1]);
    expect(ScoreSystem.calculateScore('ones', d)).toBe(3);
    expect(ScoreSystem.calculateScore('twos', d)).toBe(2);
    expect(ScoreSystem.calculateScore('sixes', d)).toBe(6);
    expect(ScoreSystem.calculateScore('fives', d)).toBe(0);
  });

  // ── N-of-a-kind ───────────────────────────────────────────────────────────

  it('scores threeOfAKind as sum of all dice when condition met', () => {
    const d = dice([2, 2, 2, 5, 6]);
    expect(ScoreSystem.calculateScore('threeOfAKind', d)).toBe(17);
  });

  it('scores threeOfAKind as 0 when condition not met', () => {
    const d = dice([2, 2, 3, 5, 6]);
    expect(ScoreSystem.calculateScore('threeOfAKind', d)).toBe(0);
  });

  it('scores fourOfAKind as sum of all dice when condition met', () => {
    const d = dice([4, 4, 4, 4, 1]);
    expect(ScoreSystem.calculateScore('fourOfAKind', d)).toBe(17);
  });

  it('scores fourOfAKind as 0 when condition not met', () => {
    const d = dice([4, 4, 4, 2, 1]);
    expect(ScoreSystem.calculateScore('fourOfAKind', d)).toBe(0);
  });

  // ── Full house ────────────────────────────────────────────────────────────

  it('scores fullHouse as fixed value when condition met', () => {
    const d = dice([3, 3, 5, 5, 5]);
    expect(ScoreSystem.calculateScore('fullHouse', d)).toBe(FULL_HOUSE_SCORE);
  });

  it('scores fullHouse as 0 when condition not met', () => {
    const d = dice([3, 3, 3, 3, 5]);
    expect(ScoreSystem.calculateScore('fullHouse', d)).toBe(0);
  });

  // ── Straights ─────────────────────────────────────────────────────────────

  it('scores smallStraight when any 4-sequence is present (duplicates allowed)', () => {
    expect(ScoreSystem.calculateScore('smallStraight', dice([1, 2, 3, 4, 4]))).toBe(
      SMALL_STRAIGHT_SCORE,
    );
    expect(ScoreSystem.calculateScore('smallStraight', dice([2, 3, 4, 5, 6]))).toBe(
      SMALL_STRAIGHT_SCORE,
    );
  });

  it('scores smallStraight as 0 when no 4-sequence exists', () => {
    expect(ScoreSystem.calculateScore('smallStraight', dice([1, 1, 3, 4, 6]))).toBe(0);
  });

  it('scores largeStraight for 1-2-3-4-5 or 2-3-4-5-6', () => {
    expect(ScoreSystem.calculateScore('largeStraight', dice([1, 2, 3, 4, 5]))).toBe(
      LARGE_STRAIGHT_SCORE,
    );
    expect(ScoreSystem.calculateScore('largeStraight', dice([2, 3, 4, 5, 6]))).toBe(
      LARGE_STRAIGHT_SCORE,
    );
  });

  it('scores largeStraight as 0 when not a 5-sequence', () => {
    expect(ScoreSystem.calculateScore('largeStraight', dice([1, 2, 3, 4, 6]))).toBe(0);
    expect(ScoreSystem.calculateScore('largeStraight', dice([1, 2, 2, 4, 5]))).toBe(0);
  });

  // ── Yatzy ─────────────────────────────────────────────────────────────────

  it('scores yatzy as 50 when all dice match', () => {
    expect(ScoreSystem.calculateScore('yatzy', dice([6, 6, 6, 6, 6]))).toBe(YATZY_SCORE);
  });

  it('scores yatzy as 0 when not all dice match', () => {
    expect(ScoreSystem.calculateScore('yatzy', dice([6, 6, 6, 6, 5]))).toBe(0);
  });

  // ── Chance ────────────────────────────────────────────────────────────────

  it('scores chance as sum of all dice', () => {
    expect(ScoreSystem.calculateScore('chance', dice([1, 2, 3, 4, 6]))).toBe(16);
  });
});

describe('ScoreSystem scorecards', () => {
  it('getAvailableScores() only returns categories that are not yet filled', () => {
    const ss = new ScoreSystem();
    const d = dice([1, 1, 1, 1, 1]);

    const before = ss.getAvailableScores('player', d);
    expect(before.ones).toBe(5);
    expect(before.yatzy).toBe(YATZY_SCORE);

    ss.applyScore('player', 'ones', d);

    const after = ss.getAvailableScores('player', d);
    expect(after.ones).toBeUndefined();
    expect(after.yatzy).toBe(YATZY_SCORE);
  });

  it('applyScore() locks the category and throws if applied twice', () => {
    const ss = new ScoreSystem();
    const d = dice([2, 2, 2, 5, 6]);

    ss.applyScore('player', 'threeOfAKind', d);
    expect(ss.getCard('player').threeOfAKind).toBe(17);

    expect(() => ss.applyScore('player', 'threeOfAKind', d)).toThrow(/already filled/i);
  });

  it('getTotals() grants the upper-section bonus when threshold is reached', () => {
    const ss = new ScoreSystem();

    // Maximise each upper category with a 5-of-a-kind.
    ss.applyScore('player', 'ones', dice([1, 1, 1, 1, 1])); // 5
    ss.applyScore('player', 'twos', dice([2, 2, 2, 2, 2])); // 10
    ss.applyScore('player', 'threes', dice([3, 3, 3, 3, 3])); // 15
    ss.applyScore('player', 'fours', dice([4, 4, 4, 4, 4])); // 20
    ss.applyScore('player', 'fives', dice([5, 5, 5, 5, 5])); // 25
    ss.applyScore('player', 'sixes', dice([6, 6, 6, 6, 6])); // 30

    const totals = ss.getTotals('player');
    expect(totals.upperSection).toBe(105);
    expect(totals.upperBonus).toBe(UPPER_SECTION_BONUS);
    expect(totals.grandTotal).toBe(105 + UPPER_SECTION_BONUS);
  });

  it('getTotals() does not grant upper-section bonus below threshold', () => {
    const ss = new ScoreSystem();

    ss.applyScore('player', 'ones', dice([1, 1, 1, 1, 1])); // 5
    ss.applyScore('player', 'twos', dice([2, 2, 2, 2, 2])); // 10

    const totals = ss.getTotals('player');
    expect(totals.upperSection).toBe(15);
    expect(totals.upperBonus).toBe(0);
  });

  it('adds Yatzy bonus when a second Yatzy is rolled after scoring a Yatzy', () => {
    const ss = new ScoreSystem();

    ss.applyScore('player', 'yatzy', dice([6, 6, 6, 6, 6]));
    // Score chance on a subsequent Yatzy roll: base sum = 30, plus bonus
    ss.applyScore('player', 'chance', dice([6, 6, 6, 6, 6]));

    expect(ss.getCard('player').chance).toBe(30 + YATZY_BONUS_SCORE);
  });

  it('does not enable Yatzy bonus if yatzy was scored as 0 (no Yatzy yet)', () => {
    const ss = new ScoreSystem();

    ss.applyScore('player', 'yatzy', dice([6, 6, 6, 6, 5])); // 0
    ss.applyScore('player', 'chance', dice([6, 6, 6, 6, 6])); // base sum = 30, no bonus

    expect(ss.getCard('player').yatzy).toBe(0);
    expect(ss.getCard('player').chance).toBe(30);
  });

  it('isComplete() becomes true only after all 13 categories are filled', () => {
    const ss = new ScoreSystem();

    const all: ScoreCategory[] = [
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

    for (let i = 0; i < all.length - 1; i++) {
      ss.applyScore('player', all[i], dice([1, 1, 1, 1, 1]));
    }

    expect(ss.isComplete('player')).toBe(false);

    ss.applyScore('player', all[all.length - 1], dice([1, 1, 1, 1, 1]));
    expect(ss.isComplete('player')).toBe(true);
  });
});
