/**
 * bridge/index.ts — Typed EventTarget event bus for Phaser ↔ React communication.
 *
 * WHY this lives in html5-game (not react-app):
 *   Phaser scenes import from @game/bridge; react-app cannot be imported by
 *   html5-game without creating a circular dependency. Hosting the bus here and
 *   re-exporting through html5-game/src/main.ts gives both sides a shared singleton.
 *
 * JS single-thread guarantee: there is no race condition. All dispatchEvent calls
 * are synchronous; listeners run in the same call stack before the next frame.
 *
 * Direction        Sender   Receiver  Functions
 * ─────────────── ──────── ───────── ────────────────────────────────────────
 * React → Phaser  React    Phaser    emitToGame  /  onGameEvent
 * Phaser → React  Phaser   React     emitToReact /  onReactEvent
 */

import type { ReactToGameEvent, GameToReactEvent } from '../types';

// ─── Shared EventTarget bus ───────────────────────────────────────────────────
// Module-scoped constant — both packages run in the same JS context so a
// module-level singleton is the simplest shared-memory mechanism.
const _bus = new EventTarget();

const REACT_TO_GAME_KEY = 'react-to-game' as const;
const GAME_TO_REACT_KEY = 'game-to-react' as const;

// Debug logging: set VITE_DEBUG_BRIDGE=true in .env.local to trace events.
// Vite replaces import.meta.env.* statically at bundle time so this has zero
// runtime cost in production.
const DEBUG = import.meta.env.VITE_DEBUG_BRIDGE === 'true';

// ─── React → Phaser ──────────────────────────────────────────────────────────

/**
 * Dispatch an event from the React meta-layer into the Phaser game.
 * Used by Game Canvas component (Phase 7) and React UI actions (Phase 9).
 */
export function emitToGame(event: ReactToGameEvent): void {
  if (DEBUG) {
    console.info('[Bridge → Game]', event.type, event);
  }
  _bus.dispatchEvent(
    new CustomEvent<ReactToGameEvent>(REACT_TO_GAME_KEY, { detail: event }),
  );
}

/**
 * Subscribe to events dispatched from React into Phaser.
 * Call from Phaser scenes — NOT from React components (use onReactEvent there).
 *
 * @returns Unsubscribe function — call in scene SHUTDOWN handler to prevent leaks.
 *
 * @example
 * const unsub = onGameEvent((e) => { if (e.type === 'GAME_PAUSE') pause(); });
 * this.events.once(Phaser.Scenes.Events.SHUTDOWN, unsub);
 */
export function onGameEvent(
  handler: (event: ReactToGameEvent) => void,
): () => void {
  const listener = (e: Event): void => {
    handler((e as CustomEvent<ReactToGameEvent>).detail);
  };
  _bus.addEventListener(REACT_TO_GAME_KEY, listener);
  return (): void => _bus.removeEventListener(REACT_TO_GAME_KEY, listener);
}

// ─── Phaser → React ──────────────────────────────────────────────────────────

/**
 * Dispatch an event from the Phaser game out to the React meta-layer.
 * Used by GameScene (game end, coins, xp) and AISystem (ad requests).
 */
export function emitToReact(event: GameToReactEvent): void {
  if (DEBUG) {
    console.info('[Bridge → React]', event.type, event);
  }
  _bus.dispatchEvent(
    new CustomEvent<GameToReactEvent>(GAME_TO_REACT_KEY, { detail: event }),
  );
}

/**
 * Subscribe to events dispatched from Phaser to React.
 * Call from React components / Zustand store middleware (Phase 8).
 *
 * @returns Unsubscribe function — call in useEffect cleanup to prevent leaks.
 *
 * @example
 * useEffect(() => onReactEvent((e) => { if (e.type === 'GAME_END') ... }), []);
 */
export function onReactEvent(
  handler: (event: GameToReactEvent) => void,
): () => void {
  const listener = (e: Event): void => {
    handler((e as CustomEvent<GameToReactEvent>).detail);
  };
  _bus.addEventListener(GAME_TO_REACT_KEY, listener);
  return (): void => _bus.removeEventListener(GAME_TO_REACT_KEY, listener);
}
