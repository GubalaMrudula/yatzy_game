/**
 * main.ts — Phaser game entry point & public API surface.
 *
 * Public surface of the html5-game package. The React app's GameCanvas
 * component calls createGame() from here after mounting its host <div>.
 *
 * Architecture:
 *   createGame(config)  →  new Phaser.Game(phaserConfig)
 *   destroyGame()       →  game.destroy(removeCanvas=true)
 *
 * Scene execution order:
 *   Boot → Preload → Game  (UIScene launched in parallel with Game)
 *
 * Bridge:
 *   The shared EventTarget bus lives in ./bridge/index.ts. Phaser scenes use
 *   @game/bridge directly; the React app imports bridge functions through the
 *   re-exports at the bottom of this file so both sides share one bus instance.
 */

import Phaser from 'phaser';
import type { GameConfig } from './types';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from './constants';
import { BootScene } from './scenes/BootScene';
import { PreloadScene } from './scenes/PreloadScene';
import { GameScene } from './scenes/GameScene';
import { UIScene } from './scenes/UIScene';

// ─── Game instance ────────────────────────────────────────────────────────────

let gameInstance: Phaser.Game | null = null;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Creates and mounts a new Phaser game into the specified container element.
 *
 * Called by React's GameCanvas component (Phase 7) after mounting the host div.
 * If a game is already running, it is destroyed first to prevent memory leaks
 * from dangling WebGL contexts (browsers allow only one WebGL context per canvas).
 *
 * @param config - Game options from the React meta-layer (mode, skin, difficulty).
 */
export function createGame(config: GameConfig): void {
  // Destroy any existing instance — Phaser does not support multiple concurrent
  // Game objects sharing the same parent container.
  if (gameInstance !== null) {
    destroyGame();
  }

  const phaserConfig: Phaser.Types.Core.GameConfig = {
    // AUTO: prefers WebGL; falls back to Canvas renderer on older devices.
    type: Phaser.AUTO,
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    // Background colour fills the canvas before any scene renders.
    backgroundColor: '#1a1a2e',
    // parent: the DOM element ID or HTMLElement to mount the <canvas> into.
    parent: config.containerId,
    scale: {
      // FIT: scale the logical canvas to fill its container while preserving
      // the aspect ratio. Combined with CENTER_BOTH, this keeps the game
      // centred on all screen sizes (portrait phone, tablet, desktop).
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
    },
    // Scene list — Phaser starts the first scene (Boot) automatically.
    // PreloadScene launches Game + UI; all subsequent transitions live in scenes.
    scene: [BootScene, PreloadScene, GameScene, UIScene],
    audio: {
      disableWebAudio: false,
    },
  };

  gameInstance = new Phaser.Game(phaserConfig);

  // DataManager is created synchronously during new Phaser.Game(), so registry
  // values set here are readable by BootScene.create() when it runs.
  gameInstance.registry.set('skinId', config.skinId);
  gameInstance.registry.set('difficulty', config.difficulty);
  gameInstance.registry.set('mode', config.mode);
  gameInstance.registry.set('soundEnabled', true);
}

/**
 * Destroys the current Phaser game instance and frees its WebGL context.
 *
 * Must be called when the React GameCanvas component unmounts; otherwise the
 * canvas and audio context will leak until the browser tab is closed.
 */
export function destroyGame(): void {
  if (gameInstance === null) return;

  // destroy(removeCanvas, noReturn)
  //   removeCanvas = true  → removes <canvas> from DOM (clean unmount for React)
  //   noReturn     = false → allows createGame() to be called again later
  gameInstance.destroy(true, false);
  gameInstance = null;
}

// ─── Re-exports ───────────────────────────────────────────────────────────────

// Shared types — the React app imports these from 'html5-game' without needing
// the @game/ path alias that only the html5-game Vite/TS config defines.
export type { GameConfig, GameResult, ReactToGameEvent, GameToReactEvent } from './types';

// Bridge functions — React uses emitToGame + onReactEvent;
// Phaser scenes import directly from @game/bridge (not through this barrel).
export { emitToGame, onGameEvent, emitToReact, onReactEvent } from './bridge';
