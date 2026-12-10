// Shared tools for the narrated tutorial videos.
//
// A tutorial records one browser page. While it runs, say() shows a caption,
// plays nothing, but writes down when its voice clip should start; offscreen()
// marks stretches (counselor work in another browser, voice generation) that
// mux.mjs cuts out. mux.mjs then lays the voice clips over the trimmed video.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

export const CACHE_DIR = "output/tutorial-cache";
const VOICE = process.env.TUTORIAL_VOICE || "fil-PH-BlessicaNeural";
const RATE = process.env.TUTORIAL_RATE || "+5%";

export const ffTool = (name) => {
    const links = join(process.env.LOCALAPPDATA || "", "Microsoft", "WinGet", "Links", `${name}.exe`);
    return existsSync(links) ? links : name;
};

const plain = (html) => html.replace(/<br\s*\/?>/g, ". ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

// Generates (or reuses) the voice clip for text; returns { file, seconds }.
function voiceClip(text) {
    mkdirSync(CACHE_DIR, { recursive: true });
    const id = createHash("sha1").update(`${VOICE}|${RATE}|${text}`).digest("hex").slice(0, 16);
    const file = join(CACHE_DIR, `${id}.mp3`);
    if (!existsSync(file)) {
        const run = spawnSync("python", ["-m", "edge_tts", "--voice", VOICE, `--rate=${RATE}`, "--text", text, "--write-media", file], { encoding: "utf8" });
        if (run.status !== 0) throw new Error(`edge-tts failed: ${run.stderr}`);
    }
    const probe = spawnSync(ffTool("ffprobe"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
    const seconds = Number.parseFloat(probe.stdout);
    if (!Number.isFinite(seconds)) throw new Error(`ffprobe failed for ${file}: ${probe.stderr}`);
    return { file, seconds };
}

// A caption bar at the bottom of the page, added to every page of the context.
export const overlayScript = () => {
    const ensure = () => {
        let bar = document.getElementById("__tutorial_caption");
        if (!bar) {
            bar = document.createElement("div");
            bar.id = "__tutorial_caption";
            Object.assign(bar.style, {
                position: "fixed", left: "50%", bottom: "20px", transform: "translateX(-50%)",
                maxWidth: "1040px", padding: "12px 22px", borderRadius: "14px",
                background: "rgba(17, 24, 39, 0.9)", color: "#fff", zIndex: "2147483647",
                font: "600 19px/1.4 system-ui, sans-serif", textAlign: "center",
                boxShadow: "0 8px 30px rgba(0,0,0,.35)", pointerEvents: "none", display: "none",
            });
            document.documentElement.appendChild(bar);
        }
        return bar;
    };
    window.__caption = (text) => {
        const bar = ensure();
        bar.innerHTML = text;
        bar.style.display = text ? "block" : "none";
    };
};

export function createRecorder(name) {
    const timeline = { clips: [], cuts: [] };
    let t0 = 0;
    let busyUntil = 0;
    let page = null;

    const now = () => (Date.now() - t0) / 1000;
    const waitVoice = async () => {
        const left = busyUntil - Date.now();
        if (left > 0) await page.waitForTimeout(left);
    };

    const offscreen = async (work) => {
        await waitVoice();
        const start = now();
        try {
            return await work();
        } finally {
            timeline.cuts.push({ start, end: now() });
        }
    };

    return {
        start(recordedPage) {
            page = recordedPage;
            t0 = Date.now();
        },
        offscreen,
        // Shows caption and plays voice (defaults to the caption text). With
        // wait: false the next steps run while the voice plays; the next say()
        // or offscreen() waits for it to finish.
        async say(caption, { voice, wait = true, pause = 350 } = {}) {
            await waitVoice();
            const clip = await offscreen(async () => voiceClip(voice || plain(caption)));
            await page.evaluate((t) => window.__caption?.(t), caption);
            timeline.clips.push({ file: clip.file, at: now() });
            busyUntil = Date.now() + clip.seconds * 1000 + pause;
            if (wait) await waitVoice();
        },
        async caption(text) {
            await page.evaluate((t) => window.__caption?.(t), text);
        },
        waitVoice,
        save() {
            mkdirSync(CACHE_DIR, { recursive: true });
            writeFileSync(join(CACHE_DIR, `${name}-timeline.json`), JSON.stringify(timeline, null, 2));
        },
    };
}

// Centers the element so the caption bar never covers it.
export const center = (locator) => locator.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

export async function point(locator, holdMs = 1000) {
    await center(locator);
    await locator.evaluate((el) => {
        el.dataset.tutorialOutline = el.style.outline;
        el.style.outline = "4px solid #f59e0b";
        el.style.outlineOffset = "3px";
    });
    await locator.page().waitForTimeout(holdMs);
    await locator.evaluate((el) => {
        el.style.outline = el.dataset.tutorialOutline || "";
    }).catch(() => {});
}

export async function type(locator, text, delay = 40) {
    await center(locator);
    await locator.click();
    await locator.pressSequentially(text, { delay });
}

// Calls a Postgres function as whoever is signed in on page (its saved
// Supabase session), for counselor steps that happen off camera.
const env = parseEnv(readFileSync(".env.e2e", "utf8"));
export async function rpcAs(page, fn, params = {}) {
    const token = await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("sb-") && k.endsWith("-auth-token"));
        return key ? JSON.parse(localStorage.getItem(key)).access_token : null;
    });
    if (!token) throw new Error("No Supabase session on this page.");
    const res = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(params),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`${fn} failed (${res.status}): ${body}`);
    return body ? JSON.parse(body) : null;
}

export async function userIdOf(page) {
    return page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("sb-") && k.endsWith("-auth-token"));
        return JSON.parse(localStorage.getItem(key)).user.id;
    });
}
