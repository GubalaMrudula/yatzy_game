/**
 * GameScene — Core gameplay scene.
 *
 * Phase responsibilities (this file grows each phase):
 *   Phase 1  : Scaffold + bridge subscription.
 *   Phase 2  : DiceSystem — roll, hold, interactive die tiles (this file).
 *   Phase 3  : ScoreSystem — category calculation, scorecard mutation.
 *   Phase 4  : TurnSystem  — roll/hold/score cycle, win detection.
 *   Phase 5  : AISystem    — expected-value decisions with think delay.
 *   Phase 6  : Animations  — dice tumble, score pop-up, Yatzy flash.
 *   Phase 10 : Full bridge — GAME_START → emit, GAME_END → emitToReact.
 *
 * UIScene runs in parallel (same Phaser instance, separate scene).
 *
 * Cross-scene event contracts (GameScene ↔ UIScene):
 *   UIScene  → GameScene : game.events.emit('dice:roll')
 *                          game.events.emit('dice:toggleHold', { dieId: number })
 *   GameScene → UIScene  : game.events.emit('dice:updated',  DiceUpdatedPayload)
 *                          game.events.emit('dice:rollsExhausted')
 *                          game.events.emit('score-update', { player, ai })
 *                          game.events.emit('turn-changed',  { round, currentPlayer })
 */

import Phaser from 'phaser';
import { CANVAS_WIDTH, CANVAS_HEIGHT, DICE_COUNT } from '@game/constants';
import { onGameEvent } from '@game/bridge';
import { DiceSystem } from '@game/systems/DiceSystem';
import type { DiceUpdatedPayload } from '@game/systems/DiceSystem';
import { ScoreSystem } from '@game/systems/ScoreSystem';
import type { AvailableScores } from '@game/systems/ScoreSystem';
import { TurnSystem } from '@game/systems/TurnSystem';
import type { TurnSnapshot, TurnTransition } from '@game/systems/TurnSystem';
import type { ReactToGameEvent, GameConfig } from '@game/types';
import type { PlayerSide, ScoreCategory } from '@game/types';

// ─── Dice layout constants ────────────────────────────────────────────────────

/** Visual size of one die tile in px (logical canvas units). */
const DIE_SIZE = 72;

/** Gap between adjacent die tiles. */
const DIE_GAP = 10;

/** Y-centre of the dice row — sits in the lower third of the usable canvas area. */
const DICE_AREA_CY = 640;

/** Dot radius in px. */
const DOT_RADIUS = 7;

/**
 * Pixel offsets of each dot relative to the die tile's top-left corner.
 * Positions follow the standard Western die face layout.
 *
 *  TL(18,18)  TC(36,18)  TR(54,18)
 *  ML(18,36)  MC(36,36)  MR(54,36)
 *  BL(18,54)  BC(36,54)  BR(54,54)
 */
const DOT_POSITIONS: Record<number, [number, number][]> = {
  1: [[36, 36]],
  2: [[54, 18], [18, 54]],
  3: [[54, 18], [36, 36], [18, 54]],
  4: [[18, 18], [54, 18], [18, 54], [54, 54]],
  5: [[18, 18], [54, 18], [36, 36], [18, 54], [54, 54]],
  6: [[18, 18], [18, 36], [18, 54], [54, 18], [54, 36], [54, 54]],
};

// ─── Scene ───────────────────────────────────────────────────────────────────

export class GameScene extends Phaser.Scene {
  /** Unsubscribe function returned by onGameEvent — called on SHUTDOWN. */
  private unsubscribeBridge: (() => void) | null = null;

  /** Tracks whether game logic is actively running (not paused). */
  private isRunning = false;

  /** DiceSystem instance. Null before GAME_START / after cleanup. */
  private diceSystem: DiceSystem | null = null;

  /** ScoreSystem instance. Null before GAME_START / after cleanup. */
  private scoreSystem: ScoreSystem | null = null;

  /** TurnSystem state machine. Null before GAME_START / after cleanup. */
  private turnSystem: TurnSystem | null = null;

  /** Cached current player for view/UI gating. */
  private currentPlayer: PlayerSide = 'player';

  /**
   * True while async transition steps are being replayed with native timers.
   * Prevents player input from interrupting the AI-turn animation sequence.
   */
  private transitionInProgress = false;

  /**
   * IDs of pending window.setTimeout calls scheduled by playTransitionSteps.
   * Cleared on cleanup / game restart so stale callbacks never fire.
   */
  private pendingTimers: ReturnType<typeof setTimeout>[] = [];

  // ─── Dice view state ───────────────────────────────────────────────────────

  /** One Container per die (index === die.id). */
  private diceContainers: Phaser.GameObjects.Container[] = [];

  /** Mirrors DiceSystem's current face values — drives the visual update. */
  private diceValues: (1 | 2 | 3 | 4 | 5 | 6)[] = [1, 1, 1, 1, 1];

  /** Mirrors DiceSystem's held flags — drives border coloring. */
  private diceHeld: boolean[] = [false, false, false, false, false];

  constructor() {
    super({ key: 'Game' });
  }

  create(): void {
    this.drawBackground();
    this.subscribeToBridge();
    this.subscribeToDiceRequests();
    this.subscribeToGameEvents();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);

    // Auto-start with values already seeded into the registry by BootScene.
    // When the React app sends a GAME_START event, handleGameStart re-initialises
    // with the real config, overwriting this default start safely.
    this.handleGameStart({
      mode: ((this.registry.get('mode') as GameConfig['mode']) || 'vs-ai'),
      difficulty: ((this.registry.get('difficulty') as GameConfig['difficulty']) || 'easy'),
      skinId: ((this.registry.get('skinId') as string) || 'default'),
    });
  }

  // ─── Background ───────────────────────────────────────────────────────────

  private drawBackground(): void {
    this.add
      .rectangle(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2, CANVAS_WIDTH, CANVAS_HEIGHT, 0x1a1a2e)
      .setDepth(-10);
  }

  // ─── Bridge subscription ──────────────────────────────────────────────────

  private subscribeToBridge(): void {
    this.unsubscribeBridge = onGameEvent((event: ReactToGameEvent) => {
      this.handleBridgeEvent(event);
    });
  }

  private handleBridgeEvent(event: ReactToGameEvent): void {
    switch (event.type) {
      case 'GAME_START':
        this.handleGameStart(event.payload);
        break;
      case 'GAME_PAUSE':
        this.handlePause();
        break;
      case 'GAME_RESUME':
        this.handleResume();
        break;
      case 'SKIN_CHANGED':
        this.registry.set('skinId', event.payload.skinId);
        break;
      case 'SOUND_SETTING_CHANGED':
        this.registry.set('soundEnabled', event.payload.enabled);
        break;
    }
  }

  // ─── Dice request events (UIScene → GameScene) ────────────────────────────

  private subscribeToDiceRequests(): void {
    this.game.events.on('dice:roll', this.handleRollRequest, this);
    this.game.events.on('dice:toggleHold', this.handleToggleHoldRequest, this);
    this.game.events.on('score:choose', this.handleScoreChoose, this);
  }

  private handleRollRequest(): void {
    if (!this.turnSystem || !this.isRunning || this.transitionInProgress) return;

    try {
      const snap = this.turnSystem.roll();
      this.syncFromSnapshot(snap);
    } catch {
      // Ignore invalid roll requests (e.g. during AI turn)
    }
  }

  private handleToggleHoldRequest(payload: { dieId: number }): void {
    if (!this.turnSystem || !this.isRunning || this.transitionInProgress) return;

    try {
      const snap = this.turnSystem.toggleHold(payload.dieId);
      this.syncFromSnapshot(snap);
    } catch {
      // Ignore invalid hold requests
    }
  }

  private handleScoreChoose(payload: { category: ScoreCategory }): void {
    if (!this.turnSystem || !this.isRunning || this.transitionInProgress) return;

    let transition: TurnTransition;
    try {
      transition = this.turnSystem.chooseCategory(payload.category);
    } catch {
      return;
    }

    this.playTransitionSteps(transition.steps);
  }

  /**
   * Replays multi-step turn transitions asynchronously using native
   * window.setTimeout (browser macrotask) so the browser rendering pipeline
   * has a guaranteed repaint opportunity between every step.
   *
   * WHY not Phaser's this.time.delayedCall?
   *   Phaser timers fire inside the scene's update() loop — they are Phaser
   *   microtask-level work scheduled within the same animation frame as the
   *   caller.  Phaser events emitted from inside that callback are processed
   *   synchronously, so the browser may still batch them into one paint.  A
   *   native setTimeout schedules a macrotask; the browser's rendering pipeline
   *   (style → layout → paint) runs between macrotasks, guaranteeing each step
   *   is painted before the next one starts.
   *
   * Step delays:
   *   - After player step  →   60 ms  (imperceptible; just forces a repaint)
   *   - After AI step      → 1200 ms  (player clearly reads "AI thinking…")
   */
  private playTransitionSteps(steps: TurnSnapshot[]): void {
    // Cancel any stale timers from a previous (interrupted) transition.
    this.cancelPendingTimers();
    this.transitionInProgress = true;

    const advance = (index: number): void => {
      if (index >= steps.length) {
        this.transitionInProgress = false;
        return;
      }

      const snap = steps[index];
      this.syncFromSnapshot(snap);

      const nextIndex = index + 1;
      if (nextIndex >= steps.length) {
        this.transitionInProgress = false;
        return;
      }

      // Use a browser macrotask so the renderer paints this step before
      // processing the next one.  AI steps get a longer pause so the player
      // can read "AI thinking…" before the dice reset to their turn.
      const delayMs = snap.currentPlayer === 'ai' ? 1200 : 60;
      const id = setTimeout(() => {
        // Remove this timer from the pending list before advancing.
        this.pendingTimers = this.pendingTimers.filter((t) => t !== id);
        advance(nextIndex);
      }, delayMs);
      this.pendingTimers.push(id);
    };

    advance(0);
  }

  /** Cancels all pending setTimeout callbacks (called on restart / cleanup). */
  private cancelPendingTimers(): void {
    for (const id of this.pendingTimers) {
      clearTimeout(id);
    }
    this.pendingTimers = [];
    this.transitionInProgress = false;
  }

  // ─── Dice view events (GameScene updates its own view) ────────────────────

  private subscribeToGameEvents(): void {
    this.game.events.on('dice:updated', this.onDiceUpdated, this);
  }

  private onDiceUpdated(payload: DiceUpdatedPayload): void {
    this.diceValues = payload.dice.map((d) => d.value) as (1 | 2 | 3 | 4 | 5 | 6)[];
    this.diceHeld = payload.dice.map((d) => d.held);
    this.refreshDiceView();

    if (this.scoreSystem && this.currentPlayer === 'player') {
      const scores: AvailableScores = this.scoreSystem.getAvailableScores('player', payload.dice);
      this.game.events.emit('score:preview', { scores });
    }
  }

  // ─── Game flow handlers ───────────────────────────────────────────────────

  private handleGameStart(
    payload: Pick<GameConfig, 'mode' | 'difficulty' | 'skinId'>,
  ): void {
    // Cancel any in-flight AI-turn animation from a prior game session.
    this.cancelPendingTimers();

    this.registry.set('mode', payload.mode);
    this.registry.set('difficulty', payload.difficulty);
    this.registry.set('skinId', payload.skinId);

    this.diceSystem = new DiceSystem();
    this.scoreSystem = new ScoreSystem();
    this.turnSystem = new TurnSystem(this.diceSystem, this.scoreSystem, {
      mode: payload.mode,
      difficulty: payload.difficulty,
    });
    this.isRunning = true;

    // Build visuals first, then sync the initial snapshot into UI via events.
    this.diceValues = [1, 1, 1, 1, 1];
    this.diceHeld = [false, false, false, false, false];
    this.buildDiceView();

    const initial = this.turnSystem.start();
    this.syncFromSnapshot(initial, { isTurnStart: true });
  }

  // ─── Snapshot → Phaser events ────────────────────────────────────────────

  private syncFromSnapshot(
    snap: TurnSnapshot,
    opts: { isTurnStart?: boolean } = {},
  ): void {
    this.currentPlayer = snap.currentPlayer;

    // Dice update drives both GameScene visuals and UIScene counters.
    this.game.events.emit(
      'dice:updated',
      { dice: snap.dice, rollsUsed: snap.rollsUsed } satisfies DiceUpdatedPayload,
    );

    // Turn + score HUD
    this.game.events.emit('turn-changed', { round: snap.round, currentPlayer: snap.currentPlayer });
    this.game.events.emit('score-update', { player: snap.playerTotal, ai: snap.aiTotal });

    // Turn start: re-enable roll button (only for player turn).
    if (opts.isTurnStart && snap.currentPlayer === 'player') {
      this.game.events.emit('turn:reset');
    }

    // When rolls are exhausted on the PLAYER turn, UIScene disables the Roll button.
    if (snap.currentPlayer === 'player' && snap.rollsUsed >= 3) {
      this.game.events.emit('dice:rollsExhausted');
    }

    // Game end.
    if (snap.isGameOver) {
      this.game.events.emit('game:ended', {
        winner: snap.winner,
        playerTotal: snap.playerTotal,
        aiTotal: snap.aiTotal,
        mode: snap.mode,
      });
    }

    // If we just transitioned into a new player turn (rollsUsed reset), emit turn reset.
    if (!opts.isTurnStart && snap.currentPlayer === 'player' && snap.rollsUsed === 0) {
      this.game.events.emit('turn:reset');
    }
  }

  private handlePause(): void {
    if (!this.isRunning) return;
    this.scene.pause('Game');
  }

  private handleResume(): void {
    if (this.scene.isPaused('Game')) {
      this.scene.resume('Game');
    }
  }

  // ─── Dice view ────────────────────────────────────────────────────────────

  /**
   * Creates (or recreates) the five interactive die tile Containers.
   * Called once at game-start; subsequent frame updates use refreshDiceView().
   */
  private buildDiceView(): void {
    // Destroy any prior die tiles (e.g. game restarted)
    this.diceContainers.forEach((c) => c.destroy());
    this.diceContainers = [];

    const totalW = DICE_COUNT * DIE_SIZE + (DICE_COUNT - 1) * DIE_GAP;
    const startX = (CANVAS_WIDTH - totalW) / 2;

    for (let i = 0; i < DICE_COUNT; i++) {
      const x = startX + i * (DIE_SIZE + DIE_GAP);
      const y = DICE_AREA_CY - DIE_SIZE / 2;

      const g = this.add.graphics();

      // Container origin is at its top-left so graphics draws from (0,0).
      const container = this.add.container(x, y, [g]);
      container.setSize(DIE_SIZE, DIE_SIZE);

      // Explicit Rectangle hit area aligned with the container's (0,0) top-left.
      container.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, DIE_SIZE, DIE_SIZE),
        Phaser.Geom.Rectangle.Contains,
      );

      const dieId = i;
      container.on('pointerdown', () => {
        this.game.events.emit('dice:toggleHold', { dieId });
      });
      container.on('pointerover', () => {
        this.game.canvas.style.cursor = 'pointer';
        g.setAlpha(0.8);
      });
      container.on('pointerout', () => {
        this.game.canvas.style.cursor = 'default';
        g.setAlpha(1);
      });

      this.diceContainers.push(container);
    }

    // "Tap to hold" hint below the dice row
    this.add
      .text(CANVAS_WIDTH / 2, DICE_AREA_CY + DIE_SIZE / 2 + 14, 'Tap a die to hold it', {
        fontSize: '12px',
        color: '#3a4a60',
        fontFamily: 'system-ui, sans-serif',
      })
      .setOrigin(0.5);

    this.refreshDiceView();
  }

  /** Redraws all five die tiles to reflect the current diceValues / diceHeld state. */
  private refreshDiceView(): void {
    for (let i = 0; i < this.diceContainers.length; i++) {
      const g = this.diceContainers[i].getAt(0) as Phaser.GameObjects.Graphics;
      this.drawDieGraphics(g, this.diceValues[i], this.diceHeld[i]);
    }
  }

  /**
   * Draws one die tile onto the given Graphics object.
   * Draws: rounded background → held border → pip dots.
   *
   * @param g     - Graphics object belonging to the die's Container.
   * @param value - Face value 1–6.
   * @param held  - Whether the die is currently held (locked).
   */
  private drawDieGraphics(
    g: Phaser.GameObjects.Graphics,
    value: 1 | 2 | 3 | 4 | 5 | 6,
    held: boolean,
  ): void {
    g.clear();

    // ── Background ──────────────────────────────────────────────────────────
    g.fillStyle(held ? 0x1e4d35 : 0x252d4a, 1);
    g.fillRoundedRect(0, 0, DIE_SIZE, DIE_SIZE, 10);

    // ── Hold highlight border ───────────────────────────────────────────────
    if (held) {
      g.lineStyle(3, 0x4aed8a, 1);
      g.strokeRoundedRect(1.5, 1.5, DIE_SIZE - 3, DIE_SIZE - 3, 10);
    }

    // ── Pips ────────────────────────────────────────────────────────────────
    g.fillStyle(held ? 0x7aedce : 0xeef2ff, 1);
    for (const [dx, dy] of DOT_POSITIONS[value]) {
      g.fillCircle(dx, dy, DOT_RADIUS);
    }
  }

  // ─── Cleanup ──────────────────────────────────────────────────────────────

  private cleanup(): void {
    // Cancel any scheduled AI-turn animation timers so they don't fire against
    // a destroyed scene after cleanup.
    this.cancelPendingTimers();

    this.unsubscribeBridge?.();
    this.unsubscribeBridge = null;

    this.game.events.off('dice:roll', this.handleRollRequest, this);
    this.game.events.off('dice:toggleHold', this.handleToggleHoldRequest, this);
    this.game.events.off('score:choose', this.handleScoreChoose, this);
    this.game.events.off('dice:updated', this.onDiceUpdated, this);

    this.diceContainers.forEach((c) => c.destroy());
    this.diceContainers = [];

    this.game.canvas.style.cursor = 'default';
    this.diceSystem = null;
    this.scoreSystem = null;
    this.turnSystem = null;
    this.isRunning = false;
  }
}
