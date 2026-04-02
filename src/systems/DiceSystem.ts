/**
 * DiceSystem — Pure dice logic with no Phaser dependency.
 *
 * Manages the five dice for one turn: rolling, holding, and resetting.
 * All mutations are immutable (new array returned on every change), making
 * the state safe to snapshot and share with ScoreSystem (Phase 3) without
 * defensive copying at the call site.
 *
 * Architecture:
 *   GameScene owns one DiceSystem instance per game.
 *   UIScene tells GameScene "roll" / "toggle hold N" via game.events:
 *     game.events.emit('dice:roll')
 *     game.events.emit('dice:toggleHold', { dieId: number })
 *   GameScene mutates DiceSystem then broadcasts the new state back:
 *     game.events.emit('dice:updated', { dice, rollsUsed })
 *
 * Testing:
 *   The constructor accepts an optional `rng` function so tests can inject a
 *   deterministic source and assert exact die values without flakiness.
 */

import type { DieState } from '../types';
import { DICE_COUNT, MAX_ROLLS_PER_TURN } from '../constants';

/** A function that returns a random float in [0, 1). Default: Math.random. */
type RandomFn = () => number;

// ─── Payload types emitted on game.events ─────────────────────────────────────
// Declared here (not in types/index.ts) because they are internal to the
// html5-game package and never cross the React bridge.

/** Payload of the 'dice:updated' game event. */
export type DiceUpdatedPayload = {
  dice: ReadonlyArray<DieState>;
  rollsUsed: 0 | 1 | 2 | 3;
};

// ─── DiceSystem ───────────────────────────────────────────────────────────────

export class DiceSystem {
  private _dice: DieState[];
  private _rollsUsed: 0 | 1 | 2 | 3 = 0;

  constructor(private readonly rng: RandomFn = Math.random) {
    this._dice = DiceSystem.initialDice();
  }

  // ─── Read-only accessors ──────────────────────────────────────────────────

  /** Current dice state — a new array reference is returned after each mutation. */
  get dice(): ReadonlyArray<DieState> {
    return this._dice;
  }

  /**
   * Number of rolls taken this turn. Valid range: 0 | 1 | 2 | 3.
   * 0 = turn has not started yet; 3 = must score (cannot roll again).
   */
  get rollsUsed(): 0 | 1 | 2 | 3 {
    return this._rollsUsed;
  }

  /** Returns true when the player is still allowed to roll this turn. */
  canRoll(): boolean {
    return this._rollsUsed < MAX_ROLLS_PER_TURN;
  }

  // ─── Mutations ────────────────────────────────────────────────────────────

  /**
   * Resets dice to the unrolled initial state (all value=1, not held, rollsUsed=0).
   * Call between turns — TurnSystem (Phase 4) is responsible for calling this.
   */
  reset(): void {
    this._dice = DiceSystem.initialDice();
    this._rollsUsed = 0;
  }

  /**
   * Re-rolls all unheld dice and increments rollsUsed.
   *
   * @throws If called when rollsUsed has already reached MAX_ROLLS_PER_TURN.
   * @returns New dice array (all five die states, held dice unchanged).
   */
  roll(): ReadonlyArray<DieState> {
    if (!this.canRoll()) {
      throw new Error(
        `DiceSystem.roll(): cannot roll — ${MAX_ROLLS_PER_TURN} rolls already used this turn`,
      );
    }

    this._dice = this._dice.map(
      (die): DieState => (die.held ? die : { ...die, value: this.randomFace() }),
    );
    this._rollsUsed = (this._rollsUsed + 1) as 0 | 1 | 2 | 3;
    return this._dice;
  }

  /**
   * Flips the held state of the die with the given id.
   *
   * Holding is only meaningful after at least one roll — attempting to hold
   * before any dice have been rolled is an invalid action.
   *
   * @param id - Die index (0–4).
   * @throws If called before the first roll or with an out-of-range id.
   * @returns New dice array with the targeted die toggled.
   */
  toggleHold(id: number): ReadonlyArray<DieState> {
    if (this._rollsUsed === 0) {
      throw new Error('DiceSystem.toggleHold(): cannot hold a die before the first roll');
    }
    if (id < 0 || id >= DICE_COUNT) {
      throw new Error(`DiceSystem.toggleHold(): die id ${id} is out of range (0–${DICE_COUNT - 1})`);
    }

    this._dice = this._dice.map(
      (die): DieState => (die.id === id ? { ...die, held: !die.held } : die),
    );
    return this._dice;
  }

  /**
   * Atomically sets the held state of ALL dice at once.
   *
   * Used by AISystem to apply its hold decision in one operation rather than
   * issuing individual toggleHold() calls (which would require untangling the
   * current state first).
   *
   * @param heldIds - Set of die IDs (0–4) that should be held after this call.
   *                  Any die NOT in the set will be released.
   * @throws If called before the first roll.
   * @returns New dice array with the updated held flags.
   */
  setHolds(heldIds: Set<number>): ReadonlyArray<DieState> {
    if (this._rollsUsed === 0) {
      throw new Error('DiceSystem.setHolds(): cannot set holds before the first roll');
    }

    this._dice = this._dice.map(
      (die): DieState => ({ ...die, held: heldIds.has(die.id) }),
    );
    return this._dice;
  }

  /**
   * Releases all held dice (sets held=false for every die).
   * Called by TurnSystem at the start of each new turn alongside reset().
   *
   * @returns New dice array with no held dice.
   */
  releaseAll(): ReadonlyArray<DieState> {
    this._dice = this._dice.map((die): DieState => ({ ...die, held: false }));
    return this._dice;
  }

  /**
   * Returns a defensive copy of the current dice array.
   * Used by ScoreSystem to compute available scores without holding a direct
   * reference to internal state. ScoreSystem never mutates this copy.
   */
  snapshot(): DieState[] {
    return this._dice.map((d) => ({ ...d }));
  }

  // ─── Private helpers ──────────────────────────────────────────────────────

  /** Returns a random face value in [1, 6] using the injected rng. */
  private randomFace(): 1 | 2 | 3 | 4 | 5 | 6 {
    return (Math.floor(this.rng() * 6) + 1) as 1 | 2 | 3 | 4 | 5 | 6;
  }

  /** Builds the starting dice state: five dice, value=1, not held. */
  private static initialDice(): DieState[] {
    return Array.from({ length: DICE_COUNT }, (_, i) => ({
      id: i,
      value: 1 as const,
      held: false,
    }));
  }
}
