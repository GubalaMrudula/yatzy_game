/**
 * PreloadScene — Asset loader with animated progress bar.
 *
 * Responsibilities:
 *   1. Display a loading progress bar while assets stream in.
 *   2. Declare all asset load calls (Phase 2+ fills these in).
 *   3. Start Game + UI scenes in parallel once loading completes.
 *
 * Scene order after this scene finishes:
 *   scene.start('Game')  — stops PreloadScene, starts GameScene
 *   scene.launch('UI')   — starts UIScene in parallel (HUD overlay)
 *
 * Asset declarations are commented out until the art/audio pipeline is ready
 * (Phase 2: dice atlas; Phase 6: board art + audio).
 */

import Phaser from 'phaser';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from '@game/constants';

const BAR_W = 300;
const BAR_H = 16;

export class PreloadScene extends Phaser.Scene {
  constructor() {
    super({ key: 'Preload' });
  }

  preload(): void {
    this.buildProgressBar();

    // ── Phase 2+ asset declarations ───────────────────────────────────────────
    // this.load.atlas('dice-default', 'assets/dice/default.png', 'assets/dice/default.json');
    // this.load.atlas('dice-neon',    'assets/dice/neon.png',    'assets/dice/neon.json');
    // this.load.image('board',        'assets/board.png');
    // this.load.audio('roll',  ['assets/sounds/roll.ogg',  'assets/sounds/roll.mp3']);
    // this.load.audio('score', ['assets/sounds/score.ogg', 'assets/sounds/score.mp3']);
    // this.load.audio('yatzy', ['assets/sounds/yatzy.ogg', 'assets/sounds/yatzy.mp3']);
    // this.load.audio('win',   ['assets/sounds/win.ogg',   'assets/sounds/win.mp3']);
  }

  create(): void {
    // scene.start stops PreloadScene; scene.launch adds UIScene on top without
    // stopping whatever scene is current — both Game + UI run from this point.
    this.scene.start('Game');
    this.scene.launch('UI');
  }

  // ─── Progress bar ──────────────────────────────────────────────────────────

  private buildProgressBar(): void {
    const cx = CANVAS_WIDTH / 2;
    const cy = CANVAS_HEIGHT / 2;

    // Track background
    this.add.rectangle(cx, cy, BAR_W + 4, BAR_H + 4, 0x2a2a3e).setOrigin(0.5);

    // Loading label
    this.add
      .text(cx, cy - 28, 'Loading…', {
        fontSize: '15px',
        color: '#9099aa',
        fontFamily: 'system-ui, sans-serif',
      })
      .setOrigin(0.5);

    // Filled progress bar — pivoted at left edge so setScale(t, 1) fills left-to-right
    const fill = this.add
      .rectangle(cx - BAR_W / 2, cy, BAR_W, BAR_H, 0x4f8ef7)
      .setOrigin(0, 0.5);

    this.load.on('progress', (value: number) => {
      fill.setScale(value, 1);
    });

    this.load.on('complete', () => {
      fill.setScale(1, 1);
    });
  }
}
