import { defineConfig } from 'vitest/config';

// the composition searches take seconds each. The code runs on Node's own TypeScript (no build step), so the tests
// import it natively too: through Vite's module runner every imported function costs a lookup, and the ray casting
// in the maps (a million rays a shot, each through several imported vector helpers) ran three times slower.
export default defineConfig({ test: { testTimeout: 180000, experimental: { viteModuleRunner: false } } });
