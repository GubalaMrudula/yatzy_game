/**
 * TurnSystem — Pure turn + game-flow state machine.
 *
 * Owns the Yatzy round loop:
 *   - start game → start turn
 *   - roll up to 3 times, with AI holds applied between rolls
 *   - choose a category to score
 *   - advance to next turn / next player
 *   - end game when scorecards are complete
 *
 * Phase 5: playAiTurn() now uses AISystem for EV-optimal hold and category
 * decisions across three difficulty levels.
 *
 * Design goals:
 *   - No Phaser dependency (pure logic)
 *   - Deterministic and unit-testable
 *   - Works for 'solo' and 'vs-ai'
 */

import type { DieState, GameConfig, PlayerSide, ScoreCategory } from '../types';
import { TOTAL_ROUNDS, MAX_ROLLS_PER_TURN } from '../constants';
import { DiceSystem } from './DiceSystem';
import { ScoreSystem } from './ScoreSystem';
import { AISystem } from './AISystem';

export type TurnPhase = 'awaitingRoll' | 'rolling' | 'scoring' | 'ended';

export type TurnSnapshot = {
  mode: GameConfig['mode'];
  round: number; // 1–13
  currentPlayer: PlayerSide;

  dice: ReadonlyArray<DieState>;
  rollsUsed: 0 | 1 | 2 | 3;

  phase: TurnPhase;
  canRoll: boolean;
  canHold: boolean;
  canScore: boolean;

  playerTotal: number;
  aiTotal: number;

  isGameOver: boolean;
  winner: PlayerSide | 'draw' | null;
};

/**
 * Multi-step transition returned by chooseCategory().
 * Each snapshot represents a user-visible state change that the Scene can
 * broadcast as Phaser events (dice updated, score updated, turn reset, etc.).
 */
export type TurnTransition = {
  steps: TurnSnapshot[];
};

export class TurnSystem {
  private mode: GameConfig['mode'];
  private currentPlayer: PlayerSide = 'player';
  private round = 1;
  private phase: TurnPhase = 'awaitingRoll';

  /** AI agent — instantiated once per game, reused for all AI turns. */
  private readonly aiSystem: AISystem;

  constructor(
    private readonly diceSystem: DiceSystem,
    private readonly scoreSystem: ScoreSystem,
    config: Pick<GameConfig, 'mode' | 'difficulty'>,
  ) {
    this.mode = config.mode;
    this.aiSystem = new AISystem(config.difficulty);
  }

  /** Starts a fresh game loop and returns the initial snapshot. */
  start(): TurnSnapshot {
    this.currentPlayer = 'player';
    this.round = 1;
    this.phase = 'awaitingRoll';

    this.resetTurnDice();

    return this.snapshot();
  }

  /** Returns a current snapshot without mutating state. */
  getSnapshot(): TurnSnapshot {
    return this.snapshot();
  }

  // ─── Player actions ───────────────────────────────────────────────────────

  roll(): TurnSnapshot {
    this.assertNotEnded('roll');
    this.assertPlayerTurn('roll');

    if (!this.canRollNow()) {
      return this.snapshot();
    }

    this.diceSystem.roll();
    this.phase = this.diceSystem.rollsUsed >= MAX_ROLLS_PER_TURN ? 'scoring' : 'rolling';
    return this.snapshot();
  }

  toggleHold(dieId: number): TurnSnapshot {
    this.assertNotEnded('toggleHold');
    this.assertPlayerTurn('toggleHold');

    if (!this.canHoldNow()) {
      return this.snapshot();
    }

    this.diceSystem.toggleHold(dieId);
    return this.snapshot();
  }

  /**
   * Applies a category for the current player.
   *
   * Returns a multi-step transition:
   *   - step 1: score applied (dice unchanged)
   *   - step 2+: next turn state (dice reset, rollsUsed=0, player switched/round advanced)
   */
  chooseCategory(category: ScoreCategory): TurnTransition {
    this.assertNotEnded('chooseCategory');

    if (this.currentPlayer !== 'player') {
      throw new Error('TurnSystem.chooseCategory(): only valid on the player turn');
    }

    if (!this.canScoreNow()) {
      throw new Error('TurnSystem.chooseCategory(): cannot score before first roll');
    }

    // Apply score for the active side.
    this.scoreSystem.applyScore(this.currentPlayer, category, this.diceSystem.dice);

    // After scoring, the turn ends.
    const afterScore = this.snapshot();

    // Decide whether game ends.
    if (this.isGameOver()) {
      this.phase = 'ended';
      return { steps: [this.snapshot()] };
    }

    // Advance to the next turn.
    const steps: TurnSnapshot[] = [afterScore];

    if (this.mode === 'vs-ai') {
      if (this.currentPlayer === 'player') {
        // AI plays immediately (placeholder Phase 4 implementation).
        this.currentPlayer = 'ai';
        this.startTurn();
        steps.push(this.snapshot());

        this.playAiTurn();
        steps.push(this.snapshot());

        if (this.isGameOver()) {
          this.phase = 'ended';
          steps.push(this.snapshot());
          return { steps };
        }

        // Back to player → advance round.
        this.currentPlayer = 'player';
        this.round = Math.min(this.round + 1, TOTAL_ROUNDS);
        this.startTurn();
        steps.push(this.snapshot());
        return { steps };
      }

      // If AI was scored via external caller (unlikely in Phase 4), hand back to player.
      this.currentPlayer = 'player';
      this.round = Math.min(this.round + 1, TOTAL_ROUNDS);
      this.startTurn();
      steps.push(this.snapshot());
      return { steps };
    }

    // Solo/tutorial: same player each round.
    this.round = Math.min(this.round + 1, TOTAL_ROUNDS);
    this.currentPlayer = 'player';
    this.startTurn();
    steps.push(this.snapshot());
    return { steps };
  }

  // ─── Game status ─────────────────────────────────────────────────────────-

  isGameOver(): boolean {
    if (this.mode === 'vs-ai') {
      return this.scoreSystem.isComplete('player') && this.scoreSystem.isComplete('ai');
    }
    return this.scoreSystem.isComplete('player');
  }

  // ─── Internal: turn lifecycle ─────────────────────────────────────────────

  private startTurn(): void {
    this.phase = 'awaitingRoll';
    this.resetTurnDice();
  }

  private resetTurnDice(): void {
    // DiceSystem.reset() sets held=false for all dice and rollsUsed=0.
    this.diceSystem.reset();
  }

  /**
   * Runs a complete AI turn using the AISystem agent:
   *   1. Roll dice.
   *   2. Let AISystem decide which dice to hold.
   *   3. Repeat until no rolls remain.
   *   4. Let AISystem choose the best category to score.
   *
   * Must be called with `currentPlayer === 'ai'`.
   */
  private playAiTurn(): void {
    if (this.currentPlayer !== 'ai') return;

    while (this.diceSystem.canRoll()) {
      this.diceSystem.roll();

      const rollsRemaining = MAX_ROLLS_PER_TURN - this.diceSystem.rollsUsed;

      // Only decide holds if there are rolls left to benefit from them.
      if (rollsRemaining > 0) {
        const available = this.scoreSystem.getAvailableScores('ai', this.diceSystem.dice);
        const heldIds = this.aiSystem.selectHolds(
          this.diceSystem.dice,
          available,
          rollsRemaining,
        );
        this.diceSystem.setHolds(heldIds);
      }
    }

    // All rolls exhausted — choose the best available category.
    const available = this.scoreSystem.getAvailableScores('ai', this.diceSystem.dice);
    if (Object.keys(available).length === 0) return; // safety guard

    const chosen = this.aiSystem.selectCategory(this.diceSystem.dice, available);
    this.scoreSystem.applyScore('ai', chosen, this.diceSystem.dice);
    this.phase = 'scoring';
  }

  // ─── Guards ───────────────────────────────────────────────────────────────

  private assertPlayerTurn(action: string): void {
    if (this.currentPlayer !== 'player') {
      throw new Error(`TurnSystem.${action}(): action is only valid on the player's turn`);
    }
  }

  private assertNotEnded(action: string): void {
    if (this.phase === 'ended') {
      throw new Error(`TurnSystem.${action}(): game is already ended`);
    }
  }

  private canRollNow(): boolean {
    return this.currentPlayer === 'player' && this.diceSystem.canRoll();
  }

  private canHoldNow(): boolean {
    return this.currentPlayer === 'player' && this.diceSystem.rollsUsed > 0 && this.diceSystem.canRoll();
  }

  private canScoreNow(): boolean {
    return this.diceSystem.rollsUsed > 0;
  }

  // ─── Snapshot helpers ─────────────────────────────────────────────────────

  private snapshot(): TurnSnapshot {
    const totalsPlayer = this.scoreSystem.getTotals('player').grandTotal;
    const totalsAi = this.scoreSystem.getTotals('ai').grandTotal;

    const isGameOver = this.isGameOver();
    const winner = isGameOver ? this.computeWinner(totalsPlayer, totalsAi) : null;

    const rollsUsed = this.diceSystem.rollsUsed;
    const phase = isGameOver ? 'ended' : rollsUsed === 0 ? 'awaitingRoll' : rollsUsed >= 3 ? 'scoring' : 'rolling';

    return {
      mode: this.mode,
      round: this.round,
      currentPlayer: this.currentPlayer,
      dice: this.diceSystem.dice,
      rollsUsed,
      phase,
      canRoll: this.currentPlayer === 'player' && this.diceSystem.canRoll(),
      canHold: this.currentPlayer === 'player' && rollsUsed > 0 && this.diceSystem.canRoll(),
      canScore: rollsUsed > 0,
      playerTotal: totalsPlayer,
      aiTotal: totalsAi,
      isGameOver,
      winner,
    };
  }

  private computeWinner(playerTotal: number, aiTotal: number): PlayerSide | 'draw' {
    if (this.mode !== 'vs-ai') {
      return 'player';
    }
    if (playerTotal > aiTotal) return 'player';
    if (aiTotal > playerTotal) return 'ai';
    return 'draw';
  }
}
