/**
 * BootScene — First scene the Phaser runtime executes.
 *
 * Responsibilities:
 *   1. Verify and seed the global data registry with safe fallback defaults.
 *      createGame() sets the real values before Boot runs; these guards cover
 *      any edge case where keys are absent (e.g. hot-reload during dev).
 *   2. Hand off immediately to PreloadScene — no assets are loaded here.
 *
 * What does NOT belong here:
 *   - Asset loading (→ PreloadScene)
 *   - Game initialisation (→ GameScene)
 *   - UI construction (→ UIScene)
 */

import Phaser from 'phaser';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'Boot' });
  }

  create(): void {
    // Registry is seeded by createGame() before this scene runs.
    // The checks below are safety nets for hot-reload / direct browser refresh.
    const reg = this.registry;

    if (!reg.has('soundEnabled')) reg.set('soundEnabled', true);
    if (!reg.has('skinId')) reg.set('skinId', 'default');
    if (!reg.has('difficulty')) reg.set('difficulty', 'easy');
    if (!reg.has('mode')) reg.set('mode', 'vs-ai');

    this.scene.start('Preload');
  }
}
