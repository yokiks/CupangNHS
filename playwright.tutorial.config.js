import { defineConfig } from "@playwright/test";
import base from "./playwright.config.js";

// Records the tutorial videos in tests/tutorial/. Same app build, .env.e2e and
// live-project guard as the e2e tests (playwright.config.js), but slowed down
// for viewers. Run: npm run tutorial:student
export default defineConfig({
    ...base,
    testDir: "./tests/tutorial",
    outputDir: "test-results/tutorial",
    timeout: 30 * 60000,
    expect: { timeout: 15000 },
    use: {
        ...base.use,
        actionTimeout: 30000,
        viewport: { width: 1280, height: 720 },
        launchOptions: { slowMo: 60 },
    },
});
