/**
 * UIScene — HUD overlay running in parallel with GameScene.
 *
 * WHY a separate scene for the HUD?
 *   Keeping HUD widgets in their own scene means they are never blocked by
 *   gameplay animation frames, can be paused independently (pause menu),
 *   and are easier to unit-test in isolation.
 *
 * Phase responsibilities:
 *   Phase 2  : Functional Roll button + roll counter + score labels (this file).
 *   Phase 6  : Finalised art — dice animations, score pop-ups, Yatzy flash.
 *   Phase 9  : React modal triggers (score sheet, pause menu) via bridge.
 *
 * Cross-scene event flow (UIScene is both producer and consumer):
 *
 *   UIScene emits (→ GameScene handles):
 *     dice:roll
 *
 *   GameScene emits (→ UIScene consumes):
 *     dice:updated       DiceUpdatedPayload  — refresh roll counter
 *     dice:rollsExhausted                    — disable Roll button
 *     score-update       { player, ai }      — refresh score labels
 *     turn-changed       { round, currentPlayer } — refresh round label
 */

import Phaser from 'phaser';
import { CANVAS_WIDTH, CANVAS_HEIGHT, TOTAL_ROUNDS, MAX_ROLLS_PER_TURN } from '@game/constants';
import type { DiceUpdatedPayload } from '@game/systems/DiceSystem';
import type { AvailableScores } from '@game/systems/ScoreSystem';
import type { ScoreCategory, PlayerSide } from '@game/types';

// ─── Roll button layout constants ────────────────────────────────────────────

const BTN_W = 210;
const BTN_H = 58;
const BTN_RADIUS = 14;

/** Y-centre of the bottom action bar. */
const BTN_CY = CANVAS_HEIGHT - 55;

// ─── Scene ───────────────────────────────────────────────────────────────────

export class UIScene extends Phaser.Scene {
  // ── Roll button ────────────────────────────────────────────────────────────
  private rollBtnGraphics: Phaser.GameObjects.Graphics | null = null;
  private rollBtnLabel: Phaser.GameObjects.Text | null = null;
  private rollCountLabel: Phaser.GameObjects.Text | null = null;
  private rollBtnZone: Phaser.GameObjects.Zone | null = null;
  private rollBtnDisabled = false;
  private rollBtnHovered = false;

  // ── Turn state mirrors (drives UI gating) ────────────────────────────────
  private currentPlayer: PlayerSide = 'player';
  private rollsUsed: 0 | 1 | 2 | 3 = 0;
  private isGameOver = false;

  // ── Score preview (Phase 3) ───────────────────────────────────────────────
  private scorePreviewLabel: Phaser.GameObjects.Text | null = null;

  // ── Category picker (Phase 4) ────────────────────────────────────────────
  private categoryPanelGraphics: Phaser.GameObjects.Graphics | null = null;
  private categoryTitle: Phaser.GameObjects.Text | null = null;
  private categoryItems: Array<{
    category: ScoreCategory;
    text: Phaser.GameObjects.Text;
    zone: Phaser.GameObjects.Zone;
  }> = [];

  private lastScores: AvailableScores | null = null;

  constructor() {
    super({ key: 'UI' });
  }

  create(): void {
    this.buildTopBar();
    this.buildRollButton();
    this.buildScorePreview();
    this.buildCategoryPicker();

    this.game.events.on('score-update', this.onScoreUpdate, this);
    this.game.events.on('turn-changed', this.onTurnChanged, this);
    this.game.events.on('dice:updated', this.onDiceUpdated, this);
    this.game.events.on('dice:rollsExhausted', this.onRollsExhausted, this);
    this.game.events.on('turn:reset', this.onTurnReset, this);
    this.game.events.on('score:preview', this.onScorePreview, this);
    this.game.events.on('game:ended', this.onGameEnded, this);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
  }

  // ─── Score preview ───────────────────────────────────────────────────────

  private buildScorePreview(): void {
    // Simple text block above the roll button. Phase 4 replaces this with a
    // real category picker UI.
    this.scorePreviewLabel = this.add
      .text(24, CANVAS_HEIGHT - 155, 'Scores: (roll to preview)', {
        fontSize: '12px',
        color: '#9099aa',
        fontFamily: 'system-ui, sans-serif',
        lineSpacing: 3,
      })
      .setOrigin(0, 0);
  }

  private onScorePreview(payload: { scores: AvailableScores }): void {
    this.lastScores = payload.scores;

    if (!this.scorePreviewLabel) return;

    const entries = Object.entries(payload.scores)
      .filter(([, v]) => typeof v === 'number')
      .map(([k, v]) => ({ category: k, score: v as number }))
      .sort((a, b) => b.score - a.score);

    const top = entries.slice(0, 3);
    const lines = top.map((e) => `${this.prettyCategory(e.category)}: ${e.score}`);

    this.scorePreviewLabel.setText(
      lines.length ? `Best scores:\n${lines.join('\n')}` : 'Scores: (no categories available)',
    );

    this.refreshCategoryPicker();
  }

  private prettyCategory(category: string): string {
    switch (category) {
      case 'threeOfAKind':
        return '3 of a kind';
      case 'fourOfAKind':
        return '4 of a kind';
      case 'fullHouse':
        return 'Full house';
      case 'smallStraight':
        return 'Small straight';
      case 'largeStraight':
        return 'Large straight';
      default:
        return category.charAt(0).toUpperCase() + category.slice(1);
    }
  }

  // ─── Category picker ─────────────────────────────────────────────────────

  private buildCategoryPicker(): void {
    // Layout: panel in the mid area of the screen, above the dice row.
    const x = 24;
    const y = 92;
    const w = CANVAS_WIDTH - 48;
    const h = 240;

    this.categoryPanelGraphics = this.add.graphics();
    this.categoryPanelGraphics.fillStyle(0x0d0d1a, 0.85);
    this.categoryPanelGraphics.fillRoundedRect(x, y, w, h, 14);

    this.categoryTitle = this.add
      .text(x + 14, y + 12, 'Pick a category to score', {
        fontSize: '13px',
        color: '#c8d0e0',
        fontFamily: 'system-ui, sans-serif',
      })
      .setOrigin(0, 0);

    // Starts hidden until first roll.
    this.setCategoryPickerVisible(false);
  }

  private setCategoryPickerVisible(visible: boolean): void {
    this.categoryPanelGraphics?.setVisible(visible);
    this.categoryTitle?.setVisible(visible);
    for (const item of this.categoryItems) {
      item.text.setVisible(visible);
      item.zone.setActive(visible).setVisible(false);
    }
  }

  private refreshCategoryPicker(): void {
    if (!this.lastScores) return;

    // Only show if it's the player's turn and at least one roll has happened.
    const shouldShow =
      !this.isGameOver && this.currentPlayer === 'player' && this.rollsUsed > 0;

    if (!shouldShow) {
      this.setCategoryPickerVisible(false);
      return;
    }

    this.setCategoryPickerVisible(true);

    // Destroy previous list items.
    for (const item of this.categoryItems) {
      item.text.destroy();
      item.zone.destroy();
    }
    this.categoryItems = [];

    const ordered = this.orderedCategories();
    const entries: Array<{ category: ScoreCategory; score: number }> = [];

    for (const cat of ordered) {
      const score = this.lastScores[cat];
      if (typeof score === 'number') {
        entries.push({ category: cat, score });
      }
    }

    const x = 24;
    const y = 92;
    const w = CANVAS_WIDTH - 48;
    const contentX = x + 14;
    const contentY = y + 40;
    const colGap = 18;
    const colW = (w - 28 - colGap) / 2;
    const rowH = 18;

    for (let i = 0; i < entries.length; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);

      const tx = contentX + col * (colW + colGap);
      const ty = contentY + row * rowH;

      const label = `${this.prettyCategory(entries[i].category)}: ${entries[i].score}`;
      const text = this.add
        .text(tx, ty, label, {
          fontSize: '12px',
          color: '#ffffff',
          fontFamily: 'system-ui, sans-serif',
        })
        .setOrigin(0, 0);

      const zone = this.add.zone(tx, ty + 8, colW, rowH).setInteractive();
      zone.on('pointerover', () => {
        if (this.isGameOver || this.currentPlayer !== 'player') return;
        this.game.canvas.style.cursor = 'pointer';
        text.setAlpha(0.75);
      });
      zone.on('pointerout', () => {
        this.game.canvas.style.cursor = 'default';
        text.setAlpha(1);
      });
      zone.on('pointerdown', () => {
        if (this.isGameOver || this.currentPlayer !== 'player') return;
        if (this.rollsUsed === 0) return;

        // Emit scoring choice to GameScene (TurnSystem will validate availability).
        this.game.events.emit('score:choose', { category: entries[i].category });

        // Prevent double clicks while the state machine transitions.
        this.setCategoryPickerVisible(false);
        this.game.canvas.style.cursor = 'default';
      });

      this.categoryItems.push({ category: entries[i].category, text, zone });
    }
  }

  private orderedCategories(): ScoreCategory[] {
    return [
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

  // ─── Top bar (round + scores) ─────────────────────────────────────────────

  private buildTopBar(): void {
    this.add.rectangle(CANVAS_WIDTH / 2, 30, CANVAS_WIDTH, 60, 0x0d0d1a).setOrigin(0.5);

    this.add
      .text(CANVAS_WIDTH / 2, 30, `Round 1 / ${TOTAL_ROUNDS}`, {
        fontSize: '15px',
        color: '#c8d0e0',
        fontFamily: 'system-ui, sans-serif',
      })
      .setOrigin(0.5)
      .setName('roundLabel');

    this.add
      .text(20, 30, 'You: 0', {
        fontSize: '14px',
        color: '#7aedce',
        fontFamily: 'system-ui, sans-serif',
      })
      .setOrigin(0, 0.5)
      .setName('playerScoreLabel');

    this.add
      .text(CANVAS_WIDTH - 20, 30, 'AI: 0', {
        fontSize: '14px',
        color: '#f07070',
        fontFamily: 'system-ui, sans-serif',
      })
      .setOrigin(1, 0.5)
      .setName('aiScoreLabel');
  }

  // ─── Roll button ──────────────────────────────────────────────────────────

  private buildRollButton(): void {
    const cx = CANVAS_WIDTH / 2;

    // Bottom bar background
    this.add.rectangle(cx, BTN_CY, CANVAS_WIDTH, 90, 0x0d0d1a).setOrigin(0.5);

    // Button graphics (background fills)
    this.rollBtnGraphics = this.add.graphics();
    this.redrawRollButton();

    // Primary label
    this.rollBtnLabel = this.add
      .text(cx, BTN_CY - 10, 'Roll Dice', {
        fontSize: '18px',
        color: '#ffffff',
        fontFamily: 'system-ui, sans-serif',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    // Roll counter sub-label
    this.rollCountLabel = this.add
      .text(cx, BTN_CY + 14, `Rolls: 0 / ${MAX_ROLLS_PER_TURN}`, {
        fontSize: '12px',
        color: '#9099aa',
        fontFamily: 'system-ui, sans-serif',
      })
      .setOrigin(0.5);

    // Invisible Zone as the interactive hit area — sits above the graphics layer.
    this.rollBtnZone = this.add.zone(cx, BTN_CY, BTN_W + 20, BTN_H + 16).setInteractive();

    this.rollBtnZone.on('pointerdown', () => {
      if (!this.rollBtnDisabled) {
        this.game.events.emit('dice:roll');
      }
    });

    this.rollBtnZone.on('pointerover', () => {
      if (!this.rollBtnDisabled) {
        this.rollBtnHovered = true;
        this.redrawRollButton();
        this.game.canvas.style.cursor = 'pointer';
      }
    });

    this.rollBtnZone.on('pointerout', () => {
      this.rollBtnHovered = false;
      this.redrawRollButton();
      this.game.canvas.style.cursor = 'default';
    });
  }

  /**
   * Redraws the roll button background based on current disabled / hover state.
   * Called whenever either flag changes to keep the visual in sync cheaply
   * (clear + one fillRoundedRect — no texture swaps needed).
   */
  private redrawRollButton(): void {
    if (!this.rollBtnGraphics) return;
    const cx = CANVAS_WIDTH / 2;

    this.rollBtnGraphics.clear();

    let color: number;
    if (this.rollBtnDisabled) {
      color = 0x2a2a40;
    } else if (this.rollBtnHovered) {
      color = 0x5a8ef7;
    } else {
      color = 0x3a6de8;
    }

    this.rollBtnGraphics.fillStyle(color, 1);
    this.rollBtnGraphics.fillRoundedRect(
      cx - BTN_W / 2,
      BTN_CY - BTN_H / 2,
      BTN_W,
      BTN_H,
      BTN_RADIUS,
    );
  }

  // ─── Cross-scene event handlers ───────────────────────────────────────────

  private onDiceUpdated(payload: DiceUpdatedPayload): void {
    this.rollsUsed = payload.rollsUsed;
    this.rollCountLabel?.setText(`Rolls: ${payload.rollsUsed} / ${MAX_ROLLS_PER_TURN}`);

    // Show/hide category picker based on roll count + turn.
    this.refreshCategoryPicker();
  }

  private onRollsExhausted(): void {
    this.rollBtnDisabled = true;
    this.rollBtnHovered = false;
    this.redrawRollButton();
    this.rollBtnZone?.disableInteractive();
    this.rollBtnLabel?.setText('Choose Category');
    this.rollBtnLabel?.setStyle({ color: '#9099aa' });
    this.game.canvas.style.cursor = 'default';

    // If scores are known, show picker immediately.
    this.refreshCategoryPicker();
  }

  /**
   * Re-enables the Roll button for the next turn.
   * GameScene (Phase 4 TurnSystem) will emit 'turn:reset' at the start of each turn.
   */
  private onTurnReset(): void {
    if (this.isGameOver) return;

    this.rollBtnDisabled = false;
    this.rollBtnHovered = false;
    this.redrawRollButton();
    this.rollBtnZone?.setInteractive();
    this.rollBtnLabel?.setText('Roll Dice');
    this.rollBtnLabel?.setStyle({ color: '#ffffff' });
    this.rollCountLabel?.setText(`Rolls: 0 / ${MAX_ROLLS_PER_TURN}`);

    // Reset local roll count for gating.
    this.rollsUsed = 0;
    this.refreshCategoryPicker();
  }

  private onScoreUpdate(payload: { player: number; ai: number }): void {
    const pl = this.children.getByName('playerScoreLabel') as Phaser.GameObjects.Text | null;
    const ai = this.children.getByName('aiScoreLabel') as Phaser.GameObjects.Text | null;
    pl?.setText(`You: ${payload.player}`);
    ai?.setText(`AI: ${payload.ai}`);
  }

  private onTurnChanged(payload: { round: number; currentPlayer: string }): void {
    const rl = this.children.getByName('roundLabel') as Phaser.GameObjects.Text | null;
    rl?.setText(`Round ${payload.round} / ${TOTAL_ROUNDS}  |  ${payload.currentPlayer === 'player' ? 'Your turn' : 'AI thinking…'}`);

    this.currentPlayer = payload.currentPlayer === 'ai' ? 'ai' : 'player';

    // Gate interactions by player turn.
    if (this.currentPlayer !== 'player') {
      this.disableRollButton('AI thinking…');
      this.setCategoryPickerVisible(false);
    } else {
      // If we are mid-turn and rolls are not exhausted, keep roll button enabled.
      if (!this.rollBtnDisabled && !this.isGameOver) {
        this.rollBtnZone?.setInteractive();
      }
      this.refreshCategoryPicker();
    }
  }

  private disableRollButton(label: string): void {
    this.rollBtnDisabled = true;
    this.rollBtnHovered = false;
    this.redrawRollButton();
    this.rollBtnZone?.disableInteractive();
    this.rollBtnLabel?.setText(label);
    this.rollBtnLabel?.setStyle({ color: '#9099aa' });
    this.game.canvas.style.cursor = 'default';
  }

  private onGameEnded(payload: {
    winner: 'player' | 'ai' | 'draw' | null;
    playerTotal: number;
    aiTotal: number;
    mode: string;
  }): void {
    this.isGameOver = true;
    this.setCategoryPickerVisible(false);

    const winnerLabel =
      payload.mode === 'vs-ai'
        ? payload.winner === 'draw'
          ? 'Draw'
          : payload.winner === 'player'
            ? 'You win'
            : 'AI wins'
        : 'Game complete';

    this.disableRollButton(`${winnerLabel}  (${payload.playerTotal}-${payload.aiTotal})`);
  }

  // ─── Cleanup ──────────────────────────────────────────────────────────────

  private cleanup(): void {
    this.game.events.off('score-update', this.onScoreUpdate, this);
    this.game.events.off('turn-changed', this.onTurnChanged, this);
    this.game.events.off('dice:updated', this.onDiceUpdated, this);
    this.game.events.off('dice:rollsExhausted', this.onRollsExhausted, this);
    this.game.events.off('turn:reset', this.onTurnReset, this);
    this.game.events.off('score:preview', this.onScorePreview, this);
    this.game.events.off('game:ended', this.onGameEnded, this);
    this.game.canvas.style.cursor = 'default';
  }
}
