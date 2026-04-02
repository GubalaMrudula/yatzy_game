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

import { defineConfig } from 'vite';
import type { UserConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

// Inline test type augmentation — avoids importing 'vitest/config' which
// overrides defineConfig's return type and causes manualChunks type conflicts.
interface VitestConfig extends UserConfig {
  test?: {
    globals?: boolean;
    environment?: string;
    include?: string[];
    coverage?: {
      provider?: string;
      reporter?: string[];
      include?: string[];
      exclude?: string[];
    };
  };
}

export default defineConfig({
  resolve: {
    alias: {
      // @game/* maps to src/* — keep this in sync with tsconfig.json paths
      '@game': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },

  server: {
    // Standalone game dev server; react-app runs on 3000
    port: 3001,
    strictPort: true,
  },

  build: {
    // Phaser is ~1MB minified; raise the warning threshold accordingly
    chunkSizeWarningLimit: 1500,

    rollupOptions: {
      output: {
        // Keep Phaser in its own chunk — it changes rarely, so browsers cache it longer.
        // Using a function form avoids the TypeScript overload ambiguity with Rollup's
        // ManualChunksFunction | Record<string, string[]> union type.
        manualChunks(id: string) {
          if (id.includes('node_modules/phaser')) return 'phaser';
          return undefined;
        },
      },
    },
  },

  // ─── Vitest configuration ───────────────────────────────────────────────
  // Cast to VitestConfig to satisfy TypeScript while keeping the full vite
  // defineConfig return type for the build/server options above.
} as VitestConfig);
