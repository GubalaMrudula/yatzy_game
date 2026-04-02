/**
 * DiceSystem unit tests.
 *
 * All tests use an injected deterministic RNG so results are never flaky.
 *
 * RNG → face value mapping:
 *   rng returns 0.0  → floor(0 * 6) + 1 = 1
 *   rng returns 0.16 → floor(0.16 * 6) + 1 = 1  (floor(0.96))
 *   rng returns 0.17 → floor(0.17 * 6) + 1 = 2  (floor(1.02))
 *   rng returns 0.5  → floor(0.5 * 6) + 1 = 4   (floor(3.0))
 *   rng returns 0.8  → floor(0.8 * 6) + 1 = 5   (floor(4.8))
 *   rng returns 0.99 → floor(0.99 * 6) + 1 = 6  (floor(5.94))
 */

import { describe, it, expect } from 'vitest';
import { DiceSystem } from '../DiceSystem';
import { DICE_COUNT, MAX_ROLLS_PER_TURN } from '../../constants';

// ─── RNG helpers ──────────────────────────────────────────────────────────────

/** Always returns the same value — every die gets the same face. */
const fixed = (value: number) => () => value;

/**
 * Returns first `n` values from `initial`, then switch to `rest` for all
 * subsequent calls. Useful for testing hold-across-roll behaviour.
 */
function switchAfter(n: number, initial: number, rest: number): () => number {
  let calls = 0;
  return () => (++calls <= n ? initial : rest);
}

// ─── Suite ───────────────────────────────────────────────────────────────────

describe('DiceSystem', () => {
  // ── Initial state ──────────────────────────────────────────────────────────

  describe('initial state', () => {
    it('creates exactly DICE_COUNT dice', () => {
      const ds = new DiceSystem();
      expect(ds.dice).toHaveLength(DICE_COUNT);
    });

    it('assigns sequential ids 0 through DICE_COUNT-1', () => {
      const ds = new DiceSystem();
      expect(ds.dice.map((d) => d.id)).toEqual([0, 1, 2, 3, 4]);
    });

    it('starts with rollsUsed = 0', () => {
      const ds = new DiceSystem();
      expect(ds.rollsUsed).toBe(0);
    });

    it('reports canRoll() = true initially', () => {
      const ds = new DiceSystem();
      expect(ds.canRoll()).toBe(true);
    });

    it('starts with no held dice', () => {
      const ds = new DiceSystem();
      expect(ds.dice.every((d) => d.held === false)).toBe(true);
    });
  });

  // ── roll() ────────────────────────────────────────────────────────────────

  describe('roll()', () => {
    it('randomises all dice using the injected rng on first roll', () => {
      // fixed(0.5) → face value 4 for every die
      const ds = new DiceSystem(fixed(0.5));
      ds.roll();
      expect(ds.dice.every((d) => d.value === 4)).toBe(true);
    });

    it('increments rollsUsed after each roll', () => {
      const ds = new DiceSystem(fixed(0));
      expect(ds.rollsUsed).toBe(0);
      ds.roll();
      expect(ds.rollsUsed).toBe(1);
      ds.roll();
      expect(ds.rollsUsed).toBe(2);
      ds.roll();
      expect(ds.rollsUsed).toBe(3);
    });

    it(`allows exactly ${MAX_ROLLS_PER_TURN} rolls per turn`, () => {
      const ds = new DiceSystem(fixed(0));
      for (let i = 0; i < MAX_ROLLS_PER_TURN; i++) {
        expect(() => ds.roll()).not.toThrow();
      }
      expect(ds.canRoll()).toBe(false);
    });

    it('throws on the fourth roll attempt', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.roll();
      ds.roll();
      expect(() => ds.roll()).toThrow(/cannot roll/i);
    });

    it('does not re-roll held dice', () => {
      // First 5 calls (first full roll) → rng returns 0 (face=1)
      // Subsequent calls (second roll) → rng returns 0.99 (face=6)
      const ds = new DiceSystem(switchAfter(DICE_COUNT, 0, 0.99));
      ds.roll(); // all dice → 1
      ds.toggleHold(0); // lock die 0

      ds.roll(); // dice 1–4 → 6, die 0 stays 1
      expect(ds.dice[0].value).toBe(1); // held — unchanged
      expect(ds.dice.slice(1).every((d) => d.value === 6)).toBe(true);
    });

    it('returns a reference to the current dice array', () => {
      const ds = new DiceSystem(fixed(0));
      const returned = ds.roll();
      expect(returned).toBe(ds.dice);
    });

    it('produces face values in range [1, 6]', () => {
      // Use Math.random so we exercise the real distribution
      const ds = new DiceSystem();
      ds.roll();
      for (const die of ds.dice) {
        expect(die.value).toBeGreaterThanOrEqual(1);
        expect(die.value).toBeLessThanOrEqual(6);
      }
    });
  });

  // ── toggleHold() ──────────────────────────────────────────────────────────

  describe('toggleHold()', () => {
    it('marks an unheld die as held', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.toggleHold(2);
      expect(ds.dice[2].held).toBe(true);
    });

    it('releases a held die', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.toggleHold(2); // hold
      ds.toggleHold(2); // release
      expect(ds.dice[2].held).toBe(false);
    });

    it('only affects the targeted die', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.toggleHold(1);
      const others = ds.dice.filter((d) => d.id !== 1);
      expect(others.every((d) => d.held === false)).toBe(true);
    });

    it('throws before the first roll', () => {
      const ds = new DiceSystem();
      expect(() => ds.toggleHold(0)).toThrow(/before the first roll/i);
    });

    it('throws for an out-of-range die id', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      expect(() => ds.toggleHold(-1)).toThrow(/out of range/i);
      expect(() => ds.toggleHold(DICE_COUNT)).toThrow(/out of range/i);
    });
  });

  // ── releaseAll() ──────────────────────────────────────────────────────────

  describe('releaseAll()', () => {
    it('sets held=false on every die', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.toggleHold(0);
      ds.toggleHold(3);
      ds.releaseAll();
      expect(ds.dice.every((d) => d.held === false)).toBe(true);
    });

    it('returns a new array reference', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      const before = ds.dice;
      const after = ds.releaseAll();
      expect(after).not.toBe(before);
    });
  });

  // ── reset() ───────────────────────────────────────────────────────────────

  describe('reset()', () => {
    it('sets rollsUsed back to 0', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.roll();
      ds.reset();
      expect(ds.rollsUsed).toBe(0);
    });

    it('restores canRoll() to true', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.roll();
      ds.roll();
      expect(ds.canRoll()).toBe(false);
      ds.reset();
      expect(ds.canRoll()).toBe(true);
    });

    it('clears all held flags', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.toggleHold(0);
      ds.reset();
      expect(ds.dice.every((d) => d.held === false)).toBe(true);
    });

    it('allows rolling again after reset', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.roll();
      ds.roll();
      ds.reset();
      expect(() => ds.roll()).not.toThrow();
    });
  });

  // ── snapshot() ────────────────────────────────────────────────────────────

  describe('snapshot()', () => {
    it('returns a deep copy that matches current dice', () => {
      const ds = new DiceSystem(fixed(0.5));
      ds.roll();
      const snap = ds.snapshot();
      expect(snap).toEqual([...ds.dice]);
    });

    it('does not share references with internal state', () => {
      const ds = new DiceSystem(fixed(0.5));
      ds.roll();
      const snap = ds.snapshot();
      // Mutate the snapshot — internal dice must be unaffected
      (snap[0] as { held: boolean }).held = true;
      expect(ds.dice[0].held).toBe(false);
    });
  });

  // ── canRoll() boundary ────────────────────────────────────────────────────

  describe('canRoll() boundary', () => {
    it('becomes false exactly after MAX_ROLLS_PER_TURN rolls', () => {
      const ds = new DiceSystem(fixed(0));
      expect(ds.canRoll()).toBe(true);
      for (let i = 0; i < MAX_ROLLS_PER_TURN; i++) {
        expect(ds.canRoll()).toBe(true);
        ds.roll();
      }
      expect(ds.canRoll()).toBe(false);
    });
  });

  // ── setHolds() ────────────────────────────────────────────────────────────

  describe('setHolds()', () => {
    it('sets held=true for each id in the set and held=false for the rest', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.setHolds(new Set([1, 3]));
      expect(ds.dice[0].held).toBe(false);
      expect(ds.dice[1].held).toBe(true);
      expect(ds.dice[2].held).toBe(false);
      expect(ds.dice[3].held).toBe(true);
      expect(ds.dice[4].held).toBe(false);
    });

    it('releases all dice when passed an empty set', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.toggleHold(0);
      ds.toggleHold(2);
      ds.setHolds(new Set());
      expect(ds.dice.every((d) => d.held === false)).toBe(true);
    });

    it('holds all dice when passed a full set', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      ds.setHolds(new Set([0, 1, 2, 3, 4]));
      expect(ds.dice.every((d) => d.held === true)).toBe(true);
    });

    it('throws before the first roll', () => {
      const ds = new DiceSystem();
      expect(() => ds.setHolds(new Set([0]))).toThrow(/before the first roll/i);
    });

    it('returns the updated dice array', () => {
      const ds = new DiceSystem(fixed(0));
      ds.roll();
      const result = ds.setHolds(new Set([2]));
      expect(result).toBe(ds.dice);
      expect(result[2].held).toBe(true);
    });
  });
});
