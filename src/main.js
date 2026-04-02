/**
 * main.ts — Phaser game entry point
 *
 * This file is the public surface of the html5-game package.
 * The React app's GameCanvas component calls createGame() from here.
 *
 * What lives here vs elsewhere:
 *  - HERE: createGame() factory, GameInstance type, destroyGame() cleanup
 *  - scenes/: scene classes (BootScene, PreloadScene, GameScene, etc.)
 *  - systems/: pure game logic (DiceSystem, ScoreSystem, TurnSystem, AISystem)
 *  - bridge/: event bus connecting Phaser ↔ React
 *
 * Phases that will expand this file:
 *  Phase 1 — Phaser.Game instantiation + scene registry
 *  Phase 10 — bridge wiring (GAME_START / GAME_END events)
 */
// ─── Public API ───────────────────────────────────────────────────────────────
/**
 * Reference to the running Phaser.Game instance.
 * Kept module-level so destroyGame() can clean it up without
 * React needing to hold a ref to the raw Phaser object.
 *
 * Type is 'unknown' here; Phase 1 will narrow it to Phaser.Game
 * once Phaser is imported in this file.
 */
let gameInstance = null;
/**
 * Creates and mounts a new Phaser game into the specified container element.
 *
 * Called by React's GameCanvas component after mounting the host div.
 * If a game is already running, it is destroyed first to prevent memory leaks
 * from dangling WebGL contexts.
 *
 * @param config - Options originating from the React meta-layer (mode, skin, difficulty)
 */
export function createGame(config) {
    // Guard: destroy any existing instance before creating a new one.
    // Phaser does not support multiple concurrent Game instances on the same page.
    if (gameInstance !== null) {
        destroyGame();
    }
    // Phase 1 will replace this log with Phaser.Game construction + scene wiring.
    console.info('[Phaser] createGame called', config);
    // Placeholder — Phase 1 sets gameInstance = new Phaser.Game(phaserConfig)
    gameInstance = { containerId: config.containerId };
}
/**
 * Destroys the current Phaser game instance and frees its WebGL context.
 *
 * Must be called when the React GameCanvas component unmounts, otherwise the
 * canvas and audio context will leak until the browser tab is closed.
 */
export function destroyGame() {
    if (gameInstance === null)
        return;
    // Phase 1 will call (gameInstance as Phaser.Game).destroy(true, true)
    // where (removeCanvas=true, noReturn=true) means the canvas DOM node is removed.
    console.info('[Phaser] destroyGame called');
    gameInstance = null;
}
