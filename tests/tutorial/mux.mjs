// Turns a recorded tutorial into an MP4 with voice-over:
//   node tests/tutorial/mux.mjs student
// Reads output/video/<name>-raw.webm and output/tutorial-cache/<name>-timeline.json,
// cuts the off-camera stretches, lays each voice clip at its moment and writes
// output/video/<name>-tutorial.mp4. Needs ffmpeg (winget install Gyan.FFmpeg).
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CACHE_DIR, ffTool } from "./recorder.js";

const name = process.argv[2];
if (!name) throw new Error("Usage: node tests/tutorial/mux.mjs <student|counselor>");
const raw = `output/video/${name}-raw.webm`;
const out = `output/video/${name}-tutorial.mp4`;
const { clips, cuts } = JSON.parse(readFileSync(join(CACHE_DIR, `${name}-timeline.json`), "utf8"));

const probe = spawnSync(ffTool("ffprobe"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", raw], { encoding: "utf8" });
const total = Number.parseFloat(probe.stdout);

// Merge cuts, keep a short beat of each so the change of screen isn't abrupt.
const KEEP = 0.4;
const merged = [];
for (const c of [...cuts].sort((a, b) => a.start - b.start)) {
    const start = c.start + KEEP / 2;
    const end = Math.min(c.end - KEEP / 2, total);
    if (end - start < 0.3) continue;
    const last = merged.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else merged.push({ start, end });
}
const keeps = [];
let cursor = 0;
for (const c of merged) {
    if (c.start > cursor) keeps.push([cursor, c.start]);
    cursor = c.end;
}
if (cursor < total) keeps.push([cursor, total]);
const shift = (t) => t - merged.filter((c) => c.end <= t).reduce((s, c) => s + (c.end - c.start), 0);

const parts = [];
keeps.forEach(([a, b], i) => parts.push(`[0:v]trim=start=${a.toFixed(3)}:end=${b.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`));
parts.push(`${keeps.map((_, i) => `[v${i}]`).join("")}concat=n=${keeps.length}:v=1:a=0[vout]`);
clips.forEach((clip, i) => {
    const ms = Math.max(0, Math.round(shift(clip.at) * 1000));
    parts.push(`[${i + 1}:a]adelay=${ms}|${ms}[a${i}]`);
});
parts.push(`${clips.map((_, i) => `[a${i}]`).join("")}amix=inputs=${clips.length}:normalize=0:dropout_transition=0[aout]`);

const filterFile = join(CACHE_DIR, `${name}-filter.txt`);
writeFileSync(filterFile, parts.join(";\n"));
const args = ["-y", "-hide_banner", "-loglevel", "error", "-i", raw];
for (const clip of clips) args.push("-i", clip.file);
args.push("-/filter_complex", filterFile, "-map", "[vout]", "-map", "[aout]",
    "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out);
const run = spawnSync(ffTool("ffmpeg"), args, { stdio: "inherit" });
if (run.status !== 0) process.exit(run.status || 1);
console.log(`Wrote ${out}: ${clips.length} voice clips, ${merged.length} cuts, ${total.toFixed(1)}s -> ${shift(total).toFixed(1)}s`);
