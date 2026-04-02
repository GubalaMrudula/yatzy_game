/**
 * types/index.ts — Canonical type definitions for the Phaser game layer
 *
 * These types form the contract between all game systems (DiceSystem,
 * ScoreSystem, TurnSystem, AISystem) and the React bridge.
 *
 * Design rules:
 *  - All types are pure data — no class instances, no Phaser references
 *  - Safe to import in unit tests without loading Phaser
 *  - Exported from this single barrel so imports stay clean
 */
export {};
