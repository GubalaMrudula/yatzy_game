/**
 * vite.config.ts — Build and dev server config for the Phaser HTML5 game
 *
 * Two responsibilities:
 *  1. Standalone dev server (port 3001) for iterating on gameplay in isolation
 *  2. Build config that chunks Phaser separately so the React app can cache it
 *
 * We import defineConfig from 'vite' (not 'vitest/config') for the main build
 * config, and declare the test block using the augmented UserConfigExport type
 * from vitest so both type correctly without overlap issues.
 */
import type { UserConfig } from 'vite';
declare const _default: UserConfig;
export default _default;
