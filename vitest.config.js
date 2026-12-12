import { defineConfig } from 'vitest/config';

// Cold-save fixtures reload the full module graph. Allow an explicit CPU
// contention budget when the unit gate runs alongside mobile campaigns.
const configuredTestTimeout = Number(process.env.MVM_CHECK_UNIT_TEST_TIMEOUT_MS);

// Keep tests fully isolated from the game's canvas/DOM requirements by using
// jsdom, and point the includes at the dedicated __tests__ directory.
export default defineConfig({
    test: {
        environment: 'jsdom',
        include: ['src/__tests__/**/*.test.js'],
        allowOnly: false,
        globals: true,
        ...(Number.isSafeInteger(configuredTestTimeout) && configuredTestTimeout >= 5000
            ? { testTimeout: configuredTestTimeout, hookTimeout: configuredTestTimeout } : {})
    }
});
