import { defineConfig } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// The project behind the live site (cupangnhs-dev). The tests must never run
// against it: each run creates a student account and a concern.
const LIVE_PROJECT_REF = "savyjhjiffyimqyutemr";

const readEnv = (file) => (existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {});

function loadE2eEnv() {
    if (!existsSync(".env.e2e")) {
        throw new Error("Missing .env.e2e. See tests/e2e/README.md for setting up the test project.");
    }
    const e2e = readEnv(".env.e2e");
    const url = (e2e.VITE_SUPABASE_URL || "").trim();
    const missing = ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "E2E_COUNSELOR_PASSWORD"]
        .filter((name) => !(e2e[name] || "").trim());
    if (missing.length) {
        throw new Error(`.env.e2e is missing ${missing.join(", ")}. See tests/e2e/README.md.`);
    }
    const devUrl = (readEnv(".env").VITE_SUPABASE_URL || "").trim();
    const isLiveProject = url.includes(LIVE_PROJECT_REF) || (devUrl && url === devUrl);
    // Allowed only before the school starts using the site, and only on purpose.
    if (isLiveProject && (e2e.E2E_ALLOW_LIVE_PROJECT || "").trim() !== "yes") {
        throw new Error(
            ".env.e2e points at the project behind the live site. Use the cupangnhs-e2e project, " +
                "or set E2E_ALLOW_LIVE_PROJECT=yes while the site holds no real data (tests/e2e/README.md)."
        );
    }
    if (isLiveProject) {
        console.warn("E2E: running against the project behind the live site. Every run adds a student and a concern.");
    }
    return e2e;
}

const e2e = loadE2eEnv();
process.env.E2E_COUNSELOR_USERNAME = e2e.E2E_COUNSELOR_USERNAME || "e2e_counselor";
process.env.E2E_COUNSELOR_PASSWORD = e2e.E2E_COUNSELOR_PASSWORD;
process.env.E2E_GMAIL_INBOX = (e2e.E2E_GMAIL_INBOX || "cupangnhs").trim();

export default defineConfig({
    testDir: "./tests/e2e",
    timeout: 60000,
    expect: { timeout: 10000 },
    fullyParallel: false,
    workers: 1,
    retries: 0,
    reporter: "list",
    use: {
        baseURL: "http://localhost:3100",
        headless: true,
        screenshot: "only-on-failure",
    },
    webServer: {
        // A production build, served as the live site serves it. Mode "e2e"
        // makes Vite read .env.e2e on top of .env.
        command: "npx vite build --mode e2e --outDir dist-e2e && npx vite preview --outDir dist-e2e --port 3100 --strictPort",
        port: 3100,
        timeout: 180000,
        reuseExistingServer: false,
    },
});
