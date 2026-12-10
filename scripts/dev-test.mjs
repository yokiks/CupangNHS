// npm run dev:test - the app on http://localhost:3200, connected to the
// cupangnhs-e2e test project (.env.e2e) instead of the live one. For trying the
// app by hand as a student or counselor without touching the live site's data
// or sending real email. Setup: tests/e2e/README.md.
//
// Unlike the e2e tests, this never runs against the live project, even with
// E2E_ALLOW_LIVE_PROJECT=yes.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const LIVE_PROJECT_REF = "savyjhjiffyimqyutemr";
const readEnv = (file) => (existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {});

const stop = (message) => {
    console.error(`\ndev:test: ${message}\n`);
    process.exit(1);
};

if (!existsSync(".env.e2e")) stop("Missing .env.e2e. See tests/e2e/README.md for setting up the test project.");

const url = (readEnv(".env.e2e").VITE_SUPABASE_URL || "").trim();
const liveUrl = (readEnv(".env").VITE_SUPABASE_URL || "").trim();
if (!url) stop(".env.e2e has no VITE_SUPABASE_URL.");
if (url.includes(LIVE_PROJECT_REF) || (liveUrl && url === liveUrl)) {
    stop(".env.e2e points at the project behind the live site. Put the cupangnhs-e2e project's URL and anon key in it first.");
}

console.log(`dev:test: using the test project ${url}`);
const vite = spawn("npx", ["vite", "--mode", "e2e", "--port", "3200", "--strictPort"], {
    stdio: "inherit",
    shell: true,
});
vite.on("exit", (code) => process.exit(code ?? 0));
